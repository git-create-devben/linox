import type { RailCategory, RailCategoryKey, RailColorVariant, RailItem } from '@/types/catalog';

export type StoreDepartmentTargetKey = 'clothing' | 'caps' | 'bags' | 'shoes';

export interface StoreNavigateDetail {
  dept: StoreDepartmentTargetKey;
  cat?: RailCategoryKey;
  itemName?: string;
  imageUrl?: string;
  colorwayKey?: string;
  scroll?: boolean;
}

export interface StoreShelfItemRef {
  id?: string;
  name: string;
  imageUrl: string;
}

export type ResolvedStoreCollectionTarget =
  | {
      dept: 'clothing';
      cat: RailCategoryKey;
      index: number;
      colorwayKey?: string;
    }
  | {
      dept: 'caps' | 'bags' | 'shoes';
      index: number;
    };

const CLOTHING_SEARCH_ORDER: readonly RailCategoryKey[] = [
  'shirts',
  'jorts',
  'trousers',
  'hoodies',
  'tracksuits',
  'outerwear',
];

const CAMPAIGN_STEM_TO_COLLECTION_NAME: Record<string, string> = {
  'black-graphic-tee': 'LINØX Black Sunburst Graphic Tee',
  'black-eyelet-jorts': 'LINØX Black Eyelet Jorts',
  'white-graphic-tank': 'LINØX Illustrated Rib Tank',
  'white-lx-tee': 'LINØX White Sunburst Tee',
  'embellished-jeans': 'LINØX Embellished Wide Jeans',
};

function normalizeLookupText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[""'’]/g, '')
    .replace(/[—–-]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractImageStem(url: string | undefined): string {
  if (!url) return '';
  const file = url.split('?')[0]?.split('#')[0]?.split('/').pop() ?? '';
  return file.replace(/\.[^.]+$/, '').toLowerCase();
}

function findColorwayMatchByImage(
  item: RailItem,
  imageUrl: string
): RailColorVariant | undefined {
  return item.colorways?.find(
    (cw) => cw.imageUrl === imageUrl || cw.backImageUrl === imageUrl
  );
}

function resolveColorwayKey(
  item: RailItem,
  requestedKey?: string,
  colorHint?: string
): string | undefined {
  if (!item.colorways?.length) return undefined;
  if (requestedKey) {
    const exact = item.colorways.find((cw) => cw.key === requestedKey);
    if (exact) return exact.key;
  }
  if (colorHint) {
    const normHint = normalizeLookupText(colorHint);
    const byLabel = item.colorways.find((cw) => {
      const normLabel = normalizeLookupText(cw.label);
      return (
        normLabel === normHint ||
        normLabel.includes(normHint) ||
        normHint.includes(normLabel)
      );
    });
    if (byLabel) return byLabel.key;
  }
  return item.colorways[0]?.key;
}

/**
 * Resolve a Runway product / store navigation payload to the exact
 * Clothing rail category + item index (+ colorway) or Shelf department + index.
 */
export function resolveStoreCollectionTarget(
  categories: Partial<Record<RailCategoryKey, RailCategory>>,
  shelfCatalog: Partial<Record<'caps' | 'bags' | 'shoes', readonly StoreShelfItemRef[]>>,
  detail: StoreNavigateDetail
): ResolvedStoreCollectionTarget | null {
  const imageUrl = detail.imageUrl?.trim();
  const itemName = detail.itemName?.trim();

  if (detail.dept !== 'clothing') {
    const list = shelfCatalog[detail.dept] ?? [];
    if (list.length === 0) return null;

    if (imageUrl) {
      const byImg = list.findIndex((item) => item.imageUrl === imageUrl);
      if (byImg >= 0) return { dept: detail.dept, index: byImg };
    }

    if (itemName) {
      const lower = itemName.toLowerCase();
      const byName = list.findIndex((item) => item.name.trim().toLowerCase() === lower);
      if (byName >= 0) return { dept: detail.dept, index: byName };

      const normTarget = normalizeLookupText(itemName);
      const byNorm = list.findIndex(
        (item) => normalizeLookupText(item.name) === normTarget
      );
      if (byNorm >= 0) return { dept: detail.dept, index: byNorm };
    }

    return null;
  }

  const searchCats = detail.cat
    ? [detail.cat]
    : CLOTHING_SEARCH_ORDER.filter((k) => Boolean(categories[k]?.items?.length));

  // 1. Exact imageUrl match against item.imageUrl or any colorway imageUrl
  if (imageUrl) {
    for (const cat of searchCats) {
      const items = categories[cat]?.items ?? [];
      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        const cwMatch = findColorwayMatchByImage(item, imageUrl);
        if (cwMatch) {
          return {
            dept: 'clothing',
            cat,
            index: idx,
            colorwayKey: detail.colorwayKey ?? cwMatch.key,
          };
        }
        if (item.imageUrl === imageUrl || item.backImageUrl === imageUrl) {
          return {
            dept: 'clothing',
            cat,
            index: idx,
            colorwayKey: resolveColorwayKey(item, detail.colorwayKey),
          };
        }
      }
    }
  }

  // 2. Exact case-insensitive trimmed item.name match
  if (itemName) {
    const lowerName = itemName.toLowerCase();
    for (const cat of searchCats) {
      const items = categories[cat]?.items ?? [];
      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        if (item.name.trim().toLowerCase() === lowerName) {
          return {
            dept: 'clothing',
            cat,
            index: idx,
            colorwayKey: resolveColorwayKey(item, detail.colorwayKey),
          };
        }
      }
    }
  }

  // 3. Normalized stem / campaign alias / base-name + colorway-hint match
  const stem = extractImageStem(imageUrl);
  const mappedCampaignName = stem ? CAMPAIGN_STEM_TO_COLLECTION_NAME[stem] : undefined;
  const [basePart, colorPart] = itemName ? itemName.split(/\s+[—–-]\s+/) : ['', undefined];
  const normFull = itemName ? normalizeLookupText(itemName) : '';
  const normBase = basePart ? normalizeLookupText(basePart) : '';

  for (const cat of searchCats) {
    const items = categories[cat]?.items ?? [];
    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      const normItemName = normalizeLookupText(item.name);

      if (mappedCampaignName && item.name.trim().toLowerCase() === mappedCampaignName.toLowerCase()) {
        return {
          dept: 'clothing',
          cat,
          index: idx,
          colorwayKey: resolveColorwayKey(item, detail.colorwayKey, colorPart),
        };
      }

      if (stem) {
        const itemStem = extractImageStem(item.imageUrl);
        if (
          itemStem === stem ||
          itemStem === `campaign-${stem}` ||
          item.colorways?.some((cw) => {
            const cwStem = extractImageStem(cw.imageUrl);
            return cwStem === stem || cwStem === `campaign-${stem}`;
          })
        ) {
          return {
            dept: 'clothing',
            cat,
            index: idx,
            colorwayKey: resolveColorwayKey(item, detail.colorwayKey, colorPart),
          };
        }
      }

      if (
        (normFull && normItemName === normFull) ||
        (normBase && normBase.length >= 6 && (normItemName === normBase || normItemName.includes(normBase)))
      ) {
        return {
          dept: 'clothing',
          cat,
          index: idx,
          colorwayKey: resolveColorwayKey(item, detail.colorwayKey, colorPart),
        };
      }
    }
  }

  return null;
}

