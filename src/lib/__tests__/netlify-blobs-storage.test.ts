import { beforeEach, describe, expect, it, vi } from 'vitest';

const blobs = vi.hoisted(() => ({
  objects: new Map<string, { data: ArrayBuffer; metadata?: Record<string, unknown> }>(),
  storeOptions: [] as unknown[],
  openError: null as Error | null,
}));

vi.mock('@netlify/blobs', () => ({
  getStore: (options: unknown) => {
    if (blobs.openError) throw blobs.openError;
    blobs.storeOptions.push(options);
    return {
      get: async (key: string) => blobs.objects.get(key)?.data ?? null,
      set: async (key: string, data: ArrayBuffer, opts?: { metadata?: Record<string, unknown> }) => {
        blobs.objects.set(key, { data, metadata: opts?.metadata });
      },
      list: async ({ prefix }: { prefix: string }) => ({
        blobs: [...blobs.objects.keys()]
          .filter((k) => k.startsWith(prefix))
          .map((key) => ({ key, etag: 'e' })),
        directories: [],
      }),
      delete: async (key: string) => {
        blobs.objects.delete(key);
      },
    };
  },
}));

import {
  BLOB_STORE_NAME,
  createBlobStore,
  deleteStoragePrefix,
  listStorageObjects,
  readStorageObject,
  writeStorageObject,
} from '@/lib/netlify-blobs-storage';

beforeEach(() => {
  blobs.objects.clear();
  blobs.storeOptions.length = 0;
  blobs.openError = null;
});

describe('createBlobStore', () => {
  it('uses the Netlify runtime with strong consistency by default', () => {
    createBlobStore({} as unknown as NodeJS.ProcessEnv);
    expect(blobs.storeOptions[0]).toEqual({ name: BLOB_STORE_NAME, consistency: 'strong' });
  });

  it('uses explicit API credentials when both are set', () => {
    createBlobStore({ NETLIFY_SITE_ID: ' site ', NETLIFY_BLOBS_TOKEN: 'tok' } as unknown as NodeJS.ProcessEnv);
    expect(blobs.storeOptions[0]).toEqual({ name: BLOB_STORE_NAME, siteID: 'site', token: 'tok' });
  });
});

describe('createBlobStore without Netlify access', () => {
  it('names the settings to add instead of the raw library error', () => {
    const raw = new Error('The environment has not been configured to use Netlify Blobs.');
    raw.name = 'MissingBlobsEnvironmentError';
    blobs.openError = raw;
    expect(() => createBlobStore({} as unknown as NodeJS.ProcessEnv)).toThrow(
      /NETLIFY_SITE_ID and NETLIFY_BLOBS_TOKEN/
    );
  });

  it('passes other errors through unchanged', () => {
    blobs.openError = new Error('boom');
    expect(() => createBlobStore({} as unknown as NodeJS.ProcessEnv)).toThrow('boom');
  });
});

describe('Blobs-backed file storage', () => {
  it('round-trips bytes and keeps the content type as metadata', async () => {
    // Slice of a larger pooled buffer: only the view's bytes must be stored.
    const pooled = Buffer.from('xxhelloxx').subarray(2, 7);
    await writeStorageObject('studio-assets/home/a.webp', pooled, 'image/webp');
    expect(blobs.objects.get('studio-assets/home/a.webp')?.metadata).toEqual({
      contentType: 'image/webp',
    });
    expect((await readStorageObject('studio-assets/home/a.webp'))?.toString()).toBe('hello');
  });

  it('returns null for a missing object', async () => {
    expect(await readStorageObject('nope')).toBeNull();
  });

  it('lists sorted keys under a prefix and deletes only that prefix', async () => {
    await writeStorageObject('p/k1/b.png', Buffer.from('b'), 'image/png');
    await writeStorageObject('p/k1/a.png', Buffer.from('a'), 'image/png');
    await writeStorageObject('p/k2/a.png', Buffer.from('z'), 'image/png');
    expect(await listStorageObjects('p/k1/')).toEqual(['p/k1/a.png', 'p/k1/b.png']);

    await deleteStoragePrefix('p/k1/');
    expect([...blobs.objects.keys()]).toEqual(['p/k2/a.png']);
  });
});
