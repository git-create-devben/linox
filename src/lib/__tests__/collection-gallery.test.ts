import { describe, expect, it } from 'vitest';
import type { RailCategory, RailCategoryKey, RailItem } from '@/types/catalog';
import {
  computeSpecimenSlots,
  computeVitrineTransform,
  hasGarmentBackView,
  resolveGarmentFaceUrl,
  resolveGarmentGallery,
  resolveStoreCollectionTarget,
} from '../collection-gallery';

describe('computeSpecimenSlots', () => {
  it('returns empty array for count <= 0', () => {
    expect(computeSpecimenSlots(0, 0, 3)).toEqual([]);
    expect(computeSpecimenSlots(-2, 0, 3)).toEqual([]);
  });

  it('centers single item cleanly', () => {
    expect(computeSpecimenSlots(1, 0, 3)).toEqual([{ index: 0, offset: 0 }]);
    expect(computeSpecimenSlots(1, 5, 3)).toEqual([{ index: 0, offset: 0 }]);
  });

  it('renders 2 items without duplication and balanced offsets', () => {
    expect(computeSpecimenSlots(2, 0, 3)).toEqual([
      { index: 0, offset: 0 },
      { index: 1, offset: 1 },
    ]);
    expect(computeSpecimenSlots(2, 1, 3)).toEqual([
      { index: 0, offset: -1 },
      { index: 1, offset: 0 },
    ]);
  });

  it('wraps 3 items cleanly around center', () => {
    expect(computeSpecimenSlots(3, 0, 3)).toEqual([
      { index: 2, offset: -1 },
      { index: 0, offset: 0 },
      { index: 1, offset: 1 },
    ]);
    expect(computeSpecimenSlots(3, 2, 3)).toEqual([
      { index: 1, offset: -1 },
      { index: 2, offset: 0 },
      { index: 0, offset: 1 },
    ]);
  });

  it('returns unique wrapped slots within maxRadius for 4, 8, and 17 items', () => {
    for (const count of [4, 8, 17]) {
      for (const active of [0, 1, count - 1]) {
        const slots = computeSpecimenSlots(count, active, 3);
        const indices = slots.map((s) => s.index);
        expect(new Set(indices).size).toBe(indices.length);
        const center = slots.find((s) => s.offset === 0);
        expect(center?.index).toBe(active);
        expect(slots.every((s) => Math.abs(s.offset) <= 3)).toBe(true);
      }
    }
  });
});

describe('resolveGarmentFaceUrl and hasGarmentBackView', () => {
  const colorwayItem: RailItem = {
    name: 'Camp-Collar Shirt',
    price: '₦95,000',
    spriteIndex: 0,
    imageUrl: '/assets/drop/collection/camp-collar-shirt-crimson-red-front.webp',
    colorways: [
      {
        key: 'crimson-red',
        label: 'Crimson Red',
        swatch: '#8b181b',
        imageUrl: '/assets/drop/collection/camp-collar-shirt-crimson-red-front.webp',
        backImageUrl: '/assets/drop/collection/camp-collar-shirt-crimson-red-back.webp',
      },
      {
        key: 'optic-white',
        label: 'Optic White',
        swatch: '#f5f5f3',
        imageUrl: '/assets/drop/collection/camp-collar-shirt-optic-white-front.webp',
      },
    ],
  };

  const frontOnlyItem: RailItem = {
    name: 'Sunburst Tee',
    price: '₦80,000',
    spriteIndex: 1,
    imageUrl: '/assets/drop/collection/campaign-black-sunburst-tee.webp',
  };

  const spriteOnlyItem: RailItem = {
    name: 'Legacy Tee',
    price: '₦65,000',
    spriteIndex: 2,
  };

  it('resolves colorway front and back URLs accurately', () => {
    expect(resolveGarmentFaceUrl(colorwayItem, 'front', 'crimson-red')).toBe(
      '/assets/drop/collection/camp-collar-shirt-crimson-red-front.webp'
    );
    expect(resolveGarmentFaceUrl(colorwayItem, 'back', 'crimson-red')).toBe(
      '/assets/drop/collection/camp-collar-shirt-crimson-red-back.webp'
    );
    expect(hasGarmentBackView(colorwayItem, 'crimson-red')).toBe(true);

    // Falls back to colorway front URL when selected colorway has no backImageUrl
    expect(resolveGarmentFaceUrl(colorwayItem, 'back', 'optic-white')).toBe(
      '/assets/drop/collection/camp-collar-shirt-optic-white-front.webp'
    );
    expect(hasGarmentBackView(colorwayItem, 'optic-white')).toBe(false);
  });

  it('handles front-only and sprite-only items cleanly', () => {
    expect(resolveGarmentFaceUrl(frontOnlyItem, 'back')).toBe(
      '/assets/drop/collection/campaign-black-sunburst-tee.webp'
    );
    expect(hasGarmentBackView(frontOnlyItem)).toBe(false);

    expect(resolveGarmentFaceUrl(spriteOnlyItem, 'front')).toBeUndefined();
    expect(hasGarmentBackView(spriteOnlyItem)).toBe(false);
  });
});

