import { getSupabase } from '@/lib/supabase';
import { compressChecklistPhoto } from '@/lib/checklist-photo';

/**
 * Upload a manager-authored reference photo for a checklist task.
 *
 * The reference photo answers a different question from the employee's
 * completion proof: it shows the manager what "done" looks like, so the
 * employee can hit the standard. It is therefore stored under its own
 * `standards/` prefix with its own upload ticket, and kept out of the
 * `checklist_photo_uploads` bookkeeping that tracks employee evidence.
 */
export async function uploadStandardPhoto(itemId: string, file: File): Promise<string> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase is not configured for this deployment.');

  const blob = await compressChecklistPhoto(file);

  const { data, error } = await client.rpc('create_checklist_standard_photo_upload', {
    p_item_id: itemId,
  });
  if (error) throw new Error(error.message);

  const path = String((data as { path?: string } | null)?.path ?? '');
  if (!path) throw new Error('Could not prepare the upload. Try again.');

  const bucket = client.storage.from('checklist-photos');
  const result = await bucket.upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (result.error) throw new Error(result.error.message);

  return bucket.getPublicUrl(path).data.publicUrl;
}
