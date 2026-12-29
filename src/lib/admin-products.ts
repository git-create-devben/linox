import { ORDER_STAGES, type LinoxOrder, type OrderStatus } from '@/types/orders';
import { SHELF_DEPT_SIZES, type ShelfProduct } from '@/components/rail/rail-store-data';
import { parseNairaPrice } from '@/lib/catalog-price-sync';
import { clampDiscountPct, formatMoney } from '@/lib/money';
import { ADMIN_PIECE_TYPE, arrivalProductId, NEW_ARRIVALS } from '@/lib/new-arrivals';
import { isItemSoldOut } from '@/lib/product-availability';
import { DEFAULT_PLACEMENTS, PLACEMENT_GROUPS } from '@/lib/product-placement';
import {
  applyStock,
  buildVariants,
  DEFAULT_CLOTHING_SIZES,
  offSizesOf,
  soldSizes,
  variantIds,
  withAvailableSizes,
  type StockMode,
} from '@/lib/product-editing';
import type { RailCategoryKey, RailItem, RunwayProduct } from '@/types/catalog';
import type { HomePageConfig } from '@/types/homepage';

export type ShelfDept = 'caps' | 'bags' | 'shoes';

/** Where a product is saved. The admin sees one list; the config keeps three. */
export type ProductRef =
  | { source: 'rail'; cat: RailCategoryKey; idx: number }
  | { source: 'shelf'; dept: ShelfDept; idx: number }
  | { source: 'runway'; id: string };

export interface AdminProductRow {
  key: string;
  ref: ProductRef;
  name: string;
  image?: string;
  /** Filter keys this product answers to, e.g. `clothing` and `clothing:shirts`. */
  spots: string[];
  /** Spot names in plain words. Empty when shoppers cannot find it anywhere. */
  spotLabels: string[];
  price: number;
  discountPct: number;
  pieces?: number;
  soldOut: boolean;
  hidden: boolean;
  isNew: boolean;
}

export type ProductStatusFilter = 'all' | 'unpriced' | 'low' | 'soldout' | 'sale' | 'hidden';

export const LOW_STOCK_PIECES = 5;

const RAIL_LABELS: readonly { key: RailCategoryKey; label: string }[] = [
  { key: 'shirts', label: 'Shirts' },
  { key: 'trousers', label: 'Trousers' },
  { key: 'jorts', label: 'Jorts' },
  { key: 'hoodies', label: 'Hoodies' },
  { key: 'tracksuits', label: 'Tracksuits' },
  { key: 'outerwear', label: 'Outerwear' },
];

export const SPOT_FILTERS: readonly { value: string; label: string }[] = [
  { value: 'all', label: 'Whole store' },
  { value: 'new-arrivals', label: 'New Arrivals' },
  { value: 'looks', label: 'Home page looks' },
  { value: 'clothing', label: 'All clothing' },
  ...RAIL_LABELS.map(({ key, label }) => ({ value: `clothing:${key}`, label })),
  { value: 'caps', label: 'Caps' },
  { value: 'bags', label: 'Bags (not in store yet)' },
  { value: 'shoes', label: 'Shoes (not in store yet)' },
];

/** Departments the storefront does not show; kept out of the main list and its counts. */
const OFF_STORE_SPOTS = new Set(['bags', 'shoes']);

const ARRIVAL_IDS: ReadonlySet<string> = new Set(
  NEW_ARRIVALS.map((item) => arrivalProductId(item.key))
);

function sharedRow(item: RailItem | ShelfProduct | RunwayProduct) {
  return {
    name: item.name,
    price: parseNairaPrice(item.price),
    discountPct: clampDiscountPct(item.discountPct),
    pieces: item.availablePieces,
    soldOut: isItemSoldOut(item),
    hidden: Boolean(item.archived),
    isNew: Boolean(item.isNew),
  };
}

function runwaySpots(product: RunwayProduct, inLook: boolean) {
  const spots: string[] = [];
  const labels: string[] = [];
  if (product.type === ADMIN_PIECE_TYPE) {
    for (const place of product.showIn ?? DEFAULT_PLACEMENTS) {
      const [area] = place.split(':');
      if (!spots.includes(area)) spots.push(area);
      if (place !== area) spots.push(place);
      const option = PLACEMENT_GROUPS.flatMap((g) => g.options).find((o) => o.value === place);
      labels.push(area === 'caps' ? 'Caps' : (option?.label ?? place));
    }
  } else if (ARRIVAL_IDS.has(product.id)) {
    spots.push('new-arrivals');
    labels.push('New Arrivals');
  }
  if (inLook) {
    spots.push('looks');
    labels.push('Home page look');
  }
  return { spots, spotLabels: labels };
}

