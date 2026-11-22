import { beforeEach, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({
  objects: new Map<string, { data: Buffer; contentType: string }>(),
  deletedPrefixes: [] as string[],
}));

vi.mock('@/lib/firebase-storage', () => ({
  readStorageObject: async (p: string) => storage.objects.get(p)?.data ?? null,
  writeStorageObject: async (p: string, data: Buffer, contentType: string) => {
    storage.objects.set(p, { data, contentType });
  },
  listStorageObjects: async (prefix: string) =>
    [...storage.objects.keys()].filter((k) => k.startsWith(prefix)).sort(),
  deleteStoragePrefix: async (prefix: string) => {
    storage.deletedPrefixes.push(prefix);
  },
}));

import {
  buildCacheAssetUrl,
  deleteProductAssets,
  parseCacheAssetUrl,
  readCacheAssetFromUrl,
  readProductRawAngles,
  resolveCacheAssetObjectPath,
  writeCacheAssetBuffer,
} from '@/lib/studio-asset-storage';

beforeEach(() => {
  storage.objects.clear();
  storage.deletedPrefixes.length = 0;
});

describe('resolveCacheAssetObjectPath', () => {
  it('maps allowed roots to the studio-assets prefix', () => {
    expect(resolveCacheAssetObjectPath(['products', 'k1', 'thumb.webp'])).toBe(
      'studio-assets/products/k1/thumb.webp'
    );
    expect(resolveCacheAssetObjectPath(['home', 'looks', 'a.webp'])).toBe(
      'studio-assets/home/looks/a.webp'
    );
  });

  it('rejects unknown roots, traversal and unsafe segments', () => {
    expect(resolveCacheAssetObjectPath(['secrets', 'x.png'])).toBeNull();
    expect(resolveCacheAssetObjectPath(['products', '..', 'x.png'])).toBeNull();
    expect(resolveCacheAssetObjectPath(['products', 'a/b'])).toBeNull();
    expect(resolveCacheAssetObjectPath(['products'])).toBeNull();
  });
});

describe('asset URLs', () => {
  it('round-trips segments through the public URL', () => {
    const url = buildCacheAssetUrl(['looks', 'h1', 'front.png'], 7);
    expect(url).toBe('/api/studio/assets/looks/h1/front.png?v=7');
    expect(parseCacheAssetUrl(url)).toEqual(['looks', 'h1', 'front.png']);
    expect(parseCacheAssetUrl('/assets/x.png')).toBeNull();
  });
});

describe('write/read through Storage', () => {
  it('stores with the right content type and reads back by URL', async () => {
    const url = await writeCacheAssetBuffer(['products', 'k1', 'model.glb'], Buffer.from('glb'), 1);
    expect(storage.objects.get('studio-assets/products/k1/model.glb')?.contentType).toBe(
      'model/gltf-binary'
    );
    expect((await readCacheAssetFromUrl(url))?.toString()).toBe('glb');
  });

  it('refuses to write unsafe paths', async () => {
    await expect(writeCacheAssetBuffer(['etc', 'passwd'], Buffer.from('x'))).rejects.toThrow();
  });

  it('reads raw angles in file-name order', async () => {
    await writeCacheAssetBuffer(['products', 'k1', 'raw-angles', 'angle-01.png'], Buffer.from('b'));
    await writeCacheAssetBuffer(['products', 'k1', 'raw-angles', 'angle-00.png'], Buffer.from('a'));
    await writeCacheAssetBuffer(['products', 'k2', 'raw-angles', 'angle-00.png'], Buffer.from('z'));
    const angles = await readProductRawAngles('k1');
    expect(angles.map((b) => b.toString())).toEqual(['a', 'b']);
  });

  it('deletes only the product prefix', async () => {
    await deleteProductAssets('k1');
    expect(storage.deletedPrefixes).toEqual(['studio-assets/products/k1/']);
    await deleteProductAssets('../x');
    expect(storage.deletedPrefixes).toHaveLength(1);
  });
});
