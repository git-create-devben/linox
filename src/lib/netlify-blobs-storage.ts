import { getStore, type Store } from '@netlify/blobs';

/** Single private Blobs store holding every uploaded or generated file. */
export const BLOB_STORE_NAME = 'linox-files';

const STORAGE_NOT_CONNECTED_MESSAGE =
  'Photo storage is not connected on this computer. Add NETLIFY_SITE_ID and NETLIFY_BLOBS_TOKEN to .env.local, then restart the dev server.';

const globalBlobs = globalThis as typeof globalThis & { __linoxBlobStore?: Store };

/**
 * Build the store handle. On Netlify the runtime supplies credentials and we ask for
 * strong consistency so an upload can be read back at once. Off Netlify (local scripts,
 * `next dev`), set NETLIFY_SITE_ID + NETLIFY_BLOBS_TOKEN to reach the same store via the API.
 */
export function createBlobStore(env: NodeJS.ProcessEnv = process.env): Store {
  const siteID = env.NETLIFY_SITE_ID?.trim();
  const token = env.NETLIFY_BLOBS_TOKEN?.trim();
  if (siteID && token) {
    return getStore({ name: BLOB_STORE_NAME, siteID, token });
  }
  try {
    return getStore({ name: BLOB_STORE_NAME, consistency: 'strong' });
  } catch (err) {
    if (err instanceof Error && err.name === 'MissingBlobsEnvironmentError') {
      throw new Error(STORAGE_NOT_CONNECTED_MESSAGE, { cause: err });
    }
    throw err;
  }
}

function blobStore(): Store {
  globalBlobs.__linoxBlobStore ??= createBlobStore();
  return globalBlobs.__linoxBlobStore;
}

/** Download an object, or `null` when it does not exist. */
export async function readStorageObject(objectPath: string): Promise<Buffer | null> {
  const data = await blobStore().get(objectPath, { type: 'arrayBuffer' });
  return data ? Buffer.from(data) : null;
}

/** Upload (overwrite) an object. The content type is kept as metadata. */
export async function writeStorageObject(
  objectPath: string,
  data: Buffer,
  contentType: string
): Promise<void> {
  const body = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  await blobStore().set(objectPath, body, { metadata: { contentType } });
}

/** List object paths under a prefix, sorted by name. */
export async function listStorageObjects(prefix: string): Promise<string[]> {
  const { blobs } = await blobStore().list({ prefix });
  return blobs.map((b) => b.key).sort();
}

/** Delete every object under a prefix (no-op when none exist). */
export async function deleteStoragePrefix(prefix: string): Promise<void> {
  const keys = await listStorageObjects(prefix);
  const store = blobStore();
  await Promise.all(keys.map((key) => store.delete(key)));
}
