import type { HomePageConfig } from '@/types/homepage';

export const DISCOUNT_PRESETS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 50, 60, 70] as const;

export const AVAILABLE_PIECES_PRESETS = [
  1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 50, 100,
] as const;

export const MAX_AVAILABLE_PIECES = 9999;

export type SizeScalePresetKey =
  | 'APPAREL_STANDARD'
  | 'APPAREL_EXTENDED'
  | 'APPAREL_PLUS'
  | 'HEADWEAR'
  | 'ONE_SIZE'
  | 'WAIST_DENIM'
  | 'SHOES_EU'
  | 'BAGS_VOLUME'
  | 'CUSTOM';

export interface SizeScalePreset {
  key: SizeScalePresetKey;
  label: string;
  legend: string;
  sizes: readonly string[];
}

export const SIZE_SCALE_PRESETS: readonly SizeScalePreset[] = [
  {
    key: 'APPAREL_STANDARD',
    label: 'Apparel — Standard (S, M, L, XL)',
    legend: 'Size',
    sizes: ['S', 'M', 'L', 'XL'],
  },
  {
    key: 'APPAREL_EXTENDED',
    label: 'Apparel — Extended (XS, S, M, L, XL, XXL)',
    legend: 'Size',
    sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
  },
  {
    key: 'APPAREL_PLUS',
    label: 'Apparel — Full Range (XS – 3XL)',
    legend: 'Size',
    sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'],
  },
  {
    key: 'HEADWEAR',
    label: 'Headwear / Caps (S/M, M/L, OS)',
    legend: 'Size',
    sizes: ['S/M', 'M/L', 'OS'],
  },
  {
    key: 'ONE_SIZE',
    label: 'One Size (OS)',
    legend: 'Size',
    sizes: ['OS'],
  },
  {
    key: 'WAIST_DENIM',
    label: 'Waist / Denim (28 – 36)',
    legend: 'Waist size',
    sizes: ['28', '30', '32', '34', '36'],
  },
  {
    key: 'SHOES_EU',
    label: 'Shoes EU (40 – 46)',
    legend: 'Shoe size',
    sizes: ['40', '41', '42', '43', '44', '45', '46'],
  },
  {
    key: 'BAGS_VOLUME',
    label: 'Bags & Packs (24L, 32L, OS)',
    legend: 'Size',
    sizes: ['24L', '32L', 'OS'],
  },
  {
    key: 'CUSTOM',
    label: 'Custom Sizes…',
    legend: 'Size',
    sizes: [],
  },
] as const;

export const QUICK_ADD_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', 'OS'] as const;

const SIZE_TOKEN_RE = /^[\p{L}\p{N} ./_]{1,16}$/u;

/** Normalize a single size label (e.g. "xxl" -> "XXL", "x-large" -> "X/LARGE"). */
export function normalizeCustomSizeToken(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .replace(/-/g, '/')
    .replace(/\s+/g, ' ');
  if (!cleaned || !SIZE_TOKEN_RE.test(cleaned)) return null;
  return /^[a-z0-9/]+$/.test(cleaned) ? cleaned.toUpperCase() : cleaned;
}

/** Detect which SizeScalePresetKey matches an array of sizes, or 'CUSTOM'. */
export function detectSizeScalePreset(sizes: readonly string[]): SizeScalePresetKey {
  for (const preset of SIZE_SCALE_PRESETS) {
    if (preset.key === 'CUSTOM') continue;
    if (
      preset.sizes.length === sizes.length &&
      preset.sizes.every((sz, idx) => sz === sizes[idx])
    ) {
      return preset.key;
    }
  }
  return 'CUSTOM';
}

/**
 * Normalize a product's custom size list (up to 16 unique tokens).
 * If `defaultSizes` is provided and the normalized list matches it exactly, returns undefined.
 */
export function normalizeProductSizes(
  raw: unknown,
  defaultSizes?: readonly string[]
): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const token = normalizeCustomSizeToken(entry);
    if (!token || seen.has(token)) continue;
    seen.add(token);
    out.push(token);
    if (out.length >= 16) break;
  }
  if (out.length === 0) return undefined;
  if (
    defaultSizes &&
    out.length === defaultSizes.length &&
    out.every((sz, idx) => sz === defaultSizes[idx])
  ) {
    return undefined;
  }
  return out;
}

