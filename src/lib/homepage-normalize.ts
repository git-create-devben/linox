import { clampDiscountPct, formatMoney, MAX_PRODUCT_PRICE_NGN } from '@/lib/money';
import { parseNairaPrice, syncHomePagePrices } from '@/lib/catalog-price-sync';
import {
  normalizeAvailablePieces,
  normalizeAvailableSizes,
  normalizeProductSizes,
} from '@/lib/product-availability';
import { normalizePlacements } from '@/lib/product-placement';
import { SHELF_DEPT_SIZES, SHELF_PRODUCTS, type ShelfProduct } from '@/components/rail/rail-store-data';
import { RAIL_CATEGORIES, RUNWAY_LOOKS, RUNWAY_PRODUCTS } from '@/lib/catalog';
import type {
  RailCategory,
  RailCategoryKey,
  RunwayLook,
  RunwayPin,
  RunwayProduct,
} from '@/types/catalog';
import {
  DEFAULT_HOME_ANNOUNCEMENT,
  DEFAULT_HOME_HERO,
  DEFAULT_HOME_POLICIES,
  DEFAULT_HOME_STOREFRONT,
  type HomeAnnouncementConfig,
  type HomeHeroConfig,
  type HomePageConfig,
  type HomePoliciesConfig,
  type HomeShelfMap,
  type HomeStorefrontConfig,
} from '@/types/homepage';

const RAIL_KEYS: readonly RailCategoryKey[] = [
  'shirts',
  'trousers',
  'jorts',
  'hoodies',
  'tracksuits',
  'outerwear',
];

const SHELF_DEPTS: readonly ('caps' | 'bags' | 'shoes')[] = ['caps', 'bags', 'shoes'];

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function cleanText(val: unknown, fallback: string, maxLen = 280): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function cleanAssetUrl(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  if (
    (trimmed.startsWith('/') && !trimmed.startsWith('//')) ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://')
  ) {
    return trimmed;
  }
  return fallback;
}

function cleanLinkUrl(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  if (
    trimmed.startsWith('#') ||
    (trimmed.startsWith('/') && !trimmed.startsWith('//')) ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://')
  ) {
    return trimmed;
  }
  return fallback;
}

export function getDefaultHomePageConfig(): HomePageConfig {
  return {
    hero: { ...DEFAULT_HOME_HERO },
    storefront: { ...DEFAULT_HOME_STOREFRONT },
    policies: { ...DEFAULT_HOME_POLICIES },
    announcement: { ...DEFAULT_HOME_ANNOUNCEMENT },
    looks: cloneJson(RUNWAY_LOOKS),
    runwayProducts: cloneJson(RUNWAY_PRODUCTS),
    railCategories: cloneJson(RAIL_CATEGORIES),
    shelfProducts: {
      caps: cloneJson([...SHELF_PRODUCTS.caps]),
      bags: cloneJson([...SHELF_PRODUCTS.bags]),
      shoes: cloneJson([...SHELF_PRODUCTS.shoes]),
    },
    updatedAt: new Date(0).toISOString(),
  };
}

