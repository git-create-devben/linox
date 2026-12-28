import { describe, expect, it } from 'vitest';
import { buildCampaignCatalog } from '../campaign-looks';
import { RAIL_CATEGORIES } from '../catalog';

describe('campaign product connections', () => {
  it('gives all six looks real product pins and size variants, without prototype garments', () => {
    const config = buildCampaignCatalog([], {}, RAIL_CATEGORIES);
    expect(config.looks).toHaveLength(6);
    const variants = Object.values(config.runwayProducts).flatMap((p) => p.variants.map((v) => v.id));
    expect(new Set(variants).size).toBe(variants.length);
    for (const look of config.looks) {
      expect(look.pose).not.toBe('crouching');
      expect(look.framing).not.toBe('portrait');
      expect(look.pins.length).toBe(look.outfitPieces!.length);
      look.pins.forEach((pin, index) => {
        const product = config.runwayProducts[pin.productId];
        expect(product.image).toBe(look.outfitPieces![index].image);
        expect(product.variants.length).toBeGreaterThan(0);
        expect(product.price).toBe(0);
      });
    }
    expect(Object.values(config.railCategories).flatMap((c) => c.items).every((p) => p.imageUrl)).toBe(true);
  });

  it('preserves admin prices, availability, variants and hotspot positions', () => {
    const first = buildCampaignCatalog([], {}, RAIL_CATEGORIES);
    const pin = first.looks[0].pins[0];
    const product = { ...first.runwayProducts[pin.productId], price: 42000, priceStr: '₦42,000', soldOut: true };
    first.looks[0].pins[0] = { ...pin, x: 34, y: 41 };
    const next = buildCampaignCatalog(first.looks, { [product.id]: product }, RAIL_CATEGORIES);
    expect(next.runwayProducts[product.id]).toEqual(product);
    expect(next.looks[0].pins[0]).toEqual({ ...pin, x: 34, y: 41 });
  });

  it('fills zero-priced campaign and tracksuit products from aliased rail items', () => {
    const rails = {
      ...RAIL_CATEGORIES,
      shirts: {
        ...RAIL_CATEGORIES.shirts,
        items: [
          {
            name: 'LINØX Illustrated Rib Tank',
            price: '₦8,000',
            spriteIndex: 0,
            imageUrl: '/assets/drop/collection/campaign-illustrated-rib-tank.webp',
          },
        ],
      },
      tracksuits: {
        ...RAIL_CATEGORIES.tracksuits,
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
    };
    const zeroProducts = {
      'campaign-white-graphic-tank': {
        id: 'campaign-white-graphic-tank',
        name: 'LINØX Illustrated Rib Tank',
        vendor: 'LINØX',
        type: 'LINØX Collection',
        price: 0,
        priceStr: '₦0',
        image: '/assets/campaign/pieces/white-graphic-tank.webp',
        w: 400, h: 500, sw: 160, sh: 200,
        legend: 'Size',
        sizes: ['S', 'M', 'L', 'XL'],
        variants: [{ id: 79000000000100, a: true, o: ['M'] }],
        url: '#store-clothing',
      },
    };
    const built = buildCampaignCatalog([], zeroProducts, rails);
    expect(built.runwayProducts['campaign-white-graphic-tank'].price).toBe(8000);
    expect(built.runwayProducts['campaign-white-graphic-tank'].priceStr).toBe('₦8,000');
    expect(built.runwayProducts['linox-tracksuit-black-crimson'].price).toBe(145000);
    expect(built.runwayProducts['linox-tracksuit-rust-black'].price).toBe(175000);
  });

  it('keeps pieces added or re-photographed in the admin', () => {
    const upload = '/api/studio/assets/home/products/new-1a2b3c4d.webp?v=1';
    const base = {
      vendor: 'LINØX', type: 'LINØX Collection', price: 5000, priceStr: '₦5,000',
      w: 400, h: 480, sw: 160, sh: 192, legend: 'Size', sizes: ['M'],
      variants: [{ id: 58000000000001, a: true, o: ['M'] }], url: '#store-clothing',
    };
    const added = { ...base, id: 'new-piece', name: 'New piece', type: 'Admin curated piece', image: upload };
    const rephotographed = {
      ...base, id: 'campaign-white-graphic-tank', name: 'Tank', image: upload,
    };
    const railItem = { name: 'Uploaded shirt', price: '₦9,000', spriteIndex: 79, imageUrl: upload };
    const stored = { [added.id]: added, [rephotographed.id]: rephotographed };
    const rails = {
      ...RAIL_CATEGORIES,
      shirts: { ...RAIL_CATEGORIES.shirts, items: [railItem, ...RAIL_CATEGORIES.shirts.items] },
    };

    const built = buildCampaignCatalog([], stored, rails);
    expect(built.runwayProducts['new-piece']).toEqual(added);
    expect(built.runwayProducts['campaign-white-graphic-tank'].image).toBe(upload);
    expect(built.railCategories.shirts.items[0]).toEqual(railItem);

    const afterDelete = buildCampaignCatalog([], stored, rails, ['new-piece']);
    expect(afterDelete.runwayProducts['new-piece']).toBeUndefined();
  });
});
