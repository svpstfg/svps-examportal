-- See supabase/manual-sql/fix-student-dashboard-rls-timeouts.sql for the
-- executable repair script for databases that already have historic policies.
-- This migration preserves the permanent RLS policy design for new deployments.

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

GRANT EXECUTE ON FUNCTION public.current_user_owns_student(uuid) TO authenticated;

DROP POLICY IF EXISTS "Students can manage their own attempts" ON public.test_attempts;

CREATE POLICY "Students can manage their own attempts"
ON public.test_attempts FOR ALL TO authenticated
USING (public.current_user_owns_student(student_id))
WITH CHECK (public.current_user_owns_student(student_id));

CREATE INDEX IF NOT EXISTS students_email_idx ON public.students (email);
CREATE INDEX IF NOT EXISTS student_enrollments_student_class_idx ON public.student_enrollments (student_id, class_id);
CREATE INDEX IF NOT EXISTS test_attempts_student_completed_idx ON public.test_attempts (student_id, status, completed_at DESC);