function cleanOptionalText(val: unknown, fallback: string, maxLen = 160): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function normalizePolicies(raw: unknown): HomePoliciesConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_HOME_POLICIES };
  const p = raw as Partial<HomePoliciesConfig>;
  const minDays = Math.round(
    clampNumber(p.deliveryMinDays, 1, 60, DEFAULT_HOME_POLICIES.deliveryMinDays)
  );
  const maxDays = Math.max(
    minDays,
    Math.round(clampNumber(p.deliveryMaxDays, 1, 90, DEFAULT_HOME_POLICIES.deliveryMaxDays))
  );
  return {
    shippingNote: cleanOptionalText(p.shippingNote, DEFAULT_HOME_POLICIES.shippingNote, 160),
    deliveryEnabled:
      typeof p.deliveryEnabled === 'boolean'
        ? p.deliveryEnabled
        : DEFAULT_HOME_POLICIES.deliveryEnabled,
    deliveryMode: p.deliveryMode === 'custom' ? 'custom' : 'auto',
    deliveryPrefix: cleanText(p.deliveryPrefix, DEFAULT_HOME_POLICIES.deliveryPrefix, 120),
    deliveryMinDays: minDays,
    deliveryMaxDays: maxDays,
    deliveryCustomText: cleanOptionalText(
      p.deliveryCustomText,
      DEFAULT_HOME_POLICIES.deliveryCustomText,
      160
    ),
    returnsEnabled:
      typeof p.returnsEnabled === 'boolean'
        ? p.returnsEnabled
        : DEFAULT_HOME_POLICIES.returnsEnabled,
    returnsText: cleanOptionalText(p.returnsText, DEFAULT_HOME_POLICIES.returnsText, 160),
    shippingEnabled:
      typeof p.shippingEnabled === 'boolean'
        ? p.shippingEnabled
        : DEFAULT_HOME_POLICIES.shippingEnabled,
    shippingText: cleanOptionalText(p.shippingText, DEFAULT_HOME_POLICIES.shippingText, 160),
    pickupEnabled:
      typeof p.pickupEnabled === 'boolean'
        ? p.pickupEnabled
        : DEFAULT_HOME_POLICIES.pickupEnabled,
    pickupTitle: cleanOptionalText(p.pickupTitle, DEFAULT_HOME_POLICIES.pickupTitle, 160),
    pickupSubtitle: cleanOptionalText(
      p.pickupSubtitle,
      DEFAULT_HOME_POLICIES.pickupSubtitle,
      160
    ),
    accordionEnabled:
      typeof p.accordionEnabled === 'boolean'
        ? p.accordionEnabled
        : DEFAULT_HOME_POLICIES.accordionEnabled,
    accordionTitle: cleanOptionalText(
      p.accordionTitle,
      DEFAULT_HOME_POLICIES.accordionTitle,
      80
    ),
    accordionBody: cleanOptionalText(
      p.accordionBody,
      DEFAULT_HOME_POLICIES.accordionBody,
      2000
    ),
  };
}

function normalizeAnnouncement(raw: unknown): HomeAnnouncementConfig {
  // Pages saved before announcements existed get the welcome banner.
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_HOME_ANNOUNCEMENT };
  const a = raw as Partial<HomeAnnouncementConfig>;
  const message = cleanText(a.message, '', 160);
  return {
    // An empty tag is never shown, whatever the switch says.
    enabled: a.enabled === true && message.length > 0,
    eyebrow: cleanText(a.eyebrow, DEFAULT_HOME_ANNOUNCEMENT.eyebrow, 40),
    message,
    linkLabel: cleanText(a.linkLabel, '', 40),
    linkUrl: cleanLinkUrl(a.linkUrl, ''),
  };
}

const RAIL_DEFAULT_SIZES = ['S', 'M', 'L', 'XL'] as const;
const MAX_RAIL_ITEMS_PER_CATEGORY = 80;
const MAX_GALLERY_IMAGES = 12;

function normalizeImageGallery(
  rawImages: unknown,
  primaryFallback: string,
  secondaryFallback?: string
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (url: unknown) => {
    const cleaned = cleanAssetUrl(url, '');
    if (!cleaned || seen.has(cleaned)) return;
    seen.add(cleaned);
    out.push(cleaned);
  };
  if (Array.isArray(rawImages)) {
    for (const entry of rawImages) {
      push(entry);
      if (out.length >= MAX_GALLERY_IMAGES) break;
    }
  }
  if (out.length === 0) {
    push(primaryFallback);
    if (secondaryFallback) push(secondaryFallback);
  }
  return out.slice(0, MAX_GALLERY_IMAGES);
}

