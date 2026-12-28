import { describe, expect, it } from 'vitest';
import { MAISON_PRODUCTS } from '@/lib/maison-data';
import {
  frontOrder,
  missingBuiltinDocs,
  sortByOrder,
  type StoredStudioProduct,
} from '@/lib/studio-catalog-order';
import { normalizeLegacyProduct } from '@/lib/studio-types';

const NOW = '2026-11-22T00:00:00.000Z';

function stored(order: number, key: string): StoredStudioProduct {
  const base = MAISON_PRODUCTS[0];
  return { order, product: { ...normalizeLegacyProduct(base, NOW), key, source: 'admin' } };
}

describe('catalog ordering', () => {
  it('seeds every built-in in MAISON_PRODUCTS order on an empty store', () => {
    const docs = missingBuiltinDocs([], MAISON_PRODUCTS, NOW);
    expect(docs.map((d) => d.product.key)).toEqual(MAISON_PRODUCTS.map((p) => p.key));
    expect(docs.map((d) => d.order)).toEqual(MAISON_PRODUCTS.map((_, i) => i));
  });

  it('only appends missing built-ins after the current last product', () => {
    const existing = [stored(-1, 'adm-new'), stored(5, MAISON_PRODUCTS[0].key)];
    const docs = missingBuiltinDocs(existing, MAISON_PRODUCTS.slice(0, 3), NOW);
    expect(docs.map((d) => d.product.key)).toEqual(MAISON_PRODUCTS.slice(1, 3).map((p) => p.key));
    expect(docs.map((d) => d.order)).toEqual([6, 7]);
  });

  it('places new products first and sorts by order', () => {
    expect(frontOrder(undefined)).toBe(0);
    expect(frontOrder(-2)).toBe(-3);
    const sorted = sortByOrder([stored(3, 'c'), stored(-1, 'a'), stored(0, 'b')]);
    expect(sorted.map((d) => d.product.key)).toEqual(['a', 'b', 'c']);
  });

  it('does not re-seed tombstoned built-in products', () => {
    const tombstoned: StoredStudioProduct = {
      order: 0,
      product: {
        ...normalizeLegacyProduct(MAISON_PRODUCTS[0], NOW),
        deleted: true,
        published: false,
      },
    };
    const docs = missingBuiltinDocs([tombstoned], MAISON_PRODUCTS.slice(0, 2), NOW);
    expect(docs.map((d) => d.product.key)).toEqual([MAISON_PRODUCTS[1].key]);
  });
});
