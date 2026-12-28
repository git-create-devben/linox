import type { AddRailItemPayload } from '@/context/StylingBagContext';
import { RAIL_SIZES } from '@/components/rail/rail-constants';
import { STORE_DEPARTMENTS, type ShelfProduct } from '@/components/rail/rail-store-data';
import { parseNairaPrice } from '@/lib/catalog-price-sync';
import { resolveStoreCollectionTarget } from '@/lib/collection-gallery';
import { clampDiscountPct, formatMoney, getDiscountedPrice } from '@/lib/money';
import type {
  RailCategoryKey,
  RailColorVariant,
  RailItem,
  RunwayProduct,
} from '@/types/catalog';
import type { HomePageConfig } from '@/types/homepage';

/**
 * One way to point at any product in the store, wherever it is saved.
 * A ref is `rail:<category>:<spriteIndex>`, `shelf:<id>` or `runway:<id>`,
 * with `#<colorway key>` on the end when it means one colour.
 */
export type StoreProduct =
  | { kind: 'rail'; ref: string; cat: RailCategoryKey; categoryLabel: string; item: RailItem }
  | { kind: 'shelf'; ref: string; item: ShelfProduct }
  | { kind: 'runway'; ref: string; item: RunwayProduct };

export type StoreProductSource = Pick<
  HomePageConfig,
  'railCategories' | 'shelfProducts' | 'runwayProducts'
>;

export interface StoreProductOption {
  ref: string;
  group: string;
  label: string;
}

/** Jorts come before trousers so items hung on both rails resolve to the jorts one. */
const RAIL_ORDER: readonly RailCategoryKey[] = [
  'shirts',
  'jorts',
  'trousers',
  'hoodies',
  'tracksuits',
  'outerwear',
];

export function splitProductRef(ref: string): { productRef: string; colorwayKey?: string } {
  const at = ref.indexOf('#');
  return at < 0
    ? { productRef: ref }
    : { productRef: ref.slice(0, at), colorwayKey: ref.slice(at + 1) };
}

const withColorway = (productRef: string, colorwayKey?: string) =>
  colorwayKey ? `${productRef}#${colorwayKey}` : productRef;

export function getStoreProduct(source: StoreProductSource, ref: string): StoreProduct | null {
  const { productRef } = splitProductRef(ref);
  const [kind, ...rest] = productRef.split(':');
  if (kind === 'rail') {
    const cat = rest[0] as RailCategoryKey;
    const category = RAIL_ORDER.includes(cat) ? source.railCategories[cat] : undefined;
    const item = category?.items.find((it) => String(it.spriteIndex) === rest[1]);
    return category && item
      ? { kind, ref: productRef, cat, categoryLabel: category.label, item }
      : null;
  }
  const id = rest.join(':');
  if (kind === 'shelf') {
    const item = source.shelfProducts.caps.find((it) => it.id === id);
    return item ? { kind, ref: productRef, item } : null;
  }
  if (kind === 'runway') {
    const item = Object.values(source.runwayProducts).find((it) => it.id === id);
    return item ? { kind, ref: productRef, item } : null;
  }
  return null;
}

/** Find the product a name refers to, including the colour when the name carries one. */
export function findProductRefByName(source: StoreProductSource, name: string): string | null {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return null;
  // Campaign pieces are named differently on the rail, but share the same photo.
  const runway = Object.values(source.runwayProducts).find(
    (it) => it.name.trim().toLowerCase() === wanted
  );
  for (const dept of ['clothing', 'caps'] as const) {
    const target = resolveStoreCollectionTarget(source.railCategories, source.shelfProducts, {
      dept,
      itemName: name,
      imageUrl: runway?.image,
    });
    if (target?.dept === 'clothing') {
      const item = source.railCategories[target.cat].items[target.index];
      return withColorway(`rail:${target.cat}:${item.spriteIndex}`, target.colorwayKey);
    }
    if (target) return `shelf:${source.shelfProducts.caps[target.index].id}`;
  }
  return runway ? `runway:${runway.id}` : null;
}

export const storeProductPrice = (product: StoreProduct): number =>
  parseNairaPrice(product.item.price);

export const storeProductColorways = (product: StoreProduct): readonly RailColorVariant[] =>
  product.kind === 'runway' ? [] : (product.item.colorways ?? []);