/** Every product in the store as one flat list, newest home page pieces first. */
export function listAdminProducts(config: HomePageConfig): AdminProductRow[] {
  const inLooks = new Set(config.looks.flatMap((look) => look.pins.map((pin) => pin.productId)));

  const runway = Object.values(config.runwayProducts).map(
    (product): AdminProductRow => ({
      key: `runway:${product.id}`,
      ref: { source: 'runway', id: product.id },
      image: product.image,
      ...sharedRow(product),
      ...runwaySpots(product, inLooks.has(product.id)),
    })
  );

  const rail = RAIL_LABELS.flatMap(({ key: cat, label }) =>
    (config.railCategories[cat]?.items ?? []).map(
      (item, idx): AdminProductRow => ({
        key: `rail:${cat}:${idx}`,
        ref: { source: 'rail', cat, idx },
        image: item.imageUrl,
        spots: ['clothing', `clothing:${cat}`],
        spotLabels: [label],
        ...sharedRow(item),
      })
    )
  );

  const shelf = (['caps', 'bags', 'shoes'] as const).flatMap((dept) =>
    config.shelfProducts[dept].map(
      (item, idx): AdminProductRow => ({
        key: `shelf:${item.id}`,
        ref: { source: 'shelf', dept, idx },
        image: item.imageUrl,
        spots: [dept],
        spotLabels: dept === 'caps' ? ['Caps'] : [],
        ...sharedRow(item),
      })
    )
  );

  return [...runway, ...rail, ...shelf];
}

export function inSpot(row: AdminProductRow, spot: string): boolean {
  if (spot === 'all') return !row.spots.some((entry) => OFF_STORE_SPOTS.has(entry));
  return row.spots.includes(spot);
}

export function matchesStatus(
  row: Pick<AdminProductRow, 'price' | 'discountPct' | 'pieces' | 'soldOut' | 'hidden'>,
  status: ProductStatusFilter
): boolean {
  if (status === 'all') return true;
  if (status === 'hidden') return row.hidden;
  if (row.hidden) return false;
  if (status === 'unpriced') return row.price <= 0;
  if (status === 'soldout') return row.soldOut;
  if (status === 'sale') return row.discountPct > 0;
  return !row.soldOut && row.pieces !== undefined && row.pieces <= LOW_STOCK_PIECES;
}

type AnyProduct = RailItem | ShelfProduct | RunwayProduct;

/** Apply one change to a saved product, wherever it lives. */
function mapProduct(
  config: HomePageConfig,
  ref: ProductRef,
  change: <T extends AnyProduct>(item: T) => T
): HomePageConfig {
  if (ref.source === 'runway') {
    const product = config.runwayProducts[ref.id];
    if (!product) return config;
    return { ...config, runwayProducts: { ...config.runwayProducts, [ref.id]: change(product) } };
  }
  if (ref.source === 'rail') {
    const category = config.railCategories[ref.cat];
    return {
      ...config,
      railCategories: {
        ...config.railCategories,
        [ref.cat]: {
          ...category,
          items: category.items.map((item, i) => (i === ref.idx ? change(item) : item)),
        },
      },
    };
  }
  return {
    ...config,
    shelfProducts: {
      ...config.shelfProducts,
      [ref.dept]: config.shelfProducts[ref.dept].map((item, i) =>
        i === ref.idx ? change(item) : item
      ),
    },
  };
}

export function setProductPrice(
  config: HomePageConfig,
  ref: ProductRef,
  rawPrice: string
): HomePageConfig {
  const price = parseNairaPrice(rawPrice);
  // Rail items store the formatted text; the other two store the number beside it.
  const fields =
    ref.source === 'rail'
      ? { price: formatMoney(price) }
      : { price, priceStr: formatMoney(price) };
  return mapProduct(config, ref, (item) => ({ ...item, ...fields }));
}

export function setProductHidden(
  config: HomePageConfig,
  ref: ProductRef,
  hidden: boolean
): HomePageConfig {
  return mapProduct(config, ref, (item) => {
    const next = { ...item };
    if (hidden) next.archived = true;
    else delete next.archived;
    return next;
  });
}

export function setProductDiscount(
  config: HomePageConfig,
  ref: ProductRef,
  discountPct: number
): HomePageConfig {
  const pct = clampDiscountPct(discountPct);
  return mapProduct(config, ref, (item) => {
    const next = { ...item };
    if (pct > 0) next.discountPct = pct;
    else delete next.discountPct;
    return next;
  });
}

/** The saved product a ref points at, with the sizes it is sold in and those turned off. */
export function getProductSizing(config: HomePageConfig, ref: ProductRef) {
  const item: AnyProduct | undefined =
    ref.source === 'runway'
      ? config.runwayProducts[ref.id]
      : ref.source === 'rail'
        ? config.railCategories[ref.cat].items[ref.idx]
        : config.shelfProducts[ref.dept][ref.idx];
  if (!item) return null;
  const sizes = soldSizes(
    item,
    ref.source === 'shelf' ? SHELF_DEPT_SIZES[ref.dept] : DEFAULT_CLOTHING_SIZES
  );
  return { item, sizes, offSizes: offSizesOf(item, sizes, ref.source === 'runway') };
}

/** Change the stock fields the way the editor does; all sizes off still means sold out. */
function setStock(
  config: HomePageConfig,
  ref: ProductRef,
  stock: StockMode,
  pieces: number | ''
): HomePageConfig {
  const sizing = getProductSizing(config, ref);
  if (!sizing) return config;
  const allSizesOff = sizing.sizes.every((size) => sizing.offSizes.includes(size));
  return mapProduct(config, ref, (item) => applyStock(item, stock, pieces, allSizesOff));
}

