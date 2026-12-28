import { getDiscountedPrice, nairaToKobo } from '@/lib/money';
import { isItemSoldOut } from '@/lib/product-availability';
import type { RunwayLook, RunwayProduct } from '@/types/catalog';

export interface RunwayBundleDiscountInput {
  runwayLooks?: readonly RunwayLook[];
  runwayProducts: Record<string, RunwayProduct>;
  /** Map of RunwayProduct.id -> total quantity currently in the bag. */
  productQuantities: Map<string, number>;
  bundleDiscountPct?: number;
}

export interface RunwayBundleDiscountResult {
  discountKobo: number;
  discountNaira: number;
  matchedLookNames: string[];
}

/**
 * Compute exact integer kobo savings for complete Runway look bundles present in a bag.
 * A bundle applies only when a look has at least 2 buyable (in-stock, positive-price)
 * pinned pieces and every one of those pieces is present in the bag. Consumes quantities
 * per look so a single piece cannot unlock discounts across multiple looks at once.
 */
export function computeRunwayBundleDiscount(
  input: RunwayBundleDiscountInput
): RunwayBundleDiscountResult {
  const safePct =
    typeof input.bundleDiscountPct === 'number' && Number.isFinite(input.bundleDiscountPct)
      ? Math.max(0, Math.min(80, Math.round(input.bundleDiscountPct)))
      : 0;

  if (safePct <= 0 || !input.runwayLooks?.length || input.productQuantities.size === 0) {
    return { discountKobo: 0, discountNaira: 0, matchedLookNames: [] };
  }

  const remaining = new Map(input.productQuantities);
  let discountKobo = 0;
  const matchedLookNames: string[] = [];

  for (const look of input.runwayLooks) {
    const required = new Map<string, number>();
    let buyablePins = 0;
    let setKobo = 0;

    for (const pin of look.pins ?? []) {
      const prod = input.runwayProducts[pin.productId];
      if (!prod || prod.archived || isItemSoldOut(prod)) {
        continue;
      }
      const unitPrice = getDiscountedPrice(prod.price, prod.discountPct);
      if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
        continue;
      }
      buyablePins += 1;
      setKobo += nairaToKobo(unitPrice);
      required.set(prod.id, (required.get(prod.id) ?? 0) + 1);
    }

    if (buyablePins < 2 || setKobo <= 0) continue;

    let sets = Infinity;
    for (const [prodId, need] of required.entries()) {
      const have = remaining.get(prodId) ?? 0;
      sets = Math.min(sets, Math.floor(have / need));
    }
    if (!Number.isFinite(sets) || sets <= 0) continue;

    for (const [prodId, need] of required.entries()) {
      remaining.set(prodId, (remaining.get(prodId) ?? 0) - sets * need);
    }

    discountKobo += Math.round(setKobo * sets * (safePct / 100));
    matchedLookNames.push(look.name);
  }

  return {
    discountKobo,
    discountNaira: discountKobo / 100,
    matchedLookNames,
  };
}
