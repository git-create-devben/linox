import { NextResponse } from 'next/server';
import { getLookCacheStats, getStudioProducts } from '@/lib/studio-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [products, lookCacheStats] = await Promise.all([
      getStudioProducts(),
      getLookCacheStats(),
    ]);
    return NextResponse.json({
      products,
      lookCacheStats,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: 'PRODUCTS_FETCH_FAILED',
        message: err instanceof Error ? err.message : 'Unable to fetch Studio products',
      },
      { status: 500 }
    );
  }
}
