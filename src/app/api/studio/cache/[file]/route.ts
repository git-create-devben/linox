import { NextResponse } from 'next/server';
import { contentTypeForFile } from '@/lib/content-type';
import { isValidCacheFilename, readCachedArtifact } from '@/lib/studio-artifact-cache';

export const runtime = 'nodejs';

export async function GET(
  _req: Request,
  context: { params: Promise<{ file: string }> }
) {
  const { file } = await context.params;
  if (!isValidCacheFilename(file)) {
    return NextResponse.json({ error: 'Invalid cache file name' }, { status: 400 });
  }

  const data = await readCachedArtifact(file);
  if (!data) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      'Content-Type': contentTypeForFile(file),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
