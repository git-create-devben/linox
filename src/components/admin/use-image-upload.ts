import { useCallback, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { adminFetch } from '@/lib/admin-client';

export type Notify = (msg: string, tone?: 'success' | 'error') => void;
export type UploadBucket = 'looks' | 'products' | 'shelf';

/** Uploads one photo to the store. Resolves to its URL, or null after telling the admin why. */
export function useImageUpload(onNotify: Notify) {
  const { getIdToken } = useAuth();
  const [uploading, setUploading] = useState(false);

  const uploadImage = useCallback(
    async (file: File, bucket: UploadBucket): Promise<string | null> => {
      setUploading(true);
      try {
        const form = new FormData();
        form.append('file', file);
        form.append('bucket', bucket);
        const res = await adminFetch(getIdToken, '/api/admin/homepage/upload', {
          method: 'POST',
          body: form,
        });
        const data = (await res.json()) as { url?: string; message?: string };
        if (!res.ok || !data.url) throw new Error(data.message ?? 'The photo did not upload.');
        return data.url;
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'The photo did not upload.', 'error');
        return null;
      } finally {
        setUploading(false);
      }
    },
    [getIdToken, onNotify]
  );

  return { uploadImage, uploading };
}