function normalizeRunwayProducts(raw: unknown): Record<string, RunwayProduct> {
  const fallback = cloneJson(RUNWAY_PRODUCTS);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fallback;

  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0) return {};

  const out: Record<string, RunwayProduct> = {};
  for (const [id, item] of entries) {
    if (!id || !item || typeof item !== 'object') continue;
    const p = item as Partial<RunwayProduct>;
    const seed = fallback[id];
    const price = Number(
      clampNumber(p.price, 0, MAX_PRODUCT_PRICE_NGN, seed?.price ?? 223500).toFixed(2)
    );
    const sizes =
      normalizeProductSizes(p.sizes) ?? seed?.sizes ?? ['S', 'M', 'L', 'XL'];

    const existingVariants = Array.isArray(p.variants)
      ? p.variants.filter(
          (v) =>
            v &&
            Number.isSafeInteger(v.id) &&
            typeof v.a === 'boolean' &&
            Array.isArray(v.o) &&
            v.o.every((s) => typeof s === 'string')
        )
      : [];
    const existingBySize = new Map<string, RunwayProduct['variants'][number]>();
    for (const v of existingVariants) {
      if (v.o[0]) existingBySize.set(v.o[0], v);
    }
    const baseVariantId = 58000000000000 + Math.abs(hashCode(id)) * 100;
    const usedIds = new Set(existingVariants.map((v) => v.id));
    let nextOffset = 0;
    const allocVariantId = () => {
      while (usedIds.has(baseVariantId + nextOffset)) nextOffset += 1;
      const allocated = baseVariantId + nextOffset;
      usedIds.add(allocated);
      nextOffset += 1;
      return allocated;
    };
    const variantsMatchSizes =
      existingVariants.length === sizes.length &&
      sizes.every((sz, idx) => existingVariants[idx]?.o[0] === sz);
    const variants = variantsMatchSizes
      ? existingVariants
      : sizes.map((sz) => existingBySize.get(sz) ?? { id: allocVariantId(), a: true, o: [sz] });

    const discountPct = clampDiscountPct(p.discountPct);
    const availablePieces = normalizeAvailablePieces(p.availablePieces);
    const soldOut = p.soldOut === true || availablePieces === 0;
    const archived = p.archived === true;
    const isNew = p.isNew === true;
    const primaryImage = cleanAssetUrl(p.image, seed?.image ?? '/assets/source-tshirt.webp');
    const gallery = normalizeImageGallery(p.images, primaryImage);

    const showIn = normalizePlacements(p.showIn);
    const safeId = cleanText(p.id, id, 80);
    out[safeId] = {
      id: safeId,
      name: cleanText(p.name, seed?.name ?? 'Untitled Piece', 120),
      vendor: cleanText(p.vendor, seed?.vendor ?? 'LINØX', 80),
      type: cleanText(p.type, seed?.type ?? 'Curated Runway Piece', 120),
      price,
      priceStr: formatMoney(price),
      image: gallery[0] ?? primaryImage,
      ...(gallery.length > 1 ? { images: gallery } : {}),
      w: Math.round(clampNumber(p.w, 60, 2000, seed?.w ?? 400)),
      h: Math.round(clampNumber(p.h, 60, 2000, seed?.h ?? 500)),
      sw: Math.round(clampNumber(p.sw, 40, 800, seed?.sw ?? 160)),
      sh: Math.round(clampNumber(p.sh, 40, 800, seed?.sh ?? 200)),
      legend: cleanText(
        p.legend,
        seed?.legend ?? (sizes.every((s) => /^\d+$/.test(s)) ? 'Shoe size' : 'Size'),
        40
      ),
      sizes,
      variants,
      url: cleanLinkUrl(p.url, seed?.url ?? '#store-clothing'),
      ...(showIn ? { showIn } : {}),
      ...(p.photoHasHanger === true ? { photoHasHanger: true } : {}),
      ...(isNew ? { isNew: true } : {}),
      ...(soldOut ? { soldOut: true } : {}),
      ...(discountPct > 0 ? { discountPct } : {}),
      ...(availablePieces !== undefined ? { availablePieces } : {}),
      ...(archived ? { archived: true } : {}),
    };
  }

  return Object.keys(out).length > 0 ? out : fallback;
}

function hashCode(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return h;
}

