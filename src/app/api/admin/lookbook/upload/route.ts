import crypto from 'node:crypto';
import sharp from 'sharp';
import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin-auth';
import { writeCacheAssetBuffer } from '@/lib/studio-asset-storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_FILE_BYTES = 15 * 1024 * 1024;

function slugifyName(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '').toLowerCase();
  const slug = base.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32);
  return slug || 'look';
}

export async function POST(req: Request) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json(
        { error: 'FILE_REQUIRED', message: 'Choose a photo to upload.' },
        { status: 400 }
      );
    }
    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: 'FILE_TOO_LARGE', message: 'Photo must be 15 MB or smaller.' },
        { status: 400 }
      );
    }

    const inputBuf = Buffer.from(await file.arrayBuffer());
    const isSvg =
      file.name.toLowerCase().endsWith('.svg') || file.type === 'image/svg+xml';

    const pipeline = isSvg
      ? sharp(inputBuf, { density: 180 })
      : sharp(inputBuf).rotate();

    const { data, info } = await pipeline
      .resize(1800, 2400, {
        fit: 'inside',
        withoutEnlargement: true,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .webp({ quality: 88, alphaQuality: 96 })
      .toBuffer({ resolveWithObject: true });

    const stats = await sharp(data).stats();
    const hasAlpha = !stats.isOpaque;
    const suggestedFit = hasAlpha ? 'contain' : 'cover';

    const id = crypto.randomBytes(4).toString('hex');
    const fileName = `${slugifyName(file.name)}-${id}.webp`;
    const version = Date.now();
    const url = await writeCacheAssetBuffer(['home', 'lookbook', fileName], data, version);

    return NextResponse.json(
      {
        url,
        width: info.width,
        height: info.height,
        hasAlpha,
        suggestedFit,
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error: 'LOOKBOOK_UPLOAD_FAILED',
        message: err instanceof Error ? err.message : 'Unable to upload lookbook photo.',
      },
      { status: 500 }
    );
  }
}
