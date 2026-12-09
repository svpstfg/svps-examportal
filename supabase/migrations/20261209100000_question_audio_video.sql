-- Question media is stored inside the existing questions JSONB. Audio objects
-- use a dedicated public bucket so students can stream directly.
ALTER TABLE public.test_attempts
  ADD COLUMN IF NOT EXISTS question_media_plays jsonb NOT NULL DEFAULT '{}'::jsonb;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('question-audio', 'question-audio', true, 52428800, ARRAY['audio/mpeg','audio/mp4','audio/aac','audio/ogg','audio/wav','audio/webm','audio/x-m4a'])
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Teachers upload question audio" ON storage.objects;
CREATE POLICY "Teachers upload question audio" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id = 'question-audio'
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'teacher')
  );

DROP POLICY IF EXISTS "Anyone can read question audio" ON storage.objects;
CREATE POLICY "Anyone can read question audio" ON storage.objects
  FOR SELECT TO public USING (bucket_id = 'question-audio');

DROP POLICY IF EXISTS "Teachers delete question audio" ON storage.objects;
CREATE POLICY "Teachers delete question audio" ON storage.objects
  FOR DELETE TO authenticated USING (
    bucket_id = 'question-audio'
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'teacher')
  );
