/** How the product editor turns its stock and size choices into saved fields. */
import { normalizeAvailablePieces, normalizeAvailableSizes } from '@/lib/product-availability';
import type { RunwayProduct } from '@/types/catalog';

export type StockMode = 'in' | 'count' | 'out';

export const DEFAULT_CLOTHING_SIZES: readonly string[] = ['S', 'M', 'L', 'XL'];

interface SizedProduct {
  sizes?: readonly string[];
  availableSizes?: readonly string[];
  variants?: RunwayProduct['variants'];
}

/** The sizes a saved product is sold in. */
export function soldSizes(saved: SizedProduct, fallback: readonly string[]): string[] {
  return saved.sizes?.length ? [...saved.sizes] : [...fallback];
}

/** Sizes sold but out of stock right now. Runway pieces keep this on their variants. */
export function offSizesOf(saved: SizedProduct, sizes: string[], isRunway: boolean): string[] {
  return isRunway
    ? sizes.filter((size) => (saved.variants ?? []).some((v) => v.o[0] === size && !v.a))
    : sizes.filter((size) => saved.availableSizes?.includes(size) === false);
}

/** Set the sold out flag and piece count. Off values are removed, not saved as false. */
export function applyStock<T extends { soldOut?: boolean; availablePieces?: number }>(
  item: T,
  stock: StockMode,
  pieces: string | number,
  allSizesOff: boolean
): T {
  const next: T = { ...item };
  if (stock === 'out' || allSizesOff) next.soldOut = true;
  else delete next.soldOut;
  if (stock === 'out') next.availablePieces = 0;
  else if (stock === 'count') next.availablePieces = normalizeAvailablePieces(pieces);
  else delete next.availablePieces;
  return next;
}

/** Rail and shelf products list the sizes still available, only when some are off. */
export function withAvailableSizes<T extends { availableSizes?: string[] }>(
  item: T,
  sizes: string[],
  offSizes: string[]
): T {
  const next: T = { ...item };
  const available = normalizeAvailableSizes(
    sizes.filter((size) => !offSizes.includes(size)),
    sizes
  );
  if (available) next.availableSizes = available;
  else delete next.availableSizes;
  return next;
}

/** Every runway variant id. Checkout and stock find a product by these, so none may repeat. */
export function variantIds(products: Record<string, RunwayProduct>): number[] {
  return Object.values(products).flatMap((product) => (product.variants ?? []).map((v) => v.id));
}

/** Keep saved variant ids, since bags and orders refer to them. New ids avoid `reservedIds`. */
export function buildVariants(
  sizes: string[],
  offSizes: string[],
  existing: RunwayProduct['variants'] = [],
  reservedIds: readonly number[] = []
): RunwayProduct['variants'] {
  const bySize = new Map(existing.map((variant) => [variant.o[0], variant]));
  const usedIds = new Set([...reservedIds, ...existing.map((variant) => variant.id)]);
  let nextId = Date.now() * 100;
  return sizes.map((size) => {
    const a = !offSizes.includes(size);
    const saved = bySize.get(size);
    if (saved) return { ...saved, a };
    while (usedIds.has(nextId)) nextId += 1;
    usedIds.add(nextId);
    return { id: nextId, a, o: [size] };
  });
}
