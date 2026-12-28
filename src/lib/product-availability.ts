import type { HomePageConfig } from '@/types/homepage';

export const DISCOUNT_PRESETS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 50, 60, 70] as const;

export const AVAILABLE_PIECES_PRESETS = [
  1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 50, 100,
] as const;

export const MAX_AVAILABLE_PIECES = 9999;

export interface AvailabilityShape {
  soldOut?: boolean;
  availablePieces?: number;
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

  return {
    ...config,
    runwayProducts,
    looks,
    railCategories,
    shelfProducts,
  };
}
