import type { HomeShelfMap } from '@/types/homepage';
import type {
  RailCategory,
  RailCategoryKey,
  RailColorVariant,
  RunwayLook,
  RunwayProduct,
} from '@/types/catalog';
import type { OrderItem } from '@/types/orders';
import { RAIL_COLORWAYS, RAIL_SIZES } from '@/components/rail/rail-constants';
import { SHELF_DEPT_SIZES } from '@/components/rail/rail-store-data';
import { getDiscountedPrice, nairaToKobo } from '@/lib/money';
import { isItemSoldOut, isSizeAvailableForItem } from '@/lib/product-availability';
import { computeRunwayBundleDiscount } from '@/lib/runway-bundle';

/**
 * Server-side cart pricing. The browser only says WHAT is in the bag;
 * every price comes from our own catalog here.
 */

export const MAX_CHECKOUT_LINES = 40;
export const MAX_LINE_QUANTITY = 20;

export type CheckoutLine =
  | { type: 'runway'; variantId: number; quantity: number }
  | { type: 'studio'; key: string; quantity: number }
  | { type: 'rail'; id: string; size: string; colorway: string; spriteIndex: number; quantity: number }
  | { type: 'shelf'; id: string; size: string; colorway: string; quantity: number };

export interface PricingStudioProduct {
  key: string;
  name: string;
  price: number;
  storeLabel: string;
  imageUrl?: string;
  published: boolean;
  discountPct?: number;
  availablePieces?: number;
  archived?: boolean;
}

export interface PricingCatalog {
  runwayProducts: Record<string, RunwayProduct>;
  railCategories: Record<RailCategoryKey, RailCategory>;
  shelfProducts: HomeShelfMap;
  studioProducts: Record<string, PricingStudioProduct>;
  runwayLooks?: RunwayLook[];
  bundleDiscountPct?: number;
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; message: string };

const SHORT_TEXT_RE = /^[\p{L}\p{N} ./_-]{1,32}$/u;
const KEY_RE = /^[A-Za-z0-9._-]{1,120}$/;
// Rail/shelf bag ids embed the size and colorway label (e.g. "S/M", "CREAM / BLACK").
const BAG_ID_RE = /^[A-Za-z0-9 ._/-]{1,160}$/;

function parseQuantity(val: unknown): number | null {
  if (typeof val !== 'number') return null;
  const n = val;
  if (!Number.isInteger(n) || n < 1 || n > MAX_LINE_QUANTITY) return null;
  return n;
}

function parseShortText(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const t = val.trim();
  return SHORT_TEXT_RE.test(t) ? t : null;
}

/** Validate the untrusted checkout payload. Rejects anything malformed instead of guessing. */
export function parseCheckoutLines(raw: unknown): ParseResult<CheckoutLine[]> {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, message: 'Your bag is empty.' };
  }
  if (raw.length > MAX_CHECKOUT_LINES) {
    return { ok: false, message: `You can check out up to ${MAX_CHECKOUT_LINES} items at once.` };
  }
  const lines: CheckoutLine[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') return { ok: false, message: 'Invalid bag item.' };
    const e = entry as Record<string, unknown>;
    const quantity = parseQuantity(e.quantity);
    if (quantity === null) return { ok: false, message: 'Invalid item quantity.' };

    switch (e.type) {
      case 'runway': {
        if (!Number.isSafeInteger(e.variantId)) return { ok: false, message: 'Invalid bag item.' };
        lines.push({ type: 'runway', variantId: e.variantId as number, quantity });
        break;
      }
      case 'studio': {
        if (typeof e.key !== 'string' || !KEY_RE.test(e.key)) {
          return { ok: false, message: 'Invalid bag item.' };
        }
        lines.push({ type: 'studio', key: e.key, quantity });
        break;
      }
      case 'rail':
      case 'shelf': {
        const size = parseShortText(e.size);
        const colorway = parseShortText(e.colorway);
        if (typeof e.id !== 'string' || !BAG_ID_RE.test(e.id) || !size || !colorway) {
          return { ok: false, message: 'Invalid bag item.' };
        }
        if (e.type === 'rail') {
          const spriteIndex = Number(e.spriteIndex);
          if (!Number.isInteger(spriteIndex) || spriteIndex < 0 || spriteIndex > 99) {
            return { ok: false, message: 'Invalid bag item.' };
          }
          lines.push({ type: 'rail', id: e.id, size, colorway, spriteIndex, quantity });
        } else {
          lines.push({ type: 'shelf', id: e.id, size, colorway, quantity });
        }
        break;
      }
      default:
        return { ok: false, message: 'Invalid bag item.' };
    }
  }
  return { ok: true, value: lines };
}

