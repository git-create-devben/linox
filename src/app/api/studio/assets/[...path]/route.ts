import fs from 'node:fs/promises';
import { NextResponse } from 'next/server';
import { resolveSafeCacheAssetPath } from '@/lib/studio-store';

export const runtime = 'nodejs';

function getMimeType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.glb')) return 'model/gltf-binary';
  return 'application/octet-stream';
}

export async function GET(
  req: Request,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path: segments } = await context.params;
  const abs = resolveSafeCacheAssetPath(segments);
  if (!abs) {
    return NextResponse.json({ error: 'Invalid asset path' }, { status: 400 });
  }

  try {
    const data = await fs.readFile(abs);
    const url = new URL(req.url);
    const hasVersion = url.searchParams.has('v');
    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        'Content-Type': getMimeType(segments[segments.length - 1] ?? ''),
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': hasVersion
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=300, must-revalidate',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Asset not found' }, { status: 404 });
  }
}
