-- FINAL repair for Student Dashboard HTTP 500 / error 57014.
-- Run the ENTIRE file once in Supabase SQL Editor, then reload the student page.
-- It resets policies ONLY for public.tests and public.test_attempts.

CREATE OR REPLACE FUNCTION public.current_user_can_view_test(_test_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tests t
    JOIN public.chapters ch ON ch.id = t.chapter_id
    JOIN public.courses co ON co.id = ch.course_id
    JOIN public.student_enrollments se ON se.class_id = co.class_id
    JOIN public.students s ON s.id = se.student_id
    WHERE t.id = _test_id
      AND s.email = auth.email()
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_owns_student(_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.students s
    WHERE s.id = _student_id
      AND s.email = auth.email()
  );
$$;

CREATE OR REPLACE FUNCTION public.teacher_owns_chapter(_chapter_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.chapters ch
    JOIN public.courses co ON co.id = ch.course_id
    JOIN public.classes cl ON cl.id = co.class_id
    WHERE ch.id = _chapter_id
      AND cl.teacher_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.teacher_owns_test(_test_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tests t
    WHERE t.id = _test_id
      AND public.teacher_owns_chapter(t.chapter_id)
  );
$$;

GRANT EXECUTE ON FUNCTION public.current_user_can_view_test(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_owns_student(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_owns_chapter(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_owns_test(uuid) TO authenticated;

-- Delete every historic policy on these two tables. Old duplicate policies can
-- still be evaluated by PostgreSQL and cause the timeout even when a new policy exists.
DO $$
DECLARE policy_record record;
BEGIN
  FOR policy_record IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'tests'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.tests', policy_record.policyname);
  END LOOP;

  FOR policy_record IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'test_attempts'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.test_attempts', policy_record.policyname);
  END LOOP;
END $$;

ALTER TABLE public.tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_attempts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Teachers manage their own tests"
ON public.tests FOR ALL TO authenticated
USING (public.teacher_owns_chapter(chapter_id))
WITH CHECK (public.teacher_owns_chapter(chapter_id));

CREATE POLICY "Students view tests in their enrolled classes"
ON public.tests FOR SELECT TO authenticated
USING (public.current_user_can_view_test(id));

CREATE POLICY "Students manage their own test attempts"
ON public.test_attempts FOR ALL TO authenticated
USING (public.current_user_owns_student(student_id))
WITH CHECK (public.current_user_owns_student(student_id));

CREATE POLICY "Teachers view attempts for their own tests"
ON public.test_attempts FOR SELECT TO authenticated
USING (public.teacher_owns_test(test_id));

CREATE INDEX IF NOT EXISTS students_email_idx ON public.students (email);
CREATE INDEX IF NOT EXISTS student_enrollments_student_class_idx ON public.student_enrollments (student_id, class_id);
CREATE INDEX IF NOT EXISTS student_enrollments_class_student_idx ON public.student_enrollments (class_id, student_id);
CREATE INDEX IF NOT EXISTS test_attempts_student_completed_idx ON public.test_attempts (student_id, status, completed_at DESC);
CREATE INDEX IF NOT EXISTS tests_chapter_id_idx ON public.tests (chapter_id);
CREATE INDEX IF NOT EXISTS chapters_course_id_idx ON public.chapters (course_id);
CREATE INDEX IF NOT EXISTS courses_class_id_idx ON public.courses (class_id);

NOTIFY pgrst, 'reload schema';
