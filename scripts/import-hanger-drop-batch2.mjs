import './studio-runtime.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);

const CANVAS_W = 900;
const CANVAS_H = 1140;
const PHOTO_BOX = { top: 18, maxW: 836, maxH: 1090 };

/**
 * Batch 2 photo-hanger assets:
 * 1) 6 colorways (front-only) of LINØX Raw-Hem Flare Sweatpants -> public/assets/drop/collection/
 *    (PDF Page 6 Woodland Camo skipped because the source PDF embedded only a 14x16 broken image icon)
 * 2) 2 new colorways (front/back) of LINØX Chrome Graphic Tee -> public/assets/drop/collection/
 *    (keeping existing jet-black photo-hanger cutouts from Batch 1)
 * 3) 4 upgraded lookbook items (8 front/back WebPs) -> public/assets/drop/lookbook/
 */
const SWEATPANTS_SPECS = [
  {
    slug: 'scarlet-red',
    label: 'Scarlet Red',
    swatch: '#C81018',
    src: 'tmp/hanger-drop-batch2/sweatpants/img-000.png',
    crop: { left: 4, top: 0, width: 204, height: 512 },
    rodClearMaxY: 42,
    hookX: 102,
  },
  {
    slug: 'espresso-brown',
    label: 'Espresso Brown',
    swatch: '#432B23',
    src: 'tmp/hanger-drop-batch2/sweatpants/img-001.png',
    crop: { left: 4, top: 0, width: 203, height: 512 },
    rodClearMaxY: 20,
    hookX: 104,
  },
  {
    slug: 'pitch-black',
    label: 'Pitch Black',
    swatch: '#141517',
    src: 'tmp/hanger-drop-batch2/sweatpants/img-002.png',
    crop: { left: 4, top: 0, width: 248, height: 485 },
    rodClearMaxY: 20,
    hookX: 124,
  },
  {
    slug: 'hot-pink',
    label: 'Hot Pink',
    swatch: '#F2117A',
    src: 'tmp/hanger-drop-batch2/sweatpants/img-003.png',
    crop: { left: 4, top: 0, width: 195, height: 508 },
    rodClearMaxY: 22,
    hookX: 97,
  },
  {
    slug: 'mustard-yellow',
    label: 'Mustard Yellow',
    swatch: '#F4BF24',
    src: 'tmp/hanger-drop-batch2/sweatpants/img-004.png',
    crop: { left: 4, top: 0, width: 181, height: 512 },
    rodClearMaxY: 20,
    hookX: 88,
  },
  {
    slug: 'royal-blue',
    label: 'Royal Blue',
    swatch: '#0D38B8',
    src: 'tmp/hanger-drop-batch2/sweatpants/img-007.png',
    crop: { left: 4, top: 0, width: 181, height: 512 },
    rodClearMaxY: 20,
    hookX: 88,
  },
];

const CHROME_TEE_NEW_COLORWAYS = [
  {
    slug: 'optic-white',
    label: 'Optic White',
    swatch: '#F4F4F2',
    src: 'tmp/hanger-drop-batch2/chrome-tee/img-001.png',
    whiteKeyMatte: true,
    restoreWireHook: true,
    front: { left: 28, top: 192, width: 418, height: 590 },
    back: { left: 450, top: 192, width: 418, height: 590 },
  },
  {
    slug: 'soft-pink',
    label: 'Soft Pink',
    swatch: '#E9BEC7',
    src: 'tmp/hanger-drop-batch2/chrome-tee/img-002.png',
    front: { left: 28, top: 192, width: 418, height: 590 },
    back: { left: 450, top: 192, width: 418, height: 590 },
  },
];

const LOOKBOOK_UPGRADE_SPECS = [
  {
    label: 'beyond-the-limit-globe-tee/black',
    outBase: 'public/assets/drop/lookbook/beyond-the-limit-globe-tee-black',
    src: 'tmp/hanger-drop-batch2/lookbook/img-000.png',
    restoreWireHook: true,
    front: { left: 4, top: 0, width: 626, height: 690 },
    back: { left: 632, top: 0, width: 628, height: 690 },
  },
  {
    label: 'globe-heart-womens-tank/white',
    outBase: 'public/assets/drop/lookbook/globe-heart-womens-tank-white',
    src: 'tmp/hanger-drop-batch2/lookbook/img-001.png',
    front: { left: 100, top: 4, width: 696, height: 590 },
    back: { left: 100, top: 598, width: 696, height: 592 },
  },
  {
    label: 'globe-heart-womens-tank/black',
    outBase: 'public/assets/drop/lookbook/globe-heart-womens-tank-black',
    src: 'tmp/hanger-drop-batch2/lookbook/img-002.png',
    front: { left: 100, top: 4, width: 696, height: 590 },
    back: { left: 100, top: 598, width: 696, height: 592 },
  },
  {
    label: 'globe-heart-womens-tank/soft-pink',
    outBase: 'public/assets/drop/lookbook/globe-heart-womens-tank-soft-pink',
    src: 'tmp/hanger-drop-batch2/lookbook/img-003.png',
    front: { left: 100, top: 4, width: 696, height: 590 },
    back: { left: 100, top: 598, width: 696, height: 592 },
  },
];

