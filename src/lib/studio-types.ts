import type {
  MaisonCategoryKey,
  MaisonLookState,
  MaisonProduct,
  StudioGender,
} from './maison-data';
import { STUDIO_BUDGET_CAP_NGN } from '@/lib/money';

export type StudioSpinFrameKind = 'model' | 'garment';
export type StudioSpinFrameSource = 'generated' | 'uploaded' | 'override';

export interface StudioSpinFrame {
  angleDeg: number;
  url: string;
  kind: StudioSpinFrameKind;
  source: StudioSpinFrameSource;
}

export interface StudioProductTrimMeta {
  width: number;
  height: number;
  trimRatio: number;
}

export interface StudioProductAssetOverrides {
  cutout?: boolean;
  spinFrames?: boolean;
  glb?: boolean;
}

export interface StudioProductAssets {
  originalUrl?: string;
  cutoutUrl?: string;
  thumbUrl?: string;
  spinFrames: StudioSpinFrame[];
  glbUrl?: string;
  overrides: StudioProductAssetOverrides;
  trimMeta?: StudioProductTrimMeta;
}

export type StudioProcessingStatus = 'queued' | 'processing' | 'ready' | 'failed';

export interface StudioProductProcessing {
  status: StudioProcessingStatus;
  step?: string;
  progress: number;
  error?: string;
  generateSpinFrames: boolean;
  aiMultiView: boolean;
  generateGlb: boolean;
  updatedAt: string;
}

export interface StudioProduct extends MaisonProduct {
  source: 'builtin' | 'admin';
  published: boolean;
  budgetEligible: boolean;
  maxBudgetTier: number;
  discountPct?: number;
  availablePieces?: number;
  archived?: boolean;
  deleted?: boolean;
  assets: StudioProductAssets;
  processing: StudioProductProcessing;
  createdAt: string;
  updatedAt: string;
}

export type StudioJobType = 'process-product' | 'prebake-looks';
export type StudioJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface StudioJob {
  id: string;
  type: StudioJobType;
  productKey?: string;
  prebakeOptions?: {
    mode: 'composite' | 'ai-tryon';
    budgetCap: number;
  };
  status: StudioJobStatus;
  progress: number;
  step?: string;
  error?: string;
  logs: string[];
  createdAt: string;
  updatedAt: string;
  finishedAt?: string;
}

export interface LookCacheEntry {
  key: string;
  gender: StudioGender;
  influencerId: string;
  look: MaisonLookState;
  frontImageUrl: string;
  spinFrames: StudioSpinFrame[];
  glbUrl?: string;
  source: 'prebaked' | 'tryon' | 'composite';
  budgetTag?: string;
  presetName?: string;
  updatedAt: string;
}

export interface LookCacheStats {
  totalCachedLooks: number;
  prebakedCount: number;
  tryonCount: number;
  glbCount: number;
  presetCoverage: { total: number; cached: number };
  lastPrebakedAt?: string;
}

export interface LookResolveResponse {
  hit: boolean;
  entry?: LookCacheEntry;
  productGlbUrl?: string | null;
}

export const STUDIO_SPIN_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315] as const;

export function buildLookSignature(
  gender: StudioGender,
  influencerId: string,
  look: Pick<MaisonLookState, MaisonCategoryKey>
): string {
  return `${gender}|${influencerId}|${look.t}|${look.k}|${look.s}|${look.g}`;
}

export function normalizeLegacyProduct(
  p: MaisonProduct,
  timestamp = '2026-01-01T00:00:00.000Z'
): StudioProduct {
  return {
    ...p,
    source: 'builtin',
    published: true,
    budgetEligible: p.price <= STUDIO_BUDGET_CAP_NGN,
    maxBudgetTier: STUDIO_BUDGET_CAP_NGN,
    assets: {
      originalUrl: p.imageUrl,
      cutoutUrl: p.imageUrl,
      thumbUrl: p.imageUrl,
      spinFrames: [],
      glbUrl: p.model3d.glbUrl,
      overrides: {},
    },
    processing: {
      status: 'ready',
      step: 'Builtin studio asset ready',
      progress: 100,
      generateSpinFrames: false,
      aiMultiView: false,
      generateGlb: false,
      updatedAt: timestamp,
    },
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/** Repair older imported records at the catalog boundary, preserving authored data. */
export function normalizeStudioProduct(product: StudioProduct): StudioProduct {
  const tags = Array.isArray(product.tags)
    ? product.tags.filter((tag): tag is string => typeof tag === 'string' && Boolean(tag.trim())).map((tag) => tag.trim())
    : [];
  const legacy = product as StudioProduct & { img?: string; col?: string };
  const model = product.model3d as Partial<MaisonProduct['model3d']> | undefined;
  const model3d: MaisonProduct['model3d'] = {
    ...model,
    style: model?.style ?? (product.cat === 'k' ? 'wide' : product.cat === 'g' ? 'crossbody' : 'classic'),
    color: model?.color ?? legacy.col ?? '#30343A',
    fabric: model?.fabric ?? 'cotton',
    swatches: Array.isArray(model?.swatches) ? model.swatches : [legacy.col ?? '#30343A'],
  };
  const base = normalizeLegacyProduct({ ...product, tags, model3d });
  const rawPct = Number(product.discountPct);
  const discountPct = Number.isFinite(rawPct) && rawPct > 0 ? Math.min(90, Math.round(rawPct)) : undefined;
  const rawPieces = product.availablePieces;
  const numPieces = rawPieces === null || rawPieces === undefined ? NaN : Number(rawPieces);
  const availablePieces = Number.isFinite(numPieces)
    ? Math.max(0, Math.min(9999, Math.floor(numPieces)))
    : undefined;
  const normalized: StudioProduct = {
    ...base, ...product, tags, model3d,
    store: product.store ?? 'linox', storeLabel: product.storeLabel ?? 'LINØX',
    c: product.c ?? 0, r: product.r ?? 0,
    imageUrl: product.imageUrl ?? product.assets?.cutoutUrl ?? legacy.img,
    assets: { ...base.assets, ...product.assets, spinFrames: Array.isArray(product.assets?.spinFrames) ? product.assets.spinFrames : [], overrides: product.assets?.overrides ?? {} },
    processing: { ...base.processing, ...product.processing },
  };
  if (discountPct !== undefined) normalized.discountPct = discountPct;
  else delete normalized.discountPct;
  if (availablePieces !== undefined) normalized.availablePieces = availablePieces;
  else delete normalized.availablePieces;
  if (product.archived === true) normalized.archived = true;
  else delete normalized.archived;
  if (product.deleted === true) normalized.deleted = true;
  else delete normalized.deleted;
  return normalized;
}
