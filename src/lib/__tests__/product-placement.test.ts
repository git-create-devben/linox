import { describe, expect, it } from 'vitest';
import { priceCheckout } from '../checkout-pricing';
import { getDefaultHomePageConfig, normalizeHomePageConfig } from '../homepage-normalize';
import { ADMIN_PIECE_TYPE, resolveArrivals } from '../new-arrivals';
import {
  applyProductPlacements,
  normalizePlacements,
  placementUrl,
  togglePlacement,
} from '../product-placement';
import type { ProductPlacement, RunwayProduct } from '@/types/catalog';

function piece(showIn?: ProductPlacement[]): RunwayProduct {
  return {
    id: 'new-piece', name: 'New piece', vendor: 'LINØX', type: ADMIN_PIECE_TYPE,
    price: 20000, priceStr: '₦20,000', image: '/api/studio/assets/home/products/new.webp',
    w: 400, h: 480, sw: 160, sh: 192, legend: 'Size', sizes: ['M'],
    variants: [{ id: 990001, a: true, o: ['M'] }], url: '#new-arrivals',
    discountPct: 10, availablePieces: 2, ...(showIn ? { showIn } : {}),
  };
}

function configWith(showIn?: ProductPlacement[]) {
  const config = getDefaultHomePageConfig();
  config.runwayProducts['new-piece'] = piece(showIn);
  return config;
}

const arrivalKeys = (config: ReturnType<typeof configWith>) =>
  resolveArrivals(config.runwayProducts).map((option) => option.key);

describe('product placements', () => {
  it('keeps known values only and allows one cap category at a time', () => {
    expect(normalizePlacements(['caps:beanies', 'nope', 'new-arrivals'])).toEqual(['new-arrivals', 'caps:beanies']);
    expect(normalizePlacements(['nope'])).toBeUndefined();
    expect(togglePlacement(['caps:beanies'], 'caps:buckets')).toEqual(['caps:buckets']);
    expect(togglePlacement(['clothing:shirts'], 'clothing:hoodies')).toEqual(['clothing:shirts', 'clothing:hoodies']);
    expect(togglePlacement(['new-arrivals'], 'new-arrivals')).toEqual([]);
    expect(placementUrl(['new-arrivals', 'clothing:shirts'])).toBe('#store-clothing');
  });

  it('survives saving', () => {
    const saved = normalizeHomePageConfig(configWith(['clothing:hoodies']));
    expect(saved.runwayProducts['new-piece'].showIn).toEqual(['clothing:hoodies']);
  });

  it('shows the piece only where it was assigned, without changing the saved config', () => {
    const config = configWith(['clothing:hoodies', 'clothing:shirts', 'caps:beanies']);
    const before = JSON.stringify(config);
    const shown = applyProductPlacements(config);
    expect(JSON.stringify(config)).toBe(before);
    for (const key of ['hoodies', 'shirts'] as const) {
      const items = shown.railCategories[key].items;
      expect(items[0].name).toBe('New piece');
      expect(new Set(items.map((item) => item.spriteIndex)).size).toBe(items.length);
    }
    expect(shown.railCategories.jorts).toEqual(config.railCategories.jorts);
    expect(shown.shelfProducts.caps[0]).toMatchObject({ id: 'new-piece', subCat: 'beanies' });
    expect(arrivalKeys(shown)).not.toContain('new-piece');
  });

  it('defaults to New Arrivals for pieces saved before placements existed', () => {
    const config = configWith();
    expect(applyProductPlacements(config)).toBe(config);
    expect(arrivalKeys(config)).toContain('new-piece');
  });

  it('sells a placed piece from its one record, sharing price and stock', () => {
    const config = configWith(['new-arrivals', 'clothing:hoodies']);
    const variantId = applyProductPlacements(config).railCategories.hoodies.items[0].variants![0].id;
    const buy = (quantity: number) =>
      priceCheckout([{ type: 'runway', variantId, quantity }], { ...config, studioProducts: {} });
    const ok = buy(2);
    expect(ok.ok && ok.value.subtotal).toBe(36000);
    expect(buy(3).ok).toBe(false);
  });
});
