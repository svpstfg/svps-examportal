-- The original teacher policy joins several RLS-protected tables for every
-- tests update. On projects with historic policies this can exceed PostgREST's
-- statement timeout. Use one security-definer ownership check instead.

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

GRANT EXECUTE ON FUNCTION public.teacher_owns_chapter(uuid) TO authenticated;

DROP POLICY IF EXISTS "Teachers can manage tests in their chapters" ON public.tests;

CREATE POLICY "Teachers can manage tests in their chapters"
ON public.tests
FOR ALL TO authenticated
USING (public.teacher_owns_chapter(chapter_id))
WITH CHECK (public.teacher_owns_chapter(chapter_id));

NOTIFY pgrst, 'reload schema';