describe('computeVitrineTransform', () => {
  it('centers active card at scale 1 with highest zIndex', () => {
    const center = computeVitrineTransform(0, 1280, false);
    const side = computeVitrineTransform(1, 1280, false);
    expect(center.tx).toBe(0);
    expect(center.scale).toBe(1);
    expect(center.opacity).toBe(1);
    expect(center.zIndex).toBeGreaterThan(side.zIndex);
    expect(side.tx).toBeGreaterThan(0);
    expect(side.rotY).toBeLessThan(0);
  });
});

describe('resolveStoreCollectionTarget', () => {
  const categories: Partial<Record<RailCategoryKey, RailCategory>> = {
    shirts: {
      key: 'shirts',
      label: 'Shirts',
      title: 'Shirts.',
      items: [
        {
          name: 'LINØX Black Sunburst Graphic Tee',
          price: '₦0',
          spriteIndex: 0,
          imageUrl: '/assets/drop/collection/campaign-black-sunburst-tee.webp',
          colorways: [
            {
              key: 'campaign-black-sunburst-tee',
              label: 'Jet Black',
              swatch: '#161616',
              imageUrl: '/assets/drop/collection/campaign-black-sunburst-tee.webp',
            },
          ],
        },
        {
          name: 'LINØX Illustrated Rib Tank',
          price: '₦0',
          spriteIndex: 0,
          imageUrl: '/assets/drop/collection/campaign-illustrated-rib-tank.webp',
          colorways: [
            {
              key: 'campaign-illustrated-rib-tank',
              label: 'Optic White',
              swatch: '#f5f5f3',
              imageUrl: '/assets/drop/collection/campaign-illustrated-rib-tank.webp',
            },
          ],
        },
        {
          name: 'LINØX White Sunburst Tee',
          price: '₦0',
          spriteIndex: 0,
          imageUrl: '/assets/drop/collection/campaign-white-sunburst-tee.webp',
          colorways: [
            {
              key: 'campaign-white-sunburst-tee',
              label: 'Optic White',
              swatch: '#f5f5f3',
              imageUrl: '/assets/drop/collection/campaign-white-sunburst-tee.webp',
            },
          ],
        },
        {
          name: 'LINØX Vintage Washed Tee — Washed Charcoal',
          price: '₦0',
          spriteIndex: 0,
          imageUrl: '/assets/drop/linox-vintage-washed-tee-charcoal-front.webp',
          colorways: [
            {
              key: 'washed-charcoal',
              label: 'WASHED CHARCOAL',
              swatch: '#2c2f33',
              imageUrl: '/assets/drop/linox-vintage-washed-tee-charcoal-front.webp',
            },
          ],
        },
        {
          name: 'LINØX "Beyond The Limit" Star Tee',
          price: '₦0',
          spriteIndex: 0,
          imageUrl: '/assets/drop/lookbook/beyond-the-limit-star-tee-soft-pink-front.webp',
          colorways: [
            {
              key: 'soft-pink',
              label: 'SOFT PINK',
              swatch: '#e89ab2',
              imageUrl: '/assets/drop/lookbook/beyond-the-limit-star-tee-soft-pink-front.webp',
            },
            {
              key: 'black',
              label: 'BLACK',
              swatch: '#161616',
              imageUrl: '/assets/drop/lookbook/beyond-the-limit-star-tee-black-front.webp',
            },
          ],
        },
        {
          name: 'LINØX "Beyond The Limit" Cartoon Cap Tee',
          price: '₦0',
          spriteIndex: 0,
          imageUrl: '/assets/drop/lookbook/beyond-the-limit-cartoon-cap-tee-washed-ash-front.webp',
          colorways: [
            {
              key: 'washed-ash',
              label: 'WASHED ASH',
              swatch: '#6d7074',
              imageUrl: '/assets/drop/lookbook/beyond-the-limit-cartoon-cap-tee-washed-ash-front.webp',
            },
          ],
        },
      ],
    },
    jorts: {
      key: 'jorts',
      label: 'Jorts',
      title: 'Jorts.',
      items: [
        {
          name: 'LINØX Black Eyelet Jorts',
          price: '₦0',
          spriteIndex: 0,
          imageUrl: '/assets/drop/collection/campaign-black-eyelet-jorts.webp',
          colorways: [
            {
              key: 'campaign-black-eyelet-jorts',
              label: 'Jet Black',
              swatch: '#161616',
              imageUrl: '/assets/drop/collection/campaign-black-eyelet-jorts.webp',
            },
          ],
        },
        {
          name: 'LINØX Camo Zip Cargo Jorts',
          price: '₦0',
          spriteIndex: 0,
          imageUrl: '/assets/drop/linox-camo-zip-cargo-jorts.webp',
          colorways: [
            {
              key: 'woodland-camo',
              label: 'WOODLAND CAMO',
              swatch: '#4a5538',
              imageUrl: '/assets/drop/linox-camo-zip-cargo-jorts.webp',
            },
          ],
        },
        {
          name: 'LINØX Carpenter Jorts (Classic Edition)',
          price: '₦0',
          spriteIndex: 0,
          imageUrl: '/assets/drop/lookbook/carpenter-jorts-classic-black-neon-front.webp',
          colorways: [
            {
              key: 'black-neon',
              label: 'BLACK / NEON',
              swatch: '#39ff14',
              imageUrl: '/assets/drop/lookbook/carpenter-jorts-classic-black-neon-front.webp',
            },
            {
              key: 'jet-black',
              label: 'JET BLACK',
              swatch: '#161616',
              imageUrl: '/assets/drop/lookbook/carpenter-jorts-classic-jet-black-front.webp',
            },
          ],
        },
        {
          name: 'LINØX Carpenter Jorts (Slash Edition)',
          price: '₦0',
          spriteIndex: 0,
          imageUrl: '/assets/drop/lookbook/carpenter-jorts-slash-ash-grey-front.webp',
          colorways: [
            {
              key: 'ash-grey',
              label: 'ASH GREY',
              swatch: '#7b7e82',
              imageUrl: '/assets/drop/lookbook/carpenter-jorts-slash-ash-grey-front.webp',
            },
          ],
        },
      ],
    },
    trousers: {
      key: 'trousers',
      label: 'Trousers',
      title: 'Trousers.',
      items: [
        {
          name: 'LINØX Black Eyelet Jorts',
          price: '₦0',
          spriteIndex: 0,
          imageUrl: '/assets/drop/collection/campaign-black-eyelet-jorts.webp',
        },
        {
          name: 'LINØX Embellished Wide Jeans',
          price: '₦0',
          spriteIndex: 0,
          imageUrl: '/assets/drop/collection/campaign-embellished-wide-jeans.webp',
          colorways: [
            {
              key: 'campaign-embellished-wide-jeans',
              label: 'Washed Indigo',
              swatch: '#3c5878',
              imageUrl: '/assets/drop/collection/campaign-embellished-wide-jeans.webp',
            },
          ],
        },
      ],
    },
  };

  const shelfCatalog = {
    caps: [
      {
        id: 'linox-washed-charcoal-bucket-hat',
        name: 'LINØX Washed Charcoal Bucket Hat',
        imageUrl: '/assets/drop/linox-washed-charcoal-bucket-hat.webp',
      },
    ],
    bags: [
      {
        id: 'linox-camo-utility-crossbody',
        name: 'LINØX Camo Utility Crossbody',
        imageUrl: '/assets/drop/linox-camo-utility-crossbody.webp',
      },
    ],
    shoes: [],
  };

  it('resolves all 6 runway look garments, including campaign cutouts, jorts, caps, and bags', () => {
    expect(
      resolveStoreCollectionTarget(categories, shelfCatalog, {
        dept: 'clothing',
        itemName: 'LINØX Black Sunburst Graphic Tee',
        imageUrl: '/assets/campaign/pieces/black-graphic-tee.webp',
      })
    ).toEqual({
      dept: 'clothing',
      cat: 'shirts',
      index: 0,
      colorwayKey: 'campaign-black-sunburst-tee',
    });

    expect(
      resolveStoreCollectionTarget(categories, shelfCatalog, {
        dept: 'clothing',
        itemName: 'LINØX Black Eyelet Jorts',
        imageUrl: '/assets/campaign/pieces/black-eyelet-jorts.webp',
      })
    ).toEqual({
      dept: 'clothing',
      cat: 'jorts',
      index: 0,
      colorwayKey: 'campaign-black-eyelet-jorts',
    });

    expect(
      resolveStoreCollectionTarget(categories, shelfCatalog, {
        dept: 'clothing',
        itemName: 'LINØX Illustrated Rib Tank',
        imageUrl: '/assets/campaign/pieces/white-graphic-tank.webp',
      })
    ).toEqual({
      dept: 'clothing',
      cat: 'shirts',
      index: 1,
      colorwayKey: 'campaign-illustrated-rib-tank',
    });

    expect(
      resolveStoreCollectionTarget(categories, shelfCatalog, {
        dept: 'clothing',
        itemName: 'LINØX Camo Zip Cargo Jorts',
        imageUrl: '/assets/drop/linox-camo-zip-cargo-jorts.webp',
      })
    ).toEqual({
      dept: 'clothing',
      cat: 'jorts',
      index: 1,
      colorwayKey: 'woodland-camo',
    });

    expect(
      resolveStoreCollectionTarget(categories, shelfCatalog, {
        dept: 'clothing',
        itemName: 'LINØX White Sunburst Tee',
        imageUrl: '/assets/campaign/pieces/white-lx-tee.webp',
      })
    ).toEqual({
      dept: 'clothing',
      cat: 'shirts',
      index: 2,
      colorwayKey: 'campaign-white-sunburst-tee',
    });

    expect(
      resolveStoreCollectionTarget(categories, shelfCatalog, {
        dept: 'clothing',
        itemName: 'LINØX Embellished Wide Jeans',
        imageUrl: '/assets/campaign/pieces/embellished-jeans.webp',
      })
    ).toEqual({
      dept: 'clothing',
      cat: 'trousers',
      index: 1,
      colorwayKey: 'campaign-embellished-wide-jeans',
    });

    expect(
      resolveStoreCollectionTarget(categories, shelfCatalog, {
        dept: 'clothing',
        itemName: 'LINØX Vintage Washed Tee — Charcoal',
        imageUrl: '/assets/drop/linox-vintage-washed-tee-charcoal-front.webp',
      })
    ).toEqual({
      dept: 'clothing',
      cat: 'shirts',
      index: 3,
      colorwayKey: 'washed-charcoal',
    });

    expect(
      resolveStoreCollectionTarget(categories, shelfCatalog, {
        dept: 'clothing',
        itemName: 'LINØX Beyond the Limit Star Tee — Pink',
        imageUrl: '/assets/drop/lookbook/beyond-the-limit-star-tee-soft-pink-front.webp',
      })
    ).toEqual({
      dept: 'clothing',
      cat: 'shirts',
      index: 4,
      colorwayKey: 'soft-pink',
    });

    expect(
      resolveStoreCollectionTarget(categories, shelfCatalog, {
        dept: 'clothing',
        itemName: 'LINØX Classic Carpenter Jorts — Black & Neon',
        imageUrl: '/assets/drop/lookbook/carpenter-jorts-classic-black-neon-front.webp',
      })
    ).toEqual({
      dept: 'clothing',
      cat: 'jorts',
      index: 2,
      colorwayKey: 'black-neon',
    });

    expect(
      resolveStoreCollectionTarget(categories, shelfCatalog, {
        dept: 'clothing',
        itemName: 'LINØX Cartoon Cap Tee — Washed Ash',
        imageUrl: '/assets/drop/lookbook/beyond-the-limit-cartoon-cap-tee-washed-ash-front.webp',
      })
    ).toEqual({
      dept: 'clothing',
      cat: 'shirts',
      index: 5,
      colorwayKey: 'washed-ash',
    });

    expect(
      resolveStoreCollectionTarget(categories, shelfCatalog, {
        dept: 'clothing',
        itemName: 'LINØX Slash Carpenter Jorts — Ash Grey',
        imageUrl: '/assets/drop/lookbook/carpenter-jorts-slash-ash-grey-front.webp',
      })
    ).toEqual({
      dept: 'clothing',
      cat: 'jorts',
      index: 3,
      colorwayKey: 'ash-grey',
    });

    expect(
      resolveStoreCollectionTarget(categories, shelfCatalog, {
        dept: 'caps',
        itemName: 'LINØX Washed Charcoal Bucket Hat',
        imageUrl: '/assets/drop/linox-washed-charcoal-bucket-hat.webp',
      })
    ).toEqual({
      dept: 'caps',
      index: 0,
    });

    expect(
      resolveStoreCollectionTarget(categories, shelfCatalog, {
        dept: 'bags',
        itemName: 'LINØX Camo Utility Crossbody',
        imageUrl: '/assets/drop/linox-camo-utility-crossbody.webp',
      })
    ).toEqual({
      dept: 'bags',
      index: 0,
    });
  });
});