function normalizeLooks(
  raw: unknown,
  products: Record<string, RunwayProduct>
): RunwayLook[] {
  const fallback = cloneJson(RUNWAY_LOOKS);
  if (!Array.isArray(raw) || raw.length === 0) return fallback;

  const productIds = Object.keys(products);
  const firstProductId = productIds[0] ?? '';
  const out: RunwayLook[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const look = item as Partial<RunwayLook>;
    const seed = fallback[i];
    const image640 = cleanAssetUrl(
      look.image640,
      seed?.image640 ?? '/assets/model-1-640.webp'
    );
    const image1080 = cleanAssetUrl(look.image1080, image640);

    const rawPins = Array.isArray(look.pins) ? look.pins : [];
    const pins: RunwayPin[] = [];
    for (const rp of rawPins) {
      if (!rp || typeof rp !== 'object') continue;
      const pin = rp as Partial<RunwayPin>;
      const productId =
        typeof pin.productId === 'string' && products[pin.productId]
          ? pin.productId
          : firstProductId;
      if (!productId || !products[productId]) continue;
      pins.push({
        productId,
        x: Math.round(clampNumber(pin.x, 5, 95, 50)),
        y: Math.round(clampNumber(pin.y, 5, 95, 50)),
        ...(pin.isNew ? { isNew: true } : {}),
      });
    }

    out.push({
      key: cleanText(look.key, seed?.key ?? `look-${i + 1}`, 40),
      name: cleanText(look.name, seed?.name ?? `Look ${i + 1}`, 80),
      description: cleanText(look.description, seed?.description ?? '', 240),
      image640,
      image1080,
      ...(Number(look.imageWidth) > 0 && Number(look.imageHeight) > 0
        ? {
            imageWidth: Math.round(clampNumber(look.imageWidth, 1, 12000, 1100)),
            imageHeight: Math.round(clampNumber(look.imageHeight, 1, 12000, 1956)),
          }
        : {}),
      ...(look.framing === 'portrait' ? { framing: 'portrait' as const } : {}),
      ...(look.pose === 'crouching' ? { pose: 'crouching' as const } : {}),
      ...(Array.isArray(look.outfitPieces) ? {
        outfitPieces: look.outfitPieces
          .filter((piece) => piece && typeof piece.name === 'string' && typeof piece.image === 'string')
          .slice(0, 8)
          .map((piece) => ({
            name: cleanText(piece.name, 'LINØX piece', 120),
            image: cleanAssetUrl(piece.image, '/assets/source-tshirt.webp'),
          })),
      } : {}),
      // An explicitly untagged campaign photo must never acquire an unrelated shop item.
      pins:
        (Array.isArray(look.pins) && look.pins.length === 0) || !firstProductId
          ? []
          : pins.length > 0
            ? pins
            : [{ productId: firstProductId, x: 50, y: 45 }],
    });
  }

  return out.length > 0 ? out : fallback;
}

