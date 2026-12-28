import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ docs: new Map<string, unknown>() }));

vi.mock('@/lib/firebase-admin', () => ({
  getFirebaseAdminDb: () => {
    const makeRef = (path: string) => ({
      get: async () => ({ exists: db.docs.has(path), data: () => db.docs.get(path) }),
      set: async (value: unknown) => {
        db.docs.set(path, JSON.parse(JSON.stringify(value)));
      },
    });
    return {
      doc: makeRef,
      runTransaction: async <T,>(
        fn: (tx: {
          get: (ref: ReturnType<typeof makeRef>) => Promise<{ exists: boolean; data: () => unknown }>;
          set: (ref: ReturnType<typeof makeRef>, val: unknown) => Promise<void>;
        }) => Promise<T>
      ) =>
        fn({
          get: (ref) => ref.get(),
          set: (ref, val) => ref.set(val),
        }),
    };
  },
}));

import {
  getHomePageConfig,
  HOMEPAGE_DOC_PATH,
  resetHomePageConfig,
  saveHomePageConfig,
} from '@/lib/homepage-store';
import { settlePaidOrderStock } from '@/lib/stock';
import type { LinoxOrder } from '@/types/orders';
import { DEFAULT_HOME_ANNOUNCEMENT, DEFAULT_HOME_POLICIES } from '@/types/homepage';
import { formatDeliveryWindowText } from '@/lib/store-policies';

beforeEach(() => db.docs.clear());
afterEach(() => vi.unstubAllEnvs());