export interface AvailabilityShape {
  soldOut?: boolean;
  availablePieces?: number;
  sizes?: readonly string[];
  availableSizes?: readonly string[];
  variants?: readonly { a: boolean; o?: readonly string[] }[];
}

/** Normalize optional stock count. Returns undefined when unlimited/unset. */
export function normalizeAvailablePieces(val: unknown): number | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  const num = Number(val);
  if (!Number.isFinite(num)) return undefined;
  return Math.max(0, Math.min(MAX_AVAILABLE_PIECES, Math.floor(num)));
}

/**
 * Normalize an explicit list of available sizes.
 * Returns undefined when unset or when every size in `allSizes` is enabled (canonical all-available).
 * Returns an empty array `[]` if every size was explicitly disabled.
 */
export function normalizeAvailableSizes(
  raw: unknown,
  allSizes: readonly string[]
): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const selected = new Set(
    raw
      .filter((s): s is string => typeof s === 'string')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const ordered = allSizes.filter((sz) => selected.has(sz));
  if (ordered.length === allSizes.length) return undefined;
  return ordered;
}

/** True when a product cannot be purchased at all. */
export function isItemSoldOut(item: AvailabilityShape | null | undefined): boolean {
  if (!item) return true;
  if (item.soldOut === true) return true;
  if (typeof item.availablePieces === 'number' && item.availablePieces <= 0) return true;
  if (Array.isArray(item.variants) && item.variants.length > 0 && item.variants.every((v) => !v.a)) {
    return true;
  }
  if (Array.isArray(item.availableSizes) && item.availableSizes.length === 0) return true;
  return false;
}

/** True when a specific size can be purchased for an item. */
export function isSizeAvailableForItem(
  size: string,
  item: AvailabilityShape | null | undefined
): boolean {
  if (isItemSoldOut(item)) return false;
  if (item?.variants?.length) {
    return item.variants.some((v) => v.a && v.o?.[0] === size);
  }
  if (Array.isArray(item?.sizes) && item.sizes.length > 0 && !item.sizes.includes(size)) {
    return false;
  }
  if (Array.isArray(item?.availableSizes)) {
    return item.availableSizes.includes(size);
  }
  return true;
}

/** Pick a valid purchasable size, preferring `preferred` when available. */
export function firstAvailableSize(
  sizes: readonly string[],
  item: AvailabilityShape | null | undefined,
  preferred?: string
): string {
  if (preferred && sizes.includes(preferred) && isSizeAvailableForItem(preferred, item)) {
    return preferred;
  }
  const available = sizes.find((sz) => isSizeAvailableForItem(sz, item));
  return available ?? sizes[0] ?? 'M';
}

/** Human-readable stock indicator for storefronts. */
export function formatAvailablePiecesLabel(
  availablePieces?: number,
  soldOut?: boolean
): string | null {
  if (soldOut || typeof availablePieces !== 'number' || availablePieces <= 0) return null;
  if (availablePieces === 1) return '1 piece left';
  if (availablePieces <= 5) return `${availablePieces} pieces left`;
  return `${availablePieces} pieces available`;
}

/** Return a storefront-safe HomePageConfig excluding archived and deleted items. */
export function filterPublicHomePageConfig(config: HomePageConfig): HomePageConfig {
  const deletedSet = new Set(config.deletedProductIds ?? []);

  const runwayProducts = Object.fromEntries(
    Object.entries(config.runwayProducts).filter(
      ([id, prod]) => !prod.archived && !deletedSet.has(id)
    )
  );

  const looks = config.looks.map((look) => ({
    ...look,
    pins: look.pins.filter((pin) => Boolean(runwayProducts[pin.productId])),
  }));

  const railCategories = Object.fromEntries(
    Object.entries(config.railCategories).map(([key, cat]) => [
      key,
      {
        ...cat,
        items: cat.items.filter((item) => !item.archived),
      },
    ])
  ) as HomePageConfig['railCategories'];

  const shelfProducts: HomePageConfig['shelfProducts'] = {
    caps: config.shelfProducts.caps.filter((item) => !item.archived),
    bags: config.shelfProducts.bags.filter((item) => !item.archived),
    shoes: config.shelfProducts.shoes.filter((item) => !item.archived),
  };

  const shopperConfig = { ...config };
  delete shopperConfig.stockSold; // sales figures stay private

  return {
    ...shopperConfig,
    runwayProducts,
    looks,
    railCategories,
    shelfProducts,
  };
}
