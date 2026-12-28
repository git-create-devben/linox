import { RAIL_POLY } from '@/lib/catalog';
import { resolveGarmentColorway, resolveGarmentFaceUrl } from '@/lib/collection-gallery';
import { arrivalImage, arrivalProductId } from '@/lib/new-arrivals';
import type { ShelfProduct } from '@/components/rail/rail-store-data';
import type {
  RailCategory,
  RailCategoryKey,
  RailColorVariant,
  RailItem,
  RunwayProduct,
} from '@/types/catalog';

export type SimilarClothTarget =
  | { kind: 'clothing'; cat: RailCategoryKey; index: number; colorwayKey?: string }
  | { kind: 'shelf'; dept: 'caps' | 'bags' | 'shoes'; index: number }
  | { kind: 'arrival'; index: number };

export interface SimilarClothRecommendation {
  id: string;
  name: string;
  displayName: string;
  priceStr: string;
  categoryLabel: string;
  imageUrl?: string;
  blendMultiply?: boolean;
  spriteFallback?: { sheetUrl: string; spriteIndex: number; clipPath: string };
  colorwayKey?: string;
  colorwayLabel?: string;
  swatch?: string;
  matchReason: string;
  score: number;
  soldOut?: boolean;
  target: SimilarClothTarget;
}

export interface ArrivalOption {
  key: string;
  sku: string;
  name: string;
  color: string;
  swatch: string;
  family: string;
}

const CANONICAL_CAT_ORDER: readonly RailCategoryKey[] = [
  'shirts',
  'jorts',
  'trousers',
  'hoodies',
  'tracksuits',
  'outerwear',
  'archive',
];

const CATEGORY_LABELS: Record<RailCategoryKey, string> = {
  shirts: 'Shirts',
  trousers: 'Trousers',
  jorts: 'Jorts',
  hoodies: 'Hoodies',
  tracksuits: 'Tracksuits',
  outerwear: 'Outerwear',
  archive: 'Archive',
};

const SIBLING_CATEGORY_AFFINITY: Partial<Record<RailCategoryKey, Partial<Record<RailCategoryKey, number>>>> = {
  jorts: { trousers: 20 },
  trousers: { jorts: 20 },
  hoodies: { outerwear: 18, tracksuits: 16, shirts: 10 },
  tracksuits: { outerwear: 18, hoodies: 16, trousers: 10 },
  outerwear: { hoodies: 18, tracksuits: 18, shirts: 10 },
  shirts: { hoodies: 10, outerwear: 10 },
  archive: { shirts: 6, trousers: 6, jorts: 6, hoodies: 6, tracksuits: 6, outerwear: 6 },
};

type SilhouetteFamily = 'jorts' | 'trouser' | 'tee' | 'tank' | 'shirt' | 'hoodie' | 'outerwear';

const SILHOUETTE_RULES: readonly { family: SilhouetteFamily; tokens: readonly string[] }[] = [
  { family: 'jorts', tokens: ['jort', 'jorts', 'short', 'shorts'] },
  {
    family: 'trouser',
    tokens: ['trouser', 'trousers', 'pant', 'pants', 'jean', 'jeans', 'denim', 'chino', 'slack', 'palazzo', 'sweatpant'],
  },
  { family: 'tank', tokens: ['tank', 'vest', 'sleeveless', 'crop', 'ringer'] },
  { family: 'outerwear', tokens: ['jacket', 'coat', 'anorak', 'blouson', 'trucker', 'shell', 'overshirt', 'tracksuit'] },
  { family: 'hoodie', tokens: ['hoodie', 'sweatshirt', 'crewneck', 'crew', 'fleece', 'pullover'] },
  { family: 'shirt', tokens: ['shirt', 'camp'] },
  { family: 'tee', tokens: ['tee', 'tshirt', 'longsleeve', 'jersey'] },
];

const CLOSE_SILHOUETTE_PAIRS = new Set<string>([
  'jorts:trouser',
  'trouser:jorts',
  'tee:tank',
  'tank:tee',
  'shirt:outerwear',
  'outerwear:shirt',
  'hoodie:outerwear',
  'outerwear:hoodie',
  'tee:shirt',
  'shirt:tee',
]);

