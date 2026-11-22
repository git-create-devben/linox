import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fal } from '@fal-ai/client';
import sharp from 'sharp';
import {
  TILE_H,
  TILE_W,
  TILE_X,
  TILE_Y,
  type MaisonCategoryKey,
} from './maison-data';
import { getStudioProductByKey, readCacheAssetFromUrl } from './studio-store';

export type FalTryOnMode = 'performance' | 'balanced' | 'quality';

const PUBLIC_ROOT = path.resolve(process.cwd(), 'public');
const CACHE_ROOT = path.resolve(process.cwd(), '.linox-cache');
const SAFE_CACHE_FILE_RE = /^(tryon|model3d)-[a-f0-9]{16,64}\.(png|glb)$/;

export const FAL_MODELS = {
  apparel: 'fal-ai/fashn/tryon/v1.6',
  accessories: 'fal-ai/nano-banana/edit',
  spin3d: 'fal-ai/trellis-2',
} as const;

export type StudioProvider = 'hf-free' | 'fal';

export function getActiveStudioProvider(): StudioProvider {
  return process.env.STUDIO_PROVIDER?.trim().toLowerCase() === 'fal' ? 'fal' : 'hf-free';
}

export function isFalConfigured(): boolean {
  return Boolean(process.env.FAL_KEY?.trim());
}

export function extractFalError(
  err: unknown,
  fallback: string
): { status: number; message: string } {
  let status = 500;
  let message = err instanceof Error ? err.message : fallback;

  if (err && typeof err === 'object') {
    const rec = err as { status?: unknown; body?: unknown };
    if (typeof rec.status === 'number' && rec.status >= 400 && rec.status <= 599) {
      status = rec.status;
    }
    const body = rec.body as
      | { detail?: unknown; message?: unknown; error?: unknown }
      | undefined;
    if (body) {
      if (typeof body.detail === 'string' && body.detail.trim()) {
        message = body.detail.trim();
      } else if (Array.isArray(body.detail) && body.detail.length > 0) {
        const joined = body.detail
          .map((item) =>
            typeof item === 'object' && item && 'msg' in item
              ? String((item as { msg?: unknown }).msg ?? '')
              : String(item)
          )
          .filter(Boolean)
          .join('; ');
        if (joined) message = joined;
      } else if (typeof body.message === 'string' && body.message.trim()) {
        message = body.message.trim();
      } else if (typeof body.error === 'string' && body.error.trim()) {
        message = body.error.trim();
      }
    }
  }

  return { status, message };
}

function configureFal(): void {
  const key = process.env.FAL_KEY?.trim();
  if (!key) {
    throw new Error('FAL_KEY is not configured');
  }
  fal.config({ credentials: key });
}

export function isValidCacheFilename(fileName: string): boolean {
  return SAFE_CACHE_FILE_RE.test(fileName);
}

export async function readCachedArtifact(fileName: string): Promise<Buffer | null> {
  if (!isValidCacheFilename(fileName)) return null;
  const target = path.resolve(CACHE_ROOT, fileName);
  if (!target.startsWith(CACHE_ROOT + path.sep)) return null;
  try {
    return await fs.readFile(target);
  } catch {
    return null;
  }
}

export async function writeCachedArtifact(fileName: string, data: Buffer): Promise<string> {
  if (!isValidCacheFilename(fileName)) {
    throw new Error(`Invalid cache filename: ${fileName}`);
  }
  await fs.mkdir(CACHE_ROOT, { recursive: true });
  const target = path.resolve(CACHE_ROOT, fileName);
  if (!target.startsWith(CACHE_ROOT + path.sep)) {
    throw new Error('Unsafe cache path');
  }
  await fs.writeFile(target, data);
  return `/api/studio/cache/${fileName}`;
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, 32);
}

function resolvePublicFile(assetUrl: string): string {
  const rel = assetUrl.replace(/^\/+/, '');
  const abs = path.resolve(PUBLIC_ROOT, rel);
  if (!abs.startsWith(PUBLIC_ROOT + path.sep)) {
    throw new Error(`Disallowed asset path: ${assetUrl}`);
  }
  return abs;
}

const MAX_DATA_URL_BASE64_LEN = 16 * 1024 * 1024; // ~12 MB decoded

export async function loadImageSourceBuffer(source: string): Promise<Buffer> {
  if (source.startsWith('data:image/')) {
    const match = source.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/);
    if (!match) throw new Error('Invalid image data URL');
    if (match[1].length > MAX_DATA_URL_BASE64_LEN) {
      throw new Error('Image data URL exceeds maximum allowed size (12 MB)');
    }
    return Buffer.from(match[1], 'base64');
  }
  if (source.startsWith('/api/studio/assets/')) {
    const cached = await readCacheAssetFromUrl(source);
    if (!cached) throw new Error(`Studio asset not found: ${source}`);
    return cached;
  }
  if (source.startsWith('/api/studio/cache/')) {
    const fileName = source.slice('/api/studio/cache/'.length).split('?')[0];
    const cached = await readCachedArtifact(fileName);
    if (!cached) throw new Error(`Cached image not found: ${fileName}`);
    return cached;
  }
  if (source.startsWith('/assets/')) {
    const abs = resolvePublicFile(source.split('?')[0]);
    return fs.readFile(abs);
  }
  throw new Error('Unsupported model image source');
}

export async function prepareModelPng(
  source: string,
  bgHex = '#DCE6EA',
  size: { w: number; h: number } = { w: 864, h: 1296 }
): Promise<Buffer> {
  const raw = await loadImageSourceBuffer(source);
  return sharp(raw)
    .rotate()
    .resize(size.w, size.h, { fit: 'contain', background: bgHex })
    .flatten({ background: bgHex })
    .png()
    .toBuffer();
}