function normalizeRailCategories(
  raw: unknown
): Record<RailCategoryKey, RailCategory> {
  const fallback = cloneJson(RAIL_CATEGORIES);
  if (!raw || typeof raw !== 'object') return fallback;
  const record = raw as Partial<Record<RailCategoryKey, Partial<RailCategory>>>;

  const out = {} as Record<RailCategoryKey, RailCategory>;
  for (const key of RAIL_KEYS) {
    const seedCat = fallback[key];
    const rawCat = record[key];
    const hasExplicitItems = Array.isArray(rawCat?.items);
    const rawItems = hasExplicitItems ? rawCat!.items! : [];
    const usedSpriteIndices = new Set<number>();

    const pickUniqueSpriteIndex = (desired: number): number => {
      const mod = ((desired % 10) + 10) % 10;
      const preferred = [desired, mod, mod + 10, mod + 20];
      for (const candidate of preferred) {
        if (candidate >= 0 && candidate < MAX_RAIL_ITEMS_PER_CATEGORY && !usedSpriteIndices.has(candidate)) {
          usedSpriteIndices.add(candidate);
          return candidate;
        }
      }
      for (let candidate = 0; candidate < MAX_RAIL_ITEMS_PER_CATEGORY; candidate++) {
        if (!usedSpriteIndices.has(candidate)) {
          usedSpriteIndices.add(candidate);
          return candidate;
        }
      }
      return desired;
    };

    const items = hasExplicitItems
      ? rawItems.slice(0, MAX_RAIL_ITEMS_PER_CATEGORY).map((it, idx) => {
          const fallbackItem = seedCat.items[idx] ?? seedCat.items[0];
          const rawPrimaryUrl =
            typeof it?.imageUrl === 'string' && it.imageUrl.trim()
              ? cleanAssetUrl(it.imageUrl, '')
              : '';
          const rawBackUrl =
            typeof it?.backImageUrl === 'string' && it.backImageUrl.trim()
              ? cleanAssetUrl(it.backImageUrl, '')
              : '';
          const gallery = normalizeImageGallery(it?.images, rawPrimaryUrl, rawBackUrl);
          const imageUrl = gallery[0] ?? rawPrimaryUrl;
          const backImageUrl = rawBackUrl || (gallery.length > 1 ? gallery[1] : '');
          const rawColorways = Array.isArray(it?.colorways) ? it.colorways : [];
          const seenCwKeys = new Set<string>();
          const colorways = rawColorways
            .slice(0, 8)
            .map((cw, cIdx) => {
              if (!cw || typeof cw !== 'object') return null;
              const cwImg = cleanAssetUrl(cw.imageUrl, '');
              if (!cwImg) return null;
              const cwBack =
                typeof cw.backImageUrl === 'string' && cw.backImageUrl.trim()
                  ? cleanAssetUrl(cw.backImageUrl, '')
                  : '';
              const baseKey = cleanText(cw.key, `color-${cIdx + 1}`, 96);
              let uniqueKey = baseKey;
              let suffix = 2;
              while (seenCwKeys.has(uniqueKey)) {
                uniqueKey = `${baseKey}-${suffix++}`;
              }
              seenCwKeys.add(uniqueKey);
              return {
                key: uniqueKey,
                label: cleanText(cw.label, `COLOR ${cIdx + 1}`, 48),
                swatch:
                  typeof cw.swatch === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(cw.swatch.trim())
                    ? cw.swatch.trim()
                    : '#161A1C',
                imageUrl: cwImg,
                ...(cwBack ? { backImageUrl: cwBack } : {}),
              };
            })
            .filter((cw): cw is NonNullable<typeof cw> => cw !== null);

          const desiredSprite = Math.round(
            clampNumber(
              it?.spriteIndex,
              0,
              MAX_RAIL_ITEMS_PER_CATEGORY - 1,
              fallbackItem?.spriteIndex ?? idx
            )
          );

          const rawPrice = cleanText(it?.price, fallbackItem?.price ?? '₦0', 24);
          const normalizedPrice = /[0-9]/.test(rawPrice)
            ? formatMoney(parseNairaPrice(rawPrice))
            : fallbackItem?.price ?? '₦0';
          const discountPct = clampDiscountPct(it?.discountPct);
          const availablePieces = normalizeAvailablePieces(it?.availablePieces);
          const customSizes = normalizeProductSizes(it?.sizes, RAIL_DEFAULT_SIZES);
          const availableSizes = normalizeAvailableSizes(
            it?.availableSizes,
            customSizes ?? RAIL_DEFAULT_SIZES
          );
          const soldOut = it?.soldOut === true || availablePieces === 0;
          const archived = it?.archived === true;
          const isNew = it?.isNew === true;

          return {
            name: cleanText(it?.name, fallbackItem?.name ?? 'LINØX Garment', 120),
            price: normalizedPrice,
            spriteIndex: pickUniqueSpriteIndex(desiredSprite),
            ...(imageUrl ? { imageUrl } : {}),
            ...(backImageUrl ? { backImageUrl } : {}),
            ...(gallery.length > 1 ? { images: gallery } : {}),
            ...(colorways.length > 0 ? { colorways } : {}),
            ...(customSizes ? { sizes: customSizes } : {}),
            ...(it?.photoHasHanger === true ? { photoHasHanger: true } : {}),
            ...(isNew ? { isNew: true } : {}),
            ...(soldOut ? { soldOut: true } : {}),
            ...(discountPct > 0 ? { discountPct } : {}),
            ...(availablePieces !== undefined ? { availablePieces } : {}),
            ...(availableSizes !== undefined ? { availableSizes } : {}),
            ...(archived ? { archived: true } : {}),
          };
        })
      : seedCat.items.slice(0, MAX_RAIL_ITEMS_PER_CATEGORY).map((it) => ({
          ...it,
          spriteIndex: pickUniqueSpriteIndex(
            Math.round(clampNumber(it.spriteIndex, 0, MAX_RAIL_ITEMS_PER_CATEGORY - 1, 0))
          ),
        }));

    out[key] = {
      key,
      label: cleanText(rawCat?.label, seedCat.label, 30),
      title: cleanText(rawCat?.title, seedCat.title, 40),
      items,
    };
  }
  return out;
}