const SERIES_PHRASES = [
  'beyond the limit',
  'body hug',
  'carpenter',
  'sunburst',
  'globe',
] as const;

const STYLE_TOKENS = new Set<string>([
  'cargo',
  'camo',
  'ribbed',
  'rib',
  'varsity',
  'drawstring',
  'eyelet',
  'studded',
  'embellished',
  'washed',
  'vintage',
  'heavyweight',
  'heavy',
  'zip',
  'graphic',
  'wide',
  'relaxed',
  'women',
  'womens',
  'mens',
  'knit',
  'twill',
  'chrome',
  'illustrated',
  'chenille',
  'slash',
  'classic',
  'contrast',
  'stripe',
  'palazzo',
  'loopback',
  'cropped',
  'technical',
]);

type ColorFamily = 'black' | 'white' | 'grey' | 'pink' | 'red' | 'rust' | 'brown' | 'blue' | 'green';

const COLOR_NAME_MAP: ReadonlyArray<{ family: ColorFamily; hex: string; keywords: readonly string[] }> = [
  { family: 'black', hex: '#161616', keywords: ['black', 'noir', 'onyx', 'jet'] },
  { family: 'white', hex: '#f2f2ef', keywords: ['white', 'optic', 'crisp', 'chalk', 'ecru', 'bone', 'off-white'] },
  { family: 'grey', hex: '#7c8288', keywords: ['grey', 'gray', 'ash', 'charcoal', 'mineral', 'slate', 'heather'] },
  { family: 'pink', hex: '#e9b8c8', keywords: ['pink', 'rose', 'blush'] },
  { family: 'red', hex: '#9c1b20', keywords: ['red', 'crimson'] },
  { family: 'rust', hex: '#b84c20', keywords: ['rust', 'ochre', 'burnt', 'orange'] },
  { family: 'brown', hex: '#3f2b22', keywords: ['brown', 'espresso', 'chocolate', 'earth'] },
  { family: 'blue', hex: '#1d4c96', keywords: ['blue', 'cobalt', 'indigo', 'navy', 'royal'] },
  { family: 'green', hex: '#224933', keywords: ['green', 'pine', 'forest', 'camo', 'woodland', 'moss', 'cypress'] },
];

const SHELF_STYLE_TOKENS = new Set<string>([
  'boot',
  'boots',
  'runner',
  'runners',
  'trail',
  'hiker',
  'court',
  'beanie',
  'panel',
  '6-panel',
  'cap',
  'duffel',
  'duffle',
  'pack',
  'rucksack',
  'daypack',
  'tote',
  'totes',
  'slate',
  'ochre',
  'cypress',
  'chalk',
  'charcoal',
  'cobalt',
  'onyx',
  'obsidian',
  'forest',
  'ecru',
  'midnight',
  'canvas',
  'ripstop',
  'merino',
  'nubuck',
  'leather',
  'mesh',
  'ribbed',
  'twill',
  'alpine',
  'low',
  'mid',
  'high',
]);

function parsePriceValue(priceStr: string | undefined): number {
  if (!priceStr) return 0;
  const num = Number(priceStr.replace(/[^0-9.]/g, ''));
  return Number.isFinite(num) ? num : 0;
}

