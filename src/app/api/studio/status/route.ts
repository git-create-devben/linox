import { NextResponse } from 'next/server';
import {
  FAL_MODELS,
  getActiveStudioProvider,
  isFalConfigured,
} from '@/lib/fal-studio';
import { hasHfToken, HF_SPACES } from '@/lib/hf-studio';

export const runtime = 'nodejs';

export async function GET() {
  const provider = getActiveStudioProvider();
  const falConfigured = isFalConfigured();
  const ready = provider === 'hf-free' ? true : falConfigured;

  return NextResponse.json({
    ready,
    provider,
    providerLabel:
      provider === 'hf-free'
        ? 'Free Open-Source · Leffa + InstantMesh 3D'
        : 'fal.ai · FASHN v1.6 + Trellis-2',
    hasHfToken: hasHfToken(),
    falConfigured,
    models:
      provider === 'hf-free'
        ? {
            apparel: HF_SPACES.vtonPrimary,
            apparelFallback: HF_SPACES.vtonFallback,
            spin3d: HF_SPACES.spin3dPrimary,
            spin3dFallback: HF_SPACES.spin3dFallback,
          }
        : FAL_MODELS,
  });
}
