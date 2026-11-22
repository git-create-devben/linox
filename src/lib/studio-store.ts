import crypto from 'node:crypto';

/**
 * Studio persistence entry point. Catalog, jobs and the look cache live in
 * Firestore; image/GLB assets live in Firebase Storage.
 */
export * from './studio-catalog-store';
export * from './studio-jobs-store';
export * from './look-cache-store';
export {
  buildCacheAssetUrl,
  readCacheAssetFromUrl,
  writeCacheAssetBuffer,
} from './studio-asset-storage';

export function computeLookAssetHash(
  gender: string,
  influencerId: string,
  look: { t: string; k: string; s: string; g: string }
): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ gender, influencerId, ...look }))
    .digest('hex')
    .slice(0, 24);
}
