import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, resetMemoryFirestore } from './helpers/memory-firestore';

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/memory-firestore')).memoryFirebaseAdmin()
);
vi.mock('@/lib/studio-asset-storage', () => ({ deleteProductAssets: vi.fn() }));

import { applyProductEdits, findProducts, previewProductEdits, type ProductEdit } from '@/lib/admin-actions/products';
import {
  getHomePageConfig,
  getHomePageForEdit,
  HOMEPAGE_DOC_PATH,
} from '@/lib/homepage-store';
import { ADMIN_PIECE_TYPE } from '@/lib/new-arrivals';
import { deleteProductAssets } from '@/lib/studio-asset-storage';
import { getStudioProducts } from '@/lib/studio-catalog-store';

const ACTOR = 'admin@linox.test';
const TEE = 'rail:shirts:3';
const OTHER = 'rail:shirts:4';
const CAP = 'shelf:caps:c1';
const RUN = 'runway:piece';
const LINKED = 'runway:twin';

const railTee = { name: 'Rail Tee', price: '₦40,000', spriteIndex: 3, availablePieces: 5 };
const railOther = { name: 'Other Shirt', price: '₦30,000', spriteIndex: 4 };

function runway(id: string, name: string, firstVariant: number) {
  return { id, name, price: 50000, image: `/assets/${id}.webp`, sizes: ['S', 'M'], variants: [
    { id: firstVariant, a: false, o: ['S'] },
    { id: firstVariant + 1, a: true, o: ['M'] },
  ] };
}

function seed(items: object[] = [railTee, railOther]) {
  db.docs.set(HOMEPAGE_DOC_PATH, {
    updatedAt: '2026-01-01T00:00:00.000Z',
    looks: [],
    runwayProducts: { piece: runway('piece', 'Runway Coat', 11), twin: runway('twin', 'Rail Tee', 21) },
    railCategories: Object.fromEntries(
      ['shirts', 'trousers', 'jorts', 'hoodies', 'tracksuits', 'outerwear'].map((key) => [
        key,
        { key, label: key, title: key, items: key === 'shirts' ? items : [] },
      ])
    ),
    shelfProducts: {
      caps: [{ id: 'c1', name: 'Dome Cap', price: 20000, imageUrl: '/assets/cap.webp' }],
      bags: [],
      shoes: [],
    },
  });
}

const stored = () => structuredClone(db.docs.get(HOMEPAGE_DOC_PATH));
/** Change the stored homepage behind the admin's back. */
function patchStored(change: (doc: Awaited<ReturnType<typeof getHomePageConfig>>) => void) {
  const doc = stored() as Awaited<ReturnType<typeof getHomePageConfig>>;
  change(doc);
  db.docs.set(HOMEPAGE_DOC_PATH, doc);
  db.versions.set(HOMEPAGE_DOC_PATH, (db.versions.get(HOMEPAGE_DOC_PATH) ?? 0) + 1);
}
const summary = async (id: string) =>
  (await findProducts({ limit: 1000 })).products.find((p) => p.id === id);

async function approve(edits: ProductEdit[]) {
  const diffs = await previewProductEdits(edits);
  return Object.fromEntries(diffs.map((d) => [d.id, d.fingerprint]));
}

let studioId = '';

beforeEach(async () => {
  resetMemoryFirestore();
  seed();
  const [first] = await getStudioProducts({ includeUnpublished: true });
  studioId = `studio:${first.key}`;
});

describe('finding products', () => {
  it('pages hold every product once, in whatever order the database returns records', async () => {
    const { total } = await findProducts({});
    const seen: string[] = [];
    for (let page = 1; page <= total; page += 1) {
      patchStored((doc) => {
        doc.runwayProducts = Object.fromEntries(Object.entries(doc.runwayProducts).reverse());
      });
      seen.push(...(await findProducts({ page, limit: 1 })).products.map(({ id }) => id));
    }
    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
  });

  it('finds a product in either store by part of its name', async () => {
    const home = await findProducts({ query: 'dome' });
    expect(home.products.map((p) => p.id)).toEqual([CAP]);
    const studio = (await findProducts({ limit: 1000 })).products.find((p) => p.id === studioId)!;
    const found = await findProducts({ query: studio.name.slice(1, -1).toUpperCase() });
    expect(found.products.map((p) => p.id)).toContain(studioId);
    expect(studio.places).toEqual(['360° Studio']);
  });

  it('returns every match when names are alike, each with a different id', async () => {
    const found = await findProducts({ query: 'rail tee' });
    expect(found.total).toBe(2);
    expect(found.products.map((p) => p.id).sort()).toEqual([TEE, LINKED].sort());
    expect((await findProducts({ query: 'rail tee', limit: 1 })).total).toBe(2);
  });

  it('finds the same rail product after the list order changes', async () => {
    const before = await summary(TEE);
    seed([railOther, railTee]);
    expect(await summary(TEE)).toEqual(before);
  });
});