export interface SpecimenSlot {
  index: number;
  offset: number;
}

export interface VitrineTransform {
  tx: number;
  ty: number;
  scale: number;
  rotY: number;
  opacity: number;
  zIndex: number;
  blurPx: number;
}

/** Resolve the active colorway entry for a garment item, if colorways are defined. */
export function resolveGarmentColorway(
  item: RailItem | undefined,
  colorwayKey?: string
): RailColorVariant | undefined {
  if (!item?.colorways?.length) return undefined;
  if (colorwayKey) {
    const matched = item.colorways.find((cw) => cw.key === colorwayKey);
    if (matched) return matched;
  }
  return item.colorways[0];
}

/** Resolve the front or back garment image URL for a given colorway. */
export function resolveGarmentFaceUrl(
  item: RailItem | undefined,
  face: 'front' | 'back' = 'front',
  colorwayKey?: string
): string | undefined {
  if (!item) return undefined;
  const matchedCw = resolveGarmentColorway(item, colorwayKey);
  if (matchedCw) {
    if (face === 'back' && matchedCw.backImageUrl) return matchedCw.backImageUrl;
    if (face === 'back' && item.images && item.images.length > 1) return item.images[1];
    return matchedCw.imageUrl;
  }
  if (face === 'back') {
    if (item.backImageUrl) return item.backImageUrl;
    if (item.images && item.images.length > 1) return item.images[1];
  }
  return item.imageUrl ?? item.images?.[0];
}

interface GalleryPhotoSource {
  imageUrl?: string;
  backImageUrl?: string;
  images?: readonly string[];
  colorways?: readonly RailColorVariant[];
}

/**
 * Photos for the detail-popup thumbnails, matched to the selected colorway: front, back,
 * then the item's extra photos when they show that same colorway. Empty when there is
 * nothing to switch between.
 */
