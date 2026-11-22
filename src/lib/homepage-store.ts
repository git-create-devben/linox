import crypto from 'node:crypto';
import { formatMoney, MAX_PRODUCT_PRICE_NGN } from '@/lib/money';
import fs from 'node:fs/promises';
import path from 'node:path';
import { SHELF_PRODUCTS, type ShelfProduct } from '@/components/rail/rail-store-data';
import { RAIL_CATEGORIES, RUNWAY_LOOKS, RUNWAY_PRODUCTS } from '@/lib/catalog';
import { DATA_ROOT } from '@/lib/studio-store';
import type {
  RailCategory,
  RailCategoryKey,
  RunwayLook,
  RunwayPin,
  RunwayProduct,
} from '@/types/catalog';
import {
  DEFAULT_HOME_HERO,
  DEFAULT_HOME_STOREFRONT,
  type HomeHeroConfig,
  type HomePageConfig,
  type HomeShelfMap,
  type HomeStorefrontConfig,
} from '@/types/homepage';

export { DEFAULT_HOME_HERO, DEFAULT_HOME_STOREFRONT };

const HOMEPAGE_FILE = path.join(DATA_ROOT, 'homepage.json');

const RAIL_KEYS: readonly RailCategoryKey[] = [
  'shirts',
  'trousers',
  'hoodies',
  'outerwear',
  'archive',
];

const SHELF_DEPTS: readonly ('caps' | 'bags' | 'shoes')[] = ['caps', 'bags', 'shoes'];

const globalHomepageLock = globalThis as typeof globalThis & {
  __linoxHomepageLock?: Promise<void>;
};

async function withHomepageLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = globalHomepageLock.__linoxHomepageLock ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  globalHomepageLock.__linoxHomepageLock = prev.then(() => current, () => current);
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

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

function normalizeRunwayProducts(raw: unknown): Record<string, RunwayProduct> {
  const fallback = cloneJson(RUNWAY_PRODUCTS);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fallback;

  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0) return fallback;

  const out: Record<string, RunwayProduct> = {};
  for (const [id, item] of entries) {
    if (!id || !item || typeof item !== 'object') continue;
    const p = item as Partial<RunwayProduct>;
    const seed = fallback[id];
    const price = Number(
      clampNumber(p.price, 0, MAX_PRODUCT_PRICE_NGN, seed?.price ?? 223500).toFixed(2)
    );
    const sizes =
      Array.isArray(p.sizes) && p.sizes.every((s) => typeof s === 'string' && s.trim()) && p.sizes.length > 0
        ? p.sizes.map((s) => s.trim())
        : seed?.sizes ?? ['S', 'M', 'L', 'XL'];

    const variants =
      Array.isArray(p.variants) &&
      p.variants.length > 0 &&
      p.variants.every(
        (v) =>
          v &&
          Number.isSafeInteger(v.id) &&
          typeof v.a === 'boolean' &&
          Array.isArray(v.o) &&
          v.o.every((s) => typeof s === 'string')
      )
        ? p.variants
        : sizes.map((sz, idx) => ({
            id: 58000000000000 + Math.abs(hashCode(id)) * 100 + idx,
            a: true,
            o: [sz],
          }));

    const safeId = cleanText(p.id, id, 80);
    out[safeId] = {
      id: safeId,
      name: cleanText(p.name, seed?.name ?? 'Untitled Piece', 120),
      vendor: cleanText(p.vendor, seed?.vendor ?? 'LINOX', 80),
      type: cleanText(p.type, seed?.type ?? 'Curated Runway Piece', 120),
      price,
      priceStr: formatMoney(price),
      image: cleanAssetUrl(p.image, seed?.image ?? '/assets/source-tshirt.webp'),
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
  const firstProductId = productIds[0] ?? 'tshirt';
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
      pins: pins.length > 0 ? pins : [{ productId: firstProductId, x: 50, y: 45 }],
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
    const rawItems = Array.isArray(rawCat?.items) ? rawCat.items : [];
    const items =
      rawItems.length > 0
        ? rawItems.slice(0, 10).map((it, idx) => {
            const fallbackItem = seedCat.items[idx] ?? seedCat.items[0];
            return {
              name: cleanText(it?.name, fallbackItem.name, 90),
              price: cleanText(it?.price, fallbackItem.price, 24),
              spriteIndex: Math.round(
                clampNumber(it?.spriteIndex, 0, 9, fallbackItem.spriteIndex)
              ),
            };
          })
        : seedCat.items;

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
      normalized.push({
        id: cleanText(item.id, `${dept}-custom-${i + 1}`, 80),
        dept,
        subCat: cleanText(item.subCat, seed?.subCat ?? 'archive', 40),
        name: cleanText(item.name, seed?.name ?? 'Studio Item', 100),
        priceStr,
        price: priceNum,
        imageUrl: cleanAssetUrl(item.imageUrl, seed?.imageUrl ?? '/assets/store/cap-obsidian-6p.svg'),
        ...(item.blendMultiply ? { blendMultiply: true } : {}),
        story: cleanText(item.story, seed?.story ?? '', 260),
      });
    }
    out[dept] = normalized.length > 0 ? normalized : fallback[dept];
  }
  return out;
}