/** Parse display prices like "₦82,000" or "82000" into naira. */
export function parsePriceString(priceStr: string): number {
  const num = Number(priceStr.replace(/[^0-9.]/g, ''));
  return Number.isFinite(num) ? num : 0;
}

export interface PricedCheckout {
  items: OrderItem[];
  /** Naira (after any bundle discount). */
  subtotal: number;
  /** Exact integer amount to charge, in kobo. */
  amountKobo: number;
  /** Bundle savings deducted in naira, if any. */
  bundleDiscountNaira: number;
}

function unavailable(name?: string): ParseResult<PricedCheckout> {
  return {
    ok: false,
    message: name
      ? `${name} is no longer available. Remove it from your bag and try again.`
      : 'Some items in your bag are no longer available. Refresh the page and try again.',
  };
}

/**
 * True when the size is one the storefront shows for this item and it can be bought.
 * A product's own `sizes` list replaces the default sizes of its department.
 */
function isSizeOffered(
  size: string,
  item: { sizes?: readonly string[]; availableSizes?: readonly string[] },
  defaultSizes: readonly string[]
): boolean {
  const listedSizes = item.sizes?.length ? item.sizes : defaultSizes;
  return (item.availableSizes ?? listedSizes).includes(size) && isSizeAvailableForItem(size, item);
}

/** Find a colour by label or key. Bags hold either one in upper case. */
function findColorway<T extends { key: string; label: string }>(
  colorways: readonly T[],
  requested: string
): T | undefined {
  const wanted = requested.toUpperCase();
  return colorways.find(
    (cw) => cw.label.toUpperCase() === wanted || cw.key.toUpperCase() === wanted
  );
}

/**
 * Match the browser's colour to one the product offers. The returned label is always
 * our own text, never the customer's. Returns null when the colour is not offered.
 */
function resolveColorway(
  requested: string,
  colorways: readonly RailColorVariant[] | undefined,
  catalog: PricingCatalog
): { label: string; imageUrl?: string } | null {
  if (colorways?.length) return findColorway(colorways, requested) ?? null;

  // Products with no colours of their own are sold in the house colours.
  const houseColorway = findColorway(RAIL_COLORWAYS, requested);
  if (houseColorway) return { label: houseColorway.label };

  // The storefront keeps one colour state for the whole store, so a bag can hold the
  // colour of the last product viewed. The shopper was shown the first house colour.
  const isLeftover = [
    ...Object.values(catalog.railCategories).flatMap((category) => category.items),
    ...Object.values(catalog.shelfProducts).flat(),
  ].some((product) => findColorway(product.colorways ?? [], requested));
  return isLeftover ? { label: RAIL_COLORWAYS[0].label } : null;
}

