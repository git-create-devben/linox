import { describe, expect, it, vi } from 'vitest';

const writes = vi.hoisted(() => [] as { path: string; contentType: string }[]);

vi.mock('@/lib/firebase-storage', () => ({
  readStorageObject: async () => null,
  writeStorageObject: async (path: string, _data: Buffer, contentType: string) => {
    writes.push({ path, contentType });
  },
}));

import {
  isValidCacheFilename,
  readCachedArtifact,
  writeCachedArtifact,
} from '@/lib/studio-artifact-cache';

const HASH = 'a'.repeat(32);

describe('studio artifact cache', () => {
  it('only accepts content-addressed try-on / 3D file names', () => {
    expect(isValidCacheFilename(`tryon-${HASH}.png`)).toBe(true);
    expect(isValidCacheFilename(`model3d-${HASH}.glb`)).toBe(true);
    expect(isValidCacheFilename('../tryon-abc.png')).toBe(false);
    expect(isValidCacheFilename(`other-${HASH}.png`)).toBe(false);
  });

  it('writes under studio-cache/ and returns the serving URL', async () => {
    const url = await writeCachedArtifact(`model3d-${HASH}.glb`, Buffer.from('x'));
    expect(url).toBe(`/api/studio/cache/model3d-${HASH}.glb`);
    expect(writes).toEqual([
      { path: `studio-cache/model3d-${HASH}.glb`, contentType: 'model/gltf-binary' },
    ]);
  });

  it('rejects invalid names without touching Storage', async () => {
    await expect(writeCachedArtifact('evil.png', Buffer.from('x'))).rejects.toThrow();
    expect(await readCachedArtifact('evil.png')).toBeNull();
  });
});