function luminance(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function estimateBorderBg(data, w, h) {
  const rs = [];
  const gs = [];
  const bs = [];
  const sample = (x, y) => {
    const p = (y * w + x) * 4;
    rs.push(data[p]);
    gs.push(data[p + 1]);
    bs.push(data[p + 2]);
  };
  for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 40))) {
    sample(x, 2);
    sample(x, h - 3);
  }
  for (let y = 0; y < h; y += Math.max(1, Math.floor(h / 40))) {
    sample(2, y);
    sample(w - 3, y);
  }
  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const mid = Math.floor(rs.length / 2);
  return [rs[mid], gs[mid], bs[mid]];
}

/**
 * For hanging sweatpants photos, strip the horizontal silver closet rod
 * across the top of the crop while keeping only the centered metal hook stem.
 */
async function preprocessClosetRod(cropBuf, { rodClearMaxY, hookX }) {
  if (!rodClearMaxY) return cropBuf;
  const { data, info } = await sharp(cropBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const buf = Buffer.from(data);
  const [bgR, bgG, bgB] = estimateBorderBg(buf, w, h);
  const hookRadius = 2;
  const capTop = Math.max(0, rodClearMaxY - 8);

  for (let y = 0; y < Math.min(rodClearMaxY, h); y++) {
    for (let x = 0; x < w; x++) {
      const keepStem = y >= capTop && Math.abs(x - hookX) <= hookRadius;
      if (keepStem) continue;
      const p = (y * w + x) * 4;
      buf[p] = bgR;
      buf[p + 1] = bgG;
      buf[p + 2] = bgB;
    }
  }
  return sharp(buf, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

/**
 * Exterior flood-fill matte for crisp white garments on a pure white studio backdrop (#ffffff),
 * keeping 100% of white cotton folds, black/silver hangers, and chrome chest/back graphics intact.
 */
async function matteWhiteOnWhite(rawCropBuf) {
  const { data, info } = await sharp(rawCropBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const total = w * h;
  const out = Buffer.from(data);

  const isBgPixel = (idx) => {
    const p = idx * 4;
    const r = out[p], g = out[p + 1], b = out[p + 2];
    const lum = luminance(r, g, b);
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    return lum >= 248 && sat <= 8;
  };

  const ext = new Uint8Array(total);
  const queue = new Int32Array(total);
  let qh = 0, qt = 0;
  const push = (idx) => {
    if (!ext[idx] && isBgPixel(idx)) {
      ext[idx] = 1;
      queue[qt++] = idx;
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y++) {
    push(y * w);
    push(y * w + (w - 1));
  }
  while (qh < qt) {
    const idx = queue[qh++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) push(idx - 1);
    if (x < w - 1) push(idx + 1);
    if (y > 0) push(idx - w);
    if (y < h - 1) push(idx + w);
  }

  // Erode 1px -> keep largest garment body + centered wire hook -> dilate 1px back within rawFg
  const rawFg = new Uint8Array(total);
  for (let i = 0; i < total; i++) if (!ext[i]) rawFg[i] = 1;

  // Keep centered top metallic wire hook pixels even if 1-2px thin
  const hookMask = new Uint8Array(total);
  const hx0 = Math.round(w * 0.42);
  const hx1 = Math.round(w * 0.58);
  const hy1 = Math.round(h * 0.22);
  for (let y = 0; y < hy1; y++) {
    for (let x = hx0; x <= hx1; x++) {
      const i = y * w + x;
      const p = i * 4;
      const lum = luminance(out[p], out[p + 1], out[p + 2]);
      const sat = Math.max(out[p], out[p + 1], out[p + 2]) - Math.min(out[p], out[p + 1], out[p + 2]);
      if (lum <= 228 && sat <= 24) hookMask[i] = 1;
    }
  }

  const eroded = new Uint8Array(total);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (rawFg[i] && rawFg[i - 1] && rawFg[i + 1] && rawFg[i - w] && rawFg[i + w]) {
        eroded[i] = 1;
      }
    }
  }
  const visited = new Uint8Array(total);
  let best = [];
  for (let i = 0; i < total; i++) {
    if (!eroded[i] || visited[i]) continue;
    let h0 = 0, t0 = 0;
    queue[t0++] = i;
    visited[i] = 1;
    const comp = [];
    while (h0 < t0) {
      const idx = queue[h0++];
      comp.push(idx);
      const x = idx % w;
      const y = (idx - x) / w;
      if (x > 0 && eroded[idx - 1] && !visited[idx - 1]) { visited[idx - 1] = 1; queue[t0++] = idx - 1; }
      if (x < w - 1 && eroded[idx + 1] && !visited[idx + 1]) { visited[idx + 1] = 1; queue[t0++] = idx + 1; }
      if (y > 0 && eroded[idx - w] && !visited[idx - w]) { visited[idx - w] = 1; queue[t0++] = idx - w; }
      if (y < h - 1 && eroded[idx + w] && !visited[idx + w]) { visited[idx + w] = 1; queue[t0++] = idx + w; }
    }
    if (comp.length > best.length) best = comp;
  }

  const core = new Uint8Array(total);
  for (const idx of best) core[idx] = 1;
  const keep = new Uint8Array(core);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (hookMask[i]) { keep[i] = 1; continue; }
      if (!rawFg[i] || keep[i]) continue;
      if (core[i - 1] || core[i + 1] || core[i - w] || core[i + w]) keep[i] = 1;
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = i * 4;
      if (!keep[i]) {
        out[p + 3] = 0;
        continue;
      }
      const nearBg =
        x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
        !keep[i - 1] || !keep[i + 1] || !keep[i - w] || !keep[i + w];
      out[p + 3] = nearBg ? 210 : 255;
    }
  }
  return { data: out, width: w, height: h };
}

async function polishPhotoHangerCutout(rawCropBuf, visionPngBuf, opts = {}) {
  const orig = await sharp(rawCropBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const vis = await sharp(visionPngBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = vis.info.width;
  const h = vis.info.height;
  const total = w * h;
  const data = Buffer.from(vis.data);
  const [bgR, bgG, bgB] = estimateBorderBg(orig.data, w, h);
  const bgLum = luminance(bgR, bgG, bgB);

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    data[p] = orig.data[p];
    data[p + 1] = orig.data[p + 1];
    data[p + 2] = orig.data[p + 2];
    if (data[p + 3] < 14) data[p + 3] = 0;
  }

  // Restore centered thin silver wire hook pixels when Vision clips 1-2px metallic curves
  if (opts.restoreWireHook) {
    const hx0 = Math.round(w * 0.43);
    const hx1 = Math.round(w * 0.57);
    const hy1 = Math.round(h * 0.16);
    for (let y = 0; y < hy1; y++) {
      for (let x = hx0; x <= hx1; x++) {
        const p = (y * w + x) * 4;
        const lum = luminance(orig.data[p], orig.data[p + 1], orig.data[p + 2]);
        const sat =
          Math.max(orig.data[p], orig.data[p + 1], orig.data[p + 2]) -
          Math.min(orig.data[p], orig.data[p + 1], orig.data[p + 2]);
        if (lum <= 228 && sat <= 24) {
          data[p + 3] = 255;
        }
      }
    }
  }

  // Restore thin metallic hook stem on hanging sweatpants right below the stripped closet rod
  if (opts.rodClearMaxY) {
    const capTop = Math.max(0, opts.rodClearMaxY - 8);
    for (let y = 0; y < Math.min(opts.rodClearMaxY, h); y++) {
      for (let x = 0; x < w; x++) {
        if (y >= capTop && Math.abs(x - opts.hookX) <= 2) {
          const p = (y * w + x) * 4;
          const lum = luminance(orig.data[p], orig.data[p + 1], orig.data[p + 2]);
          const sat =
            Math.max(orig.data[p], orig.data[p + 1], orig.data[p + 2]) -
            Math.min(orig.data[p], orig.data[p + 1], orig.data[p + 2]);
          if (lum <= 195 && sat <= 14) data[p + 3] = 255;
          continue;
        }
        data[(y * w + x) * 4 + 3] = 0;
      }
    }
    const stemMaxY = Math.min(h, opts.rodClearMaxY + 26);
    for (let y = opts.rodClearMaxY; y < stemMaxY; y++) {
      for (let x = Math.max(0, opts.hookX - 2); x <= Math.min(w - 1, opts.hookX + 2); x++) {
        const p = (y * w + x) * 4;
        const lum = luminance(orig.data[p], orig.data[p + 1], orig.data[p + 2]);
        const sat =
          Math.max(orig.data[p], orig.data[p + 1], orig.data[p + 2]) -
          Math.min(orig.data[p], orig.data[p + 1], orig.data[p + 2]);
        if (lum <= 195 && sat <= 14) data[p + 3] = 255;
      }
    }
  }

  // Connected-component filtering on alpha > 20
  const mask = new Uint8Array(total);
  for (let i = 0; i < total; i++) if (data[i * 4 + 3] > 20) mask[i] = 1;

  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const comps = [];
  for (let i = 0; i < total; i++) {
    if (!mask[i] || visited[i]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;
    let minX = w, maxX = 0, minY = h, maxY = 0;
    const pixels = [];
    while (head < tail) {
      const idx = queue[head++];
      pixels.push(idx);
      const x = idx % w;
      const y = (idx - x) / w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x > 0 && mask[idx - 1] && !visited[idx - 1]) { visited[idx - 1] = 1; queue[tail++] = idx - 1; }
      if (x < w - 1 && mask[idx + 1] && !visited[idx + 1]) { visited[idx + 1] = 1; queue[tail++] = idx + 1; }
      if (y > 0 && mask[idx - w] && !visited[idx - w]) { visited[idx - w] = 1; queue[tail++] = idx - w; }
      if (y < h - 1 && mask[idx + w] && !visited[idx + w]) { visited[idx + w] = 1; queue[tail++] = idx + w; }
    }
    comps.push({ pixels, area: pixels.length, minX, maxX, minY, maxY });
  }
  comps.sort((a, b) => b.area - a.area);

  const keep = new Uint8Array(total);
  if (comps.length > 0) {
    for (const idx of comps[0].pixels) keep[idx] = 1;
    for (let c = 1; c < comps.length; c++) {
      const comp = comps[c];
      const cx = (comp.minX + comp.maxX) / 2;
      const compW = comp.maxX - comp.minX;
      const isTopHook =
        comp.maxY < h * 0.25 &&
        cx > w * 0.42 &&
        cx < w * 0.58 &&
        compW < w * 0.14 &&
        comp.area >= (opts.restoreWireHook ? 12 : 35);
      if (isTopHook) {
        for (const idx of comp.pixels) keep[idx] = 1;
      }
    }
  }
  for (let i = 0; i < total; i++) {
    if (!keep[i] && data[i * 4 + 3] > 20) data[i * 4 + 3] = 0;
  }

  // Clear enclosed pale studio triangle inside hanger arms
  if (!opts.darkBg) {
    const pocketVisited = new Uint8Array(total);
    let qh = 0, qt = 0;
    const isPocketBg = (idx) => {
      const p = idx * 4;
      if (data[p + 3] === 0) return false;
      const r = data[p], g = data[p + 1], b = data[p + 2];
      const lum = luminance(r, g, b);
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
      return lum >= 190 && sat <= 20 && dist <= 34 && Math.abs(lum - bgLum) <= 28;
    };
    for (let y = Math.round(h * 0.04); y <= Math.round(h * 0.28); y += 3) {
      for (let x = Math.round(w * 0.32); x <= Math.round(w * 0.68); x += 3) {
        const idx = y * w + x;
        if (!pocketVisited[idx] && isPocketBg(idx)) {
          pocketVisited[idx] = 1;
          queue[qt++] = idx;
        }
      }
    }
    while (qh < qt) {
      const idx = queue[qh++];
      data[idx * 4 + 3] = 0;
      const x = idx % w;
      const y = (idx - x) / w;
      const check = (nIdx) => {
        if (!pocketVisited[nIdx] && isPocketBg(nIdx)) {
          pocketVisited[nIdx] = 1;
          queue[qt++] = nIdx;
        }
      };
      if (x > 0) check(idx - 1);
      if (x < w - 1) check(idx + 1);
      if (y > 0) check(idx - w);
      if (y < h - 1) check(idx + w);
    }
  }

  // Edge color decontamination
  const copy = Buffer.from(data);
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const p = i * 4;
      const a = copy[p + 3];
      if (a === 0 || a >= 242) continue;

      const bgDist = Math.hypot(copy[p] - bgR, copy[p + 1] - bgG, copy[p + 2] - bgB);
      let sumR = 0, sumG = 0, sumB = 0, count = 0;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const np = ((y + dy) * w + (x + dx)) * 4;
          if (copy[np + 3] >= 245) {
            sumR += copy[np];
            sumG += copy[np + 1];
            sumB += copy[np + 2];
            count++;
          }
        }
      }
      if (count > 0) {
        const fgR = sumR / count;
        const fgG = sumG / count;
        const fgB = sumB / count;
        if (bgDist < 48) {
          data[p] = Math.round(fgR);
          data[p + 1] = Math.round(fgG);
          data[p + 2] = Math.round(fgB);
          if (a < 95 && bgDist < 24) data[p + 3] = Math.round(a * 0.45);
        } else {
          const blend = (242 - a) / 242;
          data[p] = Math.round(copy[p] * (1 - blend * 0.65) + fgR * (blend * 0.65));
          data[p + 1] = Math.round(copy[p + 1] * (1 - blend * 0.65) + fgG * (blend * 0.65));
          data[p + 2] = Math.round(copy[p + 2] * (1 - blend * 0.65) + fgB * (blend * 0.65));
        }
      } else if (bgDist < 28) {
        data[p + 3] = 0;
      }
    }
  }

  return { data, width: w, height: h };
}

