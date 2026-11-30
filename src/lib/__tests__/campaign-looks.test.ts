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
});