describe('previewing', () => {
  it('previews linked price changes and marks them linked', async () => {
    const diffs = await previewProductEdits([{ id: TEE, action: 'update', price: 45000 }]);
    expect(diffs.map((d) => [d.id, d.linked, d.before.price, d.after?.price])).toEqual([
      [TEE, false, 40000, 45000],
      [LINKED, true, 50000, 45000],
    ]);
  });

  it('refuses edits that give products sharing a price different values', async () => {
    for (const [first, second] of [
      [{ price: 45000 }, { price: 46000 }],
      [{ discountPct: 10 }, { discountPct: 20 }],
    ]) {
      await expect(
        previewProductEdits([
          { id: TEE, action: 'update', ...first },
          { id: LINKED, action: 'update', ...second },
        ])
      ).rejects.toMatchObject({ code: 'UNSUPPORTED_EDIT' });
    }
    const diffs = await previewProductEdits([
      { id: TEE, action: 'update', price: 45000 },
      { id: LINKED, action: 'update', price: 45000 },
    ]);
    expect(diffs.map((d) => [d.linked, d.after?.price])).toEqual([
      [false, 45000],
      [false, 45000],
    ]);
  });

  it('preview writes nothing', async () => {
    const docs = structuredClone([...db.docs]);
    await previewProductEdits([
      { id: TEE, action: 'update', price: 45000, sizes: ['M'] },
      { id: CAP, action: 'delete' },
      { id: studioId, action: 'delete' },
    ]);
    expect([...db.docs]).toEqual(docs);
  });

  it('rejects price 0, -1, NaN and 50000001 with INVALID_PRICE', async () => {
    const before = stored();
    for (const price of [0, -1, NaN, 50000001]) {
      const edits: ProductEdit[] = [{ id: TEE, action: 'update', price }];
      await expect(previewProductEdits(edits)).rejects.toMatchObject({ code: 'INVALID_PRICE' });
      await expect(applyProductEdits(edits, {}, ACTOR)).rejects.toMatchObject({ code: 'INVALID_PRICE' });
    }
    expect(stored()).toEqual(before);
  });

  it('rejects a discount outside 0 to 90 and pieces outside 0 to 9999', async () => {
    for (const discountPct of [-1, 91, NaN]) {
      await expect(
        previewProductEdits([{ id: TEE, action: 'update', discountPct }])
      ).rejects.toMatchObject({ code: 'INVALID_DISCOUNT' });
    }
    for (const pieces of [-1, 10000, 1.5]) {
      await expect(
        previewProductEdits([{ id: TEE, action: 'update', pieces }])
      ).rejects.toMatchObject({ code: 'INVALID_PIECES' });
    }
  });

  it.each<[string, ProductEdit[]]>([
    ['PRODUCT_NOT_FOUND', [{ id: 'rail:shirts:9', action: 'delete' }]],
    ['DUPLICATE_EDIT', [{ id: CAP, action: 'delete' }, { id: CAP, action: 'delete' }]],
    ['NOTHING_TO_CHANGE', [{ id: CAP, action: 'update', price: 20000 }]],
    ['NOTHING_TO_CHANGE', [{ id: CAP, action: 'update' }]],
    ['INVALID_SIZES', [{ id: CAP, action: 'update', sizes: [] }]],
    ['INVALID_SIZES', [{ id: CAP, action: 'update', sizes: ['<b>'] }]],
    ['UNSUPPORTED_EDIT', [{ id: CAP, action: 'update', soldOut: true, pieces: 3 }]],
  ])('refuses with %s', async (code, edits) => {
    await expect(previewProductEdits(edits)).rejects.toMatchObject({ code });
  });

  it('refuses studio sizes, studio soldOut false and a sold out count of 0 without pieces', async () => {
    for (const edit of [{ sizes: ['M'] }, { soldOut: false }]) {
      await expect(
        previewProductEdits([{ id: studioId, action: 'update', ...edit }])
      ).rejects.toMatchObject({ code: 'UNSUPPORTED_EDIT' });
    }
    patchStored((doc) => (doc.shelfProducts.caps[0].availablePieces = 0));
    await expect(
      previewProductEdits([{ id: CAP, action: 'update', soldOut: false }])
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_EDIT', message: expect.stringContaining('piece') });
    const [diff] = await previewProductEdits([{ id: CAP, action: 'update', soldOut: false, pieces: 4 }]);
    expect(diff.after).toMatchObject({ soldOut: false, pieces: 4 });
  });

  it('marks a count of 0 sold out and clears it with a new count', async () => {
    const [zero] = await previewProductEdits([{ id: TEE, action: 'update', pieces: 0 }]);
    expect(zero.after).toMatchObject({ soldOut: true, pieces: 0 });
    await applyProductEdits(
      [{ id: TEE, action: 'update', pieces: 0 }],
      await approve([{ id: TEE, action: 'update', pieces: 0 }]),
      ACTOR
    );
    const [again] = await previewProductEdits([{ id: TEE, action: 'update', pieces: 2 }]);
    expect(again.after).toMatchObject({ soldOut: false, pieces: 2 });
  });

  it('keeps off sizes and runway variant ids for sizes that remain', async () => {
    const edits: ProductEdit[] = [{ id: RUN, action: 'update', sizes: ['S', 'M', 'L'] }];
    await applyProductEdits(edits, await approve(edits), ACTOR);
    const product = (await getHomePageConfig()).runwayProducts.piece;
    expect(product.variants.slice(0, 2)).toEqual([
      { id: 11, a: false, o: ['S'] },
      { id: 12, a: true, o: ['M'] },
    ]);
    expect(product.variants[2]).toMatchObject({ a: true, o: ['L'] });
  });
});

describe('applying', () => {
  it('refuses to apply when the product changed after the preview', async () => {
    const edits: ProductEdit[] = [{ id: CAP, action: 'update', price: 25000 }];
    const expected = await approve(edits);
    patchStored((doc) => (doc.shelfProducts.caps[0].availablePieces = 3));
    const before = stored();
    expect(await applyProductEdits(edits, expected, ACTOR)).toEqual([
      expect.objectContaining({ id: CAP, ok: false, code: 'STALE_CHANGE' }),
    ]);
    expect(stored()).toEqual(before);
    expect(await applyProductEdits(edits, {}, ACTOR)).toEqual([
      expect.objectContaining({ ok: false, code: 'STALE_CHANGE' }),
    ]);
  });

  it('ignores a change to an unrelated product after the preview', async () => {
    const edits: ProductEdit[] = [{ id: CAP, action: 'update', price: 25000 }];
    const expected = await approve(edits);
    patchStored((doc) => (doc.railCategories.shirts.items[1].price = '₦31,000'));
    expect(await applyProductEdits(edits, expected, ACTOR)).toEqual([{ id: CAP, ok: true }]);
    expect(await summary(CAP)).toMatchObject({ price: 25000 });
    expect(await summary(OTHER)).toMatchObject({ price: 31000 });
    expect(stored()).toMatchObject({ updatedBy: ACTOR });
  });

  it('reports each product when one of three fails', async () => {
    const edits: ProductEdit[] = [
      { id: CAP, action: 'update', price: 25000 },
      { id: OTHER, action: 'update', price: 35000 },
      { id: studioId, action: 'update', price: 99000 },
    ];
    const expected = await approve(edits);
    patchStored((doc) => (doc.railCategories.shirts.items[1].price = '₦31,000'));
    const results = await applyProductEdits(edits, expected, ACTOR);
    expect(results.map((r) => [r.id, r.ok, r.code])).toEqual([
      [CAP, true, undefined],
      [OTHER, false, 'STALE_CHANGE'],
      [studioId, true, undefined],
    ]);
    expect(await summary(CAP)).toMatchObject({ price: 25000 });
    expect(await summary(OTHER)).toMatchObject({ price: 31000 });
    expect(await summary(studioId)).toMatchObject({ price: 99000 });
  });

  it('applies hide, unhide, sold out and delete in every source, and sizes everywhere except studio', async () => {
    const all = [TEE, CAP, RUN, studioId];
    const run = async (edits: ProductEdit[]) => {
      const results = await applyProductEdits(edits, await approve(edits), ACTOR);
      expect(results).toEqual(edits.map(({ id }) => ({ id, ok: true })));
    };
    const each = async (change: object) => {
      for (const id of all) await run([{ id, action: 'update', ...change }]);
      return Promise.all(all.map(summary));
    };
    for (const p of await each({ hidden: true })) expect(p?.hidden).toBe(true);
    for (const p of await each({ hidden: false })) expect(p?.hidden).toBe(false);
    for (const p of await each({ soldOut: true })) expect(p).toMatchObject({ soldOut: true, pieces: 0 });
    for (const id of [TEE, CAP, RUN]) {
      await run([{ id, action: 'update', sizes: ['M', 'xxl'] }]);
      expect((await summary(id))?.sizes).toEqual(['M', 'XXL']);
    }
    await run(all.map((id) => ({ id, action: 'delete' })));
    for (const id of all) expect(await summary(id)).toBeUndefined();
  });

  it('fails all homepage edits when a linked product changed after the preview', async () => {
    const edits: ProductEdit[] = [
      { id: TEE, action: 'update', price: 45000 },
      { id: CAP, action: 'update', price: 25000 },
      { id: studioId, action: 'update', price: 99000 },
    ];
    const expected = await approve(edits);
    patchStored((doc) => (doc.runwayProducts.twin.availablePieces = 1));
    const before = stored();
    const results = await applyProductEdits(edits, expected, ACTOR);
    expect(results.map((r) => [r.ok, r.code])).toEqual([
      [false, 'STALE_CHANGE'],
      [false, 'STALE_CHANGE'],
      [true, undefined],
    ]);
    expect(stored()).toEqual(before);
  });

  it('fails all homepage edits when a new product has become linked', async () => {
    const edits: ProductEdit[] = [{ id: OTHER, action: 'update', price: 45000 }];
    const expected = await approve(edits);
    patchStored((doc) => (doc.shelfProducts.caps[0].name = 'Other Shirt'));
    const before = stored();
    const [result] = await applyProductEdits(edits, expected, ACTOR);
    expect(result).toMatchObject({ ok: false, code: 'STALE_CHANGE' });
    expect(stored()).toEqual(before);
  });

  it('checks again inside the transaction when the product changes while saving', async () => {
    const edits: ProductEdit[] = [{ id: studioId, action: 'delete' }];
    const expected = await approve(edits);
    const path = `studio_products/${studioId.slice('studio:'.length)}`;
    const original = db.docs.get(path) as { product: { price: number } };
    const run = applyProductEdits(edits, expected, ACTOR);
    original.product.price += 1;
    const [result] = await run;
    expect(result).toMatchObject({ ok: false, code: 'STALE_CHANGE' });
    expect(db.docs.has(path)).toBe(true);
  });
});

describe('only the approved state is saved', () => {
  const edits: ProductEdit[] = [
    { id: TEE, action: 'update', hidden: false },
    { id: LINKED, action: 'update', price: 90000 },
  ];

  it.each<[string, Parameters<typeof patchStored>[0]]>([
    ['changed', (doc) => (doc.runwayProducts.twin.availablePieces = 2)],
    ['deleted', (doc) => delete doc.runwayProducts.twin],
    ['renamed out of the group', (doc) => (doc.runwayProducts.twin.name = 'Another Coat')],
  ])('saves neither linked edit when the sibling was %s', async (_, change) => {
    seed([{ ...railTee, archived: true }, railOther]);
    patchStored((doc) => {
      doc.runwayProducts.twin.price = 40000;
      doc.runwayProducts.twin.priceStr = '₦40,000';
    });
    const diffs = await previewProductEdits(edits);
    expect(diffs[0].after).toMatchObject({ hidden: false, price: 90000 });
    const expected = Object.fromEntries(diffs.map((d) => [d.id, d.fingerprint]));
    patchStored(change);
    const before = stored();
    const results = await applyProductEdits(edits, expected, ACTOR);
    expect(results.map((r) => [r.ok, r.code])).toEqual([
      [false, 'STALE_CHANGE'],
      [false, 'STALE_CHANGE'],
    ]);
    expect(stored()).toEqual(before);
  });

  it('refuses a different value than the one approved', async () => {
    const expected = await approve([{ id: CAP, action: 'update', price: 25000 }]);
    const before = stored();
    for (const change of [{ price: 26000 }, { price: 20000 }, {}]) {
      const [result] = await applyProductEdits([{ id: CAP, action: 'update', ...change }], expected, ACTOR);
      expect(result).toMatchObject({ ok: false, code: 'STALE_CHANGE' });
    }
    const studio = await approve([{ id: studioId, action: 'update', price: 99000 }]);
    const [result] = await applyProductEdits([{ id: studioId, action: 'update' }], studio, ACTOR);
    expect(result).toMatchObject({ ok: false, code: 'STALE_CHANGE' });
    expect(stored()).toEqual(before);
  });

  it('refuses a conflicting value for a linked product, even when the saved state would match', async () => {
    const expected = await approve([{ id: TEE, action: 'update', price: 45000 }]);
    const before = stored();
    await expect(
      applyProductEdits(
        [
          { id: TEE, action: 'update', price: 45000 },
          { id: LINKED, action: 'update', price: 46000 },
        ],
        expected,
        ACTOR
      )
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_EDIT' });
    expect(stored()).toEqual(before);
  });

  it('checks the home page again when a change lands during the save', async () => {
    const edits: ProductEdit[] = [{ id: CAP, action: 'update', price: 25000 }];
    const expected = await approve(edits);
    db.beforeCommit = () => patchStored((doc) => (doc.shelfProducts.caps[0].availablePieces = 1));
    const [result] = await applyProductEdits(edits, expected, ACTOR);
    expect(result).toMatchObject({ ok: false, code: 'STALE_CHANGE' });
    expect(await summary(CAP)).toMatchObject({ price: 20000, pieces: 1 });
  });

  it('reports SAVE_FAILED when the home page cannot be written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const edits: ProductEdit[] = [{ id: CAP, action: 'update', price: 25000 }];
    const expected = await approve(edits);
    const before = stored();
    db.failNextCommit = true;
    const [result] = await applyProductEdits(edits, expected, ACTOR);
    expect(result).toMatchObject({ ok: false, code: 'SAVE_FAILED' });
    expect(stored()).toEqual(before);
  });

  it('reports a studio product deleted when only its files could not be removed', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const edits: ProductEdit[] = [{ id: studioId, action: 'delete' }];
    const expected = await approve(edits);
    vi.mocked(deleteProductAssets).mockRejectedValueOnce(new Error('secret path'));
    expect(await applyProductEdits(edits, expected, ACTOR)).toEqual([{ id: studioId, ok: true }]);
    expect(await summary(studioId)).toBeUndefined();
    expect(log.mock.calls.flat().join()).not.toContain('secret path');
  });
});

