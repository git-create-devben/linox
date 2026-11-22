import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ docs: new Map<string, unknown>() }));

vi.mock('@/lib/firebase-admin', () => ({
  getFirebaseAdminDb: () => ({
    doc: (path: string) => ({
      get: async () => ({ exists: db.docs.has(path), data: () => db.docs.get(path) }),
      set: async (value: unknown) => {
        db.docs.set(path, JSON.parse(JSON.stringify(value)));
      },
    }),
  }),
}));

import {
  getHomePageConfig,
  HOMEPAGE_DOC_PATH,
  resetHomePageConfig,
  saveHomePageConfig,
} from '@/lib/homepage-store';

beforeEach(() => db.docs.clear());

describe('homepage store (Firestore)', () => {
  it('returns seeded defaults when no document exists', async () => {
    const config = await getHomePageConfig();
    expect(config.updatedAt).toBe(new Date(0).toISOString());
    expect(Object.keys(config.runwayProducts).length).toBeGreaterThan(0);
  });

  it('persists a normalized config and reads it back', async () => {
    const saved = await saveHomePageConfig(
      { hero: { title: '  New drop  ' } as never, storefront: undefined },
      'admin@linox.test'
    );
    expect(saved.hero.title).toBe('New drop');
    expect(saved.updatedBy).toBe('admin@linox.test');
    expect(db.docs.has(HOMEPAGE_DOC_PATH)).toBe(true);
    const loaded = await getHomePageConfig();
    expect(loaded.hero.title).toBe('New drop');
    expect(loaded.updatedAt).toBe(saved.updatedAt);
  });

  it('clamps prices from stored data so checkout never trusts raw values', async () => {
    db.docs.set(HOMEPAGE_DOC_PATH, {
      runwayProducts: { tee: { id: 'tee', name: 'Tee', price: -50 } },
    });
    const loaded = await getHomePageConfig();
    expect(loaded.runwayProducts.tee.price).toBe(0);
  });

  it('reset writes defaults with the editor recorded', async () => {
    const reset = await resetHomePageConfig('admin@linox.test');
    expect(reset.updatedBy).toBe('admin@linox.test');
    expect(db.docs.has(HOMEPAGE_DOC_PATH)).toBe(true);
  });
});
