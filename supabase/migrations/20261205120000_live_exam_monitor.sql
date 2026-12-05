-- Live exam monitor support. Idempotent for SQL Editor/manual application.
ALTER TABLE public.test_attempts
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS current_question_index integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS exam_session_id text,
  ADD COLUMN IF NOT EXISTS teacher_warning jsonb,
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS session_conflict_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS session_conflict_events jsonb NOT NULL DEFAULT '[]'::jsonb;

DROP TRIGGER IF EXISTS update_test_attempts_updated_at ON public.test_attempts;
CREATE TRIGGER update_test_attempts_updated_at
  BEFORE UPDATE ON public.test_attempts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX IF NOT EXISTS test_attempts_live_by_test_idx
  ON public.test_attempts (test_id, status, updated_at DESC);

-- Keep the newest existing live attempt for each student and retire older
-- duplicate rows before enforcing one in-progress exam per student identity.
WITH ranked_live_attempts AS (
  SELECT id, row_number() OVER (PARTITION BY student_id ORDER BY updated_at DESC, created_at DESC, id) AS position
  FROM public.test_attempts
  WHERE status = 'in_progress'
)
UPDATE public.test_attempts attempt
SET status = 'unfinished', completed_at = now()
FROM ranked_live_attempts ranked
WHERE attempt.id = ranked.id AND ranked.position > 1;

CREATE UNIQUE INDEX IF NOT EXISTS test_attempts_one_live_session_per_student_idx
  ON public.test_attempts (student_id)
  WHERE status = 'in_progress';

GRANT SELECT, UPDATE ON public.test_attempts TO authenticated;

DROP POLICY IF EXISTS "Teachers can monitor their test attempts" ON public.test_attempts;
CREATE POLICY "Teachers can monitor their test attempts"
  ON public.test_attempts FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1
    FROM public.tests t
    JOIN public.chapters ch ON ch.id = t.chapter_id
    JOIN public.courses co ON co.id = ch.course_id
    JOIN public.classes cl ON cl.id = co.class_id
    WHERE t.id = test_attempts.test_id AND cl.teacher_id = auth.uid()
  ));

DROP POLICY IF EXISTS "Teachers can force submit their test attempts" ON public.test_attempts;
CREATE POLICY "Teachers can force submit their test attempts"
  ON public.test_attempts FOR UPDATE TO authenticated
  USING (
    status = 'in_progress'
    AND EXISTS (
      SELECT 1
      FROM public.tests t
      JOIN public.chapters ch ON ch.id = t.chapter_id
      JOIN public.courses co ON co.id = ch.course_id
      JOIN public.classes cl ON cl.id = co.class_id
      WHERE t.id = test_attempts.test_id AND cl.teacher_id = auth.uid()
    )
  )
  WITH CHECK (
    status IN ('in_progress', 'completed')
    AND EXISTS (
      SELECT 1
      FROM public.tests t
      JOIN public.chapters ch ON ch.id = t.chapter_id
      JOIN public.courses co ON co.id = ch.course_id
      JOIN public.classes cl ON cl.id = co.class_id
      WHERE t.id = test_attempts.test_id AND cl.teacher_id = auth.uid()
    )
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'test_attempts'
     ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.test_attempts';
  END IF;
END $$;
