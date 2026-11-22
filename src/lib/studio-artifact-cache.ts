import { contentTypeForFile } from '@/lib/content-type';
import { readStorageObject, writeStorageObject } from '@/lib/firebase-storage';

/** Storage prefix for content-addressed try-on / 3D artifacts (served by /api/studio/cache). */
export const STUDIO_ARTIFACT_PREFIX = 'studio-cache';
const SAFE_CACHE_FILE_RE = /^(tryon|model3d)-[a-f0-9]{16,64}\.(png|glb)$/;

export function isValidCacheFilename(fileName: string): boolean {
  return SAFE_CACHE_FILE_RE.test(fileName);
}

export async function readCachedArtifact(fileName: string): Promise<Buffer | null> {
  if (!isValidCacheFilename(fileName)) return null;
  return readStorageObject(`${STUDIO_ARTIFACT_PREFIX}/${fileName}`);
}

export async function writeCachedArtifact(fileName: string, data: Buffer): Promise<string> {
  if (!isValidCacheFilename(fileName)) {
    throw new Error(`Invalid cache filename: ${fileName}`);
  }
  await writeStorageObject(
    `${STUDIO_ARTIFACT_PREFIX}/${fileName}`,
    data,
    contentTypeForFile(fileName)
  );
  return `/api/studio/cache/${fileName}`;
}
