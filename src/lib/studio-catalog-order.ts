import type { MaisonProduct } from './maison-data';
import { normalizeLegacyProduct, type StudioProduct } from './studio-types';

/** A catalog product as stored in Firestore, with its display position. */
export interface StoredStudioProduct {
  order: number;
  product: StudioProduct;
}

/** Sort stored products by display position (lowest first). */
export function sortByOrder(docs: StoredStudioProduct[]): StoredStudioProduct[] {
  return [...docs].sort((a, b) => a.order - b.order);
}

/**
 * Built-in products missing from the store, positioned after the current last
 * product so the seeded order matches `MAISON_PRODUCTS`.
 */
export function missingBuiltinDocs(
  existing: StoredStudioProduct[],
  builtins: readonly MaisonProduct[],
  now: string
): StoredStudioProduct[] {
  const keys = new Set(existing.map((d) => d.product.key));
  let order = existing.reduce((max, d) => Math.max(max, d.order), -1);
  const out: StoredStudioProduct[] = [];
  for (const builtin of builtins) {
    if (keys.has(builtin.key)) continue;
    order += 1;
    out.push({ order, product: normalizeLegacyProduct(builtin, now) });
  }
  return out;
}

/** Position for a newly added product: ahead of everything (newest first). */
export function frontOrder(currentFirstOrder: number | undefined): number {
  return currentFirstOrder === undefined ? 0 : currentFirstOrder - 1;
}