async function frameTo900x1140(rgbaBuf, w, h, outWebpPath) {
  let minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgbaBuf[(y * w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    throw new Error(`Empty cutout for ${outWebpPath}`);
  }
  const pad = 2;
  const exLeft = Math.max(0, minX - pad);
  const exTop = Math.max(0, minY - pad);
  const exW = Math.min(w - exLeft, maxX - minX + 1 + pad * 2);
  const exH = Math.min(h - exTop, maxY - minY + 1 + pad * 2);

  const trimmed = await sharp(rgbaBuf, { raw: { width: w, height: h, channels: 4 } })
    .extract({ left: exLeft, top: exTop, width: exW, height: exH })
    .png()
    .toBuffer();

  const resized = await sharp(trimmed)
    .resize(PHOTO_BOX.maxW, PHOTO_BOX.maxH, { fit: 'inside', kernel: 'lanczos3' })
    .png()
    .toBuffer({ resolveWithObject: true });

  const left = Math.round((CANVAS_W - resized.info.width) / 2);
  await sharp({
    create: {
      width: CANVAS_W,
      height: CANVAS_H,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: resized.data, left, top: PHOTO_BOX.top }])
    .webp({ quality: 96, alphaQuality: 100 })
    .toFile(outWebpPath);
}

async function generateContactSheet(entries) {
  await mkdir('tmp/hanger-drop-batch2-qa', { recursive: true });
  const cellW = 240;
  const cellH = 320;
  const cols = 6;
  const rows = Math.ceil(entries.length / cols);
  const width = cols * cellW;
  const height = rows * cellH;
  const tiles = [];

  for (let idx = 0; idx < entries.length; idx++) {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const thumb = await sharp(entries[idx].file)
      .resize(cellW - 20, cellH - 48, { fit: 'inside' })
      .png()
      .toBuffer();
    tiles.push({
      input: thumb,
      left: col * cellW + 10,
      top: row * cellH + 8,
    });
    const safeLabel = entries[idx].label.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const svg = `<svg width="${cellW}" height="32" xmlns="http://www.w3.org/2000/svg">
      <text x="${cellW / 2}" y="20" text-anchor="middle" font-family="monospace" font-size="10" fill="#161616">${safeLabel}</text>
    </svg>`;
    tiles.push({
      input: Buffer.from(svg),
      left: col * cellW,
      top: row * cellH + cellH - 34,
    });
  }

  const sheetPath = 'tmp/hanger-drop-batch2-qa/sheet-1.png';
  await sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 221, g: 227, b: 234, alpha: 1 },
    },
  })
    .composite(tiles)
    .png()
    .toFile(sheetPath);
  console.log(`QA sheet written: ${sheetPath} (${entries.length} items)`);
}