/** `null` removes the count (unlimited); 0 means sold out. */
export function setProductPieces(
  config: HomePageConfig,
  ref: ProductRef,
  pieces: number | null
): HomePageConfig {
  if (pieces === null) return setStock(config, ref, 'in', '');
  return setStock(config, ref, pieces === 0 ? 'out' : 'count', pieces);
}

export function setProductSoldOut(
  config: HomePageConfig,
  ref: ProductRef,
  soldOut: boolean
): HomePageConfig {
  if (soldOut) return setStock(config, ref, 'out', '');
  const pieces = getProductSizing(config, ref)?.item.availablePieces;
  return setStock(config, ref, pieces === undefined ? 'in' : 'count', pieces ?? '');
}

/** Sizes that remain keep their off setting and runway variant id. */
export function setProductSizes(
  config: HomePageConfig,
  ref: ProductRef,
  sizes: string[]
): HomePageConfig {
  const sizing = getProductSizing(config, ref);
  if (!sizing) return config;
  const offSizes = sizing.offSizes.filter((size) => sizes.includes(size));
  const allSizesOff = sizes.every((size) => offSizes.includes(size));
  return mapProduct(config, ref, (item) => {
    const next = { ...item, sizes: [...sizes] };
    if (allSizesOff) next.soldOut = true;
    if (ref.source === 'runway') {
      const { variants } = item as RunwayProduct;
      const reserved = variantIds(config.runwayProducts);
      return { ...next, variants: buildVariants(sizes, offSizes, variants, reserved) };
    }
    return withAvailableSizes(next as typeof next & { availableSizes?: string[] }, sizes, offSizes);
  });
}

/** Delete a product. Runway pieces also leave their looks and are remembered as deleted. */
export function removeProduct(config: HomePageConfig, ref: ProductRef): HomePageConfig {
  if (ref.source === 'runway') {
    const runwayProducts = { ...config.runwayProducts };
    delete runwayProducts[ref.id];
    return {
      ...config,
      runwayProducts,
      looks: config.looks.map((look) => ({
        ...look,
        pins: look.pins.filter((pin) => pin.productId !== ref.id),
      })),
      deletedProductIds: Array.from(new Set([...(config.deletedProductIds ?? []), ref.id])),
    };
  }
  if (ref.source === 'rail') {
    const category = config.railCategories[ref.cat];
    return {
      ...config,
      railCategories: {
        ...config.railCategories,
        [ref.cat]: { ...category, items: category.items.filter((_, i) => i !== ref.idx) },
      },
    };
  }
  return {
    ...config,
    shelfProducts: {
      ...config.shelfProducts,
      [ref.dept]: config.shelfProducts[ref.dept].filter((_, i) => i !== ref.idx),
    },
  };
}

export function saveRailItem(
  config: HomePageConfig,
  cat: RailCategoryKey,
  item: RailItem,
  editRef: { origCat: RailCategoryKey; idx: number }
): HomePageConfig {
  const rail = { ...config.railCategories };
  if (editRef.origCat === cat) {
    rail[cat] = {
      ...rail[cat],
      items: rail[cat].items.map((entry, i) => (i === editRef.idx ? item : entry)),
    };
  } else {
    const spriteIndex = Math.max(-1, ...rail[cat].items.map((entry) => entry.spriteIndex)) + 1;
    rail[editRef.origCat] = {
      ...rail[editRef.origCat],
      items: rail[editRef.origCat].items.filter((_, i) => i !== editRef.idx),
    };
    rail[cat] = { ...rail[cat], items: [{ ...item, spriteIndex }, ...rail[cat].items] };
  }
  return { ...config, railCategories: rail };
}

export function saveShelfItem(
  config: HomePageConfig,
  dept: ShelfDept,
  item: ShelfProduct,
  editIdx?: number
): HomePageConfig {
  const current = config.shelfProducts[dept];
  return {
    ...config,
    shelfProducts: {
      ...config.shelfProducts,
      [dept]:
        editIdx === undefined
          ? [item, ...current]
          : current.map((entry, i) => (i === editIdx ? item : entry)),
    },
  };
}

export function saveRunwayProduct(config: HomePageConfig, product: RunwayProduct): HomePageConfig {
  const isEdit = Boolean(config.runwayProducts[product.id]);
  return {
    ...config,
    runwayProducts: isEdit
      ? { ...config.runwayProducts, [product.id]: product }
      : { [product.id]: product, ...config.runwayProducts },
  };
}

/** Local calendar day as YYYY-MM-DD, comparable with an order's delivery date. */
export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Not delivered, and the promised delivery date has passed. */
export function isOrderLate(order: LinoxOrder, today: string): boolean {
  return (
    order.status !== 'delivered' &&
    Boolean(order.estimatedDelivery) &&
    order.estimatedDelivery < today
  );
}

export function nextOrderStage(status: OrderStatus): OrderStatus | null {
  const index = ORDER_STAGES.findIndex((stage) => stage.key === status);
  return ORDER_STAGES[index + 1]?.key ?? null;
}
