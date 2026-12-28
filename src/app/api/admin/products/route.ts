import crypto from 'node:crypto';
import { clampDiscountPct, STUDIO_BUDGET_CAP_NGN } from '@/lib/money';
import { normalizeAvailablePieces } from '@/lib/product-availability';
import sharp from 'sharp';
import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin-auth';
import {
  MAISON_CAT_ORDER,
  MAISON_STORES,
  type MaisonCategoryKey,
  type MaisonStoreKey,
  type StudioGender,
} from '@/lib/maison-data';
import {
  getLookCacheStats,
  getStudioProducts,
  listStudioJobs,
  upsertStudioProduct,
  writeCacheAssetBuffer,
} from '@/lib/studio-store';
import { enqueueProductProcessing } from '@/lib/studio-worker';
import type { StudioProduct } from '@/lib/studio-types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_GLB_BYTES = 25 * 1024 * 1024;

function isValidGlbBuffer(buf: Buffer): boolean {
  return buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'glTF';
}

function inferImageExt(file: File): string {
  const name = file.name.toLowerCase();
  if (name.endsWith('.png') || file.type === 'image/png') return 'png';
  if (name.endsWith('.webp') || file.type === 'image/webp') return 'webp';
  if (name.endsWith('.svg') || file.type === 'image/svg+xml') return 'svg';
  return 'jpg';
}