export async function prepareGarmentPng(productKey: string): Promise<Buffer> {
  const product = await getStudioProductByKey(productKey);
  if (!product) throw new Error(`Unknown product: ${productKey}`);

  const preferredSrc =
    product.assets?.cutoutUrl ?? product.assets?.originalUrl ?? product.imageUrl;

  if (!preferredSrc) {
    const sheetPath = resolvePublicFile('/assets/maison/products.webp');
    return sharp(sheetPath)
      .extract({
        left: TILE_X[product.c],
        top: TILE_Y[product.r],
        width: TILE_W,
        height: TILE_H,
      })
      .flatten({ background: '#F4F5F6' })
      .png()
      .toBuffer();
  }

  const raw = await loadImageSourceBuffer(preferredSrc);
  const cleanSrc = preferredSrc.split('?')[0].toLowerCase();

  if (cleanSrc.endsWith('.svg')) {
    return sharp(raw, { density: 220 })
      .resize(1024, 1024, { fit: 'contain', background: '#F4F5F6' })
      .flatten({ background: '#F4F5F6' })
      .png()
      .toBuffer();
  }

  return sharp(raw)
    .rotate()
    .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#F4F5F6' })
    .png()
    .toBuffer();
}

async function uploadPngToFal(buf: Buffer, filename: string): Promise<string> {
  configureFal();
  const file = new File([new Uint8Array(buf)], filename, { type: 'image/png' });
  return fal.storage.upload(file);
}

async function downloadBinary(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to download fal output (${res.status})`);
  }
  return Buffer.from(await res.arrayBuffer());
}

function buildAccessoryEditPrompt(cat: MaisonCategoryKey, productName: string): string {
  if (cat === 's') {
    return (
      `Photorealistic luxury fashion e-commerce studio photo. Keep the exact same person, face, hairstyle, pose, lighting, body proportions, clothing, and background completely unchanged. ` +
      `Only replace the footwear on the model's feet with the shoes shown in the second image (${productName}), matching perspective, shadows on the floor, and realistic leather/rubber texture.`
    );
  }
  return (
    `Photorealistic luxury fashion e-commerce studio photo. Keep the exact same person, face, hairstyle, pose, lighting, body proportions, outfit, shoes, and background completely unchanged. ` +
    `Place or replace the bag held by the model's hand or shoulder with the bag shown in the second image (${productName}), with natural grip, realistic scale, strap drape, and lighting.`
  );
}

export async function runSinglePieceTryOn(
  modelPng: Buffer,
  productKey: string,
  mode: FalTryOnMode = 'balanced'
): Promise<{ buffer: Buffer; modelUsed: string }> {
  configureFal();
  const product = await getStudioProductByKey(productKey);
  if (!product) throw new Error(`Unknown product: ${productKey}`);

  const garmentPng = await prepareGarmentPng(productKey);
  const [modelUrl, garmentUrl] = await Promise.all([
    uploadPngToFal(modelPng, `model-${Date.now()}.png`),
    uploadPngToFal(garmentPng, `garment-${productKey}.png`),
  ]);

  if (product.cat === 't' || product.cat === 'k') {
    const res = (await fal.subscribe(FAL_MODELS.apparel, {
      input: {
        model_image: modelUrl,
        garment_image: garmentUrl,
        category: product.cat === 't' ? 'tops' : 'bottoms',
        garment_photo_type: product.garmentPhotoType ?? 'flat-lay',
        mode,
        output_format: 'png',
        num_samples: 1,
      },
    })) as { data?: { images?: Array<{ url?: string }> } };

    const outUrl = res.data?.images?.[0]?.url;
    if (!outUrl) {
      throw new Error('fal-ai/fashn/tryon/v1.6 did not return an image');
    }
    return {
      buffer: await downloadBinary(outUrl),
      modelUsed: FAL_MODELS.apparel,
    };
  }

  const res = (await fal.subscribe(FAL_MODELS.accessories, {
    input: {
      prompt: buildAccessoryEditPrompt(product.cat, product.name),
      image_urls: [modelUrl, garmentUrl],
    },
  })) as { data?: { images?: Array<{ url?: string }> } };

  const outUrl = res.data?.images?.[0]?.url;
  if (!outUrl) {
    throw new Error('fal-ai/nano-banana/edit did not return an image');
  }
  return {
    buffer: await downloadBinary(outUrl),
    modelUsed: FAL_MODELS.accessories,
  };
}

export async function runImageTo3DGlb(imageBuffer: Buffer): Promise<Buffer> {
  configureFal();
  const cleanPng = await sharp(imageBuffer)
    .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#FFFFFF' })
    .png()
    .toBuffer();

  const imageUrl = await uploadPngToFal(cleanPng, `studio-3d-src-${Date.now()}.png`);
  const parsedRes = Number(process.env.FAL_3D_RESOLUTION);
  const resolution: 512 | 1024 | 1536 =
    parsedRes === 512 || parsedRes === 1536 ? parsedRes : 1024;

  const res = (await fal.subscribe(FAL_MODELS.spin3d, {
    input: {
      image_url: imageUrl,
      resolution,
    },
  })) as {
    data?: {
      model_glb?: { url?: string };
      model_mesh?: { url?: string };
    };
  };

  const glbUrl = res.data?.model_glb?.url ?? res.data?.model_mesh?.url;
  if (!glbUrl) {
    throw new Error('fal-ai/trellis-2 did not return a model_glb URL');
  }

  return downloadBinary(glbUrl);
}