function normalizeShelfProducts(raw: unknown): HomeShelfMap {
  const fallback: HomeShelfMap = {
    caps: cloneJson([...SHELF_PRODUCTS.caps]),
    bags: cloneJson([...SHELF_PRODUCTS.bags]),
    shoes: cloneJson([...SHELF_PRODUCTS.shoes]),
  };
  if (!raw || typeof raw !== 'object') return fallback;
  const record = raw as Partial<Record<'caps' | 'bags' | 'shoes', unknown>>;

  const out: HomeShelfMap = { caps: [], bags: [], shoes: [] };
  for (const dept of SHELF_DEPTS) {
    const list = record[dept];
    if (!Array.isArray(list)) {
      out[dept] = fallback[dept];
      continue;
    }
    const normalized: ShelfProduct[] = [];
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Partial<ShelfProduct>;
      const seed = fallback[dept][i] ?? fallback[dept][0];
      const priceNum = Number(
        clampNumber(item.price, 0, MAX_PRODUCT_PRICE_NGN, seed?.price ?? 142500).toFixed(2)
      );
      const priceStr =
        typeof item.priceStr === 'string' && item.priceStr.trim()
          ? item.priceStr.trim().slice(0, 24)
          : formatMoney(Math.round(priceNum));
      const legacyImage =
        typeof (entry as { image?: unknown }).image === 'string'
          ? (entry as { image: string }).image
          : undefined;
      const rawColorways = Array.isArray(item.colorways) ? item.colorways : [];
      const seenCwKeys = new Set<string>();
      const colorways = rawColorways
        .slice(0, 8)
        .map((cw, cIdx) => {
          if (!cw || typeof cw !== 'object') return null;
          const cwImg = cleanAssetUrl(cw.imageUrl, '');
          if (!cwImg) return null;
          const cwBack =
            typeof cw.backImageUrl === 'string' && cw.backImageUrl.trim()
              ? cleanAssetUrl(cw.backImageUrl, '')
              : '';
          const baseKey = cleanText(cw.key, `color-${cIdx + 1}`, 96);
          let uniqueKey = baseKey;
          let suffix = 2;
          while (seenCwKeys.has(uniqueKey)) {
            uniqueKey = `${baseKey}-${suffix++}`;
          }
          seenCwKeys.add(uniqueKey);
          return {
            key: uniqueKey,
            label: cleanText(cw.label, `COLOR ${cIdx + 1}`, 48),
            swatch:
              typeof cw.swatch === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(cw.swatch.trim())
                ? cw.swatch.trim()
                : '#161A1C',
            imageUrl: cwImg,
            ...(cwBack ? { backImageUrl: cwBack } : {}),
          };
        })
        .filter((cw): cw is NonNullable<typeof cw> => cw !== null);
      const discountPct = clampDiscountPct(item.discountPct);
      const availablePieces = normalizeAvailablePieces(item.availablePieces);
      const customSizes = normalizeProductSizes(item.sizes, SHELF_DEPT_SIZES[dept]);
      const availableSizes = normalizeAvailableSizes(
        item.availableSizes,
        customSizes ?? SHELF_DEPT_SIZES[dept]
      );
      const soldOut = item.soldOut === true || availablePieces === 0;
      const archived = item.archived === true;
      const isNew = item.isNew === true;
      const primaryImage = cleanAssetUrl(
        item.imageUrl ?? legacyImage,
        seed?.imageUrl ?? '/assets/store/cap-obsidian-6p.svg'
      );
      const gallery = normalizeImageGallery(item.images, primaryImage);
      normalized.push({
        id: cleanText(item.id, `${dept}-custom-${i + 1}`, 80),
        dept,
        subCat: cleanText(item.subCat, seed?.subCat ?? 'archive', 40),
        name: cleanText(item.name, seed?.name ?? 'Studio Item', 100),
        priceStr,
        price: priceNum,
        imageUrl: gallery[0] ?? primaryImage,
        ...(gallery.length > 1 ? { images: gallery } : {}),
        ...(colorways.length > 0 ? { colorways } : {}),
        ...(customSizes ? { sizes: customSizes } : {}),
        ...(isNew ? { isNew: true } : {}),
        ...(item.blendMultiply ? { blendMultiply: true } : {}),
        story: cleanText(item.story, seed?.story ?? '', 260),
        ...(soldOut ? { soldOut: true } : {}),
        ...(discountPct > 0 ? { discountPct } : {}),
        ...(availablePieces !== undefined ? { availablePieces } : {}),
        ...(availableSizes !== undefined ? { availableSizes } : {}),
        ...(archived ? { archived: true } : {}),
      });
    }
    out[dept] = list.length === 0 ? [] : normalized.length > 0 ? normalized : fallback[dept];
  }
  return out;
}

