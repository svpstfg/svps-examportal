-- Exam integrity and resumable CBT support. Safe to run repeatedly in the
-- Supabase SQL Editor, including after the older Drizzle migration ran partly.
ALTER TABLE public.tests
  ADD COLUMN IF NOT EXISTS shuffle_questions boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS shuffle_options boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS proctoring_warning_limit integer NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS proctoring_auto_submit boolean NOT NULL DEFAULT true;

ALTER TABLE public.test_attempts
  ADD COLUMN IF NOT EXISTS question_order jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS option_order jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS remaining_seconds integer,
  ADD COLUMN IF NOT EXISTS tab_switch_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fullscreen_exit_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.tests
  ADD COLUMN IF NOT EXISTS enable_proctoring boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allow_practice boolean NOT NULL DEFAULT true;

ALTER TABLE public.test_attempts
  ADD COLUMN IF NOT EXISTS proctoring jsonb;

CREATE TABLE IF NOT EXISTS public.student_bookmarks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL,
  test_id uuid NOT NULL,
  question_index integer NOT NULL,
  question jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, test_id, question_index)
);

ALTER TABLE public.student_bookmarks
  ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS student_id uuid,
  ADD COLUMN IF NOT EXISTS test_id uuid,
  ADD COLUMN IF NOT EXISTS question_index integer,
  ADD COLUMN IF NOT EXISTS question jsonb,
  ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();

GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_bookmarks TO authenticated;
GRANT ALL ON public.student_bookmarks TO service_role;
ALTER TABLE public.student_bookmarks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Students manage their own bookmarks" ON public.student_bookmarks;
CREATE POLICY "Students manage their own bookmarks"
  ON public.student_bookmarks FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = student_id AND s.email = auth.email()
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = student_id AND s.email = auth.email()
  ));

CREATE INDEX IF NOT EXISTS idx_student_bookmarks_student ON public.student_bookmarks (student_id);
CREATE INDEX IF NOT EXISTS idx_student_bookmarks_test ON public.student_bookmarks (test_id);

-- Replace the legacy broad ALL policy with explicit ownership and status checks.
-- Existing completed attempts remain readable, but cannot be updated by students.
DROP POLICY IF EXISTS "Students can manage their own attempts" ON public.test_attempts;
DROP POLICY IF EXISTS "Students can read their own attempts" ON public.test_attempts;
DROP POLICY IF EXISTS "Students can insert their own in-progress attempts" ON public.test_attempts;
DROP POLICY IF EXISTS "Students can update their own in-progress attempts" ON public.test_attempts;

CREATE POLICY "Students can read their own attempts"
  ON public.test_attempts FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = student_id AND s.email = auth.email()
  ));

CREATE POLICY "Students can insert their own in-progress attempts"
  ON public.test_attempts FOR INSERT TO authenticated
  WITH CHECK (
    status = 'in_progress'
    AND EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = student_id AND s.email = auth.email()
    )
  );

CREATE POLICY "Students can update their own in-progress attempts"
  ON public.test_attempts FOR UPDATE TO authenticated
  USING (
    status = 'in_progress'
    AND EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = student_id AND s.email = auth.email()
    )
  )
  WITH CHECK (
    status IN ('in_progress', 'completed')
    AND EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = student_id AND s.email = auth.email()
    )
  );

COMMENT ON COLUMN public.test_attempts.question_order IS 'Displayed question indexes mapped to original tests.questions indexes';
COMMENT ON COLUMN public.test_attempts.option_order IS 'For each displayed question, displayed option indexes mapped to original option indexes';
COMMENT ON COLUMN public.test_attempts.proctoring IS 'Proctoring event log: {events:[{type,at}], tab_switches:int, fullscreen_exits:int}';
