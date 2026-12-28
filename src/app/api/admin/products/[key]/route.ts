import sharp from 'sharp';
import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin-auth';
import { cleanAndCropGarment } from '@/lib/asset-processor';
import { clampDiscountPct } from '@/lib/money';
import { normalizeAvailablePieces } from '@/lib/product-availability';
import {
  MAISON_CAT_ORDER,
  type MaisonCategoryKey,
  type StudioGender,
} from '@/lib/maison-data';
import {
  deleteStudioProduct,
  getStudioProductByKey,
  listStudioJobs,
  updateStudioProduct,
  writeCacheAssetBuffer,
} from '@/lib/studio-store';
import { enqueueProductProcessing } from '@/lib/studio-worker';
import type { StudioSpinFrame } from '@/lib/studio-types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_GLB_BYTES = 25 * 1024 * 1024;

function isValidGlbBuffer(buf: Buffer): boolean {
  return buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'glTF';
}

export async function GET(
  req: Request,
  context: { params: Promise<{ key: string }> }
) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  const { key } = await context.params;
  const product = await getStudioProductByKey(key);
  if (!product) {
    return NextResponse.json({ error: 'NOT_FOUND', message: 'Product not found' }, { status: 404 });
  }
  const jobs = (await listStudioJobs(40)).filter((j) => j.productKey === key);
  return NextResponse.json({ product, jobs });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ key: string }> }
) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  const { key } = await context.params;
  const existing = await getStudioProductByKey(key);
  if (!existing) {
    return NextResponse.json({ error: 'NOT_FOUND', message: 'Product not found' }, { status: 404 });
  }

  try {
    const contentType = req.headers.get('content-type') ?? '';
    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const version = Date.now();
      let cutoutUrl = existing.assets.cutoutUrl;
      let thumbUrl = existing.assets.thumbUrl;
      let spinFrames = existing.assets.spinFrames;
      let glbUrl = existing.assets.glbUrl;
      let trimMeta = existing.assets.trimMeta;
      const overrides = { ...existing.assets.overrides };

      const cutoutFile = formData.get('cutoutFile');
      if (cutoutFile instanceof File && cutoutFile.size > 0) {
        if (cutoutFile.size > MAX_IMAGE_BYTES) {
          return NextResponse.json(
            { error: 'FILE_TOO_LARGE', message: 'Cutout image must be 12 MB or smaller.' },
            { status: 400 }
          );
        }
        const buf = Buffer.from(await cutoutFile.arrayBuffer());
        const pngBuf = await sharp(buf).ensureAlpha().png().toBuffer();
        const thumbBuf = await sharp(pngBuf)
          .resize(520, 400, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .webp({ quality: 88 })
          .toBuffer();
        cutoutUrl = await writeCacheAssetBuffer(
          ['products', key, 'cutout.png'],
          pngBuf,
          version
        );
        thumbUrl = await writeCacheAssetBuffer(
          ['products', key, 'thumb.webp'],
          thumbBuf,
          version
        );
        overrides.cutout = true;
      }

      const angleFiles = formData
        .getAll('angleFiles')
        .filter((f): f is File => f instanceof File && f.size > 0)
        .slice(0, 16);
      if (angleFiles.length > 0) {
        for (const f of angleFiles) {
          if (f.size > MAX_IMAGE_BYTES) {
            return NextResponse.json(
              { error: 'FILE_TOO_LARGE', message: 'Each angle image must be 12 MB or smaller.' },
              { status: 400 }
            );
          }
        }
        const nextFrames: StudioSpinFrame[] = [];
        const step = 360 / angleFiles.length;
        for (let i = 0; i < angleFiles.length; i++) {
          const buf = Buffer.from(await angleFiles[i].arrayBuffer());
          const { cutoutPng, trimMeta: tm } = await cleanAndCropGarment(buf);
          if (i === 0) trimMeta = tm;
          const angleDeg = Math.round(i * step) % 360;
          const webp = await sharp(cutoutPng)
            .resize(768, 768, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
            .webp({ quality: 88 })
            .toBuffer();
          const url = await writeCacheAssetBuffer(
            ['products', key, 'frames', `angle-${String(angleDeg).padStart(3, '0')}.webp`],
            webp,
            version
          );
          nextFrames.push({
            angleDeg,
            url,
            kind: 'garment',
            source: 'override',
          });
        }
        spinFrames = nextFrames;
        overrides.spinFrames = true;
      }

      const glbFile = formData.get('glbFile');
      if (glbFile instanceof File && glbFile.size > 0) {
        if (glbFile.size > MAX_GLB_BYTES) {
          return NextResponse.json(
            { error: 'FILE_TOO_LARGE', message: '3D GLB model must be 25 MB or smaller.' },
            { status: 400 }
          );
        }
        const buf = Buffer.from(await glbFile.arrayBuffer());
        if (!isValidGlbBuffer(buf)) {
          return NextResponse.json(
            { error: 'INVALID_GLB', message: 'Uploaded 3D file must be a valid binary .glb model.' },
            { status: 400 }
          );
        }
        glbUrl = await writeCacheAssetBuffer(['products', key, 'model.glb'], buf, version);
        overrides.glb = true;
      }

      const updated = await updateStudioProduct(key, (p) => ({
        ...p,
        model3d: {
          ...p.model3d,
          glbUrl: glbUrl ?? p.model3d.glbUrl,
        },
        assets: {
          ...p.assets,
          cutoutUrl,
          thumbUrl,
          spinFrames,
          glbUrl,
          trimMeta,
          overrides,
        },
        processing: {
          ...p.processing,
          status: 'ready',
          step: 'Custom asset override saved',
          progress: 100,
          error: undefined,
          updatedAt: new Date().toISOString(),
        },
      }));

      if (formData.get('reprocess') === 'true') {
        await enqueueProductProcessing(key);
      }

      return NextResponse.json({ product: updated });
    }

    const body = (await req.json()) as {
      name?: string;
      price?: number;
      cat?: MaisonCategoryKey;
      gender?: StudioGender;
      storeLabel?: string;
      tags?: string[];
      budgetEligible?: boolean;
      maxBudgetTier?: number;
      published?: boolean;
      archived?: boolean;
      discountPct?: number | null;
      availablePieces?: number | null;
      clearOverrides?: boolean;
    };

    const updated = await updateStudioProduct(key, (p) => {
      const next: typeof p = {
        ...p,
        name: body.name?.trim() || p.name,
        price:
          typeof body.price === 'number' && Number.isFinite(body.price) && body.price >= 0
            ? Number(body.price.toFixed(2))
            : p.price,
        cat: body.cat && MAISON_CAT_ORDER.includes(body.cat) ? body.cat : p.cat,
        gender: body.gender === 'male' || body.gender === 'female' ? body.gender : p.gender,
        storeLabel: body.storeLabel?.trim() || p.storeLabel,
        tags: Array.isArray(body.tags) ? body.tags : p.tags,
        budgetEligible:
          typeof body.budgetEligible === 'boolean' ? body.budgetEligible : p.budgetEligible,
        maxBudgetTier:
          typeof body.maxBudgetTier === 'number' && body.maxBudgetTier > 0
            ? body.maxBudgetTier
            : p.maxBudgetTier,
        published: typeof body.published === 'boolean' ? body.published : p.published,
        assets: body.clearOverrides ? { ...p.assets, overrides: {} } : p.assets,
      };
      if (typeof body.archived === 'boolean') {
        if (body.archived) next.archived = true;
        else delete next.archived;
      }
      if (body.discountPct !== undefined) {
        const pct = clampDiscountPct(body.discountPct);
        if (pct > 0) next.discountPct = pct;
        else delete next.discountPct;
      }
      if (body.availablePieces !== undefined) {
        const pieces = normalizeAvailablePieces(body.availablePieces);
        if (pieces !== undefined) next.availablePieces = pieces;
        else delete next.availablePieces;
      }
      return next;
    });

    return NextResponse.json({ product: updated });
  } catch (err) {
    return NextResponse.json(
      {
        error: 'PRODUCT_UPDATE_FAILED',
        message: err instanceof Error ? err.message : 'Unable to update product',
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ key: string }> }
) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  const { key } = await context.params;
  const existing = await getStudioProductByKey(key);
  if (!existing) {
    return NextResponse.json({ error: 'NOT_FOUND', message: 'Product not found' }, { status: 404 });
  }

  const deleted = await deleteStudioProduct(key);
  return NextResponse.json({ deleted });
}
