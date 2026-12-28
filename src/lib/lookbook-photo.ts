/** Browser-side photo preparation for Lookbook uploads. */

/** Serverless hosts reject request bodies over a few MB, so larger photos are shrunk first. */
const DIRECT_UPLOAD_LIMIT_BYTES = 4 * 1024 * 1024;
const MAX_EDGE_PX = 2400;
const SUPPORTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export const LOOKBOOK_PHOTO_ACCEPT = SUPPORTED_TYPES.join(',');

/** Return the photo ready to upload, or throw a message the admin can act on. */
export async function prepareLookbookPhoto(file: File): Promise<File> {
  if (!SUPPORTED_TYPES.includes(file.type)) {
    throw new Error(`${file.name} can't be used. Export it as JPG, PNG or WebP and try again.`);
  }
  if (file.size <= DIRECT_UPLOAD_LIMIT_BYTES) return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`${file.name} couldn't be opened. Export it again as JPG and retry.`);
  }
  const scale = Math.min(1, MAX_EDGE_PX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  // PNG and WebP may be cutouts, and JPEG would fill their transparency with black.
  const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
  if (!blob || blob.size > DIRECT_UPLOAD_LIMIT_BYTES) {
    throw new Error(`${file.name} is too large. Save a version under 4 MB and try again.`);
  }
  return new File([blob], file.name, { type: blob.type });
}
