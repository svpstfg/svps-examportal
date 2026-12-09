-- Phase 2 features: practice mode, proctoring, student bookmarks

ALTER TABLE public.tests ADD COLUMN IF NOT EXISTS enable_proctoring boolean NOT NULL DEFAULT false;
ALTER TABLE public.tests ADD COLUMN IF NOT EXISTS allow_practice boolean NOT NULL DEFAULT true;

ALTER TABLE public.test_attempts ADD COLUMN IF NOT EXISTS proctoring jsonb;

CREATE TABLE public.student_bookmarks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL,
  test_id uuid NOT NULL,
  question_index integer NOT NULL,
  question jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, test_id, question_index)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_bookmarks TO authenticated;
GRANT ALL ON public.student_bookmarks TO service_role;
ALTER TABLE public.student_bookmarks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Students manage their own bookmarks"
  ON public.student_bookmarks
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = student_id AND s.email = (auth.jwt() ->> 'email')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = student_id AND s.email = (auth.jwt() ->> 'email')
    )
  );

CREATE INDEX IF NOT EXISTS idx_student_bookmarks_student ON public.student_bookmarks (student_id);
CREATE INDEX IF NOT EXISTS idx_student_bookmarks_test ON public.student_bookmarks (test_id);

COMMENT ON COLUMN public.test_attempts.proctoring IS 'Proctoring events: {tab_switches:int, fullscreen_exits:int, events:[{type,at}]}';
COMMENT ON COLUMN public.tests.enable_proctoring IS 'Track tab switches and fullscreen exits during this test';
COMMENT ON COLUMN public.tests.allow_practice IS 'Students may retake this test in practice mode';