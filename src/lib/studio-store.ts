import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  AI_STYLIST_LOOKS_BY_GENDER,
  MAISON_DEFAULT_LOOKS,
  MAISON_PRODUCTS,
} from './maison-data';
import {
  buildLookSignature,
  normalizeLegacyProduct,
  type LookCacheEntry,
  type LookCacheStats,
  type StudioJob,
  type StudioProduct,
} from './studio-types';

export const DATA_ROOT = path.resolve(process.cwd(), '.linox-data');
export const CACHE_ROOT = path.resolve(process.cwd(), '.linox-cache');
const CATALOG_FILE = path.join(DATA_ROOT, 'catalog.json');
const JOBS_FILE = path.join(DATA_ROOT, 'jobs.json');
const LOOK_CACHE_FILE = path.join(DATA_ROOT, 'look-cache.json');

const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/;

const globalStore = globalThis as typeof globalThis & {
  __linoxStoreLock?: Promise<void>;
};

async function withStoreLock<T>(fn: () => Promise<T>): Promise<T> {
  const previous = globalStore.__linoxStoreLock ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  globalStore.__linoxStoreLock = previous.then(() => current, () => current);
  await previous;
  try {
    return await fn();
  } finally {
    release();
  }
}

async function readJsonSafe<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

function mergeWithBuiltins(existing: StudioProduct[] | null): {
  products: StudioProduct[];
  changed: boolean;
} {
  if (!Array.isArray(existing) || existing.length === 0) {
    const now = new Date().toISOString();
    return {
      products: MAISON_PRODUCTS.map((p) => normalizeLegacyProduct(p, now)),
      changed: true,
    };
  }

  const byKey = new Map(existing.map((p) => [p.key, p]));
  let changed = false;
  const now = new Date().toISOString();

  for (const rawBuiltin of MAISON_PRODUCTS) {
    if (!byKey.has(rawBuiltin.key)) {
      byKey.set(rawBuiltin.key, normalizeLegacyProduct(rawBuiltin, now));
      changed = true;
    }
  }

  return { products: Array.from(byKey.values()), changed };
}

export async function getStudioProducts(options?: {
  includeUnpublished?: boolean;
}): Promise<StudioProduct[]> {
  return withStoreLock(async () => {
    const raw = await readJsonSafe<StudioProduct[]>(CATALOG_FILE);
    const { products, changed } = mergeWithBuiltins(raw);
    if (changed) {
      await writeJsonAtomic(CATALOG_FILE, products);
    }
    if (options?.includeUnpublished) return products;
    return products.filter((p) => p.published);
  });
}

export async function getStudioProductMap(options?: {
  includeUnpublished?: boolean;
}): Promise<Record<string, StudioProduct>> {
  const products = await getStudioProducts(options);
  return Object.fromEntries(products.map((p) => [p.key, p]));
}

export async function getStudioProductByKey(key: string): Promise<StudioProduct | null> {
  const products = await getStudioProducts({ includeUnpublished: true });
  return products.find((p) => p.key === key) ?? null;
}

export async function upsertStudioProduct(product: StudioProduct): Promise<StudioProduct> {
  return withStoreLock(async () => {
    const raw = await readJsonSafe<StudioProduct[]>(CATALOG_FILE);
    const { products } = mergeWithBuiltins(raw);
    const idx = products.findIndex((p) => p.key === product.key);
    const updated: StudioProduct = {
      ...product,
      updatedAt: new Date().toISOString(),
    };
    if (idx >= 0) {
      products[idx] = updated;
    } else {
      products.unshift(updated);
    }
    await writeJsonAtomic(CATALOG_FILE, products);
    return updated;
  });
}

export async function updateStudioProduct(
  key: string,
  updater: (product: StudioProduct) => StudioProduct
): Promise<StudioProduct | null> {
  return withStoreLock(async () => {
    const raw = await readJsonSafe<StudioProduct[]>(CATALOG_FILE);
    const { products } = mergeWithBuiltins(raw);
    const idx = products.findIndex((p) => p.key === key);
    if (idx < 0) return null;
    const next = updater(products[idx]);
    products[idx] = {
      ...next,
      updatedAt: new Date().toISOString(),
    };
    await writeJsonAtomic(CATALOG_FILE, products);
    return products[idx];
  });
}

