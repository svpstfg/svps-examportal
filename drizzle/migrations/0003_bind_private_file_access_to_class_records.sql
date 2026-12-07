DROP POLICY IF EXISTS "Anyone can view notice attachments" ON storage.objects;
CREATE POLICY "Anyone can view notice attachments"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'notice-attachments'
  AND EXISTS (
    SELECT 1
    FROM public.notices n
    WHERE n.attachment_path = storage.objects.name
      AND (
        public.teacher_owns_class(n.class_id)
        OR public.is_student_in_class(n.class_id, auth.email())
      )
  )
);

DROP POLICY IF EXISTS "Teachers can delete notice attachments" ON storage.objects;
CREATE POLICY "Teachers can delete notice attachments"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'notice-attachments'
  AND EXISTS (
    SELECT 1
    FROM public.notices n
    WHERE n.attachment_path = storage.objects.name
      AND public.teacher_owns_class(n.class_id)
  )
);

DROP POLICY IF EXISTS "Anyone can view doubt images" ON storage.objects;
CREATE POLICY "Anyone can view doubt images"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'doubt-images'
  AND EXISTS (
    SELECT 1
    FROM public.doubts d
    WHERE d.id::text = (storage.foldername(storage.objects.name))[1]
      AND (
        public.current_user_owns_student(d.student_id)
        OR public.teacher_owns_class(d.class_id)
      )
  )
);

DROP POLICY IF EXISTS "Authenticated users can read question papers" ON storage.objects;
CREATE POLICY "Authenticated users can read question papers"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'question-papers'
  AND EXISTS (
    SELECT 1
    FROM public.question_papers qp
    WHERE qp.file_path = storage.objects.name
      AND (
        public.teacher_owns_class(qp.class_id)
        OR public.is_student_in_class(qp.class_id, auth.email())
      )
  )
);