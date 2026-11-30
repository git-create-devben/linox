import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
import { DEFAULT_HOME_ANNOUNCEMENT } from '@/types/homepage';

beforeEach(() => db.docs.clear());
afterEach(() => vi.unstubAllEnvs());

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

  it('round-trips untagged campaign portraits without inventing a product pin', async () => {
    const config = await getHomePageConfig();
    const look = {
      ...config.looks[0],
      imageWidth: 1024,
      imageHeight: 1536,
      framing: 'portrait' as const,
      outfitPieces: [{ name: 'Matching tee', image: '/assets/campaign/pieces/black-graphic-tee.webp' }],
      pins: [],
    };
    await saveHomePageConfig({ ...config, looks: [look] });
    const loaded = (await getHomePageConfig()).looks[0];
    expect(loaded.pins).toEqual([]);
    expect(loaded.framing).toBe('portrait');
    expect(loaded.outfitPieces).toEqual(look.outfitPieces);
    expect([loaded.imageWidth, loaded.imageHeight]).toEqual([1024, 1536]);
  });

  it('previews campaign photos locally without writing pending image URLs into Firestore', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('LINOX_CAMPAIGN_PREVIEW', '1');
    const original = { looks: [{ key: 'existing', name: 'Existing', pins: [] }] };
    db.docs.set(HOMEPAGE_DOC_PATH, original);
    const preview = await getHomePageConfig();
    expect(preview.looks.slice(0, 3).map((look) => look.key)).toEqual([
      'campaign-street-uniform', 'campaign-graphic-rib', 'campaign-embellished-denim',
    ]);
    expect(preview.looks).toHaveLength(6);
    expect(preview.looks.some((look) => look.key === 'existing')).toBe(false);
    expect(db.docs.get(HOMEPAGE_DOC_PATH)).toEqual(original);

    vi.stubEnv('NODE_ENV', 'production');
    expect((await getHomePageConfig()).looks.map((look) => look.key)).toEqual(['existing']);
  });

  it('keeps the sold-out flag on runway, rail and shelf items and drops non-boolean values', async () => {
    db.docs.set(HOMEPAGE_DOC_PATH, {
      runwayProducts: {
        tee: { id: 'tee', name: 'Tee', price: 1000, soldOut: true },
        cap: { id: 'cap', name: 'Cap', price: 1000, soldOut: 'yes' },
      },
      railCategories: { shirts: { items: [{ name: 'A', price: '₦1', spriteIndex: 0, soldOut: true }] } },
      shelfProducts: { caps: [{ id: 'c1', name: 'C', price: 1000, soldOut: true }] },
    });
    const loaded = await getHomePageConfig();
    expect(loaded.runwayProducts.tee.soldOut).toBe(true);
    expect(loaded.runwayProducts.cap.soldOut).toBeUndefined();
    expect(loaded.railCategories.shirts.items[0].soldOut).toBe(true);
    expect(loaded.shelfProducts.caps[0].soldOut).toBe(true);
  });

  it('shows the welcome banner by default, including for saved pages that predate it', async () => {
    const fresh = (await getHomePageConfig()).announcement;
    expect(fresh.enabled).toBe(true);
    expect(fresh.message).toBe(DEFAULT_HOME_ANNOUNCEMENT.message);

    db.docs.set(HOMEPAGE_DOC_PATH, { hero: { title: 'Old save' } });
    expect((await getHomePageConfig()).announcement).toEqual(DEFAULT_HOME_ANNOUNCEMENT);
  });

  it('respects an admin who switched the banner off', async () => {
    db.docs.set(HOMEPAGE_DOC_PATH, {
      announcement: { ...DEFAULT_HOME_ANNOUNCEMENT, enabled: false },
    });
    expect((await getHomePageConfig()).announcement.enabled).toBe(false);
  });

  it('cleans what admins save', async () => {

    db.docs.set(HOMEPAGE_DOC_PATH, {
      announcement: {
        enabled: true,
        eyebrow: '  Drop 02  ',
        message: 'x'.repeat(500),
        linkLabel: 'Shop now',
        linkUrl: 'javascript:alert(1)',
      },
    });
    const loaded = (await getHomePageConfig()).announcement;
    expect(loaded.enabled).toBe(true);
    expect(loaded.eyebrow).toBe('Drop 02');
    expect(loaded.message.length).toBe(160);
    expect(loaded.linkUrl).toBe('');
  });

  it('turns the announcement off when it has no message', async () => {
    db.docs.set(HOMEPAGE_DOC_PATH, { announcement: { enabled: true, message: '   ' } });
    expect((await getHomePageConfig()).announcement.enabled).toBe(false);
  });

  it('reset writes defaults with the editor recorded', async () => {
    const reset = await resetHomePageConfig('admin@linox.test');
    expect(reset.updatedBy).toBe('admin@linox.test');
    expect(db.docs.has(HOMEPAGE_DOC_PATH)).toBe(true);
  });
});