describe('what a preview carries for the admin to see', () => {
  it('the shared-sheet photo of a rail piece without its own, in the summary and the diff', async () => {
    const crop = { sheet: '/assets/offcut-sheet.webp', index: 3 };
    expect(await summary(TEE)).toMatchObject({ crop });
    expect((await previewProductEdits([{ id: TEE, action: 'delete' }]))[0]).toMatchObject({ crop });
    seed([{ ...railTee, imageUrl: '/assets/tee.webp' }, railOther]);
    expect(await summary(TEE)).not.toHaveProperty('crop');
    expect(await summary(CAP)).not.toHaveProperty('crop');
  });

  it('the sizes that are off, before and after', async () => {
    seed([{ ...railTee, sizes: ['S', 'M'], availableSizes: ['M'] }, railOther]);
    const [diff] = await previewProductEdits([{ id: TEE, action: 'update', sizes: ['S', 'M', 'L'] }]);
    expect(diff.before).toMatchObject({ sizes: ['S', 'M'], offSizes: ['S'] });
    expect(diff.after).toMatchObject({ sizes: ['S', 'M', 'L'], offSizes: ['S'] });
    expect(await summary(CAP)).not.toHaveProperty('offSizes');
  });
});

describe('sizes and ambiguous ids', () => {
  afterEach(() => vi.useRealTimers());

  it('gives new runway sizes ids that no other product has', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const edits: ProductEdit[] = [
      { id: RUN, action: 'update', sizes: ['S', 'M', 'L'] },
      { id: LINKED, action: 'update', sizes: ['S', 'M', 'L'] },
    ];
    await applyProductEdits(edits, await approve(edits), ACTOR);
    const { piece, twin } = (await getHomePageConfig()).runwayProducts;
    const ids = [...piece.variants, ...twin.variants].map((v) => v.id);
    expect(new Set(ids).size).toBe(6);
    expect([...piece.variants.slice(0, 2), ...twin.variants.slice(0, 2)].map((v) => v.id)).toEqual([
      11, 12, 21, 22,
    ]);
  });

  it('keeps a rail size turned off through a size edit', async () => {
    seed([{ ...railTee, availableSizes: ['S', 'M', 'L'] }, railOther]);
    const edits: ProductEdit[] = [{ id: TEE, action: 'update', sizes: ['M', 'XL', 'XXL'] }];
    await applyProductEdits(edits, await approve(edits), ACTOR);
    const item = (await getHomePageConfig()).railCategories.shirts.items[0];
    expect(item).toMatchObject({ sizes: ['M', 'XL', 'XXL'], availableSizes: ['M', 'XXL'] });
  });

  it('lists both products that share an id and refuses to edit them', async () => {
    patchStored((doc) => doc.shelfProducts.caps.push({ ...doc.shelfProducts.caps[0], name: 'Dome Cap Two' }));
    expect((await findProducts({ query: 'dome' })).products.map((p) => p.id)).toEqual([CAP, CAP]);
    const edits: ProductEdit[] = [{ id: CAP, action: 'update', price: 25000 }];
    await expect(previewProductEdits(edits)).rejects.toMatchObject({ code: 'AMBIGUOUS_PRODUCT' });
    await expect(applyProductEdits(edits, {}, ACTOR)).rejects.toMatchObject({
      code: 'AMBIGUOUS_PRODUCT',
    });
  });
});

