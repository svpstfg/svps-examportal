import { supabase } from "@/integrations/supabase/client";

export type PrivateStorageBucket = "question-papers" | "doubt-images" | "notice-attachments";

export async function createPrivateStorageSignedUrl(
  bucket: PrivateStorageBucket,
  path: string,
  expiresIn = 60 * 60,
): Promise<string> {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresIn);
  if (error || !data?.signedUrl) {
    throw error ?? new Error("Could not create a secure file link.");
  }
  return data.signedUrl;
}

export async function openPrivateStorageFile(
  bucket: PrivateStorageBucket,
  path: string,
): Promise<void> {
  const popup = window.open("about:blank", "_blank");
  if (popup) popup.opener = null;

  try {
    const signedUrl = await createPrivateStorageSignedUrl(bucket, path);
    if (popup) popup.location.href = signedUrl;
    else window.location.assign(signedUrl);
  } catch (error) {
    popup?.close();
    throw error;
  }
}