async function buildBatch2Cutouts() {
  await mkdir('tmp/hanger-drop-batch2/crops', { recursive: true });
  await mkdir('tmp/hanger-drop-batch2/vision', { recursive: true });
  await mkdir('public/assets/drop/collection', { recursive: true });
  await mkdir('public/assets/drop/lookbook', { recursive: true });

  const jobs = [];
  const visionManifest = [];

  // 1. 6 Sweatpants (front-only)
  for (const sw of SWEATPANTS_SPECS) {
    const id = `sweatpants-${sw.slug}-front`;
    const cropPath = `tmp/hanger-drop-batch2/crops/${id}.png`;
    const visionPath = `tmp/hanger-drop-batch2/vision/${id}.png`;
    const outFile = `public/assets/drop/collection/raw-hem-flare-sweatpants-${sw.slug}-front.webp`;
    const rawCrop = await sharp(sw.src).extract(sw.crop).png().toBuffer();
    const cleanedCrop = await preprocessClosetRod(rawCrop, {
      rodClearMaxY: sw.rodClearMaxY,
      hookX: sw.hookX,
    });
    await writeFile(cropPath, cleanedCrop);
    visionManifest.push({ input: resolve(cropPath), output: resolve(visionPath) });
    jobs.push({
      label: `sweatpants/${sw.slug}/front`,
      cropPath,
      visionPath,
      outFile,
      opts: { rodClearMaxY: sw.rodClearMaxY, hookX: sw.hookX },
    });
  }

  // 2. 2 New Chrome Graphic Tee colorways (4 front/back)
  for (const cw of CHROME_TEE_NEW_COLORWAYS) {
    for (const face of ['front', 'back']) {
      const id = `chrome-tee-${cw.slug}-${face}`;
      const cropPath = `tmp/hanger-drop-batch2/crops/${id}.png`;
      const visionPath = `tmp/hanger-drop-batch2/vision/${id}.png`;
      const outFile = `public/assets/drop/collection/chrome-graphic-tee-${cw.slug}-${face}.webp`;
      const cropBuf = await sharp(cw.src).extract(cw[face]).png().toBuffer();
      await writeFile(cropPath, cropBuf);
      if (!cw.whiteKeyMatte) {
        visionManifest.push({ input: resolve(cropPath), output: resolve(visionPath) });
      }
      jobs.push({
        label: `chrome-tee/${cw.slug}/${face}`,
        cropPath,
        visionPath,
        outFile,
        opts: {
          whiteKeyMatte: cw.whiteKeyMatte,
          restoreWireHook: cw.restoreWireHook,
        },
      });
    }
  }

  // 3. 4 Upgraded Lookbook items (8 front/back)
  for (const lb of LOOKBOOK_UPGRADE_SPECS) {
    const safeId = lb.label.replace(/\//g, '-');
    for (const face of ['front', 'back']) {
      const id = `lookbook-${safeId}-${face}`;
      const cropPath = `tmp/hanger-drop-batch2/crops/${id}.png`;
      const visionPath = `tmp/hanger-drop-batch2/vision/${id}.png`;
      const outFile = `${lb.outBase}-${face}.webp`;
      const cropBuf = await sharp(lb.src).extract(lb[face]).png().toBuffer();
      await writeFile(cropPath, cropBuf);
      visionManifest.push({ input: resolve(cropPath), output: resolve(visionPath) });
      jobs.push({
        label: `${lb.label}/${face}`,
        cropPath,
        visionPath,
        outFile,
        opts: {
          restoreWireHook: lb.restoreWireHook,
        },
      });
    }
  }

  const manifestPath = 'tmp/hanger-drop-batch2/vision-manifest.json';
  await writeFile(manifestPath, JSON.stringify(visionManifest, null, 2));
  console.log(`Running Apple Vision on ${visionManifest.length} Batch 2 garment crops...`);
  const { stdout } = await execFileAsync('./tmp/vision-cutout', [manifestPath]);
  if (stdout.trim()) console.log(stdout.trim());

  const qaEntries = [];
  for (const job of jobs) {
    const refined = job.opts.whiteKeyMatte
      ? await matteWhiteOnWhite(await readFile(job.cropPath))
      : await polishPhotoHangerCutout(
          await readFile(job.cropPath),
          await readFile(job.visionPath),
          job.opts
        );
    await frameTo900x1140(refined.data, refined.width, refined.height, job.outFile);
    qaEntries.push({ file: job.outFile, label: job.label });
  }
  await generateContactSheet(qaEntries);
  console.log(`Generated ${jobs.length} Batch 2 photo-hanger WebP cutouts.`);
}

async function applyToFirestore() {
  const { getFirebaseAdminDb } = await import('../src/lib/firebase-admin.ts');
  const { normalizeStudioProduct } = await import('../src/lib/studio-types.ts');

  const expectedPaths = [
    ...SWEATPANTS_SPECS.map((s) => `public/assets/drop/collection/raw-hem-flare-sweatpants-${s.slug}-front.webp`),
    ...CHROME_TEE_NEW_COLORWAYS.flatMap((c) => [
      `public/assets/drop/collection/chrome-graphic-tee-${c.slug}-front.webp`,
      `public/assets/drop/collection/chrome-graphic-tee-${c.slug}-back.webp`,
    ]),
    ...LOOKBOOK_UPGRADE_SPECS.flatMap((l) => [`${l.outBase}-front.webp`, `${l.outBase}-back.webp`]),
  ];
  for (const p of expectedPaths) {
    await readFile(resolve(p));
  }

  const db = getFirebaseAdminDb();
  const homeRef = db.doc('site/homepage');
  const homeSnap = await homeRef.get();
  if (!homeSnap.exists) throw new Error('Homepage catalog missing.');
  const original = homeSnap.data();
  const studioSnap = await db.collection('studio_products').get();

  await mkdir('.backups/clothing-catalog', { recursive: true });
  await writeFile(
    `.backups/clothing-catalog/hanger-drop-batch2-${Date.now()}.json`,
    JSON.stringify(
      { homepage: original, studio: studioSnap.docs.map((d) => ({ id: d.id, ...d.data() })) },
      null,
      2
    )
  );

  const timestamp = new Date().toISOString();
  const summary = await db.runTransaction(async (tx) => {
    const currentHome = (await tx.get(homeRef)).data();
    const currentStudio = await tx.get(db.collection('studio_products'));
    const studioById = new Map(currentStudio.docs.map((d) => [d.id, d.data()]));
    let nextOrder = Math.min(0, ...[...studioById.values()].map((d) => d.order ?? 0));

    const updatedCategories = { ...currentHome.railCategories };

    // 1. Upsert LINØX Raw-Hem Flare Sweatpants into Trousers (6 colorways, front-only)
    const trousersCat = updatedCategories.trousers;
    const trouserItems = [...(trousersCat?.items ?? [])];
    const sweatColorways = SWEATPANTS_SPECS.map((sw) => ({
      key: `linox-col-raw-hem-flare-sweatpants-${sw.slug}`,
      label: sw.label,
      swatch: sw.swatch,
      imageUrl: `/assets/drop/collection/raw-hem-flare-sweatpants-${sw.slug}-front.webp`,
    }));
    const existingSweatIdx = trouserItems.findIndex(
      (it) =>
        it.name === 'LINØX Raw-Hem Flare Sweatpants' ||
        (it.imageUrl ?? '').includes('raw-hem-flare-sweatpants')
    );
    const nextSweatItem = {
      ...(existingSweatIdx >= 0 ? trouserItems[existingSweatIdx] : { price: '₦0', spriteIndex: 0 }),
      name: 'LINØX Raw-Hem Flare Sweatpants',
      imageUrl: sweatColorways[0].imageUrl,
      colorways: sweatColorways,
    };
    delete nextSweatItem.backImageUrl;
    if (existingSweatIdx >= 0) trouserItems[existingSweatIdx] = nextSweatItem;
    else trouserItems.push(nextSweatItem);
    updatedCategories.trousers = { ...trousersCat, items: trouserItems };

    for (const sw of SWEATPANTS_SPECS) {
      const key = `linox-col-raw-hem-flare-sweatpants-${sw.slug}`;
      const frontUrl = `/assets/drop/collection/raw-hem-flare-sweatpants-${sw.slug}-front.webp`;
      const existingRecord = studioById.get(key);
      const product = normalizeStudioProduct({
        ...(existingRecord?.product ?? {}),
        key,
        name: `LINØX Raw-Hem Flare Sweatpants — ${sw.label}`,
        cat: 'k',
        gender: 'male',
        price: existingRecord?.product?.price ?? 0,
        store: 'linox',
        storeLabel: 'LINØX',
        c: 0,
        r: 0,
        imageUrl: frontUrl,
        tags: ['street', 'casual', 'flare'],
        model3d: {
          style: 'wide-pant',
          color: sw.swatch,
          fabric: 'fleece',
          swatches: [sw.swatch],
        },
        source: 'admin',
        published: true,
        budgetEligible: true,
        maxBudgetTier: 600000,
        garmentPhotoType: 'flat-lay',
        assets: {
          originalUrl: frontUrl,
          cutoutUrl: frontUrl,
          thumbUrl: frontUrl,
          overrides: { cutout: true },
          spinFrames: [{ angleDeg: 0, url: frontUrl, kind: 'garment', source: 'uploaded' }],
        },
        createdAt: existingRecord?.product?.createdAt ?? timestamp,
        updatedAt: timestamp,
      });
      const order = existingRecord?.order ?? --nextOrder;
      tx.set(db.doc(`studio_products/${key}`), JSON.parse(JSON.stringify({ order, product })));
    }

    // 2. Update LINØX Chrome Graphic Tee in Shirts with Optic White & Soft Pink colorways
    const shirtsCat = updatedCategories.shirts;
    const shirtItems = [...(shirtsCat?.items ?? [])];
    const chromeIdx = shirtItems.findIndex(
      (it) => it.name === 'LINØX Chrome Graphic Tee' || (it.imageUrl ?? '').includes('chrome-graphic-tee')
    );
    if (chromeIdx < 0) {
      throw new Error('Existing LINØX Chrome Graphic Tee item not found in railCategories.shirts.');
    }
    const existingChrome = shirtItems[chromeIdx];
    const jetBlackCw =
      existingChrome.colorways?.find((c) => c.key.includes('jet-black') || c.imageUrl.includes('jet-black')) ?? {
        key: 'linox-col-chrome-graphic-tee-jet-black',
        label: 'Jet Black',
        swatch: '#161616',
        imageUrl: '/assets/drop/collection/chrome-graphic-tee-jet-black-front.webp',
        backImageUrl: '/assets/drop/collection/chrome-graphic-tee-jet-black-back.webp',
      };
    const newChromeCws = CHROME_TEE_NEW_COLORWAYS.map((cw) => ({
      key: `linox-col-chrome-graphic-tee-${cw.slug}`,
      label: cw.label,
      swatch: cw.swatch,
      imageUrl: `/assets/drop/collection/chrome-graphic-tee-${cw.slug}-front.webp`,
      backImageUrl: `/assets/drop/collection/chrome-graphic-tee-${cw.slug}-back.webp`,
    }));
    shirtItems[chromeIdx] = {
      ...existingChrome,
      name: 'LINØX Chrome Graphic Tee',
      imageUrl: jetBlackCw.imageUrl,
      backImageUrl: jetBlackCw.backImageUrl,
      colorways: [jetBlackCw, ...newChromeCws],
    };
    updatedCategories.shirts = { ...shirtsCat, items: shirtItems };

    for (const cw of CHROME_TEE_NEW_COLORWAYS) {
      const key = `linox-col-chrome-graphic-tee-${cw.slug}`;
      const frontUrl = `/assets/drop/collection/chrome-graphic-tee-${cw.slug}-front.webp`;
      const backUrl = `/assets/drop/collection/chrome-graphic-tee-${cw.slug}-back.webp`;
      const existingRecord = studioById.get(key);
      const product = normalizeStudioProduct({
        ...(existingRecord?.product ?? {}),
        key,
        name: `LINØX Chrome Graphic Tee — ${cw.label}`,
        cat: 't',
        gender: 'male',
        price: existingRecord?.product?.price ?? 0,
        store: 'linox',
        storeLabel: 'LINØX',
        c: 0,
        r: 0,
        imageUrl: frontUrl,
        tags: ['street', 'casual'],
        model3d: {
          style: 'tshirt',
          color: cw.swatch,
          fabric: 'cotton',
          swatches: [cw.swatch],
        },
        source: 'admin',
        published: true,
        budgetEligible: true,
        maxBudgetTier: 600000,
        garmentPhotoType: 'flat-lay',
        assets: {
          originalUrl: frontUrl,
          cutoutUrl: frontUrl,
          thumbUrl: frontUrl,
          overrides: { cutout: true },
          spinFrames: [
            { angleDeg: 0, url: frontUrl, kind: 'garment', source: 'uploaded' },
            { angleDeg: 180, url: backUrl, kind: 'garment', source: 'uploaded' },
          ],
        },
        createdAt: existingRecord?.product?.createdAt ?? timestamp,
        updatedAt: timestamp,
      });
      const order = existingRecord?.order ?? --nextOrder;
      tx.set(db.doc(`studio_products/${key}`), JSON.parse(JSON.stringify({ order, product })));
    }

    tx.update(homeRef, {
      railCategories: updatedCategories,
      updatedAt: timestamp,
    });

    return {
      trousersCount: trouserItems.length,
      shirtsCount: shirtItems.length,
      chromeColorways: shirtItems[chromeIdx].colorways.map((c) => c.label),
      sweatColorways: sweatColorways.map((c) => c.label),
    };
  });

  console.log(JSON.stringify({ saved: true, ...summary }, null, 2));
}

if (!process.argv.includes('--apply-only')) {
  await buildBatch2Cutouts();
}

if (process.argv.includes('--apply')) {
  await applyToFirestore();
}
process.exit(0);