async function normalizeUploadedImage(
  file: File
): Promise<{ buf: Buffer; ext: 'png' | 'webp' | 'jpg' }> {
  const raw = Buffer.from(await file.arrayBuffer());
  const inferred = inferImageExt(file);
  if (inferred === 'svg') {
    const pngBuf = await sharp(raw, { density: 180 })
      .resize(1600, 1600, {
        fit: 'inside',
        withoutEnlargement: true,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toBuffer();
    return { buf: pngBuf, ext: 'png' };
  }
  return { buf: raw, ext: inferred as 'png' | 'webp' | 'jpg' };
}

function makeProductKey(cat: MaisonCategoryKey, name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 22) || 'item';
  const suffix = crypto.randomBytes(2).toString('hex');
  return `adm-${cat}-${slug}-${suffix}`;
}

function defaultStyleForCat(cat: MaisonCategoryKey): string {
  if (cat === 't') return 'varsity-zip';
  if (cat === 'k') return 'wide-trouser';
  if (cat === 's') return 'low-sneakers';
  return 'tote-bag';
}

export async function GET(req: Request) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  try {
    const [products, jobs, lookCacheStats] = await Promise.all([
      getStudioProducts({ includeUnpublished: true }),
      listStudioJobs(40),
      getLookCacheStats(),
    ]);
    return NextResponse.json({ products, jobs, lookCacheStats });
  } catch (err) {
    return NextResponse.json(
      {
        error: 'ADMIN_FETCH_FAILED',
        message: err instanceof Error ? err.message : 'Unable to load admin catalog',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  try {
    const formData = await req.formData();
    const imageFile = formData.get('image');
    if (!(imageFile instanceof File) || imageFile.size === 0) {
      return NextResponse.json(
        { error: 'IMAGE_REQUIRED', message: 'Upload a primary product image.' },
        { status: 400 }
      );
    }
    if (imageFile.size > MAX_IMAGE_BYTES) {
      return NextResponse.json(
        { error: 'FILE_TOO_LARGE', message: 'Primary product image must be 12 MB or smaller.' },
        { status: 400 }
      );
    }

    const name = String(formData.get('name') ?? '').trim();
    if (!name) {
      return NextResponse.json(
        { error: 'NAME_REQUIRED', message: 'Product name is required.' },
        { status: 400 }
      );
    }

    const gender: StudioGender = formData.get('gender') === 'male' ? 'male' : 'female';
    const rawCat = String(formData.get('cat') ?? 't') as MaisonCategoryKey;
    const cat: MaisonCategoryKey = MAISON_CAT_ORDER.includes(rawCat) ? rawCat : 't';

    const rawStore = String(formData.get('store') ?? 'linox') as MaisonStoreKey;
    const storeSpec =
      MAISON_STORES.find((s) => s.key === rawStore) ?? MAISON_STORES[MAISON_STORES.length - 1];
    const customStoreLabel = String(formData.get('storeLabel') ?? '').trim();
    const storeLabel = customStoreLabel || storeSpec.label;

    const rawPrice = Number(formData.get('price'));
    if (!Number.isFinite(rawPrice) || rawPrice < 0) {
      return NextResponse.json(
        { error: 'INVALID_PRICE', message: 'Enter a valid product price.' },
        { status: 400 }
      );
    }
    const price = Number(rawPrice.toFixed(2));
    const discountPct = clampDiscountPct(formData.get('discountPct'));
    const availablePieces = normalizeAvailablePieces(formData.get('availablePieces'));
    const maxBudgetTier = Number(formData.get('maxBudgetTier')) || STUDIO_BUDGET_CAP_NGN;
    const budgetFlag = formData.get('budgetEligible');
    const budgetEligible =
      budgetFlag === null ? price <= maxBudgetTier : budgetFlag !== 'false' && budgetFlag !== '0';

    const tags = String(formData.get('tags') ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const generateSpinFrames = formData.get('generateSpinFrames') !== 'false';
    const aiMultiView = formData.get('aiMultiView') === 'true';
    const generateGlb = formData.get('generateGlb') === 'true';

    const key = makeProductKey(cat, name);
    const version = Date.now();

    const angleFiles = formData
      .getAll('angleImages')
      .filter((f): f is File => f instanceof File && f.size > 0)
      .slice(0, 16);
    for (const f of angleFiles) {
      if (f.size > MAX_IMAGE_BYTES) {
        return NextResponse.json(
          { error: 'FILE_TOO_LARGE', message: 'Each angle image must be 12 MB or smaller.' },
          { status: 400 }
        );
      }
    }

    const glbFile = formData.get('glbFile');
    let glbBuf: Buffer | null = null;
    if (glbFile instanceof File && glbFile.size > 0) {
      if (glbFile.size > MAX_GLB_BYTES) {
        return NextResponse.json(
          { error: 'FILE_TOO_LARGE', message: '3D GLB model must be 25 MB or smaller.' },
          { status: 400 }
        );
      }
      glbBuf = Buffer.from(await glbFile.arrayBuffer());
      if (!isValidGlbBuffer(glbBuf)) {
        return NextResponse.json(
          { error: 'INVALID_GLB', message: 'Uploaded 3D file must be a valid binary .glb model.' },
          { status: 400 }
        );
      }
    }

    const { buf: origBuf, ext: origExt } = await normalizeUploadedImage(imageFile);

    const originalUrl = await writeCacheAssetBuffer(
      ['products', key, `original.${origExt}`],
      origBuf,
      version
    );

    // Quick instant card thumbnail so the catalog item is immediately viewable without blocking
    const quickThumbBuf = await sharp(origBuf)
      .rotate()
      .resize(400, 320, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 82 })
      .toBuffer();

    const thumbUrl = await writeCacheAssetBuffer(
      ['products', key, 'thumb.webp'],
      quickThumbBuf,
      version
    );

    for (let i = 0; i < angleFiles.length; i++) {
      const { buf, ext } = await normalizeUploadedImage(angleFiles[i]);
      await writeCacheAssetBuffer(
        ['products', key, 'raw-angles', `angle-${String(i).padStart(2, '0')}.${ext}`],
        buf
      );
    }

    let glbUrl: string | undefined;
    let glbOverride = false;
    if (glbBuf) {
      glbUrl = await writeCacheAssetBuffer(['products', key, 'model.glb'], glbBuf, version);
      glbOverride = true;
    }

    const now = new Date().toISOString();
    const product: StudioProduct = {
      key,
      gender,
      cat,
      store: storeSpec.key,
      storeLabel,
      name,
      price,
      c: 0,
      r: MAISON_CAT_ORDER.indexOf(cat) as 0 | 1 | 2 | 3,
      imageUrl: originalUrl,
      garmentPhotoType: 'flat-lay',
      tags: tags.length > 0 ? tags : ['minimal', 'studio'],
      model3d: {
        style: defaultStyleForCat(cat),
        color: '#1E2226',
        fabric: 'cotton',
        swatches: ['#1E2226', '#ECE8DF', '#5D6C7A'],
        glbUrl,
      },
      source: 'admin',
      published: true,
      budgetEligible,
      maxBudgetTier,
      ...(discountPct > 0 ? { discountPct } : {}),
      ...(availablePieces !== undefined ? { availablePieces } : {}),
      assets: {
        originalUrl,
        thumbUrl,
        spinFrames: [],
        glbUrl,
        overrides: glbOverride ? { glb: true } : {},
      },
      processing: {
        status: 'queued',
        step: 'Queued for background cleanup & frame generation',
        progress: 0,
        generateSpinFrames,
        aiMultiView,
        generateGlb,
        updatedAt: now,
      },
      createdAt: now,
      updatedAt: now,
    };

    await upsertStudioProduct(product);
    const job = await enqueueProductProcessing(key, {
      generateSpinFrames,
      aiMultiView,
      generateGlb,
    });

    return NextResponse.json({ product, job }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error: 'PRODUCT_CREATE_FAILED',
        message: err instanceof Error ? err.message : 'Unable to create product',
      },
      { status: 500 }
    );
  }
}
