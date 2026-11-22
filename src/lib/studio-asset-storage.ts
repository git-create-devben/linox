import { contentTypeForFile } from '@/lib/content-type';
import {
  deleteStoragePrefix,
  listStorageObjects,
  readStorageObject,
  writeStorageObject,
} from '@/lib/firebase-storage';

/** Storage prefix for admin/worker-generated studio assets (served by /api/studio/assets). */
export const STUDIO_ASSET_PREFIX = 'studio-assets';
const ASSET_URL_PREFIX = '/api/studio/assets/';
const ALLOWED_ROOTS = new Set(['products', 'looks', 'home']);
const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/;

/**
 * Validate asset path segments and return the Storage object path, or `null`
 * for anything outside the allowed roots or containing unsafe segments.
 */
export function resolveCacheAssetObjectPath(segments: string[]): string | null {
  if (!Array.isArray(segments) || segments.length < 2) return null;
  if (!ALLOWED_ROOTS.has(segments[0])) return null;
  for (const seg of segments) {
    if (!SAFE_SEGMENT_RE.test(seg) || seg === '.' || seg === '..') return null;
  }
  return `${STUDIO_ASSET_PREFIX}/${segments.join('/')}`;
}

export function buildCacheAssetUrl(segments: string[], version?: number | string): string {
  const clean = segments.join('/');
  return version !== undefined ? `${ASSET_URL_PREFIX}${clean}?v=${version}` : `${ASSET_URL_PREFIX}${clean}`;
}

/** Parse an `/api/studio/assets/...` URL back into its path segments. */
export function parseCacheAssetUrl(url: string): string[] | null {
  const clean = url.split('?')[0];
  if (!clean.startsWith(ASSET_URL_PREFIX)) return null;
  return clean.slice(ASSET_URL_PREFIX.length).split('/').filter(Boolean);
}

export async function writeCacheAssetBuffer(
  segments: string[],
  data: Buffer,
  version?: number | string
): Promise<string> {
  const objectPath = resolveCacheAssetObjectPath(segments);
  if (!objectPath) {
    throw new Error(`Invalid cache asset path: ${segments.join('/')}`);
  }
  await writeStorageObject(objectPath, data, contentTypeForFile(objectPath));
  return buildCacheAssetUrl(segments, version);
}

export async function readCacheAsset(segments: string[]): Promise<Buffer | null> {
  const objectPath = resolveCacheAssetObjectPath(segments);
  return objectPath ? readStorageObject(objectPath) : null;
}

export async function readCacheAssetFromUrl(url: string): Promise<Buffer | null> {
  const segments = parseCacheAssetUrl(url);
  return segments ? readCacheAsset(segments) : null;
}

/** Read every stored raw angle upload for a product, in file-name order. */
export async function readProductRawAngles(productKey: string): Promise<Buffer[]> {
  const prefix = resolveCacheAssetObjectPath(['products', productKey, 'raw-angles']);
  if (!prefix) return [];
  const names = await listStorageObjects(`${prefix}/`);
  const out: Buffer[] = [];
  for (const name of names) {
    const data = await readStorageObject(name);
    if (data) out.push(data);
  }
  return out;
}

/** Remove all stored assets for a product. */
export async function deleteProductAssets(productKey: string): Promise<void> {
  const prefix = resolveCacheAssetObjectPath(['products', productKey]);
  if (prefix) await deleteStoragePrefix(`${prefix}/`);
}
