import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  MAISON_CAT_ORDER,
  type MaisonCategoryKey,
  type MaisonLookState,
  type StudioGender,
} from './maison-data';
import { MAISON_MASKS } from './maison-masks';
import { getInfluencerById } from './studio-models';
import {
  computeLookAssetHash,
  getStudioProductMap,
  writeCacheAssetBuffer,
} from './studio-store';
import {
  STUDIO_SPIN_ANGLES,
  type StudioProduct,
  type StudioProductTrimMeta,
  type StudioSpinFrame,
} from './studio-types';
import { loadImageSourceBuffer, prepareGarmentPng } from './fal-studio';
import { runHfMultiViewSheet } from './hf-studio';

const PUBLIC_ROOT = path.resolve(process.cwd(), 'public');
export const STUDIO_MODEL_W = 680;
export const STUDIO_MODEL_H = 1024;

interface NormalizedSlotBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const SLOT_BOXES: Record<StudioGender, Record<MaisonCategoryKey, NormalizedSlotBox>> = {
  female: {
    t: { x: 0.25, y: 0.20, w: 0.50, h: 0.30 },
    k: { x: 0.28, y: 0.44, w: 0.44, h: 0.34 },
    s: { x: 0.33, y: 0.72, w: 0.34, h: 0.24 },
    g: { x: 0.56, y: 0.47, w: 0.28, h: 0.27 },
  },
  male: {
    t: { x: 0.23, y: 0.17, w: 0.54, h: 0.35 },
    k: { x: 0.27, y: 0.46, w: 0.46, h: 0.40 },
    s: { x: 0.32, y: 0.81, w: 0.36, h: 0.15 },
    g: { x: 0.17, y: 0.52, w: 0.27, h: 0.26 },
  },
};

