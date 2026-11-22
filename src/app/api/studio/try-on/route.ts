import { NextResponse } from 'next/server';
import { requireStudioUser } from '@/lib/studio-guard';
import {
  extractFalError,
  getActiveStudioProvider,
  type FalTryOnMode,
} from '@/lib/fal-studio';
import { formatHfError } from '@/lib/hf-studio';
import type { MaisonCategoryKey, MaisonLookState, StudioGender } from '@/lib/maison-data';
import { executeSequentialTryOn } from '@/lib/studio-tryon';

export const runtime = 'nodejs';
export const maxDuration = 180;

interface TryOnRequestBody {
  gender: StudioGender;
  modelId: string;
  customModelDataUrl?: string;
  look: MaisonLookState;
  changedCat?: MaisonCategoryKey;
  currentImageUrl?: string;
  fullLook?: boolean;
  preferAiOverPrebaked?: boolean;
  forceRegenerate?: boolean;
  mode?: FalTryOnMode;
}

export async function POST(req: Request) {
  const guard = await requireStudioUser(req);
  if (!guard.ok) return guard.response;

  const provider = getActiveStudioProvider();

  try {
    const body = (await req.json()) as TryOnRequestBody;
    const gender: StudioGender = body.gender === 'male' ? 'male' : 'female';
    const look = body.look;
    if (!look || !look.t || !look.k || !look.s || !look.g) {
      return NextResponse.json(
        { error: 'INVALID_LOOK', message: 'Missing outfit pieces.' },
        { status: 400 }
      );
    }

    const result = await executeSequentialTryOn({
      gender,
      modelId: body.modelId,
      customModelDataUrl: body.customModelDataUrl,
      look,
      mode: body.mode,
      preferAiOverPrebaked: Boolean(body.preferAiOverPrebaked),
      forceRegenerate: Boolean(body.forceRegenerate),
    });

    return NextResponse.json({
      imageUrl: result.imageUrl,
      spinFrames: result.spinFrames,
      cached: result.cached,
      elapsedMs: result.elapsedMs,
      modelUsed: result.modelUsed,
      slotOrder: result.slotOrder,
    });
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'FAL_KEY_MISSING') {
      return NextResponse.json(
        {
          error: 'FAL_KEY_MISSING',
          message: err instanceof Error ? err.message : 'FAL_KEY is not configured',
        },
        { status: 503 }
      );
    }

    const { status, message } =
      provider === 'hf-free'
        ? formatHfError(err, 'Open-source Virtual Try-On request failed')
        : extractFalError(err, 'Virtual Try-On request failed');
    return NextResponse.json({ error: 'TRYON_FAILED', message }, { status });
  }
}
