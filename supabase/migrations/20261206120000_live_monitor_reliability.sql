-- Live monitor and dashboard RLS reliability.
-- Apply while the app is deployed; lock_timeout makes this safe to retry if the DB is busy.
BEGIN;
SET LOCAL lock_timeout = '3s';

-- Create ownership helpers before changing policies. SECURITY DEFINER avoids
-- recursively evaluating policies on joined tables.
CREATE OR REPLACE FUNCTION public.teacher_owns_test_attempt(_test_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.tests t
    JOIN public.chapters ch ON ch.id = t.chapter_id
    JOIN public.courses co ON co.id = ch.course_id
    JOIN public.classes cl ON cl.id = co.class_id
    WHERE t.id = _test_id AND cl.teacher_id = auth.uid()
  );
$$;
CREATE OR REPLACE FUNCTION public.current_user_owns_student(_student_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.students s WHERE s.id = _student_id AND s.email = auth.email()); $$;
CREATE OR REPLACE FUNCTION public.teacher_owns_class(_class_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.classes c WHERE c.id = _class_id AND c.teacher_id = auth.uid()); $$;
CREATE OR REPLACE FUNCTION public.teacher_owns_course(_course_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.courses co JOIN public.classes c ON c.id = co.class_id WHERE co.id = _course_id AND c.teacher_id = auth.uid()); $$;
CREATE OR REPLACE FUNCTION public.teacher_owns_chapter(_chapter_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.chapters ch JOIN public.courses co ON co.id = ch.course_id JOIN public.classes c ON c.id = co.class_id WHERE ch.id = _chapter_id AND c.teacher_id = auth.uid()); $$;
CREATE OR REPLACE FUNCTION public.student_can_view_course(_course_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.courses co JOIN public.students s ON s.class_id = co.class_id WHERE co.id = _course_id AND s.email = auth.email()); $$;
CREATE OR REPLACE FUNCTION public.student_can_view_chapter(_chapter_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.chapters ch JOIN public.courses co ON co.id = ch.course_id JOIN public.students s ON s.class_id = co.class_id WHERE ch.id = _chapter_id AND s.email = auth.email()); $$;
CREATE OR REPLACE FUNCTION public.student_can_view_test(_test_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.tests t JOIN public.chapters ch ON ch.id = t.chapter_id JOIN public.courses co ON co.id = ch.course_id JOIN public.students s ON s.class_id = co.class_id WHERE t.id = _test_id AND s.email = auth.email()); $$;
CREATE OR REPLACE FUNCTION public.student_can_view_class(_class_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.students s WHERE s.class_id = _class_id AND s.email = auth.email()); $$;

GRANT EXECUTE ON FUNCTION public.teacher_owns_test_attempt(uuid), public.current_user_owns_student(uuid),
  public.teacher_owns_class(uuid), public.teacher_owns_course(uuid), public.teacher_owns_chapter(uuid),
  public.student_can_view_class(uuid), public.student_can_view_course(uuid), public.student_can_view_chapter(uuid), public.student_can_view_test(uuid)
  TO authenticated;

-- Lock/update the most frequently queried table first. This matches the
-- attempt -> test -> chapter -> course -> class access path used by the app.
GRANT SELECT, INSERT, UPDATE ON public.test_attempts TO authenticated;
CREATE INDEX IF NOT EXISTS test_attempts_active_monitor_idx
  ON public.test_attempts (test_id, last_seen_at DESC) WHERE status = 'in_progress';
CREATE INDEX IF NOT EXISTS test_attempts_recent_monitor_idx
  ON public.test_attempts (test_id, completed_at DESC) WHERE status = 'completed';

DROP POLICY IF EXISTS "Teachers can view attempts for their tests" ON public.test_attempts;
DROP POLICY IF EXISTS "Teachers can monitor their test attempts" ON public.test_attempts;
CREATE POLICY "Teachers can monitor their test attempts" ON public.test_attempts
  FOR SELECT TO authenticated USING (public.teacher_owns_test_attempt(test_id));