export function resolveGarmentGallery(
  item: GalleryPhotoSource | undefined,
  colorwayKey?: string
): string[] {
  if (!item) return [];
  const itemPhotos = item.images ?? [];
  const cw = item.colorways?.find((c) => c.key === colorwayKey) ?? item.colorways?.[0];
  const showsItemPhotos =
    !cw || cw.imageUrl === item.imageUrl || itemPhotos.includes(cw.imageUrl);
  const front = cw?.imageUrl ?? item.imageUrl;
  const back = cw?.backImageUrl ?? (showsItemPhotos ? item.backImageUrl : undefined);
  const urls = [front, back, ...(showsItemPhotos ? itemPhotos : [])];
  const unique = [...new Set(urls.filter((url): url is string => Boolean(url)))];
  return unique.length > 1 ? unique : [];
}

/** Return true if the resolved colorway or base item has a dedicated back photograph. */
export function hasGarmentBackView(
  item: RailItem | undefined,
  colorwayKey?: string
): boolean {
  if (!item) return false;
  const matchedCw = resolveGarmentColorway(item, colorwayKey);
  if (matchedCw) return Boolean(matchedCw.backImageUrl || (item.images && item.images.length > 1));
  return Boolean(item.backImageUrl || (item.images && item.images.length > 1));
}

/**
 * Compute visible, non-duplicating circular gallery slots around `activeIdx`.
 * Works uniformly for 1-item, 2-item, 3-item, and full collections.
 */
export function computeSpecimenSlots(
  count: number,
  activeIdx: number,
  maxRadius = 3
): SpecimenSlot[] {
  if (count <= 0) return [];
  const safeActive = ((activeIdx % count) + count) % count;

  if (count === 1) {
    return [{ index: 0, offset: 0 }];
  }

  if (count === 2) {
    const slots: SpecimenSlot[] =
      safeActive === 0
        ? [
            { index: 0, offset: 0 },
            { index: 1, offset: 1 },
          ]
        : [
            { index: 0, offset: -1 },
            { index: 1, offset: 0 },
          ];
    return slots
      .filter((slot) => Math.abs(slot.offset) <= maxRadius)
      .sort((a, b) => a.offset - b.offset);
  }

  if (count === 3) {
    const slots: SpecimenSlot[] = [];
    for (let i = 0; i < 3; i++) {
      const offset = ((i - safeActive + 1 + 3) % 3) - 1;
      if (Math.abs(offset) <= maxRadius) {
        slots.push({ index: i, offset });
      }
    }
    return slots.sort((a, b) => a.offset - b.offset);
  }

  const half = Math.floor(count / 2);
  const slots: SpecimenSlot[] = [];
  for (let i = 0; i < count; i++) {
    const offset = ((i - safeActive + half + count) % count) - half;
    if (Math.abs(offset) <= maxRadius) {
      slots.push({ index: i, offset });
    }
  }
  return slots.sort((a, b) => a.offset - b.offset);
}

/**
 * Compute continuous 3D vitrine arc transforms for a slot at relative offset `u`
 * (including live fractional drag progress).
 */
export function computeVitrineTransform(
  u: number,
  stageWidth: number,
  isMobile: boolean
): VitrineTransform {
  const absU = Math.abs(u);
  const signU = Math.sign(u);
  const zIndex = 40 - Math.round(absU * 10);

  if (isMobile) {
    const tx = u * Math.min(stageWidth * 0.74, 268);
    const ty = Math.pow(absU, 1.3) * 10;
    const scale = Math.max(0.76, 1 - absU * 0.16);
    const rotY = -Math.max(-18, Math.min(18, u * 12));
    const opacity = absU > 1.45 ? 0 : Math.max(0.32, 1 - absU * 0.45);
    return { tx, ty, scale, rotY, opacity, zIndex, blurPx: 0 };
  }

  const widthScale = Math.max(0.74, Math.min(1.1, stageWidth / 1280));
  const tx = signU * (Math.min(absU, 1) * 320 + Math.max(0, absU - 1) * 215) * widthScale;
  const ty = Math.pow(absU, 1.35) * 18;
  const scale = Math.max(0.56, 1 - absU * 0.175);
  const rotY = -Math.max(-30, Math.min(30, u * 15));
  const opacity = absU > 3.15 ? 0 : Math.max(0.28, 1 - absU * 0.24);
  const blurPx = absU <= 0.35 ? 0 : Math.min(2.2, (absU - 0.35) * 0.8);

  return { tx, ty, scale, rotY, opacity, zIndex, blurPx };
}
