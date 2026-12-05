import { describe, expect, it } from 'vitest';
import { RAIL_CATEGORIES } from '@/lib/catalog';
import { NEW_ARRIVALS, NEW_ARRIVAL_PRODUCTS } from '@/lib/new-arrivals';
import { SHELF_PRODUCTS } from '@/components/rail/rail-store-data';
import {
  getSimilarArrivalItems,
  getSimilarClothingItems,
  getSimilarShelfItems,
} from '../similar-clothes';
import type { RailCategory, RailCategoryKey } from '@/types/catalog';

function buildFixtureCategories(): Record<RailCategoryKey, RailCategory> {
  const sweatShorts = {
    name: 'LINØX Drawstring Cargo Sweat Shorts',
    price: '₦120,000',
    spriteIndex: 0,
    imageUrl: '/assets/drop/sweat-shorts-black.webp',
    colorways: [
      {
        key: 'black',
        label: 'BLACK',
        swatch: '#141618',
        imageUrl: '/assets/drop/sweat-shorts-black.webp',
      },
    ],
  };

  const carpenterClassic = {
    name: 'LINØX Carpenter Jorts (Classic Edition)',
    price: '₦145,000',
    spriteIndex: 1,
    imageUrl: '/assets/drop/carpenter-classic-black.webp',
    colorways: [
      {
        key: 'jet-black',
        label: 'JET BLACK',
        swatch: '#181A1D',
        imageUrl: '/assets/drop/carpenter-classic-black.webp',
      },
      {
        key: 'ash-grey',
        label: 'ASH GREY',
        swatch: '#8A9098',
        imageUrl: '/assets/drop/carpenter-classic-ash.webp',
      },
    ],
  };

  const carpenterSlash = {
    name: 'LINØX Carpenter Jorts (Slash Edition)',
    price: '₦145,000',
    spriteIndex: 2,
    imageUrl: '/assets/drop/carpenter-slash-black.webp',
    colorways: [
      {
        key: 'jet-black',
        label: 'JET BLACK',
        swatch: '#181A1D',
        imageUrl: '/assets/drop/carpenter-slash-black.webp',
      },
    ],
  };

  const palazzoTrouser = {
    name: 'LINØX Palazzo Twill Trouser',
    price: '₦160,000',
    spriteIndex: 3,
    imageUrl: '/assets/drop/palazzo-rust.webp',
    colorways: [
      {
        key: 'burnt-rust',
        label: 'Burnt Rust',
        swatch: '#b84418',
        imageUrl: '/assets/drop/palazzo-rust.webp',
      },
      {
        key: 'onyx-black',
        label: 'Onyx Black',
        swatch: '#161616',
        imageUrl: '/assets/drop/palazzo-black.webp',
      },
      {
        key: 'pure-off-white',
        label: 'Pure Off-White',
        swatch: '#f0eee6',
        imageUrl: '/assets/drop/palazzo-white.webp',
      },
    ],
  };

  const soldOutJort = {
    name: 'LINØX Carpenter Jorts (Vault Edition)',
    price: '₦145,000',
    spriteIndex: 4,
    soldOut: true,
    imageUrl: '/assets/drop/vault-jorts.webp',
    colorways: [
      {
        key: 'jet-black',
        label: 'JET BLACK',
        swatch: '#181A1D',
        imageUrl: '/assets/drop/vault-jorts.webp',
      },
    ],
  };

  return {
    shirts: {
      key: 'shirts',
      label: 'Shirts',
      title: 'Shirts.',
      items: [
        {
          name: 'LINØX "Beyond The Limit" Star Tee',
          price: '₦85,000',
          spriteIndex: 0,
          imageUrl: '/assets/drop/star-tee-black.webp',
          colorways: [
            {
              key: 'black',
              label: 'BLACK',
              swatch: '#141618',
              imageUrl: '/assets/drop/star-tee-black.webp',
            },
            {
              key: 'soft-pink',
              label: 'SOFT PINK',
              swatch: '#F3B7CF',
              imageUrl: '/assets/drop/star-tee-pink.webp',
            },
            {
              key: 'white',
              label: 'WHITE',
              swatch: '#F6F6F5',
              imageUrl: '/assets/drop/star-tee-white.webp',
            },
          ],
        },
        {
          name: 'LINØX "Beyond The Limit" Globe Tee',
          price: '₦85,000',
          spriteIndex: 1,
          imageUrl: '/assets/drop/globe-tee-black.webp',
          colorways: [
            {
              key: 'black',
              label: 'BLACK',
              swatch: '#141618',
              imageUrl: '/assets/drop/globe-tee-black.webp',
            },
          ],
        },
        {
          name: 'LINØX Plain Body-Hug Tee',
          price: '₦75,000',
          spriteIndex: 2,
          imageUrl: '/assets/drop/body-hug-pink.webp',
          colorways: [
            {
              key: 'soft-pink',
              label: 'Soft Pink',
              swatch: '#e5b5c5',
              imageUrl: '/assets/drop/body-hug-pink.webp',
            },
          ],
        },
        {
          name: 'LINØX Body-Hug Crop Top',
          price: '₦70,000',
          spriteIndex: 3,
          imageUrl: '/assets/drop/crop-white.webp',
          colorways: [
            {
              key: 'crisp-white',
              label: 'Crisp White',
              swatch: '#f5f5f3',
              imageUrl: '/assets/drop/crop-white.webp',
            },
            {
              key: 'soft-pink',
              label: 'Soft Pink',
              swatch: '#e5b5c5',
              imageUrl: '/assets/drop/crop-pink.webp',
            },
          ],
        },
        {
          name: 'LINØX Camp-Collar Shirt',
          price: '₦110,000',
          spriteIndex: 4,
          imageUrl: '/assets/drop/camp-rust.webp',
          colorways: [
            {
              key: 'crimson-red',
              label: 'Crimson Red',
              swatch: '#8b181b',
              imageUrl: '/assets/drop/camp-red.webp',
            },
            {
              key: 'optic-white',
              label: 'Optic White',
              swatch: '#f5f5f3',
              imageUrl: '/assets/drop/camp-white.webp',
            },
          ],
        },
      ],
    },
    trousers: {
      key: 'trousers',
      label: 'Trousers',
      title: 'Trousers.',
      items: [sweatShorts, carpenterClassic, palazzoTrouser, soldOutJort],
    },
    jorts: {
      key: 'jorts',
      label: 'Jorts',
      title: 'Jorts.',
      items: [sweatShorts, carpenterClassic, carpenterSlash],
    },
    hoodies: {
      key: 'hoodies',
      label: 'Hoodies',
      title: 'Hoodies.',
      items: [
        {
          name: 'LINØX Heavyweight Zip-Up Hoodie',
          price: '₦185,000',
          spriteIndex: 5,
          imageUrl: '/assets/drop/zip-hoodie-black.webp',
          colorways: [
            {
              key: 'jet-black',
              label: 'Jet Black',
              swatch: '#171717',
              imageUrl: '/assets/drop/zip-hoodie-black.webp',
            },
          ],
        },
      ],
    },
    tracksuits: {
      key: 'tracksuits',
      label: 'Tracksuits',
      title: 'Tracksuits.',
      items: [],
    },
    outerwear: {
      key: 'outerwear',
      label: 'Outerwear',
      title: 'Outerwear.',
      items: [
        {
          name: 'LINØX Frog-Clasp Overshirt',
          price: '₦210,000',
          spriteIndex: 6,
          imageUrl: '/assets/drop/overshirt-black.webp',
          colorways: [
            {
              key: 'jet-black',
              label: 'Jet Black',
              swatch: '#171717',
              imageUrl: '/assets/drop/overshirt-black.webp',
            },
            {
              key: 'optic-white',
              label: 'Optic White',
              swatch: '#f2f2ef',
              imageUrl: '/assets/drop/overshirt-white.webp',
            },
          ],
        },
      ],
    },
    archive: {
      key: 'archive',
      label: 'Archive',
      title: 'Archive.',
      items: [],
    },
  };
}