export function normalizeHomePageConfig(
  input: Partial<HomePageConfig> | null | undefined,
  updatedBy?: string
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

  const runwayProducts = normalizeRunwayProducts(input.runwayProducts);
  const looks = normalizeLooks(input.looks, runwayProducts);
  const railCategories = normalizeRailCategories(input.railCategories);
  const shelfProducts = normalizeShelfProducts(input.shelfProducts);

  return {
    hero,
    storefront,
    looks,
    runwayProducts,
    railCategories,
    shelfProducts,
    updatedAt:
      typeof input.updatedAt === 'string' && input.updatedAt
        ? input.updatedAt
        : new Date().toISOString(),
    ...(updatedBy ? { updatedBy } : input.updatedBy ? { updatedBy: input.updatedBy } : {}),
  };
}

async function readHomepageJsonSafe(): Promise<Partial<HomePageConfig> | null> {
  try {
    const raw = await fs.readFile(HOMEPAGE_FILE, 'utf8');
    return JSON.parse(raw) as Partial<HomePageConfig>;
  } catch {
    return null;
  }
}

async function writeHomepageAtomic(config: HomePageConfig): Promise<void> {
  await fs.mkdir(path.dirname(HOMEPAGE_FILE), { recursive: true });
  const tmpPath = `${HOMEPAGE_FILE}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(config, null, 2), 'utf8');
  await fs.rename(tmpPath, HOMEPAGE_FILE);
}

/** Load the live Home Page CMS configuration, falling back cleanly to seeded defaults. */
export async function getHomePageConfig(): Promise<HomePageConfig> {
  return withHomepageLock(async () => {
    const raw = await readHomepageJsonSafe();
    if (!raw) {
      return getDefaultHomePageConfig();
    }
    return normalizeHomePageConfig(raw);
  });
}

/** Validate and atomically persist updated Home Page CMS configuration. */
export async function saveHomePageConfig(
  input: Partial<HomePageConfig>,
  updatedBy?: string
): Promise<HomePageConfig> {
  return withHomepageLock(async () => {
    const next = normalizeHomePageConfig(
      { ...input, updatedAt: new Date().toISOString() },
      updatedBy
    );
    await writeHomepageAtomic(next);
    return next;
  });
}

/** Reset Home Page CMS configuration back to seeded defaults. */
export async function resetHomePageConfig(updatedBy?: string): Promise<HomePageConfig> {
  return withHomepageLock(async () => {
    const next: HomePageConfig = {
      ...getDefaultHomePageConfig(),
      updatedAt: new Date().toISOString(),
      ...(updatedBy ? { updatedBy } : {}),
    };
    await writeHomepageAtomic(next);
    return next;
  });
}