function stripBrandPrefix(name: string): string {
  return name.replace(/^lin[øo]x\s+/i, '').trim();
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/lin[øo]x/g, ' ')
    .replace(/t-shirt/g, 'tshirt')
    .replace(/long-sleeve/g, 'longsleeve')
    .replace(/6-panel/g, '6panel')
    .replace(/[""'’]/g, '')
    .replace(/[—–\-_/]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalItemKey(name: string): string {
  return normalizeText(name);
}

function tokenize(value: string): string[] {
  const norm = normalizeText(value);
  return norm ? norm.split(' ') : [];
}

function extractSilhouettes(name: string): Set<SilhouetteFamily> {
  const tokens = tokenize(name);
  const families = new Set<SilhouetteFamily>();
  for (const rule of SILHOUETTE_RULES) {
    if (tokens.some((tok) => rule.tokens.includes(tok))) {
      families.add(rule.family);
    }
  }
  return families;
}

function extractSeries(name: string): Set<string> {
  const norm = normalizeText(name);
  const found = new Set<string>();
  for (const phrase of SERIES_PHRASES) {
    if (norm.includes(phrase)) found.add(phrase);
  }
  return found;
}

function extractStyleTokens(name: string): Set<string> {
  const tokens = tokenize(name);
  const out = new Set<string>();
  for (const tok of tokens) {
    if (STYLE_TOKENS.has(tok)) out.add(tok);
  }
  return out;
}

function parseHexRgb(hex: string | undefined): [number, number, number] | null {
  if (!hex) return null;
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
  }
  return null;
}

function inferColorFamilyFromText(text: string): ColorFamily | null {
  const norm = normalizeText(text);
  if (!norm) return null;
  const words = new Set(norm.split(' '));
  for (const entry of COLOR_NAME_MAP) {
    for (const kw of entry.keywords) {
      if (words.has(kw) || (kw.includes(' ') && norm.includes(kw))) {
        return entry.family;
      }
    }
  }
  return null;
}

function inferHexFromFamily(family: ColorFamily | null): string | undefined {
  if (!family) return undefined;
  return COLOR_NAME_MAP.find((c) => c.family === family)?.hex;
}

function redmeanDistance(a: [number, number, number], b: [number, number, number]): number {
  const rMean = (a[0] + b[0]) / 2;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(
    (2 + rMean / 256) * dr * dr +
    4 * dg * dg +
    (2 + (255 - rMean) / 256) * db * db
  );
}

interface ToneDescriptor {
  rgb: [number, number, number] | null;
  family: ColorFamily | null;
  swatch?: string;
}

function describeTone(swatch?: string, label?: string, fallbackName?: string): ToneDescriptor {
  const family =
    inferColorFamilyFromText(label ?? '') ?? inferColorFamilyFromText(fallbackName ?? '');
  const resolvedHex = swatch ?? inferHexFromFamily(family);
  return {
    rgb: parseHexRgb(resolvedHex),
    family,
    swatch: swatch ?? resolvedHex,
  };
}

function scoreTonePair(a: ToneDescriptor, b: ToneDescriptor): number {
  if (a.rgb && b.rgb) {
    const dist = redmeanDistance(a.rgb, b.rgb);
    if (dist < 45) return 22;
    if (dist < 90) return 16;
    if (dist < 150) return 10;
    if (dist < 220) return 4;
    return 0;
  }
  if (a.family && b.family && a.family === b.family) {
    return 18;
  }
  return 0;
}

function scoreBestCandidateColorway(
  activeTone: ToneDescriptor,
  candidate: RailItem
): {
  toneScore: number;
  matchedColorway?: RailColorVariant;
  swatch?: string;
} {
  const colorways = candidate.colorways ?? [];
  if (colorways.length === 0) {
    const fallbackTone = describeTone(undefined, undefined, candidate.name);
    return {
      toneScore: scoreTonePair(activeTone, fallbackTone),
      swatch: fallbackTone.swatch,
    };
  }

  let bestScore = -1;
  let bestCw = colorways[0];
  for (const cw of colorways) {
    const candTone = describeTone(cw.swatch, cw.label, candidate.name);
    const s = scoreTonePair(activeTone, candTone);
    if (s > bestScore) {
      bestScore = s;
      bestCw = cw;
    }
  }
  return {
    toneScore: Math.max(0, bestScore),
    matchedColorway: bestCw,
    swatch: bestCw.swatch,
  };
}

function scorePriceProximity(priceA: number, priceB: number): number {
  if (priceA <= 0 || priceB <= 0) return 0;
  const maxP = Math.max(priceA, priceB);
  return Math.round(8 * Math.max(0, 1 - Math.abs(priceA - priceB) / maxP));
}

function buildSpriteFallback(sheetUrl: string | undefined, spriteIndex: number) {
  if (!sheetUrl) return undefined;
  const safeSprite = ((spriteIndex % 10) + 10) % 10;
  return {
    sheetUrl,
    spriteIndex,
    clipPath: RAIL_POLY[safeSprite] ?? 'none',
  };
}

function scoreCategoryAffinity(activeCat: RailCategoryKey, candidateCat: RailCategoryKey): number {
  if (activeCat === candidateCat) return 28;
  return SIBLING_CATEGORY_AFFINITY[activeCat]?.[candidateCat] ?? 0;
}

export function getSimilarClothingItems(params: {
  categories: Partial<Record<RailCategoryKey, RailCategory>>;
  activeCat: RailCategoryKey;
  activeIndex: number;
  activeColorwayKey?: string;
  sheetUrl?: string;
  limit?: number;
}): SimilarClothRecommendation[] {
  const { categories, activeCat, activeIndex, activeColorwayKey, sheetUrl, limit = 5 } = params;
  const activeList = categories[activeCat]?.items ?? [];
  const activeItem = activeList[activeIndex];
  if (!activeItem || limit <= 0) return [];

  const activeCanonical = canonicalItemKey(activeItem.name);
  const activePrimaryUrl = activeItem.imageUrl ?? activeItem.colorways?.[0]?.imageUrl;
  const activeCw = resolveGarmentColorway(activeItem, activeColorwayKey);
  const activeTone = describeTone(activeCw?.swatch, activeCw?.label, activeItem.name);
  const activeSilhouettes = extractSilhouettes(activeItem.name);
  const activeSeries = extractSeries(activeItem.name);
  const activeTokens = extractStyleTokens(activeItem.name);
  const activePrice = parsePriceValue(activeItem.price);

  // Deduplicate candidates across categories, preferring activeCat then CANONICAL_CAT_ORDER.
  const searchOrder: RailCategoryKey[] = [
    activeCat,
    ...CANONICAL_CAT_ORDER.filter((k) => k !== activeCat),
  ];

  interface CandidateEntry {
    cat: RailCategoryKey;
    index: number;
    item: RailItem;
  }

  const deduped = new Map<string, CandidateEntry>();
  for (const catKey of searchOrder) {
    const items = categories[catKey]?.items ?? [];
    for (let idx = 0; idx < items.length; idx++) {
      const candidate = items[idx];
      if (!candidate || candidate.archived) continue;
      const candKey = canonicalItemKey(candidate.name);
      const candPrimaryUrl = candidate.imageUrl ?? candidate.colorways?.[0]?.imageUrl;

      if (candKey === activeCanonical) continue;
      if (activePrimaryUrl && candPrimaryUrl && candPrimaryUrl === activePrimaryUrl) continue;

      const dedupeKey = candPrimaryUrl ? `${candKey}::${candPrimaryUrl}` : candKey;
      if (!deduped.has(dedupeKey) && !deduped.has(candKey)) {
        deduped.set(candKey, { cat: catKey, index: idx, item: candidate });
      }
    }
  }

  const scored: SimilarClothRecommendation[] = [];

  for (const { cat, index, item } of deduped.values()) {
    const catScore = scoreCategoryAffinity(activeCat, cat);

    // Silhouette & construction match
    const candSilhouettes = extractSilhouettes(item.name);
    let silhouetteExact = false;
    let silhouetteClose = false;
    for (const sA of activeSilhouettes) {
      if (candSilhouettes.has(sA)) {
        silhouetteExact = true;
        break;
      }
      for (const sB of candSilhouettes) {
        if (CLOSE_SILHOUETTE_PAIRS.has(`${sA}:${sB}`)) {
          silhouetteClose = true;
        }
      }
    }
    const silhouetteScore = silhouetteExact ? 22 : silhouetteClose ? 10 : 0;

    const candSeries = extractSeries(item.name);
    let seriesScore = 0;
    for (const phrase of activeSeries) {
      if (candSeries.has(phrase)) {
        seriesScore = 14;
        break;
      }
    }

    const candTokens = extractStyleTokens(item.name);
    let sharedTokenCount = 0;
    for (const tok of activeTokens) {
      if (candTokens.has(tok)) sharedTokenCount++;
    }
    const styleScore = Math.min(22, seriesScore + sharedTokenCount * 4);

    // Colorway tone proximity
    const { toneScore, matchedColorway, swatch } = scoreBestCandidateColorway(activeTone, item);

    // Price proximity & media / availability polish
    const priceScore = scorePriceProximity(activePrice, parsePriceValue(item.price));
    const resolvedImage =
      matchedColorway?.imageUrl ??
      resolveGarmentFaceUrl(item, 'front', matchedColorway?.key);
    const mediaBonus = resolvedImage ? 2 : 0;
    const soldOutPenalty = item.soldOut ? -6 : 0;

    const totalScore =
      catScore + silhouetteScore + styleScore + toneScore + priceScore + mediaBonus + soldOutPenalty;

    let matchReason = 'Pairs Well';
    if (seriesScore >= 14) matchReason = 'Same Series';
    else if (silhouetteExact && toneScore >= 14) matchReason = 'Cut & Tone';
    else if (silhouetteExact) matchReason = 'Same Cut';
    else if (toneScore >= 15) matchReason = 'Tone Match';
    else if (cat === activeCat) matchReason = 'Same Drop';

    scored.push({
      id: `${cat}-${index}-${canonicalItemKey(item.name)}`,
      name: item.name,
      displayName: stripBrandPrefix(item.name),
      priceStr: item.price,
      categoryLabel: categories[cat]?.label ?? CATEGORY_LABELS[cat],
      imageUrl: resolvedImage,
      blendMultiply: false,
      spriteFallback: !resolvedImage ? buildSpriteFallback(sheetUrl, item.spriteIndex) : undefined,
      colorwayKey: matchedColorway?.key,
      colorwayLabel: matchedColorway?.label,
      swatch,
      matchReason,
      score: totalScore,
      soldOut: item.soldOut,
      target: {
        kind: 'clothing',
        cat,
        index,
        colorwayKey: matchedColorway?.key,
      },
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aSold = a.soldOut ? 1 : 0;
    const bSold = b.soldOut ? 1 : 0;
    if (aSold !== bSold) return aSold - bSold;
    return a.name.localeCompare(b.name);
  });

  return scored.slice(0, limit);
}

function extractShelfTokens(item: ShelfProduct): Set<string> {
  const tokens = tokenize(`${item.name} ${item.story}`);
  const out = new Set<string>();
  for (const tok of tokens) {
    if (SHELF_STYLE_TOKENS.has(tok)) out.add(tok);
  }
  return out;
}

export function getSimilarShelfItems(params: {
  items: readonly ShelfProduct[];
  activeIndex: number;
  limit?: number;
}): SimilarClothRecommendation[] {
  const { items, activeIndex, limit = 5 } = params;
  const activeItem = items[activeIndex];
  if (!activeItem || limit <= 0) return [];

  const activeTokens = extractShelfTokens(activeItem);
  const activeTone = describeTone(undefined, activeItem.name, activeItem.story);
  const deptLabel = activeItem.dept.charAt(0).toUpperCase() + activeItem.dept.slice(1);

  const scored: SimilarClothRecommendation[] = [];

  for (let idx = 0; idx < items.length; idx++) {
    if (idx === activeIndex) continue;
    const cand = items[idx];
    if (!cand || cand.archived || cand.id === activeItem.id) continue;

    const sameSubCat = cand.subCat === activeItem.subCat;
    const subCatScore = sameSubCat ? 26 : 0;

    const candTokens = extractShelfTokens(cand);
    let sharedCount = 0;
    for (const tok of activeTokens) {
      if (candTokens.has(tok)) sharedCount++;
    }
    const tokenScore = Math.min(25, sharedCount * 5);

    const candTone = describeTone(undefined, cand.name, cand.story);
    const toneScore = scoreTonePair(activeTone, candTone);

    const maxP = Math.max(activeItem.price, cand.price);
    const priceScore =
      maxP > 0 ? Math.round(10 * Math.max(0, 1 - Math.abs(activeItem.price - cand.price) / maxP)) : 0;

    const soldOutPenalty = cand.soldOut ? -6 : 0;
    const totalScore = subCatScore + tokenScore + toneScore + priceScore + soldOutPenalty;

    let matchReason = 'Pairs Well';
    if (sameSubCat && toneScore >= 14) matchReason = 'Cut & Tone';
    else if (sameSubCat) matchReason = 'Same Cut';
    else if (toneScore >= 15) matchReason = 'Tone Match';
    else if (sharedCount >= 2) matchReason = 'Similar Vibe';

    scored.push({
      id: `${cand.dept}-${cand.id}-${idx}`,
      name: cand.name,
      displayName: stripBrandPrefix(cand.name),
      priceStr: cand.priceStr,
      categoryLabel: deptLabel,
      imageUrl: cand.imageUrl,
      blendMultiply: cand.blendMultiply,
      swatch: candTone.swatch,
      matchReason,
      score: totalScore,
      soldOut: cand.soldOut,
      target: {
        kind: 'shelf',
        dept: cand.dept,
        index: idx,
      },
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aSold = a.soldOut ? 1 : 0;
    const bSold = b.soldOut ? 1 : 0;
    if (aSold !== bSold) return aSold - bSold;
    return a.name.localeCompare(b.name);
  });

  return scored.slice(0, limit);
}

export function getSimilarArrivalItems(params: {
  arrivals: readonly ArrivalOption[];
  products: Record<string, RunwayProduct>;
  activeIndex: number;
  limit?: number;
}): SimilarClothRecommendation[] {
  const { arrivals, products, activeIndex, limit = 4 } = params;
  const active = arrivals[activeIndex];
  if (!active || limit <= 0) return [];

  const activeTone = describeTone(active.swatch, active.color, active.name);
  const activeColorWords = new Set(tokenize(active.color));

  const scored: SimilarClothRecommendation[] = [];

  for (let idx = 0; idx < arrivals.length; idx++) {
    if (idx === activeIndex) continue;
    const cand = arrivals[idx];
    if (!cand) continue;
    if (products[arrivalProductId(cand.key)]?.archived) continue;

    const sameFamily = cand.family === active.family;
    const closeFamily =
      !sameFamily &&
      ((cand.family === 'long' && active.family === 'reflective') ||
        (cand.family === 'reflective' && active.family === 'long'));
    const familyScore = sameFamily ? 24 : closeFamily ? 14 : 0;

    const candTone = describeTone(cand.swatch, cand.color, cand.name);
    const toneScore = scoreTonePair(activeTone, candTone);

    const candColorWords = tokenize(cand.color);
    let wordOverlap = 0;
    for (const w of candColorWords) {
      if (activeColorWords.has(w)) wordOverlap++;
    }
    const colorWordScore = Math.min(8, wordOverlap * 4);

    const prod = products[arrivalProductId(cand.key)];
    const soldOut = Boolean(prod?.soldOut);
    const totalScore = familyScore + toneScore + colorWordScore + (soldOut ? -6 : 0);

    let matchReason = 'Pairs Well';
    if (sameFamily && toneScore >= 12) matchReason = 'Cut & Tone';
    else if (sameFamily) matchReason = 'Same Cut';
    else if (toneScore >= 14) matchReason = 'Tone Match';
    else if (closeFamily) matchReason = 'Same Series';

    scored.push({
      id: `arrival-${cand.key}`,
      name: cand.name,
      displayName: `${stripBrandPrefix(cand.name)} — ${cand.color.split('/')[0].trim()}`,
      priceStr: prod?.priceStr ?? '₦0',
      categoryLabel: cand.color,
      imageUrl: arrivalImage(cand.key, 'front'),
      colorwayKey: cand.key,
      colorwayLabel: cand.color,
      swatch: cand.swatch,
      matchReason,
      score: totalScore,
      soldOut,
      target: {
        kind: 'arrival',
        index: idx,
      },
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.name.localeCompare(b.name);
  });

  return scored.slice(0, limit);
}