describe('resolveGarmentGallery', () => {
  const item = {
    imageUrl: '/red-front.webp',
    backImageUrl: '/red-back.webp',
    images: ['/red-front.webp', '/red-back.webp', '/red-detail.webp'],
    colorways: [
      { key: 'red', label: 'Red', swatch: '#a00000', imageUrl: '/red-front.webp', backImageUrl: '/red-back.webp' },
      { key: 'navy', label: 'Navy', swatch: '#000040', imageUrl: '/navy-front.webp', backImageUrl: '/navy-back.webp' },
      { key: 'grey', label: 'Grey', swatch: '#808080', imageUrl: '/grey-front.webp' },
    ],
  };

  it('lists front, back, then extra photos without duplicates', () => {
    expect(resolveGarmentGallery(item, 'red')).toEqual([
      '/red-front.webp',
      '/red-back.webp',
      '/red-detail.webp',
    ]);
  });

  it('follows the selected colorway instead of showing another color', () => {
    expect(resolveGarmentGallery(item, 'navy')).toEqual(['/navy-front.webp', '/navy-back.webp']);
    expect(resolveGarmentGallery(item, 'grey')).toEqual([]);
  });

  it('uses the item photos when there are no colorways', () => {
    expect(resolveGarmentGallery({ imageUrl: '/a.webp', backImageUrl: '/b.webp' })).toEqual([
      '/a.webp',
      '/b.webp',
    ]);
    expect(resolveGarmentGallery({ imageUrl: '/a.webp' })).toEqual([]);
    expect(resolveGarmentGallery(undefined)).toEqual([]);
  });
});