export function normalizeHomePageConfig(
  input: Partial<HomePageConfig> | null | undefined,
  updatedBy?: string,
  options?: { skipSync?: boolean }
): HomePageConfig {
  const defaults = getDefaultHomePageConfig();
  if (!input || typeof input !== 'object') {
    return { ...defaults, updatedAt: new Date().toISOString(), updatedBy };
  }

  const heroIn: Partial<HomeHeroConfig> = input.hero ?? {};
  const hero: HomeHeroConfig = {
    title: cleanText(heroIn.title, defaults.hero.title, 80),
    subtitle: cleanText(heroIn.subtitle, defaults.hero.subtitle, 220),
    panelTitle: cleanText(heroIn.panelTitle, defaults.hero.panelTitle, 60),
    bundleTitle: cleanText(heroIn.bundleTitle, defaults.hero.bundleTitle, 80),
    bundleDiscountPct: Math.round(
      clampNumber(heroIn.bundleDiscountPct, 0, 80, defaults.hero.bundleDiscountPct)
    ),
    autoplay:
      typeof heroIn.autoplay === 'boolean' ? heroIn.autoplay : defaults.hero.autoplay,
    autoplaySpeedMs: Math.round(
      clampNumber(heroIn.autoplaySpeedMs, 2000, 15000, defaults.hero.autoplaySpeedMs)
    ),
  };

  const sfIn: Partial<HomeStorefrontConfig> = input.storefront ?? {};
  const storefront: HomeStorefrontConfig = {
    subline: cleanText(sfIn.subline, defaults.storefront.subline, 40),
    guideTitle: cleanText(sfIn.guideTitle, defaults.storefront.guideTitle, 60),
    guideBody: cleanText(sfIn.guideBody, defaults.storefront.guideBody, 320),
    studioCtaLabel: cleanText(
      sfIn.studioCtaLabel,
      defaults.storefront.studioCtaLabel,
      60
    ),
  };

  const announcement = normalizeAnnouncement(input.announcement);
  const policies = normalizePolicies(input.policies);
  const runwayProducts = normalizeRunwayProducts(input.runwayProducts);
  const looks = normalizeLooks(input.looks, runwayProducts);
  const railCategories = normalizeRailCategories(input.railCategories);
  const shelfProducts = normalizeShelfProducts(input.shelfProducts);
  const rawDeleted = Array.isArray(input.deletedProductIds) ? input.deletedProductIds : [];
  const deletedProductIds = Array.from(
    new Set(
      rawDeleted
        .filter((id): id is string => typeof id === 'string')
        .map((id) => id.trim().slice(0, 120))
        .filter((id) => Boolean(id) && !Object.prototype.hasOwnProperty.call(runwayProducts, id))
    )
  ).slice(0, 200);

  const stockSold = Object.fromEntries(
    Object.entries(input.stockSold ?? {}).filter(([, sold]) => Number.isSafeInteger(sold) && sold > 0)
  );

  const result: HomePageConfig = {
    hero,
    storefront,
    policies,
    announcement,
    looks,
    runwayProducts,
    railCategories,
    shelfProducts,
    ...(deletedProductIds.length > 0 ? { deletedProductIds } : {}),
    ...(Object.keys(stockSold).length > 0 ? { stockSold } : {}),
    updatedAt:
      typeof input.updatedAt === 'string' && input.updatedAt
        ? input.updatedAt
        : new Date().toISOString(),
    ...(updatedBy ? { updatedBy } : input.updatedBy ? { updatedBy: input.updatedBy } : {}),
  };

  return options?.skipSync ? result : syncHomePagePrices(result);
}