DROP POLICY IF EXISTS "Teachers can force submit their test attempts" ON public.test_attempts;
CREATE POLICY "Teachers can force submit their test attempts" ON public.test_attempts
  FOR UPDATE TO authenticated
  USING (status = 'in_progress' AND public.teacher_owns_test_attempt(test_id))
  WITH CHECK (status IN ('in_progress', 'completed') AND public.teacher_owns_test_attempt(test_id));

DROP POLICY IF EXISTS "Students can manage their own attempts" ON public.test_attempts;
DROP POLICY IF EXISTS "Students can read their own attempts" ON public.test_attempts;
DROP POLICY IF EXISTS "Students can insert their own in-progress attempts" ON public.test_attempts;
DROP POLICY IF EXISTS "Students can update their own in-progress attempts" ON public.test_attempts;
CREATE POLICY "Students can read their own attempts" ON public.test_attempts
  FOR SELECT TO authenticated USING (public.current_user_owns_student(student_id));
CREATE POLICY "Students can insert their own in-progress attempts" ON public.test_attempts
  FOR INSERT TO authenticated WITH CHECK (status = 'in_progress' AND public.current_user_owns_student(student_id));
CREATE POLICY "Students can update their own in-progress attempts" ON public.test_attempts
  FOR UPDATE TO authenticated
  USING (status = 'in_progress' AND public.current_user_owns_student(student_id))
  WITH CHECK (status IN ('in_progress', 'completed') AND public.current_user_owns_student(student_id));

-- Continue in the order used by dashboard queries: test -> chapter -> course -> class.
CREATE INDEX IF NOT EXISTS tests_chapter_created_idx ON public.tests (chapter_id, created_at DESC);
DROP POLICY IF EXISTS "Teachers can manage tests in their chapters" ON public.tests;
CREATE POLICY "Teachers can manage tests in their chapters" ON public.tests FOR ALL TO authenticated
  USING (public.teacher_owns_chapter(chapter_id)) WITH CHECK (public.teacher_owns_chapter(chapter_id));
DROP POLICY IF EXISTS "Students can view tests in their chapters" ON public.tests;
CREATE POLICY "Students can view tests in their chapters" ON public.tests FOR SELECT TO authenticated
  USING (public.student_can_view_test(id));

CREATE INDEX IF NOT EXISTS chapters_course_id_idx ON public.chapters (course_id);
DROP POLICY IF EXISTS "Teachers can manage chapters in their courses" ON public.chapters;
CREATE POLICY "Teachers can manage chapters in their courses" ON public.chapters FOR ALL TO authenticated
  USING (public.teacher_owns_course(course_id)) WITH CHECK (public.teacher_owns_course(course_id));
DROP POLICY IF EXISTS "Students can view chapters in their courses" ON public.chapters;
CREATE POLICY "Students can view chapters in their courses" ON public.chapters FOR SELECT TO authenticated
  USING (public.student_can_view_chapter(id));

CREATE INDEX IF NOT EXISTS courses_class_id_idx ON public.courses (class_id);
DROP POLICY IF EXISTS "Teachers can manage courses in their classes" ON public.courses;
CREATE POLICY "Teachers can manage courses in their classes" ON public.courses FOR ALL TO authenticated
  USING (public.teacher_owns_class(class_id)) WITH CHECK (public.teacher_owns_class(class_id));
DROP POLICY IF EXISTS "Students can view courses in their class" ON public.courses;
CREATE POLICY "Students can view courses in their class" ON public.courses FOR SELECT TO authenticated
  USING (public.student_can_view_course(id));

DROP POLICY IF EXISTS "Students can view classes they belong to" ON public.classes;
DROP POLICY IF EXISTS "Students can view their enrolled classes" ON public.classes;
CREATE POLICY "Students can view their enrolled classes" ON public.classes FOR SELECT TO authenticated
  USING (public.student_can_view_class(id));

NOTIFY pgrst, 'reload schema';
COMMIT;
