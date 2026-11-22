import { NextResponse } from 'next/server';
import { MAISON_CAT_ORDER, type MaisonLookState, type StudioGender } from '@/lib/maison-data';
import { getLookCacheEntry, getStudioProductMap } from '@/lib/studio-store';
import { buildLookSignature } from '@/lib/studio-types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const gender: StudioGender = searchParams.get('gender') === 'male' ? 'male' : 'female';
    const modelId = searchParams.get('modelId') ?? (gender === 'male' ? 'marcus' : 'sora');
    const look: MaisonLookState = {
      t: searchParams.get('t') ?? '',
      k: searchParams.get('k') ?? '',
      s: searchParams.get('s') ?? '',
      g: searchParams.get('g') ?? '',
    };

    if (!look.t || !look.k || !look.s || !look.g) {
      return NextResponse.json({ error: 'INVALID_LOOK' }, { status: 400 });
    }

    const signature = buildLookSignature(gender, modelId, look);
    const [entry, productMap] = await Promise.all([
      getLookCacheEntry(signature),
      getStudioProductMap({ includeUnpublished: true }),
    ]);

    let productGlbUrl: string | null = null;
    for (const cat of MAISON_CAT_ORDER) {
      const candidate = productMap[look[cat]]?.assets?.glbUrl;
      if (candidate) {
        productGlbUrl = candidate;
        break;
      }
    }

    return NextResponse.json({
      hit: Boolean(entry),
      entry: entry ?? undefined,
      productGlbUrl,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: 'LOOK_RESOLVE_FAILED',
        message: err instanceof Error ? err.message : 'Unable to resolve look cache',
      },
      { status: 500 }
    );
  }
}