describe('the preview shows what shoppers will see', () => {
  const BLACK = 'linox-tracksuit-black-white';
  const BLUE = 'linox-tracksuit-blue-yellow';

  /** Two short tracksuit colours and the rail item of their family. */
  function seedTracksuits(price: number) {
    patchStored((doc) => {
      doc.runwayProducts = Object.fromEntries(
        [BLACK, BLUE].map((id, i) => [
          id,
          { ...doc.runwayProducts.piece, ...runway(id, id, 31 + i * 10), price },
        ])
      );
      doc.railCategories.shirts.items = [];
      doc.shelfProducts.caps = [];
      doc.railCategories.tracksuits.items = [
        {
          name: 'Hooded Short Tracksuit',
          price: `₦${price}`,
          spriteIndex: 0,
          imageUrl: '/assets/track.webp',
        },
      ];
    });
  }

  it.each([
    ['a discount on one colour', 100, { discountPct: 30 }, { price: 100, discountPct: 30 }],
    ['the first price of an unpriced family', 0, { price: 500 }, { price: 500, discountPct: 0 }],
  ])('lists every colour reached by %s', async (_, price, change, reached) => {
    seedTracksuits(price);
    const pre = (await findProducts({ limit: 1000 })).products;
    const edits: ProductEdit[] = [{ id: `runway:${BLACK}`, action: 'update', ...change }];
    const diffs = await previewProductEdits(edits);
    expect(diffs.find((d) => d.id === `runway:${BLUE}`)).toMatchObject({
      linked: true,
      after: reached,
    });
    const expected = Object.fromEntries(diffs.map((d) => [d.id, d.fingerprint]));
    expect((await applyProductEdits(edits, expected, ACTOR))[0].ok).toBe(true);

    expect(await getHomePageForEdit()).toEqual(await getHomePageConfig());
    const post = (await findProducts({ limit: 1000 })).products;
    expect(post).toEqual(pre.map((p) => diffs.find((d) => d.id === p.id)?.after ?? p));
    expect((await getHomePageConfig()).runwayProducts[BLUE]).toMatchObject(
      reached.discountPct ? { discountPct: reached.discountPct } : { price: reached.price }
    );
  });

  it('refuses a piece that moved to another section after the preview', async () => {
    patchStored((doc) =>
      Object.assign(doc.runwayProducts.piece, {
        type: ADMIN_PIECE_TYPE,
        showIn: ['clothing:shirts'],
        archived: true,
      })
    );
    const edits: ProductEdit[] = [{ id: RUN, action: 'update', hidden: false }];
    const expected = await approve(edits);
    patchStored((doc) => (doc.runwayProducts.piece.showIn = ['clothing:jorts']));
    const before = stored();
    const [result] = await applyProductEdits(edits, expected, ACTOR);
    expect(result).toMatchObject({ ok: false, code: 'STALE_CHANGE' });
    expect(stored()).toEqual(before);
  });
});