describe('getSimilarClothingItems', () => {
  it('excludes the active item and deduplicates cross-category items while preferring activeCat', () => {
    const categories = buildFixtureCategories();
    const recs = getSimilarClothingItems({
      categories,
      activeCat: 'trousers',
      activeIndex: 0, // LINØX Drawstring Cargo Sweat Shorts (also in jorts)
      activeColorwayKey: 'black',
      limit: 8,
    });

    expect(recs.length).toBeGreaterThan(0);
    // Must never recommend itself even though it also lives in `jorts`
    expect(recs.some((r) => r.name === 'LINØX Drawstring Cargo Sweat Shorts')).toBe(false);

    // Carpenter Jorts (Classic Edition) is in both trousers and jorts -> appears once, preferring activeCat ('trousers')
    const classicMatches = recs.filter(
      (r) => r.name === 'LINØX Carpenter Jorts (Classic Edition)'
    );
    expect(classicMatches).toHaveLength(1);
    expect(classicMatches[0]?.target.kind).toBe('clothing');
    if (classicMatches[0]?.target.kind === 'clothing') {
      expect(classicMatches[0].target.cat).toBe('trousers');
    }

    // Top recommendations for Cargo Sweat Shorts should be the other jorts/shorts bottoms
    expect(recs[0]?.name).toContain('Jorts');
  });

  it('ranks same-series pieces highest and adapts candidate colorways to the active swatch', () => {
    const categories = buildFixtureCategories();

    const blackRecs = getSimilarClothingItems({
      categories,
      activeCat: 'shirts',
      activeIndex: 0, // Star Tee in black
      activeColorwayKey: 'black',
      limit: 5,
    });

    // "Beyond The Limit" Globe Tee shares exact series phrase + black tone
    expect(blackRecs[0]?.name).toBe('LINØX "Beyond The Limit" Globe Tee');
    expect(blackRecs[0]?.matchReason).toBe('Same Series');

    // Switching Star Tee to soft-pink should surface soft-pink Body-Hug matches with pink swatches
    const pinkRecs = getSimilarClothingItems({
      categories,
      activeCat: 'shirts',
      activeIndex: 0,
      activeColorwayKey: 'soft-pink',
      limit: 5,
    });

    const cropTopRec = pinkRecs.find((r) => r.name === 'LINØX Body-Hug Crop Top');
    expect(cropTopRec).toBeDefined();
    expect(cropTopRec?.colorwayKey).toBe('soft-pink');
    expect(cropTopRec?.imageUrl).toBe('/assets/drop/crop-pink.webp');

    const bodyHugTeeIdx = pinkRecs.findIndex((r) => r.name === 'LINØX Plain Body-Hug Tee');
    expect(bodyHugTeeIdx).toBeGreaterThanOrEqual(0);
    expect(bodyHugTeeIdx).toBeLessThanOrEqual(2);
  });

  it('supports single-item categories (outerwear) with cross-category layer matches', () => {
    const categories = buildFixtureCategories();
    const recs = getSimilarClothingItems({
      categories,
      activeCat: 'outerwear',
      activeIndex: 0, // LINØX Frog-Clasp Overshirt
      activeColorwayKey: 'jet-black',
      limit: 5,
    });

    expect(recs.length).toBeGreaterThan(0);
    expect(recs.some((r) => r.name === 'LINØX Frog-Clasp Overshirt')).toBe(false);
    expect(recs[0]?.name).toBe('LINØX Heavyweight Zip-Up Hoodie');
  });

  it('deprioritizes sold-out candidates relative to otherwise comparable available items', () => {
    const categories = buildFixtureCategories();
    const recs = getSimilarClothingItems({
      categories,
      activeCat: 'trousers',
      activeIndex: 0,
      activeColorwayKey: 'black',
      limit: 6,
    });

    const soldOutIdx = recs.findIndex((r) => r.name === 'LINØX Carpenter Jorts (Vault Edition)');
    const classicIdx = recs.findIndex((r) => r.name === 'LINØX Carpenter Jorts (Classic Edition)');
    expect(soldOutIdx).toBeGreaterThan(-1);
    expect(classicIdx).toBeGreaterThan(-1);
    expect(classicIdx).toBeLessThan(soldOutIdx);
  });

  it('handles sprite-only LOCAL_CATALOG items and empty/out-of-bounds categories gracefully', () => {
    const recs = getSimilarClothingItems({
      categories: RAIL_CATEGORIES,
      activeCat: 'jorts',
      activeIndex: 0,
      sheetUrl: '/assets/offcut-sheet.webp',
      limit: 4,
    });

    expect(recs).toHaveLength(4);
    expect(recs.every((r) => Boolean(r.spriteFallback?.sheetUrl))).toBe(true);

    expect(
      getSimilarClothingItems({
        categories: buildFixtureCategories(),
        activeCat: 'archive',
        activeIndex: 0,
      })
    ).toEqual([]);
  });
});

