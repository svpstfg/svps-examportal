-- Run once in Supabase SQL Editor if the teacher portal says
-- "Failed to update test visibility".
-- Safe to run more than once.

ALTER TABLE public.tests
  ADD COLUMN IF NOT EXISTS is_visible boolean NOT NULL DEFAULT true;

-- Existing tests should remain visible unless a teacher explicitly hides them.
UPDATE public.tests
SET is_visible = true
WHERE is_visible IS NULL;

-- Refresh PostgREST's schema cache so the REST API immediately accepts is_visible.
NOTIFY pgrst, 'reload schema';
