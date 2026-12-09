-- Speeds up the most frequent student-dashboard lookups.
CREATE INDEX IF NOT EXISTS students_email_idx ON public.students (email);
CREATE INDEX IF NOT EXISTS student_enrollments_student_id_idx ON public.student_enrollments (student_id);
CREATE INDEX IF NOT EXISTS test_attempts_student_completed_idx
  ON public.test_attempts (student_id, status, completed_at DESC);
CREATE INDEX IF NOT EXISTS courses_class_id_idx ON public.courses (class_id);
CREATE INDEX IF NOT EXISTS chapters_course_id_idx ON public.chapters (course_id);
CREATE INDEX IF NOT EXISTS tests_chapter_id_idx ON public.tests (chapter_id);
