/** Pure Lookbook helpers — safe to import from client components. */
import {
  DEFAULT_LOOKBOOK_CONFIG,
  DEFAULT_LOOKBOOK_ENTRIES,
  type LookbookConfig,
  type LookbookEntry,
  type LookbookGarmentTag,
} from '@/types/lookbook';

const MAX_LOOKBOOK_ENTRIES = 160;
export const MAX_PIECES_PER_ENTRY = 8;

const AUTO_FILENAME_RE =
  /^(img|dsc|pxl|dscf|mvimg|photo|image|whatsapp|screenshot|untitled|copy)([-_.\s]|\d|$)/i;

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function cleanText(val: unknown, fallback: string, maxLen: number): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function cleanOptionalText(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

function cleanAssetUrl(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  if (
    (trimmed.startsWith('/') && !trimmed.startsWith('//')) ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://')
  ) {
    return trimmed;
  }
  return undefined;
}

function clampDim(val: unknown): number | undefined {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return Math.max(1, Math.min(12000, Math.round(num)));
}

function sanitizeId(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

function normalizePieces(raw: unknown): LookbookGarmentTag[] {
  if (!Array.isArray(raw)) return [];
  const out: LookbookGarmentTag[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const tag = item as Partial<LookbookGarmentTag>;
    const label = cleanOptionalText(tag.label, 120);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(
      typeof tag.productRef === 'string'
        ? { label, productRef: tag.productRef.trim().slice(0, 200) }
        : { label }
    );
    if (out.length >= MAX_PIECES_PER_ENTRY) break;
  }
  return out;
}

export function getDefaultLookbookConfig(): LookbookConfig {
  return cloneJson(DEFAULT_LOOKBOOK_CONFIG);
}

/** Convert an uploaded filename into a clean Lookbook title when it looks human-authored. */
export function deriveLookTitleFromFilename(fileName: string, nextNumber: number): string {
  const fallback = `Editorial Look ${String(Math.max(1, nextNumber)).padStart(2, '0')}`;
  const withoutExt = fileName.replace(/\.[^.]+$/, '').trim();
  if (!withoutExt) return fallback;
  if (/^\d+$/.test(withoutExt) || AUTO_FILENAME_RE.test(withoutExt)) {
    return fallback;
  }
  const words = withoutExt
    .split(/[-_\s]+/)
    .map((w) => w.trim())
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  if (words.length === 0) return fallback;
  return words.join(' ').slice(0, 80);
}

/** Validate and normalize a Lookbook configuration. Preserves an explicit empty `entries: []`. */
export function normalizeLookbookConfig(
  input: Partial<LookbookConfig> | null | undefined,
  updatedBy?: string
): LookbookConfig {
  const defaults = getDefaultLookbookConfig();
  if (!input || typeof input !== 'object') {
    return {
      ...defaults,
      updatedAt: new Date().toISOString(),
      ...(updatedBy ? { updatedBy } : {}),
    };
  }

  let entries: LookbookEntry[];
  if (!Array.isArray(input.entries)) {
    entries = cloneJson(DEFAULT_LOOKBOOK_ENTRIES);
  } else {
    entries = [];
    const seenIds = new Set<string>();
    for (let i = 0; i < input.entries.length && entries.length < MAX_LOOKBOOK_ENTRIES; i++) {
      const raw = input.entries[i];
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Partial<LookbookEntry>;
      const imageUrl = cleanAssetUrl(item.imageUrl);
      if (!imageUrl) continue;

      const baseId = sanitizeId(item.id, `look-${i + 1}`);
      let uniqueId = baseId;
      let suffix = 2;
      while (seenIds.has(uniqueId)) {
        uniqueId = `${baseId.slice(0, 56)}-${suffix++}`;
      }
      seenIds.add(uniqueId);

      const secondaryImageUrl = cleanAssetUrl(item.secondaryImageUrl);
      const modelLabel = cleanOptionalText(item.modelLabel, 80);
      const width = clampDim(item.width);
      const height = clampDim(item.height);
      const createdAt =
        typeof item.createdAt === 'string' && item.createdAt.trim()
          ? item.createdAt.trim().slice(0, 40)
          : undefined;

      entries.push({
        id: uniqueId,
        title: cleanText(item.title, `Editorial Look ${String(i + 1).padStart(2, '0')}`, 80),
        caption: typeof item.caption === 'string' ? item.caption.trim().slice(0, 260) : '',
        collection: cleanText(item.collection, 'New Drop', 48),
        ...(modelLabel ? { modelLabel } : {}),
        imageUrl,
        ...(secondaryImageUrl ? { secondaryImageUrl } : {}),
        ...(width ? { width } : {}),
        ...(height ? { height } : {}),
        fit: item.fit === 'contain' ? 'contain' : 'cover',
        pieces: normalizePieces(item.pieces),
        ...(item.isPlaceholder === true ? { isPlaceholder: true } : {}),
        published: item.published !== false,
        ...(item.archived === true ? { archived: true } : {}),
        ...(createdAt ? { createdAt } : {}),
      });
    }
  }

  return {
    title: cleanText(input.title, defaults.title, 90),
    subtitle: cleanText(input.subtitle, defaults.subtitle, 280),
    entries,
    updatedAt:
      typeof input.updatedAt === 'string' && input.updatedAt
        ? input.updatedAt
        : new Date().toISOString(),
    ...(updatedBy ? { updatedBy } : input.updatedBy ? { updatedBy: input.updatedBy } : {}),
  };
}

/** Return only published, non-archived lookbook entries for the public page. */
export function filterPublicLookbookConfig(config: LookbookConfig): LookbookConfig {
  return {
    ...config,
    entries: config.entries.filter((entry) => entry.published && !entry.archived),
  };
}

/** Looks with two angles, or one landscape photo, take a double-width tile. */
export function isWideLook(entry: LookbookEntry): boolean {
  if (entry.secondaryImageUrl) return true;
  return Boolean(entry.width && entry.height && entry.width > entry.height * 1.15);
}

/** Collection names in the order they first appear. */
export function listLookbookCollections(entries: LookbookEntry[]): string[] {
  return [...new Set(entries.map((entry) => entry.collection))];
}