/** Price every line from the catalog. Fails if any item is unknown, unavailable or free. */
export function priceCheckout(lines: CheckoutLine[], catalog: PricingCatalog): ParseResult<PricedCheckout> {
  const variantIndex = new Map<number, { product: RunwayProduct; available: boolean; label: string }>();
  for (const product of Object.values(catalog.runwayProducts)) {
    for (const variant of product.variants ?? []) {
      variantIndex.set(variant.id, { product, available: variant.a, label: variant.o.join(' / ') });
    }
  }

  const items: OrderItem[] = [];
  const runwayProductCounts = new Map<string, number>();
  const stockTracker = new Map<string, { requested: number; available: number; name: string }>();
  let amountKobo = 0;

  const trackStock = (key: string, name: string, available: number | undefined, qty: number) => {
    if (typeof available !== 'number') return;
    const prev = stockTracker.get(key);
    stockTracker.set(key, {
      requested: (prev?.requested ?? 0) + qty,
      available,
      name,
    });
  };

  for (const line of lines) {
    let item: OrderItem;
    switch (line.type) {
      case 'runway': {
        const found = variantIndex.get(line.variantId);
        if (!found) return unavailable();
        if (found.product.archived || isItemSoldOut(found.product)) return unavailable(found.product.name);
        if (!found.available) return unavailable(`${found.product.name} (${found.label})`);
        trackStock(
          `runway:${found.product.id}`,
          found.product.name,
          found.product.availablePieces,
          line.quantity
        );
        runwayProductCounts.set(
          found.product.id,
          (runwayProductCounts.get(found.product.id) ?? 0) + line.quantity
        );
        item = {
          id: `rw-${line.variantId}`,
          name: found.product.name,
          size: found.label,
          category: found.product.type,
          quantity: line.quantity,
          price: getDiscountedPrice(found.product.price, found.product.discountPct),
          imageUrl: found.product.image,
        };
        break;
      }
      case 'studio': {
        const product = catalog.studioProducts[line.key];
        if (!product || !product.published || product.archived) return unavailable(product?.name);
        if (typeof product.availablePieces === 'number' && product.availablePieces <= 0) {
          return unavailable(product.name);
        }
        trackStock(
          `studio:${product.key}`,
          product.name,
          product.availablePieces,
          line.quantity
        );
        item = {
          id: `studio-${product.key}`,
          name: product.name,
          category: product.storeLabel,
          quantity: line.quantity,
          price: getDiscountedPrice(product.price, product.discountPct),
          imageUrl: product.imageUrl,
        };
        break;
      }
      case 'rail': {
        // Rail bag ids look like `${categoryKey}-${spriteIndex}-${size}-${colorway}`.
        const catKey = line.id.split('-')[0] as RailCategoryKey;
        const category = Object.prototype.hasOwnProperty.call(catalog.railCategories, catKey)
          ? catalog.railCategories[catKey]
          : undefined;
        const railItem =
          category?.items.find((it) => it.spriteIndex === line.spriteIndex) ??
          category?.items[line.spriteIndex];
        if (!category || !railItem) return unavailable();
        if (railItem.archived || isItemSoldOut(railItem)) return unavailable(railItem.name);
        if (!isSizeOffered(line.size, railItem, RAIL_SIZES)) {
          return unavailable(`${railItem.name} (${line.size})`);
        }
        const colorway = resolveColorway(line.colorway, railItem.colorways, catalog);
        if (!colorway) return unavailable(`${railItem.name} (${line.colorway})`);
        trackStock(
          `rail:${catKey}:${railItem.spriteIndex}`,
          railItem.name,
          railItem.availablePieces,
          line.quantity
        );
        item = {
          id: `rail-${catKey}-${line.spriteIndex}-${line.size}-${colorway.label}`,
          name: railItem.name,
          size: line.size,
          category: category.label,
          quantity: line.quantity,
          price: getDiscountedPrice(parsePriceString(railItem.price), railItem.discountPct),
          imageUrl: colorway.imageUrl ?? railItem.imageUrl,
        };
        break;
      }
      case 'shelf': {
        // Shelf bag ids look like `${productId}-${size}-${colorway}`.
        const suffix = `-${line.size}-${line.colorway}`;
        if (!line.id.endsWith(suffix)) return unavailable();
        const productId = line.id.slice(0, -suffix.length);
        const product = [
          ...catalog.shelfProducts.caps,
          ...catalog.shelfProducts.bags,
          ...catalog.shelfProducts.shoes,
        ].find((p) => p.id === productId);
        if (!product) return unavailable();
        if (product.archived || isItemSoldOut(product)) return unavailable(product.name);
        if (!isSizeOffered(line.size, product, SHELF_DEPT_SIZES[product.dept])) {
          return unavailable(`${product.name} (${line.size})`);
        }
        const colorway = resolveColorway(line.colorway, product.colorways, catalog);
        if (!colorway) return unavailable(`${product.name} (${line.colorway})`);
        trackStock(
          `shelf:${product.id}`,
          product.name,
          product.availablePieces,
          line.quantity
        );
        item = {
          id: `shelf-${product.id}-${line.size}-${colorway.label}`,
          name: product.name,
          size: line.size,
          category: product.dept.charAt(0).toUpperCase() + product.dept.slice(1),
          quantity: line.quantity,
          price: getDiscountedPrice(product.price, product.discountPct),
          imageUrl: colorway.imageUrl ?? product.imageUrl,
        };
        break;
      }
    }

    if (!Number.isFinite(item.price) || item.price <= 0) return unavailable(item.name);
    items.push(item);
    amountKobo += nairaToKobo(item.price) * item.quantity;
  }

  for (const entry of stockTracker.values()) {
    if (entry.requested > entry.available) {
      return {
        ok: false,
        message: `Only ${entry.available} ${entry.available === 1 ? 'piece' : 'pieces'} of ${entry.name} available. Reduce the quantity in your bag and try again.`,
      };
    }
  }

  if (items.length === 0 || amountKobo <= 0) return { ok: false, message: 'Your bag is empty.' };

  const bundle = computeRunwayBundleDiscount({
    runwayLooks: catalog.runwayLooks,
    runwayProducts: catalog.runwayProducts,
    productQuantities: runwayProductCounts,
    bundleDiscountPct: catalog.bundleDiscountPct,
  });
  const appliedDiscountKobo = Math.min(bundle.discountKobo, Math.max(0, amountKobo - 100));
  const finalAmountKobo = amountKobo - appliedDiscountKobo;

  return {
    ok: true,
    value: {
      items,
      subtotal: finalAmountKobo / 100,
      amountKobo: finalAmountKobo,
      bundleDiscountNaira: appliedDiscountKobo / 100,
    },
  };
}