export const storeProductImage = (product: StoreProduct): string | undefined =>
  product.kind === 'runway' ? product.item.image : product.item.imageUrl;

export function storeProductSizes(product: StoreProduct): readonly string[] {
  if (product.item.sizes?.length) return product.item.sizes;
  const dept = product.kind === 'shelf' ? product.item.dept : 'clothing';
  return STORE_DEPARTMENTS.find((d) => d.key === dept)?.sizes ?? RAIL_SIZES;
}

/** Every product an admin can link to, one entry per colour, grouped by where it is sold. */
export function listStoreProductOptions(source: StoreProductSource): StoreProductOption[] {
  const options: StoreProductOption[] = [];
  const seen = new Set<string>();

  const add = (product: StoreProduct | null, group: string) => {
    if (!product || seen.has(product.item.name)) return;
    seen.add(product.item.name);
    const unpriced = storeProductPrice(product) > 0 ? '' : ' (no price yet)';
    const colorways = storeProductColorways(product);
    if (colorways.length === 0) {
      options.push({ ref: product.ref, group, label: `${product.item.name}${unpriced}` });
      return;
    }
    for (const cw of colorways) {
      const color = colorways.length > 1 ? `, ${cw.label}` : '';
      options.push({
        ref: withColorway(product.ref, cw.key),
        group,
        label: `${product.item.name}${color}${unpriced}`,
      });
    }
  };

  for (const cat of RAIL_ORDER) {
    const category = source.railCategories[cat];
    for (const item of category?.items ?? []) {
      add(getStoreProduct(source, `rail:${cat}:${item.spriteIndex}`), category.label);
    }
  }
  for (const item of source.shelfProducts.caps) {
    add(getStoreProduct(source, `shelf:${item.id}`), 'Caps');
  }
  for (const item of Object.values(source.runwayProducts)) {
    // Pieces that also hang on the rail are already listed there, with all their colours.
    const ref = `runway:${item.id}`;
    if (findProductRefByName(source, item.name) === ref) {
      add(getStoreProduct(source, ref), 'Other pieces');
    }
  }
  return options;
}

export type StoreBagLine =
  | { type: 'variant'; id: number }
  | { type: 'item'; payload: AddRailItemPayload };

/**
 * What to put in the bag for one size and colour. Checkout re-prices from these ids
 * (see checkout-pricing.ts), so every section must build them here.
 */
export function buildStoreBagLine(
  product: StoreProduct,
  size: string,
  colorwayKey?: string
): StoreBagLine | null {
  const variants = product.item.variants;
  if (variants?.length) {
    const variant = variants.find((v) => v.a && v.o[0] === size);
    return variant ? { type: 'variant', id: variant.id } : null;
  }
  if (product.kind === 'runway') return null;

  const { item } = product;
  const cw = item.colorways?.find((c) => c.key === colorwayKey) ?? item.colorways?.[0];
  const colorway = (cw?.label ?? 'BLACK').toUpperCase();
  const basePrice = storeProductPrice(product);
  const listPriceStr = product.kind === 'rail' ? product.item.price : product.item.priceStr;
  const discountPct = clampDiscountPct(item.discountPct);
  const price = getDiscountedPrice(basePrice, discountPct);
  const hasDiscount = discountPct > 0 && basePrice > 0;
  const base =
    product.kind === 'rail' ? `${product.cat}-${product.item.spriteIndex}` : product.item.id;
  const dept = product.kind === 'shelf' ? product.item.dept : '';

  return {
    type: 'item',
    payload: {
      id: `${base}-${size}-${colorway}`,
      name: item.name,
      category:
        product.kind === 'rail'
          ? product.categoryLabel
          : dept.charAt(0).toUpperCase() + dept.slice(1),
      priceStr: hasDiscount ? formatMoney(price) : listPriceStr,
      originalPriceStr: hasDiscount ? listPriceStr : undefined,
      discountPct: hasDiscount ? discountPct : undefined,
      maxQuantity: item.availablePieces,
      price,
      size,
      colorway,
      spriteIndex: product.kind === 'rail' ? product.item.spriteIndex : 0,
      imageUrl: cw?.imageUrl ?? item.imageUrl,
      sourceType: product.kind,
    },
  };
}
