-- Run this ONCE in Supabase SQL Editor.
-- Fixes HTTP 500 when Student Dashboard loads tests or test_attempts.
-- It replaces recursive / slow student RLS policy joins with small
-- SECURITY DEFINER checks. It does not make any data public.

CREATE OR REPLACE FUNCTION public.is_enrolled_in_class(_class_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.student_enrollments se
    JOIN public.students s ON s.id = se.student_id
    WHERE se.class_id = _class_id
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
    SELECT 1 FROM public.students s
    WHERE s.id = _student_id
      AND s.email = auth.email()
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_enrolled_in_class(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_owns_student(uuid) TO authenticated;

-- Remove historic student policies that can recursively evaluate RLS.
DROP POLICY IF EXISTS "Students can view classes they belong to" ON public.classes;
DROP POLICY IF EXISTS "Students can view enrolled classes" ON public.classes;
DROP POLICY IF EXISTS "Students can view courses in their class" ON public.courses;
DROP POLICY IF EXISTS "Students can view courses in enrolled classes" ON public.courses;
DROP POLICY IF EXISTS "Students can view chapters in their courses" ON public.chapters;
DROP POLICY IF EXISTS "Students can view chapters in enrolled classes" ON public.chapters;
DROP POLICY IF EXISTS "Students can view tests in their chapters" ON public.tests;
DROP POLICY IF EXISTS "Students can view tests in enrolled classes" ON public.tests;
DROP POLICY IF EXISTS "Students can manage their own attempts" ON public.test_attempts;

CREATE POLICY "Students can view enrolled classes"
ON public.classes FOR SELECT TO authenticated
USING (public.is_enrolled_in_class(id));

CREATE POLICY "Students can view courses in enrolled classes"
ON public.courses FOR SELECT TO authenticated
USING (public.is_enrolled_in_class(class_id));

CREATE POLICY "Students can view chapters in enrolled classes"
ON public.chapters FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.courses co
    WHERE co.id = chapters.course_id
      AND public.is_enrolled_in_class(co.class_id)
  )
);

CREATE POLICY "Students can view tests in enrolled classes"
ON public.tests FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.chapters ch
    JOIN public.courses co ON co.id = ch.course_id
    WHERE ch.id = tests.chapter_id
      AND public.is_enrolled_in_class(co.class_id)
  )
);

CREATE POLICY "Students can manage their own attempts"
ON public.test_attempts FOR ALL TO authenticated
USING (public.current_user_owns_student(student_id))
WITH CHECK (public.current_user_owns_student(student_id));

-- Supporting indexes keep the security checks fast as data grows.
CREATE INDEX IF NOT EXISTS students_email_idx ON public.students (email);
CREATE INDEX IF NOT EXISTS student_enrollments_student_class_idx ON public.student_enrollments (student_id, class_id);
CREATE INDEX IF NOT EXISTS test_attempts_student_completed_idx ON public.test_attempts (student_id, status, completed_at DESC);

NOTIFY pgrst, 'reload schema';