describe('homepage store (Firestore)', () => {
  it('returns seeded defaults when no document exists', async () => {
    const config = await getHomePageConfig();
    expect(config.updatedAt).toBe(new Date(0).toISOString());
    expect(Object.keys(config.runwayProducts).length).toBeGreaterThan(0);
  });

  it('persists a normalized config and reads it back', async () => {
    const { config: saved } = await saveHomePageConfig(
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

  it('preserves long colorway keys without 32-char collisions and disambiguates exact duplicates', async () => {
    db.docs.set(HOMEPAGE_DOC_PATH, {
      railCategories: {
        shirts: {
          key: 'shirts',
          label: 'Shirts',
          title: 'Shirts.',
          items: [
            {
              name: 'LINØX Lightning Globe Ringer Tank Top',
              price: '₦0',
              spriteIndex: 0,
              colorways: [
                {
                  key: 'linox-col-lightning-globe-ringer-tank-black-white',
                  label: 'Black / White',
                  swatch: '#161618',
                  imageUrl: '/assets/drop/collection/lightning-globe-ringer-tank-black-white-front.webp',
                },
                {
                  key: 'linox-col-lightning-globe-ringer-tank-white-black',
                  label: 'White / Black',
                  swatch: '#f2f2ef',
                  imageUrl: '/assets/drop/collection/lightning-globe-ringer-tank-white-black-front.webp',
                },
                {
                  key: 'linox-col-lightning-globe-ringer-tank-red-white',
                  label: 'Red / White',
                  swatch: '#7d1b20',
                  imageUrl: '/assets/drop/collection/lightning-globe-ringer-tank-red-white-front.webp',
                },
              ],
            },
          ],
        },
        hoodies: {
          key: 'hoodies',
          label: 'Hoodies',
          title: 'Hoodies.',
          items: [
            {
              name: 'LINØX Heavyweight Zip-Up Hoodie',
              price: '₦0',
              spriteIndex: 0,
              colorways: [
                {
                  key: 'linox-col-heavyweight-zip-hoodie-charcoal-heather',
                  label: 'Charcoal Heather',
                  swatch: '#52565a',
                  imageUrl: '/assets/drop/collection/heavyweight-zip-hoodie-charcoal-heather-front.webp',
                },
                {
                  key: 'linox-col-heavyweight-zip-hoodie-jet-black',
                  label: 'Jet Black',
                  swatch: '#171717',
                  imageUrl: '/assets/drop/collection/heavyweight-zip-hoodie-jet-black-front.webp',
                },
                {
                  key: 'linox-col-heavyweight-zip-hoodie-jet-black',
                  label: 'Jet Black Alt',
                  swatch: '#111111',
                  imageUrl: '/assets/drop/collection/heavyweight-zip-hoodie-jet-black-back.webp',
                },
              ],
            },
          ],
        },
      },
    });

    const loaded = await getHomePageConfig();
    expect(loaded.railCategories.shirts.items[0].colorways?.map((cw) => cw.key)).toEqual([
      'linox-col-lightning-globe-ringer-tank-black-white',
      'linox-col-lightning-globe-ringer-tank-white-black',
      'linox-col-lightning-globe-ringer-tank-red-white',
    ]);
    expect(loaded.railCategories.hoodies.items[0].colorways?.map((cw) => cw.key)).toEqual([
      'linox-col-heavyweight-zip-hoodie-charcoal-heather',
      'linox-col-heavyweight-zip-hoodie-jet-black',
      'linox-col-heavyweight-zip-hoodie-jet-black-2',
    ]);
  });

  it('assigns unique spriteIndex values within each rail category when duplicates are stored', async () => {
    db.docs.set(HOMEPAGE_DOC_PATH, {
      railCategories: {
        shirts: {
          key: 'shirts',
          label: 'Shirts',
          title: 'Shirts.',
          items: [
            { name: 'Tee 1', price: '₦55,000', spriteIndex: 2 },
            { name: 'Tee 2', price: '₦65,000', spriteIndex: 2 },
            { name: 'Tee 3', price: '₦75,000', spriteIndex: 2 },
            { name: 'Tee 4', price: '₦85,000', spriteIndex: 2 },
          ],
        },
      },
    });

    const loaded = await getHomePageConfig();
    const indices = loaded.railCategories.shirts.items.map((it) => it.spriteIndex);
    expect(new Set(indices).size).toBe(4);
    expect(indices).toEqual([2, 12, 22, 0]);
  });

  it('formats raw rail prices and syncs edits across runwayProducts, duplicate rail categories, and tracksuits', async () => {
    db.docs.set(HOMEPAGE_DOC_PATH, {
      runwayProducts: {
        'campaign-white-graphic-tank': {
          id: 'campaign-white-graphic-tank',
          name: 'LINØX Illustrated Rib Tank',
          price: 0,
          priceStr: '₦0',
          image: '/assets/campaign/pieces/white-graphic-tank.webp',
        },
        'campaign-carpenter-jorts-classic-black-neon-front': {
          id: 'campaign-carpenter-jorts-classic-black-neon-front',
          name: 'LINØX Classic Carpenter Jorts — Black & Neon',
          price: 0,
          priceStr: '₦0',
          image: '/assets/drop/lookbook/carpenter-jorts-classic-black-neon-front.webp',
        },
        'linox-tracksuit-black-crimson': {
          id: 'linox-tracksuit-black-crimson',
          name: 'Hooded Short Tracksuit — Jet Black / Crimson Red',
          price: 0,
          priceStr: '₦0',
          image: '/assets/new-arrivals/black-crimson-front.webp',
        },
        'linox-tracksuit-rust-black': {
          id: 'linox-tracksuit-rust-black',
          name: 'Technical Long Tracksuit — Burnt Rust Orange / Black',
          price: 0,
          priceStr: '₦0',
          image: '/assets/new-arrivals/rust-black-front.webp',
        },
      },
      railCategories: {
        shirts: {
          key: 'shirts',
          label: 'Shirts',
          title: 'Shirts.',
          items: [
            {
              name: 'LINØX Illustrated Rib Tank',
              price: '8000',
              spriteIndex: 0,
              imageUrl: '/assets/drop/collection/campaign-illustrated-rib-tank.webp',
            },
          ],
        },
        jorts: {
          key: 'jorts',
          label: 'Jorts',
          title: 'Jorts.',
          items: [
            {
              name: 'LINØX Carpenter Jorts (Classic Edition)',
              price: '₦95000',
              spriteIndex: 0,
              imageUrl: '/assets/drop/lookbook/carpenter-jorts-classic-black-neon-front.webp',
            },
          ],
        },
        trousers: {
          key: 'trousers',
          label: 'Trousers',
          title: 'Trousers.',
          items: [
            {
              name: 'LINØX Carpenter Jorts (Classic Edition)',
              price: '₦0',
              spriteIndex: 0,
              imageUrl: '/assets/drop/lookbook/carpenter-jorts-classic-black-neon-front.webp',
            },
          ],
        },
        tracksuits: {
          key: 'tracksuits',
          label: 'Tracksuits',
          title: 'Tracksuits.',
          items: [
            {
              name: 'LINØX Hooded Short Tracksuit',
              price: '₦145,000',
              spriteIndex: 0,
              imageUrl: '/assets/drop/tracksuits/varsity-short-jet-black-crimson-red-front.webp',
            },
            {
              name: 'LINØX Technical Long Tracksuit',
              price: '₦175,000',
              spriteIndex: 1,
              imageUrl: '/assets/drop/tracksuits/varsity-long-burnt-rust-black-front.webp',
            },
          ],
        },
      },
    });

    // Initial load formats raw strings and fills ₦0 linked entries across Runway, Trousers, and New Arrivals
    const loaded = await getHomePageConfig();
    expect(loaded.railCategories.shirts.items[0].price).toBe('₦8,000');
    expect(loaded.runwayProducts['campaign-white-graphic-tank'].price).toBe(8000);
    expect(loaded.runwayProducts['campaign-white-graphic-tank'].priceStr).toBe('₦8,000');
    expect(loaded.railCategories.jorts.items[0].price).toBe('₦95,000');
    expect(loaded.railCategories.trousers.items[0].price).toBe('₦95,000');
    expect(loaded.runwayProducts['campaign-carpenter-jorts-classic-black-neon-front'].price).toBe(95000);
    expect(loaded.runwayProducts['linox-tracksuit-black-crimson'].price).toBe(145000);
    expect(loaded.runwayProducts['linox-tracksuit-rust-black'].price).toBe(175000);

    // Updating a rail price propagates to Runway
    const { config: afterRailEdit } = await saveHomePageConfig({
      ...loaded,
      railCategories: {
        ...loaded.railCategories,
        shirts: {
          ...loaded.railCategories.shirts,
          items: [{ ...loaded.railCategories.shirts.items[0], price: '65000' }],
        },
      },
    });
    expect(afterRailEdit.railCategories.shirts.items[0].price).toBe('₦65,000');
    expect(afterRailEdit.runwayProducts['campaign-white-graphic-tank'].price).toBe(65000);
    expect(afterRailEdit.runwayProducts['campaign-white-graphic-tank'].priceStr).toBe('₦65,000');

    // Updating a Runway price propagates back to Rail
    const { config: afterRunwayEdit } = await saveHomePageConfig({
      ...afterRailEdit,
      runwayProducts: {
        ...afterRailEdit.runwayProducts,
        'campaign-white-graphic-tank': {
          ...afterRailEdit.runwayProducts['campaign-white-graphic-tank'],
          price: 72000,
          priceStr: '₦72,000',
        },
      },
    });
    expect(afterRunwayEdit.railCategories.shirts.items[0].price).toBe('₦72,000');
    expect(afterRunwayEdit.runwayProducts['campaign-white-graphic-tank'].price).toBe(72000);

    // Updating a Jort price in railCategories.jorts syncs both Trousers and Runway
    const { config: afterJortsEdit } = await saveHomePageConfig({
      ...afterRunwayEdit,
      railCategories: {
        ...afterRunwayEdit.railCategories,
        jorts: {
          ...afterRunwayEdit.railCategories.jorts,
          items: [{ ...afterRunwayEdit.railCategories.jorts.items[0], price: '₦110,000' }],
        },
      },
    });
    expect(afterJortsEdit.railCategories.trousers.items[0].price).toBe('₦110,000');
    expect(afterJortsEdit.runwayProducts['campaign-carpenter-jorts-classic-black-neon-front'].price).toBe(110000);
  });

  it('preserves explicit empty arrays/objects when all items are deleted', async () => {
    db.docs.set(HOMEPAGE_DOC_PATH, {
      runwayProducts: {},
      looks: [
        { key: 'look-1', name: 'Look 1', description: '', image640: '/a.webp', image1080: '/a.webp', pins: [{ productId: 'gone', x: 50, y: 50 }] },
      ],
      railCategories: {
        shirts: { key: 'shirts', label: 'Shirts', title: 'Shirts.', items: [] },
      },
      shelfProducts: {
        caps: [],
        bags: [],
        shoes: [],
      },
      deletedProductIds: ['gone'],
    });
    const loaded = await getHomePageConfig();
    expect(loaded.runwayProducts).toEqual({});
    expect(loaded.looks[0].pins).toEqual([]);
    expect(loaded.railCategories.shirts.items).toEqual([]);
    expect(loaded.shelfProducts.caps).toEqual([]);
    expect(loaded.shelfProducts.bags).toEqual([]);
    expect(loaded.shelfProducts.shoes).toEqual([]);
    expect(loaded.deletedProductIds).toEqual(['gone']);
  });

  it('round-trips discountPct, availablePieces, availableSizes, archived and syncs discount edits', async () => {
    db.docs.set(HOMEPAGE_DOC_PATH, {
      runwayProducts: {
        'campaign-white-graphic-tank': {
          id: 'campaign-white-graphic-tank',
          name: 'LINØX Illustrated Rib Tank',
          price: 50000,
          priceStr: '₦50,000',
          image: '/assets/campaign/pieces/white-graphic-tank.webp',
          discountPct: 0,
        },
      },
      railCategories: {
        shirts: {
          key: 'shirts',
          label: 'Shirts',
          title: 'Shirts.',
          items: [
            {
              name: 'LINØX Illustrated Rib Tank',
              price: '₦50,000',
              spriteIndex: 0,
              imageUrl: '/assets/drop/collection/campaign-illustrated-rib-tank.webp',
              discountPct: 20,
              availablePieces: 5,
              availableSizes: ['M', 'L'],
              archived: true,
            },
          ],
        },
      },
      shelfProducts: {
        caps: [
          {
            id: 'cap-1',
            dept: 'caps',
            subCat: 'cadet',
            name: 'Cap One',
            price: 40000,
            priceStr: '₦40,000',
            imageUrl: '/assets/store/cap-obsidian-6p.svg',
            discountPct: 15,
            availablePieces: 0,
            availableSizes: ['OS'],
          },
        ],
      },
    });

    const loaded = await getHomePageConfig();
    expect(loaded.railCategories.shirts.items[0].discountPct).toBe(20);
    expect(loaded.railCategories.shirts.items[0].availablePieces).toBe(5);
    expect(loaded.railCategories.shirts.items[0].availableSizes).toEqual(['M', 'L']);
    expect(loaded.railCategories.shirts.items[0].archived).toBe(true);
    expect(loaded.runwayProducts['campaign-white-graphic-tank'].discountPct).toBe(20);
    expect(loaded.shelfProducts.caps[0].soldOut).toBe(true);
    expect(loaded.shelfProducts.caps[0].availablePieces).toBe(0);
    expect(loaded.shelfProducts.caps[0].availableSizes).toEqual(['OS']);

    // Clearing discount on rail clears linked runway discount
    const { config: cleared } = await saveHomePageConfig({
      ...loaded,
      railCategories: {
        ...loaded.railCategories,
        shirts: {
          ...loaded.railCategories.shirts,
          items: [{ ...loaded.railCategories.shirts.items[0], discountPct: 0 }],
        },
      },
    });
    expect(cleared.railCategories.shirts.items[0].discountPct).toBeUndefined();
    expect(cleared.runwayProducts['campaign-white-graphic-tank'].discountPct).toBeUndefined();
  });

  it('deducts availablePieces after a paid order and flips soldOut at zero', async () => {
    db.docs.set(HOMEPAGE_DOC_PATH, {
      runwayProducts: {
        tee: {
          id: 'tee',
          name: 'Tee',
          price: 50000,
          priceStr: '₦50,000',
          sizes: ['M'],
          variants: [{ id: 1001, a: true, o: ['M'] }],
          availablePieces: 2,
        },
      },
      railCategories: {
        shirts: {
          key: 'shirts',
          label: 'Shirts',
          title: 'Shirts.',
          items: [{ name: 'Rail Tee', price: '₦40,000', spriteIndex: 3, availablePieces: 5 }],
        },
      },
      shelfProducts: {
        caps: [
          {
            id: 'cap-x',
            dept: 'caps',
            subCat: 'cadet',
            name: 'Cap X',
            price: 30000,
            priceStr: '₦30,000',
            imageUrl: '/assets/store/cap-obsidian-6p.svg',
            availablePieces: 1,
          },
        ],
      },
    });

    await settlePaidOrderStock({
      id: 'ord-abc12345',
      items: [
        { id: 'rw-1001', name: 'Tee', quantity: 2, price: 50000 },
        { id: 'rail-shirts-3-M-BLACK', name: 'Rail Tee', quantity: 3, price: 40000 },
        { id: 'shelf-cap-x-OS-BLACK', name: 'Cap X', quantity: 1, price: 30000 },
      ],
    } as LinoxOrder);

    const after = await getHomePageConfig();
    expect(after.runwayProducts.tee.availablePieces).toBe(0);
    expect(after.runwayProducts.tee.soldOut).toBe(true);
    expect(after.railCategories.shirts.items[0].availablePieces).toBe(2);
    expect(after.railCategories.shirts.items[0].soldOut).toBeUndefined();
    expect(after.shelfProducts.caps[0].availablePieces).toBe(0);
    expect(after.shelfProducts.caps[0].soldOut).toBe(true);
  });

  it('deducts stock from the exact shelf product when one id starts with another', async () => {
    const cap = (id: string) => ({
      id,
      dept: 'caps',
      subCat: 'cadet',
      name: id,
      price: 30000,
      priceStr: '₦30,000',
      imageUrl: '/assets/store/cap-obsidian-6p.svg',
      availablePieces: 3,
    });
    db.docs.set(HOMEPAGE_DOC_PATH, { shelfProducts: { caps: [cap('cap-x'), cap('cap-x-pro')] } });

    await settlePaidOrderStock({
      id: 'ord-abc12345',
      items: [{ id: 'shelf-cap-x-pro-OS-BLACK', name: 'Pro', quantity: 1, price: 30000 }],
    } as LinoxOrder);

    const { caps } = (await getHomePageConfig()).shelfProducts;
    expect(caps.map((c) => c.availablePieces)).toEqual([3, 2]);
  });

  it('persists more than 30 rail items, multi-image galleries, custom XXL sizes, and syncs isNew', async () => {
    const thirtyFiveShirts = Array.from({ length: 35 }, (_, i) => ({
      name: `Shirt ${i + 1}`,
      price: '₦45,000',
      spriteIndex: i,
      ...(i === 0
        ? {
            imageUrl: '/assets/drop/collection/campaign-illustrated-rib-tank.webp',
            images: [
              '/assets/drop/collection/campaign-illustrated-rib-tank.webp',
              '/assets/campaign/pieces/white-graphic-tank.webp',
              '/assets/campaign/pieces/black-graphic-tee.webp',
            ],
            sizes: ['S', 'M', 'L', 'XL', 'XXL'],
            isNew: true,
          }
        : {}),
    }));

    db.docs.set(HOMEPAGE_DOC_PATH, {
      runwayProducts: {
        'campaign-white-graphic-tank': {
          id: 'campaign-white-graphic-tank',
          name: 'LINØX Illustrated Rib Tank',
          price: 45000,
          priceStr: '₦45,000',
          image: '/assets/campaign/pieces/white-graphic-tank.webp',
          sizes: ['S', 'M', 'L', 'XL', 'XXL'],
          images: [
            '/assets/campaign/pieces/white-graphic-tank.webp',
            '/assets/campaign/pieces/black-graphic-tee.webp',
          ],
          isNew: false,
        },
      },
      railCategories: {
        shirts: { key: 'shirts', label: 'Shirts', title: 'Shirts.', items: thirtyFiveShirts },
      },
      shelfProducts: {
        caps: [
          {
            id: 'cap-new',
            dept: 'caps',
            subCat: 'cadet',
            name: 'New Drop Cap',
            price: 60000,
            priceStr: '₦60,000',
            imageUrl: '/assets/store/cap-obsidian-6p.svg',
            images: ['/assets/store/cap-obsidian-6p.svg', '/assets/store/cap-chalk-twill.svg'],
            sizes: ['S/M', 'M/L', 'XL', 'OS'],
            isNew: true,
          },
        ],
      },
    });

    const loaded = await getHomePageConfig();
    expect(loaded.railCategories.shirts.items).toHaveLength(35);
    expect(loaded.railCategories.shirts.items[0].images).toHaveLength(3);
    expect(loaded.railCategories.shirts.items[0].sizes).toEqual(['S', 'M', 'L', 'XL', 'XXL']);
    expect(loaded.railCategories.shirts.items[0].isNew).toBe(true);
    expect(loaded.runwayProducts['campaign-white-graphic-tank'].isNew).toBe(true);
    expect(loaded.runwayProducts['campaign-white-graphic-tank'].sizes).toEqual([
      'S',
      'M',
      'L',
      'XL',
      'XXL',
    ]);
    expect(loaded.runwayProducts['campaign-white-graphic-tank'].variants.map((v) => v.o[0])).toEqual([
      'S',
      'M',
      'L',
      'XL',
      'XXL',
    ]);
    expect(loaded.shelfProducts.caps[0].isNew).toBe(true);
    expect(loaded.shelfProducts.caps[0].images).toHaveLength(2);
    expect(loaded.shelfProducts.caps[0].sizes).toEqual(['S/M', 'M/L', 'XL', 'OS']);

    // Clearing isNew on rail propagates to linked runway piece
    const { config: cleared } = await saveHomePageConfig({
      ...loaded,
      railCategories: {
        ...loaded.railCategories,
        shirts: {
          ...loaded.railCategories.shirts,
          items: loaded.railCategories.shirts.items.map((it, idx) =>
            idx === 0 ? { ...it, isNew: false } : it
          ),
        },
      },
    });
    expect(cleared.railCategories.shirts.items[0].isNew).toBeUndefined();
    expect(cleared.runwayProducts['campaign-white-graphic-tank'].isNew).toBeUndefined();
  });

  it('strips legacy railCategories.archive on read via normalizeHomePageConfig', async () => {
    db.docs.set(HOMEPAGE_DOC_PATH, {
      railCategories: {
        shirts: {
          key: 'shirts',
          label: 'Shirts',
          title: 'Shirts.',
          items: [{ name: 'Tee', price: '₦50,000', spriteIndex: 0 }],
        },
        archive: {
          key: 'archive',
          label: 'Archive',
          title: 'Archive.',
          items: [{ name: 'Legacy Archive Piece', price: '₦99,000', spriteIndex: 0 }],
        },
      },
    });

    const loaded = await getHomePageConfig();
    expect(Object.keys(loaded.railCategories)).toEqual([
      'shirts',
      'trousers',
      'jorts',
      'hoodies',
      'tracksuits',
      'outerwear',
    ]);
    expect('archive' in loaded.railCategories).toBe(false);
  });

  it('populates default store policies when absent and round-trips custom policies with clamping', async () => {
    const emptyLoaded = await getHomePageConfig();
    expect(emptyLoaded.policies).toEqual(DEFAULT_HOME_POLICIES);

    const { config: saved } = await saveHomePageConfig({
      ...emptyLoaded,
      policies: {
        shippingNote: '   ',
        deliveryEnabled: true,
        deliveryMode: 'auto',
        deliveryPrefix: 'Order now for delivery between',
        deliveryMinDays: 10,
        deliveryMaxDays: 4, // should clamp up to minDays (10)
        deliveryCustomText: 'Ships in 48 hours.',
        returnsEnabled: false,
        returnsText: '30-day exchanges',
        shippingEnabled: true,
        shippingText: 'Express worldwide shipping',
        pickupEnabled: true,
        pickupTitle: 'Pickup at Victoria Island Flagship',
        pickupSubtitle: '',
        accordionEnabled: true,
        accordionTitle: 'SHIPPING & CARE',
        accordionBody: 'Handle cold.\n\nNo tumble dry.',
      },
    });

    expect(saved.policies.shippingNote).toBe('');
    expect(saved.policies.pickupSubtitle).toBe('');
    expect(saved.policies.deliveryMinDays).toBe(10);
    expect(saved.policies.deliveryMaxDays).toBe(10);
    expect(saved.policies.returnsEnabled).toBe(false);
    expect(saved.policies.pickupTitle).toBe('Pickup at Victoria Island Flagship');
    expect(saved.policies.accordionTitle).toBe('SHIPPING & CARE');

    const reloaded = await getHomePageConfig();
    expect(reloaded.policies).toEqual(saved.policies);
  });

  it('formats auto rolling delivery dates and custom delivery text accurately', () => {
    const autoText = formatDeliveryWindowText(
      {
        ...DEFAULT_HOME_POLICIES,
        deliveryMode: 'auto',
        deliveryPrefix: 'Order now for delivery between',
        deliveryMinDays: 3,
        deliveryMaxDays: 9,
      },
      new Date(2026, 11, 28, 12, 0, 0) // Mon, Dec 28, 2026
    );
    expect(autoText).toBe('Order now for delivery between Thu, Dec 31 and Wed, Jan 6.');

    const customText = formatDeliveryWindowText({
      ...DEFAULT_HOME_POLICIES,
      deliveryMode: 'custom',
      deliveryCustomText: 'Same-day Lagos dispatch before 2 PM.',
    });
    expect(customText).toBe('Same-day Lagos dispatch before 2 PM.');

    const ssrFallback = formatDeliveryWindowText({
      ...DEFAULT_HOME_POLICIES,
      deliveryMode: 'auto',
      deliveryPrefix: 'Order now for delivery between',
      deliveryMinDays: 3,
      deliveryMaxDays: 9,
    });
    expect(ssrFallback).toBe('Order now for delivery between 3–9 days.');
  });
});