describe('getSimilarShelfItems and getSimilarArrivalItems', () => {
  it('returns similar shelf products from the same department favoring subCat and tone', () => {
    const bootRecs = getSimilarShelfItems({
      items: SHELF_PRODUCTS.shoes,
      activeIndex: 0, // Orbit Alpine Mid Boot (boots)
      limit: 4,
    });

    expect(bootRecs).toHaveLength(4);
    expect(bootRecs.some((r) => r.name === SHELF_PRODUCTS.shoes[0]?.name)).toBe(false);
    expect(bootRecs[0]?.target).toMatchObject({ kind: 'shelf', dept: 'shoes' });
    expect(bootRecs[0]?.matchReason).toMatch(/Cut|Tone/);
  });

  it('returns similar new-arrival tracksuits matching family and color', () => {
    const recs = getSimilarArrivalItems({
      arrivals: NEW_ARRIVALS,
      products: NEW_ARRIVAL_PRODUCTS,
      activeIndex: 0, // black-crimson short tracksuit
      limit: 4,
    });

    expect(recs).toHaveLength(4);
    expect(recs.some((r) => r.id === 'arrival-black-crimson')).toBe(false);
    // Remaining 3 short tracksuits should lead the results
    expect(recs.slice(0, 3).every((r) => r.name === 'Hooded Short Tracksuit')).toBe(true);
  });
});
