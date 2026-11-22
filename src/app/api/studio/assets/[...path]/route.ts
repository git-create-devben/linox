import { NextResponse } from 'next/server';
import { contentTypeForFile } from '@/lib/content-type';
import { readCacheAsset, resolveCacheAssetObjectPath } from '@/lib/studio-asset-storage';

export const runtime = 'nodejs';

export async function GET(
  req: Request,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path: segments } = await context.params;
  if (!resolveCacheAssetObjectPath(segments)) {
    return NextResponse.json({ error: 'Invalid asset path' }, { status: 400 });
  }

  const data = await readCacheAsset(segments);
  if (!data) {
    return NextResponse.json({ error: 'Asset not found' }, { status: 404 });
  }

  const hasVersion = new URL(req.url).searchParams.has('v');
  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      'Content-Type': contentTypeForFile(segments[segments.length - 1] ?? ''),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': hasVersion
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=300, must-revalidate',
    },
  });
}
