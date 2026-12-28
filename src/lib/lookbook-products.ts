import {
  findProductRefByName,
  getStoreProduct,
  storeProductPrice,
  type StoreProduct,
  type StoreProductSource,
} from '@/lib/store-products';
import type { LookbookEntry, LookbookGarmentTag } from '@/types/lookbook';

/** The product a piece points at: the admin's choice, or a match on its name if none was made. */
export function resolvePieceRef(
  source: StoreProductSource,
  piece: LookbookGarmentTag
): string | null {
  const ref = piece.productRef ?? findProductRefByName(source, piece.label);
  return ref && getStoreProduct(source, ref) ? ref : null;
}

/**
 * Attach the live product to each piece, and collect those products for the popup.
 * Pieces that are gone from the store or have no price yet keep their name but no link.
 */
export function linkLookbookPieces(
  entries: LookbookEntry[],
  source: StoreProductSource
): { entries: LookbookEntry[]; products: StoreProduct[] } {
  const products = new Map<string, StoreProduct>();
  const linked = entries.map((entry) => ({
    ...entry,
    pieces: entry.pieces.map(({ label, ...piece }): LookbookGarmentTag => {
      const ref = resolvePieceRef(source, { label, ...piece });
      const product = ref ? getStoreProduct(source, ref) : null;
      if (!ref || !product || storeProductPrice(product) <= 0) return { label };
      products.set(product.ref, product);
      return { label, productRef: ref };
    }),
  }));
  return { entries: linked, products: [...products.values()] };
}
