import { NextResponse } from 'next/server';
import { requireStudioUser, isSharedCacheSafeImage } from '@/lib/studio-guard';
import {
  extractFalError,
  FAL_MODELS,
  getActiveStudioProvider,
  isFalConfigured,
  loadImageSourceBuffer,
  readCachedArtifact,
  runImageTo3DGlb,
  sha256Hex,
  writeCachedArtifact,
} from '@/lib/fal-studio';
import { formatHfError, runHfImageTo3DGlb } from '@/lib/hf-studio';
import type { MaisonLookState, StudioGender } from '@/lib/maison-data';
import { getLookCacheEntry, upsertLookCacheEntry } from '@/lib/studio-store';
import { buildLookSignature } from '@/lib/studio-types';

export const runtime = 'nodejs';
export const maxDuration = 240;

interface ImageTo3DBody {
  imageUrl?: string;
  gender?: StudioGender;
  modelId?: string;
  look?: MaisonLookState;
}

export async function POST(req: Request) {
  const guard = await requireStudioUser(req);
  if (!guard.ok) return guard.response;

  const startedAt = Date.now();
  const provider = getActiveStudioProvider();

  try {
    const body = (await req.json()) as ImageTo3DBody;
    if (!body?.imageUrl || typeof body.imageUrl !== 'string') {
      return NextResponse.json(
        { error: 'INVALID_IMAGE', message: 'Provide a model look image to convert to 3D.' },
        { status: 400 }
      );
    }

    const allowedImageSource =
      body.imageUrl.startsWith('/assets/') ||
      body.imageUrl.startsWith('/api/studio/assets/') ||
      body.imageUrl.startsWith('/api/studio/cache/') ||
      body.imageUrl.startsWith('data:image/');
    if (!allowedImageSource) {
      return NextResponse.json(
        {
          error: 'INVALID_IMAGE_SOURCE',
          message: 'Only local studio assets or uploaded data URLs are allowed.',
        },
        { status: 400 }
      );
    }

    const hasLookKey =
      Boolean(body.gender) &&
      Boolean(body.modelId) &&
      Boolean(body.look?.t && body.look?.k && body.look?.s && body.look?.g);
    const lookSig = hasLookKey
      ? buildLookSignature(body.gender!, body.modelId!, body.look!)
      : null;

    if (lookSig) {
      const existingEntry = await getLookCacheEntry(lookSig);
      if (existingEntry?.glbUrl) {
        return NextResponse.json({
          glbUrl: existingEntry.glbUrl,
          cached: true,
          elapsedMs: Date.now() - startedAt,
          modelUsed: 'look-cache',
        });
      }
    }

    // Only admins (pre-bake) may seed the shared look cache other visitors see. Customers still get
    // their own conversion, but customer images (uploads or their try-on output) are never shared.
    const canSeedSharedCache = guard.session.isAdmin && isSharedCacheSafeImage(body.imageUrl);

    const sourceBytes = await loadImageSourceBuffer(body.imageUrl);
    const hash = sha256Hex(Buffer.concat([Buffer.from(`${provider}:`), sourceBytes]));
    const cacheFile = `model3d-${hash}.glb`;

    const cached = await readCachedArtifact(cacheFile);
    if (cached) {
      const glbUrl = `/api/studio/cache/${cacheFile}`;
      if (canSeedSharedCache && lookSig && body.gender && body.modelId && body.look) {
        const prev = await getLookCacheEntry(lookSig);
        if (prev) {
          await upsertLookCacheEntry({
            ...prev,
            glbUrl,
            updatedAt: new Date().toISOString(),
          });
        }
      }
      return NextResponse.json({
        glbUrl,
        cached: true,
        elapsedMs: Date.now() - startedAt,
        modelUsed: 'cache',
      });
    }

    if (provider === 'fal' && !isFalConfigured()) {
      return NextResponse.json(
        {
          error: 'FAL_KEY_MISSING',
          message:
            'Add FAL_KEY to .env.local to convert this look into a 3D (.glb) spin model via fal.ai Trellis-2.',
        },
        { status: 503 }
      );
    }

    let glbBuffer: Buffer;
    let modelUsed: string;

    if (provider === 'hf-free') {
      const result = await runHfImageTo3DGlb(sourceBytes);
      glbBuffer = result.buffer;
      modelUsed = result.modelUsed;
    } else {
      glbBuffer = await runImageTo3DGlb(sourceBytes);
      modelUsed = FAL_MODELS.spin3d;
    }

    const glbUrl = await writeCachedArtifact(cacheFile, glbBuffer);

    if (canSeedSharedCache && lookSig && body.gender && body.modelId && body.look) {
      const prev = await getLookCacheEntry(lookSig);
      await upsertLookCacheEntry({
        key: lookSig,
        gender: body.gender,
        influencerId: body.modelId,
        look: body.look,
        frontImageUrl: prev?.frontImageUrl ?? body.imageUrl,
        spinFrames: prev?.spinFrames ?? [],
        glbUrl,
        source: prev?.source ?? 'composite',
        budgetTag: prev?.budgetTag,
        presetName: prev?.presetName,
        updatedAt: new Date().toISOString(),
      });
    }

    return NextResponse.json({
      glbUrl,
      cached: false,
      elapsedMs: Date.now() - startedAt,
      modelUsed,
    });
  } catch (err) {
    const { status, message } =
      provider === 'hf-free'
        ? formatHfError(err, 'Open-source 3D conversion failed')
        : extractFalError(err, 'Image-to-3D conversion failed');
    return NextResponse.json({ error: 'IMAGE_TO_3D_FAILED', message }, { status });
  }
}
