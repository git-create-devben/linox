import { getStorage } from 'firebase-admin/storage';
import { getFirebaseAdminApp } from '@/lib/firebase-admin';

type Bucket = ReturnType<ReturnType<typeof getStorage>['bucket']>;

const globalStorage = globalThis as typeof globalThis & {
  __linoxStorageBucket?: Bucket;
};

/**
 * Resolve the Storage bucket name: `FIREBASE_STORAGE_BUCKET`, then the public
 * client config value, then the project's default `<project>.firebasestorage.app`.
 */
export function resolveStorageBucketName(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = (
    env.FIREBASE_STORAGE_BUCKET ||
    env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
    ''
  ).trim();
  if (explicit) return explicit.replace(/^gs:\/\//, '');
  const projectId = (env.FIREBASE_PROJECT_ID || env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '').trim();
  if (!projectId) {
    throw new Error('Cannot resolve Firebase Storage bucket: set FIREBASE_STORAGE_BUCKET.');
  }
  return `${projectId}.firebasestorage.app`;
}

/** Lazily return the singleton Admin SDK bucket handle. */
export function getStorageBucket(): Bucket {
  if (!globalStorage.__linoxStorageBucket) {
    globalStorage.__linoxStorageBucket = getStorage(getFirebaseAdminApp()).bucket(
      resolveStorageBucketName()
    );
  }
  return globalStorage.__linoxStorageBucket;
}

function isNotFound(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { code?: unknown }).code === 404);
}

/** Download an object, or `null` when it does not exist. */
export async function readStorageObject(objectPath: string): Promise<Buffer | null> {
  try {
    const [data] = await getStorageBucket().file(objectPath).download();
    return data;
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/** Upload (overwrite) an object in a single request. */
export async function writeStorageObject(
  objectPath: string,
  data: Buffer,
  contentType: string
): Promise<void> {
  await getStorageBucket().file(objectPath).save(data, {
    contentType,
    resumable: false,
  });
}

/** List object paths under a prefix, sorted by name. */
export async function listStorageObjects(prefix: string): Promise<string[]> {
  const [files] = await getStorageBucket().getFiles({ prefix });
  return files.map((f) => f.name).sort();
}

/** Delete every object under a prefix (no-op when none exist). */
export async function deleteStoragePrefix(prefix: string): Promise<void> {
  await getStorageBucket().deleteFiles({ prefix, force: true });
}