export async function deleteStudioProduct(key: string): Promise<boolean> {
  const deleted = await withStoreLock(async () => {
    const raw = await readJsonSafe<StudioProduct[]>(CATALOG_FILE);
    const { products } = mergeWithBuiltins(raw);
    const target = products.find((p) => p.key === key);
    if (!target || target.source !== 'admin') return false;
    const remaining = products.filter((p) => p.key !== key);
    await writeJsonAtomic(CATALOG_FILE, remaining);
    return true;
  });

  if (deleted) {
    const safeKey = key.replace(/[^a-zA-Z0-9._-]/g, '');
    if (safeKey) {
      await fs.rm(path.join(CACHE_ROOT, 'products', safeKey), {
        recursive: true,
        force: true,
      });
    }
  }
  return deleted;
}

/* ---------- BACKGROUND JOBS QUEUE ---------- */

export async function listStudioJobs(limit = 40): Promise<StudioJob[]> {
  return withStoreLock(async () => {
    const raw = await readJsonSafe<StudioJob[]>(JOBS_FILE);
    const jobs = Array.isArray(raw) ? raw : [];
    return jobs.slice(0, limit);
  });
}

export async function createStudioJob(
  input: Omit<StudioJob, 'id' | 'createdAt' | 'updatedAt' | 'logs' | 'status' | 'progress'>
): Promise<StudioJob> {
  return withStoreLock(async () => {
    const raw = await readJsonSafe<StudioJob[]>(JOBS_FILE);
    const jobs = Array.isArray(raw) ? raw : [];
    const now = new Date().toISOString();
    const job: StudioJob = {
      ...input,
      id: `job-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      status: 'queued',
      progress: 0,
      logs: [`[${now}] Job queued (${input.type})`],
      createdAt: now,
      updatedAt: now,
    };
    const next = [job, ...jobs].slice(0, 80);
    await writeJsonAtomic(JOBS_FILE, next);
    return job;
  });
}

export async function updateStudioJob(
  jobId: string,
  updater: (job: StudioJob) => StudioJob
): Promise<StudioJob | null> {
  return withStoreLock(async () => {
    const raw = await readJsonSafe<StudioJob[]>(JOBS_FILE);
    const jobs = Array.isArray(raw) ? raw : [];
    const idx = jobs.findIndex((j) => j.id === jobId);
    if (idx < 0) return null;
    const nextJob = updater(jobs[idx]);
    jobs[idx] = {
      ...nextJob,
      updatedAt: new Date().toISOString(),
    };
    await writeJsonAtomic(JOBS_FILE, jobs);
    return jobs[idx];
  });
}

export async function claimNextQueuedJob(): Promise<StudioJob | null> {
  return withStoreLock(async () => {
    const raw = await readJsonSafe<StudioJob[]>(JOBS_FILE);
    const jobs = Array.isArray(raw) ? raw : [];
    // FIFO among queued jobs (jobs array is newest-first)
    for (let i = jobs.length - 1; i >= 0; i--) {
      if (jobs[i].status === 'queued') {
        const now = new Date().toISOString();
        jobs[i] = {
          ...jobs[i],
          status: 'running',
          updatedAt: now,
          logs: [...jobs[i].logs.slice(-30), `[${now}] Worker claimed job`],
        };
        await writeJsonAtomic(JOBS_FILE, jobs);
        return jobs[i];
      }
    }
    return null;
  });
}

/* ---------- LOOK CACHE MANIFEST ---------- */

export async function getLookCacheMap(): Promise<Record<string, LookCacheEntry>> {
  return withStoreLock(async () => {
    const raw = await readJsonSafe<Record<string, LookCacheEntry>>(LOOK_CACHE_FILE);
    return raw && typeof raw === 'object' ? raw : {};
  });
}

export async function getLookCacheEntry(signature: string): Promise<LookCacheEntry | null> {
  const map = await getLookCacheMap();
  return map[signature] ?? null;
}

export async function upsertLookCacheEntry(entry: LookCacheEntry): Promise<LookCacheEntry> {
  return withStoreLock(async () => {
    const raw = await readJsonSafe<Record<string, LookCacheEntry>>(LOOK_CACHE_FILE);
    const map = raw && typeof raw === 'object' ? raw : {};
    const updated: LookCacheEntry = {
      ...entry,
      updatedAt: new Date().toISOString(),
    };
    map[entry.key] = updated;
    await writeJsonAtomic(LOOK_CACHE_FILE, map);
    return updated;
  });
}

export async function getLookCacheStats(): Promise<LookCacheStats> {
  const map = await getLookCacheMap();
  const entries = Object.values(map);
  const presetSigs = new Set<string>([
    buildLookSignature('female', 'sora', MAISON_DEFAULT_LOOKS.female),
    buildLookSignature('male', 'marcus', MAISON_DEFAULT_LOOKS.male),
    ...AI_STYLIST_LOOKS_BY_GENDER.female.map((p) =>
      buildLookSignature('female', 'sora', p.look)
    ),
    ...AI_STYLIST_LOOKS_BY_GENDER.male.map((p) =>
      buildLookSignature('male', 'marcus', p.look)
    ),
  ]);

  let prebakedCount = 0;
  let tryonCount = 0;
  let glbCount = 0;
  let presetCached = 0;
  let lastPrebakedAt: string | undefined;

  for (const entry of entries) {
    if (entry.source === 'prebaked') prebakedCount += 1;
    if (entry.source === 'tryon') tryonCount += 1;
    if (entry.glbUrl) glbCount += 1;
    if (presetSigs.has(entry.key)) presetCached += 1;
    if (entry.source === 'prebaked' && (!lastPrebakedAt || entry.updatedAt > lastPrebakedAt)) {
      lastPrebakedAt = entry.updatedAt;
    }
  }

  return {
    totalCachedLooks: entries.length,
    prebakedCount,
    tryonCount,
    glbCount,
    presetCoverage: { total: presetSigs.size, cached: presetCached },
    lastPrebakedAt,
  };
}

/* ---------- SAFE DYNAMIC ASSET STORAGE ---------- */

export function resolveSafeCacheAssetPath(segments: string[]): string | null {
  if (!Array.isArray(segments) || segments.length < 2) return null;
  if (segments[0] !== 'products' && segments[0] !== 'looks' && segments[0] !== 'home') {
    return null;
  }
  for (const seg of segments) {
    if (!SAFE_SEGMENT_RE.test(seg) || seg === '.' || seg === '..') {
      return null;
    }
  }
  const abs = path.resolve(CACHE_ROOT, ...segments);
  if (!abs.startsWith(CACHE_ROOT + path.sep)) return null;
  return abs;
}

export function buildCacheAssetUrl(segments: string[], version?: number | string): string {
  const clean = segments.join('/');
  return version !== undefined ? `/api/studio/assets/${clean}?v=${version}` : `/api/studio/assets/${clean}`;
}

export async function writeCacheAssetBuffer(
  segments: string[],
  data: Buffer,
  version?: number | string
): Promise<string> {
  const abs = resolveSafeCacheAssetPath(segments);
  if (!abs) {
    throw new Error(`Invalid cache asset path: ${segments.join('/')}`);
  }
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, data);
  return buildCacheAssetUrl(segments, version);
}

export async function readCacheAssetFromUrl(url: string): Promise<Buffer | null> {
  const clean = url.split('?')[0];
  if (!clean.startsWith('/api/studio/assets/')) return null;
  const rel = clean.slice('/api/studio/assets/'.length);
  const abs = resolveSafeCacheAssetPath(rel.split('/').filter(Boolean));
  if (!abs) return null;
  try {
    return await fs.readFile(abs);
  } catch {
    return null;
  }
}

export function computeLookAssetHash(
  gender: string,
  influencerId: string,
  look: { t: string; k: string; s: string; g: string }
): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ gender, influencerId, ...look }))
    .digest('hex')
    .slice(0, 24);
}