function rgbDistance(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Strips border-connected studio backgrounds via fast 4-connected BFS flood-fill
 * (preserving interior whites/logos) and tightly trims transparent padding.
 */
export async function cleanAndCropGarment(
  rawBuf: Buffer,
  options?: { isSvg?: boolean }
): Promise<{
  cutoutPng: Buffer;
  thumbWebp: Buffer;
  trimMeta: StudioProductTrimMeta;
}> {
  let working = options?.isSvg
    ? await sharp(rawBuf, { density: 220 })
        .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
        .ensureAlpha()
        .png()
        .toBuffer()
    : await sharp(rawBuf)
        .rotate()
        .resize(1400, 1400, { fit: 'inside', withoutEnlargement: true })
        .ensureAlpha()
        .png()
        .toBuffer();

  const { data, info } = await sharp(working)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const totalPixels = w * h;

  if (w > 4 && h > 4) {
    let transparentBorderCount = 0;
    let borderSamples = 0;
    const cornerColors: Array<[number, number, number]> = [
      [data[0], data[1], data[2]],
      [data[(w - 1) * 4], data[(w - 1) * 4 + 1], data[(w - 1) * 4 + 2]],
      [data[(h - 1) * w * 4], data[(h - 1) * w * 4 + 1], data[(h - 1) * w * 4 + 2]],
      [
        data[((h - 1) * w + (w - 1)) * 4],
        data[((h - 1) * w + (w - 1)) * 4 + 1],
        data[((h - 1) * w + (w - 1)) * 4 + 2],
      ],
    ];

    for (let x = 0; x < w; x++) {
      borderSamples += 2;
      if (data[x * 4 + 3] < 200) transparentBorderCount++;
      if (data[((h - 1) * w + x) * 4 + 3] < 200) transparentBorderCount++;
    }
    for (let y = 1; y < h - 1; y++) {
      borderSamples += 2;
      if (data[y * w * 4 + 3] < 200) transparentBorderCount++;
      if (data[(y * w + (w - 1)) * 4 + 3] < 200) transparentBorderCount++;
    }

    const alreadyTransparent = transparentBorderCount > borderSamples * 0.12;
    if (!alreadyTransparent) {
      const medR = Math.round(cornerColors.reduce((s, c) => s + c[0], 0) / 4);
      const medG = Math.round(cornerColors.reduce((s, c) => s + c[1], 0) / 4);
      const medB = Math.round(cornerColors.reduce((s, c) => s + c[2], 0) / 4);

      const visited = new Uint8Array(totalPixels);
      const bgMask = new Uint8Array(totalPixels);
      const queue = new Int32Array(totalPixels);
      let head = 0;
      let tail = 0;

      const trySeed = (idx: number) => {
        if (visited[idx]) return;
        const p = idx * 4;
        if (data[p + 3] < 32 || rgbDistance(data[p], data[p + 1], data[p + 2], medR, medG, medB) <= 44) {
          visited[idx] = 1;
          bgMask[idx] = 1;
          queue[tail++] = idx;
        }
      };

      for (let x = 0; x < w; x++) {
        trySeed(x);
        trySeed((h - 1) * w + x);
      }
      for (let y = 1; y < h - 1; y++) {
        trySeed(y * w);
        trySeed(y * w + (w - 1));
      }

      while (head < tail) {
        const idx = queue[head++];
        const p = idx * 4;
        const cr = data[p];
        const cg = data[p + 1];
        const cb = data[p + 2];
        const x = idx % w;
        const y = (idx - x) / w;

        const neighbors: number[] = [];
        if (x > 0) neighbors.push(idx - 1);
        if (x < w - 1) neighbors.push(idx + 1);
        if (y > 0) neighbors.push(idx - w);
        if (y < h - 1) neighbors.push(idx + w);

        for (const nIdx of neighbors) {
          if (visited[nIdx]) continue;
          const np = nIdx * 4;
          const distMed = rgbDistance(data[np], data[np + 1], data[np + 2], medR, medG, medB);
          const distNbr = rgbDistance(data[np], data[np + 1], data[np + 2], cr, cg, cb);
          if (data[np + 3] < 32 || (distMed <= 38 && distNbr <= 22)) {
            visited[nIdx] = 1;
            bgMask[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }

      // Apply transparent fill + soft 1px feather halo
      if (tail < totalPixels * 0.96) {
        for (let i = 0; i < totalPixels; i++) {
          if (bgMask[i]) {
            data[i * 4 + 3] = 0;
          }
        }
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const i = y * w + x;
            if (bgMask[i]) continue;
            if (bgMask[i - 1] || bgMask[i + 1] || bgMask[i - w] || bgMask[i + w]) {
              const p = i * 4;
              if (rgbDistance(data[p], data[p + 1], data[p + 2], medR, medG, medB) <= 56) {
                data[p + 3] = Math.min(data[p + 3], 130);
              }
            }
          }
        }
        working = await sharp(data, {
          raw: { width: w, height: h, channels: 4 },
        })
          .png()
          .toBuffer();
      }
    }
  }

  let trimmedBuf = working;
  try {
    const { data: trimData } = await sharp(working)
      .trim({ threshold: 10 })
      .toBuffer({ resolveWithObject: true });
    trimmedBuf = trimData;
  } catch {
    trimmedBuf = working;
  }

  const trimmedMeta = await sharp(trimmedBuf).metadata();
  const tw = trimmedMeta.width ?? w;
  const th = trimmedMeta.height ?? h;
  const trimRatio =
    w > 0 && h > 0 ? Number(((tw * th) / (w * h)).toFixed(3)) : 1;

  const cutoutPng = await sharp(trimmedBuf)
    .resize(976, 976, {
      fit: 'inside',
      withoutEnlargement: true,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .extend({
      top: 24,
      bottom: 24,
      left: 24,
      right: 24,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();

  const thumbWebp = await sharp(trimmedBuf)
    .resize(520, 400, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .webp({ quality: 88 })
    .toBuffer();

  return {
    cutoutPng,
    thumbWebp,
    trimMeta: {
      width: tw,
      height: th,
      trimRatio,
    },
  };
}

async function resolveCleanGarmentLayer(product: StudioProduct): Promise<Buffer> {
  if (product.assets.cutoutUrl) {
    try {
      return await loadImageSourceBuffer(product.assets.cutoutUrl);
    } catch {
      // fall through
    }
  }
  if (product.assets.originalUrl) {
    try {
      const raw = await loadImageSourceBuffer(product.assets.originalUrl);
      const { cutoutPng } = await cleanAndCropGarment(raw);
      return cutoutPng;
    } catch {
      // fall through
    }
  }
  const fallback = await prepareGarmentPng(product.key);
  const { cutoutPng } = await cleanAndCropGarment(fallback, {
    isSvg: product.imageUrl?.toLowerCase().endsWith('.svg'),
  });
  return cutoutPng;
}

/**
 * Composites a single garment cutout (Top, Bottom, Shoe, Bag) onto a model canvas
 * using calibrated bounding boxes and a subtle soft drop shadow without re-running diffusion.
 */
export async function compositeGarmentSlotOnModel(
  modelPng: Buffer,
  product: StudioProduct,
  gender: StudioGender
): Promise<Buffer> {
  const meta = await sharp(modelPng).metadata();
  const canvasW = meta.width ?? STUDIO_MODEL_W;
  const canvasH = meta.height ?? STUDIO_MODEL_H;
  const box = SLOT_BOXES[gender][product.cat];
  const targetW = Math.max(48, Math.round(canvasW * box.w));
  const targetH = Math.max(48, Math.round(canvasH * box.h));
  const left = Math.round(canvasW * box.x);
  const top = Math.round(canvasH * box.y);

  const garmentCutout = await resolveCleanGarmentLayer(product);
  const resizedGarment = await sharp(garmentCutout)
    .resize(targetW, targetH, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();

  // Build soft blurred drop shadow from garment alpha channel
  const { data: rawGarment, info } = await sharp(resizedGarment)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const shadowRaw = Buffer.alloc(rawGarment.length);
  for (let i = 0; i < rawGarment.length; i += 4) {
    shadowRaw[i] = 18;
    shadowRaw[i + 1] = 22;
    shadowRaw[i + 2] = 26;
    shadowRaw[i + 3] = Math.round(rawGarment[i + 3] * 0.22);
  }
  const shadowPng = await sharp(shadowRaw, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .blur(5)
    .png()
    .toBuffer();

  return sharp(modelPng)
    .ensureAlpha()
    .composite([
      { input: shadowPng, left: left + 5, top: top + 8 },
      { input: resizedGarment, left, top },
    ])
    .png()
    .toBuffer();
}

async function applyFemaleBuiltinMaskLayer(itemKey: string): Promise<Buffer | null> {
  const maskDataUrl = MAISON_MASKS[itemKey];
  if (!maskDataUrl) return null;
  const b64 = maskDataUrl.replace(/^data:image\/\w+;base64,/, '');
  const maskBuf = await sharp(Buffer.from(b64, 'base64'))
    .resize(STUDIO_MODEL_W, STUDIO_MODEL_H, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .png()
    .toBuffer();

  const imgFile = path.join(PUBLIC_ROOT, 'assets', 'maison', `${itemKey}.webp`);
  const itemBuf = await sharp(await fs.readFile(imgFile))
    .resize(STUDIO_MODEL_W, STUDIO_MODEL_H, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .png()
    .toBuffer();

  return sharp(maskBuf)
    .composite([{ input: itemBuf, blend: 'in' }])
    .png()
    .toBuffer();
}

export function canCompositeLookPhotorealistically(
  gender: StudioGender,
  influencerId: string,
  look: MaisonLookState,
  productMap: Record<string, StudioProduct>
): boolean {
  const inf = getInfluencerById(influencerId, gender);
  if (gender === 'female' && inf.supportsInstantFemaleMasks) {
    return MAISON_CAT_ORDER.every(
      (cat) => productMap[look[cat]]?.source === 'builtin'
    );
  }
  if (gender === 'male' && inf.defaultLookMatchesImage) {
    return (
      look.t === 'mt1' &&
      look.k === 'mk1' &&
      look.s === 'ms1' &&
      look.g === 'mg1'
    );
  }
  return false;
}

/**
 * Renders a fast ($0) photorealistic look composite from a base studio influencer
 * and the exact slot-ordered items (`s -> k -> t -> g`), using photorealistic
 * masks for built-in female pieces and cleaned garment cutouts for new/male items.
 */
export async function composeLookOnBaseModel(
  gender: StudioGender,
  influencerId: string,
  look: MaisonLookState,
  productMapOverride?: Record<string, StudioProduct>
): Promise<Buffer> {
  const productMap = productMapOverride ?? (await getStudioProductMap({ includeUnpublished: true }));
  const influencer = getInfluencerById(influencerId, gender);
  const baseRaw = await loadImageSourceBuffer(influencer.imageUrl);
  const baseMeta = await sharp(baseRaw).metadata();
  const keepAlpha = Boolean(baseMeta.hasAlpha);

  let working: Buffer = await sharp(baseRaw)
    .resize(STUDIO_MODEL_W, STUDIO_MODEL_H, {
      fit: 'contain',
      background: keepAlpha
        ? { r: 0, g: 0, b: 0, alpha: 0 }
        : { r: 220, g: 230, b: 234, alpha: 1 },
    })
    .ensureAlpha()
    .png()
    .toBuffer();

  const zOrder: MaisonCategoryKey[] = ['s', 'k', 't', 'g'];

  for (const cat of zOrder) {
    const key = look[cat];
    const product = productMap[key];
    if (!product) continue;

    // Sora already wears t1, k1, s1, g1 in base.webp; t2..g3 have high-res photo masks
    if (gender === 'female' && influencer.supportsInstantFemaleMasks && product.source === 'builtin') {
      if (key.endsWith('1')) continue;
      const maskedLayer = await applyFemaleBuiltinMaskLayer(key);
      if (maskedLayer) {
        working = await sharp(working)
          .composite([{ input: maskedLayer, left: 0, top: 0 }])
          .png()
          .toBuffer();
        continue;
      }
    }

    // Marcus already wears mt1, mk1, ms1, mg1 in male-base-linox.png
    if (
      gender === 'male' &&
      influencer.defaultLookMatchesImage &&
      product.source === 'builtin' &&
      key === `m${cat}1`
    ) {
      continue;
    }

    working = await compositeGarmentSlotOnModel(working, product, gender);
  }

  return working;
}

/**
 * Generates stepped 8-angle turntable WebP frames from a front studio image
 * (cutout product or dressed influencer) at $0 compute, or slices InstantMesh multi-view sheets.
 */
export async function generateSteppedTurntableFrames(options: {
  baseFrontBuffer: Buffer;
  assetPrefixSegments: string[];
  kind: 'model' | 'garment';
  version: number | string;
  aiMultiViewSheet?: Buffer;
}): Promise<StudioSpinFrame[]> {
  const { baseFrontBuffer, assetPrefixSegments, kind, version, aiMultiViewSheet } = options;

  // Optional AI 6-view sheet slicing from InstantMesh
  if (aiMultiViewSheet) {
    try {
      const mvMeta = await sharp(aiMultiViewSheet).metadata();
      const mvW = mvMeta.width ?? 640;
      const mvH = mvMeta.height ?? 960;
      const cols = mvW >= mvH ? 3 : 2;
      const rows = mvW >= mvH ? 2 : 3;
      const cellW = Math.floor(mvW / cols);
      const cellH = Math.floor(mvH / rows);
      const aiAngles = [0, 30, 90, 150, 210, 270, 330];
      const frames: StudioSpinFrame[] = [];

      const frontWebp = await sharp(baseFrontBuffer)
        .resize(STUDIO_MODEL_W, STUDIO_MODEL_H, {
          fit: 'contain',
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .webp({ quality: 88 })
        .toBuffer();
      const frontUrl = await writeCacheAssetBuffer(
        [...assetPrefixSegments, 'frames', 'angle-000.webp'],
        frontWebp,
        version
      );
      frames.push({ angleDeg: 0, url: frontUrl, kind, source: 'generated' });

      let tileIdx = 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const angleDeg = aiAngles[tileIdx + 1];
          tileIdx += 1;
          if (!angleDeg) continue;
          const tileBuf = await sharp(aiMultiViewSheet)
            .extract({
              left: c * cellW,
              top: r * cellH,
              width: cellW,
              height: cellH,
            })
            .png()
            .toBuffer();
          const { cutoutPng } = await cleanAndCropGarment(tileBuf);
          const outWebp = await sharp(cutoutPng)
            .resize(768, 1024, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
            .webp({ quality: 86 })
            .toBuffer();
          const url = await writeCacheAssetBuffer(
            [...assetPrefixSegments, 'frames', `angle-${String(angleDeg).padStart(3, '0')}.webp`],
            outWebp,
            version
          );
          frames.push({ angleDeg, url, kind, source: 'generated' });
        }
      }
      return frames.sort((a, b) => a.angleDeg - b.angleDeg);
    } catch {
      // Fall through to deterministic studio turntable generation
    }
  }

  const canvasW = kind === 'model' ? STUDIO_MODEL_W : 768;
  const canvasH = kind === 'model' ? STUDIO_MODEL_H : 768;
  const normalizedFront = await sharp(baseFrontBuffer)
    .resize(canvasW, canvasH, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .png()
    .toBuffer();

  const frames: StudioSpinFrame[] = [];

  for (const angleDeg of STUDIO_SPIN_ANGLES) {
    const rad = (angleDeg * Math.PI) / 180;
    const absCos = Math.abs(Math.cos(rad));
    const scaleX = Number((0.46 + 0.54 * absCos).toFixed(4));
    const isRear = angleDeg >= 135 && angleDeg <= 225;
    const isFlipped = angleDeg > 90 && angleDeg < 270;
    const scaledW = Math.max(120, Math.round(canvasW * scaleX));

    let chain = sharp(normalizedFront);
    if (isFlipped) {
      chain = chain.flop();
    }
    if (scaledW !== canvasW) {
      chain = chain.resize(scaledW, canvasH, { fit: 'fill' });
    }
    if (isRear) {
      chain = chain.modulate({ brightness: 0.94, saturation: 0.95 });
    }
    const transformed = await chain.png().toBuffer();
    const leftOffset = Math.max(0, Math.round((canvasW - scaledW) / 2));

    const composed = await sharp({
      create: {
        width: canvasW,
        height: canvasH,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([{ input: transformed, left: leftOffset, top: 0 }])
      .webp({ quality: 86 })
      .toBuffer();

    const fileName = `angle-${String(angleDeg).padStart(3, '0')}.webp`;
    const url = await writeCacheAssetBuffer(
      [...assetPrefixSegments, 'frames', fileName],
      composed,
      version
    );
    frames.push({
      angleDeg,
      url,
      kind,
      source: 'generated',
    });
  }

  return frames;
}

/**
 * Generates product cutout, thumbnail, optional AI or local stepped 360° frames
 * into Storage under `studio-assets/products/<key>/`.
 */
export async function buildProductProcessedAssets(options: {
  product: StudioProduct;
  rawOriginalBuf: Buffer;
  isSvg?: boolean;
  uploadedAngleBuffers?: Buffer[];
  runAiMultiView?: boolean;
  version: number;
}): Promise<{
  cutoutUrl?: string;
  thumbUrl?: string;
  cutoutPng: Buffer;
  trimMeta?: StudioProductTrimMeta;
  spinFrames?: StudioSpinFrame[];
  warning?: string;
}> {
  const { product, rawOriginalBuf, isSvg, uploadedAngleBuffers, runAiMultiView, version } =
    options;

  const { cutoutPng, thumbWebp, trimMeta } = await cleanAndCropGarment(rawOriginalBuf, {
    isSvg,
  });

  let cutoutUrl = product.assets.cutoutUrl;
  let thumbUrl = product.assets.thumbUrl;
  if (!product.assets.overrides.cutout) {
    cutoutUrl = await writeCacheAssetBuffer(
      ['products', product.key, 'cutout.png'],
      cutoutPng,
      version
    );
    thumbUrl = await writeCacheAssetBuffer(
      ['products', product.key, 'thumb.webp'],
      thumbWebp,
      version
    );
  }

  let spinFrames: StudioSpinFrame[] | undefined;
  let warning: string | undefined;

  if (!product.assets.overrides.spinFrames) {
    if (uploadedAngleBuffers && uploadedAngleBuffers.length > 0) {
      const stepDeg = 360 / uploadedAngleBuffers.length;
      const uploadedFrames: StudioSpinFrame[] = [];
      for (let i = 0; i < uploadedAngleBuffers.length; i++) {
        const angleDeg = Math.round(i * stepDeg) % 360;
        const { cutoutPng: angleCutout } = await cleanAndCropGarment(uploadedAngleBuffers[i]);
        const webpBuf = await sharp(angleCutout)
          .resize(768, 768, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .webp({ quality: 88 })
          .toBuffer();
        const url = await writeCacheAssetBuffer(
          ['products', product.key, 'frames', `angle-${String(angleDeg).padStart(3, '0')}.webp`],
          webpBuf,
          version
        );
        uploadedFrames.push({
          angleDeg,
          url,
          kind: 'garment',
          source: 'uploaded',
        });
      }
      spinFrames = uploadedFrames;
    } else if (product.processing.generateSpinFrames) {
      let mvSheet: Buffer | undefined;
      if (runAiMultiView) {
        try {
          const mv = await runHfMultiViewSheet(cutoutPng);
          mvSheet = mv.sheetPng;
        } catch (err) {
          warning = `AI multi-view skipped (${err instanceof Error ? err.message : 'unavailable'}); used local stepped 360° frames.`;
        }
      }
      spinFrames = await generateSteppedTurntableFrames({
        baseFrontBuffer: cutoutPng,
        assetPrefixSegments: ['products', product.key],
        kind: 'garment',
        version,
        aiMultiViewSheet: mvSheet,
      });
    } else {
      spinFrames = [];
    }
  }

  return {
    cutoutUrl,
    thumbUrl,
    cutoutPng,
    trimMeta,
    spinFrames,
    warning,
  };
}

/**
 * Generates stepped spin frames for a full dressed look and saves front + frames
 * into Storage under `studio-assets/looks/<lookHash>/`.
 */
export async function cacheDressedLookFrames(options: {
  gender: StudioGender;
  influencerId: string;
  look: MaisonLookState;
  frontPng: Buffer;
}): Promise<{ frontImageUrl: string; spinFrames: StudioSpinFrame[]; lookHash: string }> {
  const { gender, influencerId, look, frontPng } = options;
  const lookHash = computeLookAssetHash(gender, influencerId, look);
  const version = Date.now();
  const frontImageUrl = await writeCacheAssetBuffer(
    ['looks', lookHash, 'front.png'],
    frontPng,
    version
  );
  const spinFrames = await generateSteppedTurntableFrames({
    baseFrontBuffer: frontPng,
    assetPrefixSegments: ['looks', lookHash],
    kind: 'model',
    version,
  });
  return { frontImageUrl, spinFrames, lookHash };
}

/**
 * Ensures any look's 4 pieces fit within `budgetCap` using a bounded beam/exhaustive search
 * across current dynamic catalog products.
 */
export function findBestBudgetLookForCap(
  products: StudioProduct[],
  gender: StudioGender,
  budgetCap: number
): { look: MaisonLookState; total: number } | null {
  const genderItems = products.filter(
    (p) => p.published && p.gender === gender && p.budgetEligible
  );
  const pools = MAISON_CAT_ORDER.map((cat) =>
    genderItems
      .filter((p) => p.cat === cat)
      .sort((a, b) => a.price - b.price)
      .slice(0, 6)
  );
  if (pools.some((pool) => pool.length === 0)) return null;

  let best: { look: MaisonLookState; total: number } | null = null;
  const current: Partial<MaisonLookState> = {};

  const search = (idx: number, total: number) => {
    if (total > budgetCap + 0.001) return;
    if (idx === pools.length) {
      if (!best || total > best.total) {
        best = { look: { ...(current as MaisonLookState) }, total };
      }
      return;
    }
    const cat = MAISON_CAT_ORDER[idx];
    for (const item of pools[idx]) {
      current[cat] = item.key;
      search(idx + 1, total + item.price);
    }
  };

  search(0, 0);
  return best;
}
