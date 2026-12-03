import './studio-runtime.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);

/**
 * Batch 3 High-Fidelity Cutouts:
 * - Preserves 1:1 native pixel detail on high-res garments (no 836px forced downscaling)
 * - Uses 4:4:4 near-lossless WebP encoding to prevent 4:2:0 typography/stitching blur
 * - Restores the full curved black gunmetal hanger hook on LINØX Contrast-Stripe Long-Sleeve Jersey
 * - Eliminates dead transparent bottom air so garments fill Detail Modal & Gallery frames sharply
 */
const BATCH_3_SPECS = [
  {
    id: 'contrast-stripe-jersey-front',
    label: 'contrast-stripe-jersey/front',
    src: 'tmp/hanger-drop-batch3/jersey/img-000.png',
    crop: { left: 20, top: 25, width: 1096, height: 1290 },
    outFile: 'public/assets/drop/collection/contrast-stripe-jersey-white-black-front.webp',
    opts: { darkBg: true, attachDarkHook: true },
  },
  {
    id: 'contrast-stripe-jersey-back',
    label: 'contrast-stripe-jersey/back',
    src: 'tmp/hanger-drop-batch3/jersey/img-000.png',
    crop: { left: 20, top: 1410, width: 1096, height: 1365 },
    outFile: 'public/assets/drop/collection/contrast-stripe-jersey-white-black-back.webp',
    opts: { darkBg: true, attachDarkHook: true },
  },
  {
    id: 'campaign-black-sunburst-tee-front',
    label: 'black-sunburst-tee/front',
    src: 'tmp/hanger-drop-batch3/tops/img-000.png',
    crop: { left: 48, top: 215, width: 440, height: 590 },
    outFile: 'public/assets/drop/collection/campaign-black-sunburst-tee.webp',
    opts: { clearTopRightFrontBlackTee: true, restoreWireHook: true },
  },
  {
    id: 'campaign-black-sunburst-tee-back',
    label: 'black-sunburst-tee/back',
    src: 'tmp/hanger-drop-batch3/tops/img-000.png',
    crop: { left: 446, top: 215, width: 416, height: 590 },
    outFile: 'public/assets/drop/collection/campaign-black-sunburst-tee-back.webp',
    opts: { clearLeftOverlapBackBlackTee: true, restoreWireHook: true },
  },
  {
    id: 'campaign-white-sunburst-tee-front',
    label: 'white-sunburst-tee/front',
    src: 'tmp/hanger-drop-batch3/tops/img-001.png',
    crop: { left: 16, top: 194, width: 472, height: 580 },
    outFile: 'public/assets/drop/collection/campaign-white-sunburst-tee.webp',
    opts: {
      clearRightOverlapFrontWhiteTee: true,
      stripTopViewLabels: true,
      whiteFloodMode: 'grey-studio',
      restoreWireHook: true,
    },
  },
  {
    id: 'campaign-white-sunburst-tee-back',
    label: 'white-sunburst-tee/back',
    src: 'tmp/hanger-drop-batch3/tops/img-001.png',
    crop: { left: 438, top: 194, width: 446, height: 585 },
    outFile: 'public/assets/drop/collection/campaign-white-sunburst-tee-back.webp',
    opts: {
      clearLeftOverlapBackWhiteTee: true,
      stripTopViewLabels: true,
      whiteFloodMode: 'grey-studio',
      restoreWireHook: true,
    },
  },
  {
    id: 'ribbed-knit-crop-vest-front',
    label: 'ribbed-knit-crop-vest/front',
    src: 'tmp/hanger-drop-batch3/tops/img-002.png',
    crop: { left: 80, top: 48, width: 222, height: 152 },
    outFile: 'public/assets/drop/collection/ribbed-knit-crop-vest-jet-black-front.webp',
    opts: { cropPadBottomRatio: 0.14 },
  },
  {
    id: 'ribbed-knit-crop-vest-back',
    label: 'ribbed-knit-crop-vest/back',
    src: 'tmp/hanger-drop-batch3/tops/img-002.png',
    crop: { left: 80, top: 214, width: 222, height: 154 },
    outFile: 'public/assets/drop/collection/ribbed-knit-crop-vest-jet-black-back.webp',
    opts: { cropPadBottomRatio: 0.14 },
  },
  {
    id: 'studded-ribbed-tank-front',
    label: 'studded-ribbed-tank/front',
    src: 'tmp/hanger-drop-batch3/tops/img-003.png',
    crop: { left: 175, top: 108, width: 414, height: 348 },
    outFile: 'public/assets/drop/collection/studded-ribbed-tank-optic-white-front.webp',
    opts: { whiteFloodMode: 'bright-tank-vision', restoreWireHook: true },
  },
  {
    id: 'studded-ribbed-tank-back',
    label: 'studded-ribbed-tank/back',
    src: 'tmp/hanger-drop-batch3/tops/img-003.png',
    crop: { left: 175, top: 480, width: 414, height: 304 },
    outFile: 'public/assets/drop/collection/studded-ribbed-tank-optic-white-back.webp',
    opts: { whiteFloodMode: 'bright-tank-vision', restoreWireHook: true },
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
 * Separable [0.25, 0.5, 0.25] alpha feather on boundary pixels only (alpha < 255 or next to transparent),
 * preserving solid 255 inside the garment core while making curved silhouettes silky smooth.
 */
function smoothAlphaBoundary(rgbaBuf, w, h, protectHookMask = null) {
  const total = w * h;
  const srcA = new Uint8Array(total);
  for (let i = 0; i < total; i++) srcA[i] = rgbaBuf[i * 4 + 3];

  const horiz = new Float32Array(total);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const aL = x > 0 ? srcA[i - 1] : 0;
      const aR = x < w - 1 ? srcA[i + 1] : 0;
      horiz[i] = aL * 0.25 + srcA[i] * 0.5 + aR * 0.25;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (protectHookMask && protectHookMask[i]) continue;
      // Only smooth pixels along the perimeter (where alpha isn't uniformly 0 or 255 across 3x3)
      const isSolidCore =
        x > 0 &&
        x < w - 1 &&
        y > 0 &&
        y < h - 1 &&
        srcA[i] === 255 &&
        srcA[i - 1] === 255 &&
        srcA[i + 1] === 255 &&
        srcA[i - w] === 255 &&
        srcA[i + w] === 255;
      if (isSolidCore) continue;
      const aT = y > 0 ? horiz[i - w] : 0;
      const aB = y < h - 1 ? horiz[i + w] : 0;
      const smoothed = Math.round(aT * 0.25 + horiz[i] * 0.5 + aB * 0.25);
      rgbaBuf[i * 4 + 3] = smoothed < 8 ? 0 : smoothed;
    }
  }
}

async function preprocessCrop(cropBuf, opts = {}) {
  if (
    !opts.clearTopRightFrontBlackTee &&
    !opts.clearLeftOverlapBackBlackTee &&
    !opts.clearRightOverlapFrontWhiteTee &&
    !opts.clearLeftOverlapBackWhiteTee &&
    !opts.stripTopViewLabels
  ) {
    return cropBuf;
  }

  const { data, info } = await sharp(cropBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const buf = Buffer.from(data);
  const [bgR, bgG, bgB] = estimateBorderBg(buf, w, h);

  if (opts.stripTopViewLabels) {
    for (let y = 0; y < Math.min(20, h); y++) {
      for (let x = 0; x < w; x++) {
        if (x >= Math.round(w * 0.36) && x <= Math.round(w * 0.64)) continue;
        const p = (y * w + x) * 4;
        buf[p] = bgR;
        buf[p + 1] = bgG;
        buf[p + 2] = bgB;
      }
    }
  }

  if (opts.clearTopRightFrontBlackTee) {
    for (let y = 0; y < h; y++) {
      const origY = 215 + y;
      let maxAllowedX = 482;
      if (origY < 412) maxAllowedX = 442;
      else if (origY <= 510) maxAllowedX = Math.round(444 + ((origY - 412) / 98) * 35);
      else maxAllowedX = 452;
      for (let x = 0; x < w; x++) {
        const origX = 48 + x;
        if (origX >= maxAllowedX) {
          const p = (y * w + x) * 4;
          buf[p] = bgR;
          buf[p + 1] = bgG;
          buf[p + 2] = bgB;
        }
      }
    }
  }

  if (opts.clearLeftOverlapBackBlackTee) {
    for (let y = 0; y < h; y++) {
      const origY = 215 + y;
      if (origY < 412 || origY > 515) continue;
      const frontEdgeOrigX =
        origY <= 500
          ? Math.round(446 + ((origY - 412) / 88) * 38)
          : Math.round(484 - ((origY - 500) / 15) * 28);
      for (let x = 0; x < w; x++) {
        const origX = 446 + x;
        if (origX <= frontEdgeOrigX) {
          const p = (y * w + x) * 4;
          if (origY < 425) {
            buf[p] = bgR;
            buf[p + 1] = bgG;
            buf[p + 2] = bgB;
          } else {
            buf[p] = 12;
            buf[p + 1] = 12;
            buf[p + 2] = 14;
          }
        }
      }
    }
  }

  if (opts.clearRightOverlapFrontWhiteTee) {
    for (let y = 0; y < h; y++) {
      const origY = 194 + y;
      let maxAllowedX = 468;
      if (origY < 445) maxAllowedX = 448;
      else if (origY <= 505) maxAllowedX = Math.round(448 + ((origY - 445) / 60) * 18);
      else maxAllowedX = 448;
      for (let x = 0; x < w; x++) {
        const origX = 16 + x;
        if (origX >= maxAllowedX) {
          const p = (y * w + x) * 4;
          buf[p] = bgR;
          buf[p + 1] = bgG;
          buf[p + 2] = bgB;
        }
      }
    }
  }

  if (opts.clearLeftOverlapBackWhiteTee) {
    for (let y = 0; y < h; y++) {
      const origY = 194 + y;
      if (origY < 440 || origY > 512) continue;
      const frontRightOrigX = Math.round(455 + ((origY - 440) / 72) * 20);
      for (let x = 0; x < w; x++) {
        const origX = 438 + x;
        if (origX <= frontRightOrigX) {
          const p = (y * w + x) * 4;
          buf[p] = bgR;
          buf[p + 1] = bgG;
          buf[p + 2] = bgB;
        }
      }
    }
  }

  return sharp(buf, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

async function matteWhiteStudioGarment(rawCropBuf, mode, visionPngBuf = null) {
  const { data, info } = await sharp(rawCropBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const total = w * h;
  const out = Buffer.from(data);
  const visData = visionPngBuf
    ? (await sharp(visionPngBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true })).data
    : null;
  const [bgR, bgG, bgB] = estimateBorderBg(out, w, h);

  const isBgPixel = (idx) => {
    const p = idx * 4;
    const r = out[p], g = out[p + 1], b = out[p + 2];
    const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const coolTint = b - r;
    if (mode === 'grey-studio') {
      return dist <= 7 && sat <= 3 && coolTint <= 2;
    }
    const visA = visData ? visData[p + 3] : 0;
    return visA <= 20;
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

  if (mode === 'bright-tank-vision') {
    let qh2 = 0, qt2 = 0;
    for (let y = Math.round(h * 0.14); y <= Math.round(h * 0.45); y += 2) {
      for (let x = Math.round(w * 0.36); x <= Math.round(w * 0.64); x += 2) {
        const idx = y * w + x;
        if (!ext[idx] && isBgPixel(idx)) {
          ext[idx] = 1;
          queue[qt2++] = idx;
        }
      }
    }
    while (qh2 < qt2) {
      const idx = queue[qh2++];
      const x = idx % w;
      const y = (idx - x) / w;
      const pushLoop = (nIdx) => {
        if (!ext[nIdx] && isBgPixel(nIdx)) {
          ext[nIdx] = 1;
          queue[qt2++] = nIdx;
        }
      };
      if (x > 0) pushLoop(idx - 1);
      if (x < w - 1) pushLoop(idx + 1);
      if (y > 0) pushLoop(idx - w);
      if (y < h - 1) pushLoop(idx + w);
    }
  }

  const rawFg = new Uint8Array(total);
  for (let i = 0; i < total; i++) if (!ext[i]) rawFg[i] = 1;

  const hookMask = new Uint8Array(total);
  const hx0 = Math.round(w * 0.40);
  const hx1 = Math.round(w * 0.60);
  const hy1 = Math.round(h * 0.18);
  for (let y = 0; y < hy1; y++) {
    for (let x = hx0; x <= hx1; x++) {
      const i = y * w + x;
      const p = i * 4;
      const lum = luminance(out[p], out[p + 1], out[p + 2]);
      const sat = Math.max(out[p], out[p + 1], out[p + 2]) - Math.min(out[p], out[p + 1], out[p + 2]);
      if (lum <= 215 && sat <= 20) hookMask[i] = 1;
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

  for (let i = 0; i < total; i++) {
    out[i * 4 + 3] = keep[i] ? 255 : 0;
  }
  smoothAlphaBoundary(out, w, h, hookMask);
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

  const hookMask = new Uint8Array(total);
  if (opts.restoreWireHook) {
    const hx0 = Math.round(w * 0.40);
    const hx1 = Math.round(w * 0.60);
    const hy1 = Math.round(h * 0.18);
    for (let y = 0; y < hy1; y++) {
      for (let x = hx0; x <= hx1; x++) {
        const i = y * w + x;
        const p = i * 4;
        const lum = luminance(orig.data[p], orig.data[p + 1], orig.data[p + 2]);
        const sat =
          Math.max(orig.data[p], orig.data[p + 1], orig.data[p + 2]) -
          Math.min(orig.data[p], orig.data[p + 1], orig.data[p + 2]);
        if (lum <= 215 && sat <= 20) {
          data[p + 3] = 255;
          hookMask[i] = 1;
        }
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
        cx > w * 0.38 &&
        cx < w * 0.62 &&
        compW < w * 0.18 &&
        comp.area >= (opts.restoreWireHook ? 8 : 16);
      if (isTopHook) {
        for (const idx of comp.pixels) keep[idx] = 1;
      }
    }
  }
  for (let i = 0; i < total; i++) {
    if (!keep[i] && data[i * 4 + 3] > 20) data[i * 4 + 3] = 0;
  }

  // Clear enclosed pale studio triangle inside hanger arms on light backdrops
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
    for (let y = Math.round(h * 0.04); y <= Math.round(h * 0.30); y += 3) {
      for (let x = Math.round(w * 0.30); x <= Math.round(w * 0.70); x += 3) {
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

  // Edge color decontamination (removes white wall spill on lightBg OR dark slat spill on darkBg white sleeves)
  const copy = Buffer.from(data);
  for (let y = 3; y < h - 3; y++) {
    for (let x = 3; x < w - 3; x++) {
      const i = y * w + x;
      const p = i * 4;
      const a = copy[p + 3];
      if (a === 0 || a >= 245) continue;

      let sumR = 0, sumG = 0, sumB = 0, count = 0;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const np = ((y + dy) * w + (x + dx)) * 4;
          if (copy[np + 3] >= 248) {
            sumR += copy[np];
            sumG += copy[np + 1];
            sumB += copy[np + 2];
            count++;
          }
        }
      }
      const bgDist = Math.hypot(copy[p] - bgR, copy[p + 1] - bgG, copy[p + 2] - bgB);
      if (count > 0) {
        const fgR = sumR / count;
        const fgG = sumG / count;
        const fgB = sumB / count;
        if (opts.darkBg) {
          const fgLum = luminance(fgR, fgG, fgB);
          const curLum = luminance(copy[p], copy[p + 1], copy[p + 2]);
          // Strip dark wall slat contamination from bright white jersey edges
          if (fgLum > 165 && curLum < fgLum - 25) {
            data[p] = Math.round(fgR);
            data[p + 1] = Math.round(fgG);
            data[p + 2] = Math.round(fgB);
          } else if (a < 110 && bgDist < 32) {
            data[p + 3] = Math.round(a * 0.4);
          }
        } else if (bgDist < 48) {
          data[p] = Math.round(fgR);
          data[p + 1] = Math.round(fgG);
          data[p + 2] = Math.round(fgB);
          if (a < 95 && bgDist < 24) data[p + 3] = Math.round(a * 0.45);
        } else {
          const blend = (245 - a) / 245;
          data[p] = Math.round(copy[p] * (1 - blend * 0.65) + fgR * (blend * 0.65));
          data[p + 1] = Math.round(copy[p + 1] * (1 - blend * 0.65) + fgG * (blend * 0.65));
          data[p + 2] = Math.round(copy[p + 2] * (1 - blend * 0.65) + fgB * (blend * 0.65));
        }
      } else if (bgDist < 28) {
        data[p + 3] = 0;
      }
    }
  }

  smoothAlphaBoundary(data, w, h, hookMask);
  return { data, width: w, height: h };
}

/**
 * Measure the exact wooden hanger center & top apex on Contrast-Stripe Jersey,
 * trim tightly around the jersey, and composite a crisp studio matte-black
 * curved metal hook rising above the wooden hanger neck.
 */
async function attachMatteBlackJerseyHook(rgbaBuf, w, h) {
  let minY = h;
  for (let y = 0; y < Math.round(h * 0.35); y++) {
    for (let x = Math.round(w * 0.36); x <= Math.round(w * 0.64); x++) {
      if (rgbaBuf[(y * w + x) * 4 + 3] > 120) {
        minY = y;
        break;
      }
    }
    if (minY < h) break;
  }

  // Average the dark wooden hanger neck top row pixels to pinpoint exact center X
  let sumX = 0;
  let cnt = 0;
  for (let y = minY; y <= Math.min(h - 1, minY + 12); y++) {
    for (let x = Math.round(w * 0.38); x <= Math.round(w * 0.62); x++) {
      if (rgbaBuf[(y * w + x) * 4 + 3] > 120) {
        sumX += x;
        cnt++;
      }
    }
  }
  const apexX = cnt > 0 ? Math.round(sumX / cnt) : Math.round(w / 2);

  // Hook dimensions proportional to native jersey width (~1055px -> hook height ~116px above apex)
  const hookW = Math.round(w * 0.10);
  const hookRise = Math.round(w * 0.095);
  const hookOverlap = 18;
  const hookH = hookRise + hookOverlap;
  const hookSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 110 134" fill="none">
    <defs>
      <linearGradient id="darkHookGrad" x1="25" y1="8" x2="82" y2="128" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#303338"/>
        <stop offset="0.45" stop-color="#191b1e"/>
        <stop offset="1" stop-color="#0f1012"/>
      </linearGradient>
    </defs>
    <path d="M55 130V94c0-13 24-19 24-41 0-17-12-29-27-29-14 0-24 10-25 22" stroke="url(#darkHookGrad)" stroke-width="9.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M55 96c0-13 22-19 22-41 0-14-9-24-21-27" stroke="#5c616a" stroke-width="2.1" stroke-linecap="round" opacity="0.55"/>
    <circle cx="27" cy="46" r="4.6" fill="#23262b"/>
  </svg>`;

  const renderedHook = await sharp(Buffer.from(hookSvg))
    .resize(hookW, hookH, { kernel: 'lanczos3' })
    .png()
    .toBuffer();

  const shiftDown = Math.max(0, hookRise + 12 - minY);
  const newH = h + shiftDown;
  const garmentPng = await sharp(rgbaBuf, { raw: { width: w, height: h, channels: 4 } })
    .png()
    .toBuffer();

  const compositeLeft = Math.round(apexX - hookW / 2);
  const compositeTop = Math.max(0, minY + shiftDown - hookRise);

  const merged = await sharp({
    create: {
      width: w,
      height: newH,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([
      { input: renderedHook, left: compositeLeft, top: compositeTop },
      { input: garmentPng, left: 0, top: shiftDown },
    ])
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return { data: Buffer.from(merged.data), width: merged.info.width, height: merged.info.height };
}

/**
 * Frame at native full resolution (or gentle Lanczos3 upscale for small crops only)
 * with minimal padding (no 23% dead bottom air) and encode in 4:4:4 near-lossless WebP.
 */
async function frameHighResCutout(rgbaBuf, w, h, opts, outWebpPath) {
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

  const trimPad = 4;
  const exLeft = Math.max(0, minX - trimPad);
  const exTop = Math.max(0, minY - trimPad);
  const exW = Math.min(w - exLeft, maxX - minX + 1 + trimPad * 2);
  const exH = Math.min(h - exTop, maxY - minY + 1 + trimPad * 2);

  let pipeline = sharp(rgbaBuf, { raw: { width: w, height: h, channels: 4 } }).extract({
    left: exLeft,
    top: exTop,
    width: exW,
    height: exH,
  });

  // Never downscale crisp >=820px garments; only gently upscale sub-760px sources to ~940px wide
  let curW = exW;
  let curH = exH;
  if (exW < 760) {
    const scale = 940 / exW;
    curW = 940;
    curH = Math.round(exH * scale);
    pipeline = pipeline
      .resize(curW, curH, { kernel: 'lanczos3' })
      .sharpen({ sigma: exW < 300 ? 0.65 : 0.45, m1: 0.35, m2: 1.3 });
  }

  const trimmedBuf = await pipeline.png().toBuffer();

  const sidePad = Math.max(12, Math.round(curW * 0.02));
  const topPad = Math.max(12, Math.round(curH * 0.014));
  const naturalBottomPad = Math.max(14, Math.round(curH * 0.016));
  const bottomPad = opts.cropPadBottomRatio
    ? Math.max(naturalBottomPad, Math.round(curH * opts.cropPadBottomRatio))
    : naturalBottomPad;

  const canvasW = curW + sidePad * 2;
  const canvasH = curH + topPad + bottomPad;

  await sharp({
    create: {
      width: canvasW,
      height: canvasH,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: trimmedBuf, left: sidePad, top: topPad }])
    .webp({ nearLossless: true, quality: 90, alphaQuality: 100, effort: 6 })
    .toFile(outWebpPath);

  const st = await stat(outWebpPath);
  return { width: canvasW, height: canvasH, kb: Math.round(st.size / 1024) };
}

async function generateContactSheet(entries) {
  await mkdir('tmp/hanger-drop-batch3-qa', { recursive: true });
  const cellW = 240;
  const cellH = 320;
  const cols = 5;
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
      <text x="${cellW / 2}" y="20" text-anchor="middle" font-family="monospace" font-size="10" fill="#e5e9f0">${safeLabel}</text>
    </svg>`;
    tiles.push({
      input: Buffer.from(svg),
      left: col * cellW,
      top: row * cellH + cellH - 34,
    });
  }

  const sheetPath = 'tmp/hanger-drop-batch3-qa/sheet-1.png';
  await sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 78, g: 86, b: 96, alpha: 1 },
    },
  })
    .composite(tiles)
    .png()
    .toFile(sheetPath);
  console.log(`QA sheet written: ${sheetPath} (${entries.length} items)`);
}

async function buildBatch3Cutouts() {
  await mkdir('tmp/hanger-drop-batch3/crops', { recursive: true });
  await mkdir('tmp/hanger-drop-batch3/vision', { recursive: true });
  await mkdir('public/assets/drop/collection', { recursive: true });

  const visionManifest = [];
  const jobs = [];

  for (const spec of BATCH_3_SPECS) {
    const cropPath = `tmp/hanger-drop-batch3/crops/${spec.id}.png`;
    const visionPath = `tmp/hanger-drop-batch3/vision/${spec.id}.png`;
    const rawCrop = await sharp(spec.src).extract(spec.crop).png().toBuffer();
    const cleanedCrop = await preprocessCrop(rawCrop, spec.opts);
    await writeFile(cropPath, cleanedCrop);
    if (spec.opts.whiteFloodMode !== 'grey-studio') {
      visionManifest.push({ input: resolve(cropPath), output: resolve(visionPath) });
    }
    jobs.push({ ...spec, cropPath, visionPath });
  }

  const manifestPath = 'tmp/hanger-drop-batch3/vision-manifest.json';
  await writeFile(manifestPath, JSON.stringify(visionManifest, null, 2));
  console.log(`Running Apple Vision on ${visionManifest.length} Batch 3 garment crops...`);
  const { stdout } = await execFileAsync('./tmp/vision-cutout', [manifestPath]);
  if (stdout.trim()) console.log(stdout.trim());

  const qaEntries = [];
  for (const job of jobs) {
    let refined = job.opts.whiteFloodMode
      ? await matteWhiteStudioGarment(
          await readFile(job.cropPath),
          job.opts.whiteFloodMode,
          job.opts.whiteFloodMode === 'bright-tank-vision' ? await readFile(job.visionPath) : null
        )
      : await polishPhotoHangerCutout(
          await readFile(job.cropPath),
          await readFile(job.visionPath),
          job.opts
        );

    if (job.opts.attachDarkHook) {
      refined = await attachMatteBlackJerseyHook(refined.data, refined.width, refined.height);
    }

    const meta = await frameHighResCutout(refined.data, refined.width, refined.height, job.opts, job.outFile);
    console.log(`  ${job.label}: ${meta.width}x${meta.height} (${meta.kb} KB)`);
    qaEntries.push({ file: job.outFile, label: job.label });
  }
  await generateContactSheet(qaEntries);
  console.log(`Generated ${jobs.length} Batch 3 high-resolution photo-hanger WebP cutouts.`);
}

async function applyToFirestore() {
  const { getFirebaseAdminDb } = await import('../src/lib/firebase-admin.ts');
  for (const spec of BATCH_3_SPECS) {
    await readFile(resolve(spec.outFile));
  }

  const db = getFirebaseAdminDb();
  const homeRef = db.doc('site/homepage');
  const homeSnap = await homeRef.get();
  if (!homeSnap.exists) throw new Error('Homepage catalog missing.');
  const original = homeSnap.data();
  const studioSnap = await db.collection('studio_products').get();

  await mkdir('.backups/clothing-catalog', { recursive: true });
  await writeFile(
    `.backups/clothing-catalog/hanger-drop-batch3-${Date.now()}.json`,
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
    const updatedCategories = { ...currentHome.railCategories };
    const shirtsCat = updatedCategories.shirts;
    const shirtItems = [...(shirtsCat?.items ?? [])];

    const backUpdates = [
      {
        matchImg: 'campaign-black-sunburst-tee.webp',
        backUrl: '/assets/drop/collection/campaign-black-sunburst-tee-back.webp',
      },
      {
        matchImg: 'campaign-white-sunburst-tee.webp',
        backUrl: '/assets/drop/collection/campaign-white-sunburst-tee-back.webp',
      },
    ];

    const updatedNames = [];
    for (let i = 0; i < shirtItems.length; i++) {
      const item = shirtItems[i];
      const match = backUpdates.find((u) => (item.imageUrl ?? '').includes(u.matchImg));
      if (!match) continue;
      shirtItems[i] = {
        ...item,
        backImageUrl: match.backUrl,
        colorways: (item.colorways ?? []).map((cw) => ({
          ...cw,
          backImageUrl: match.backUrl,
        })),
      };
      updatedNames.push(item.name);
    }
    updatedCategories.shirts = { ...shirtsCat, items: shirtItems };

    const updatedStudioKeys = [];
    for (const doc of currentStudio.docs) {
      const data = doc.data();
      const prod = data?.product;
      if (!prod) continue;
      const match = backUpdates.find(
        (u) => (prod.imageUrl ?? '').includes(u.matchImg) || doc.id.includes(u.matchImg.replace('.webp', ''))
      );
      if (!match) continue;
      const existingFrames = (prod.assets?.spinFrames ?? []).filter((f) => f.angleDeg !== 180);
      const nextProd = {
        ...prod,
        assets: {
          ...(prod.assets ?? {}),
          spinFrames: [
            ...existingFrames,
            { angleDeg: 180, url: match.backUrl, kind: 'garment', source: 'uploaded' },
          ],
        },
        updatedAt: timestamp,
      };
      tx.set(db.doc(`studio_products/${doc.id}`), JSON.parse(JSON.stringify({ ...data, product: nextProd })));
      updatedStudioKeys.push(doc.id);
    }

    tx.update(homeRef, {
      railCategories: updatedCategories,
      updatedAt: timestamp,
    });

    return { updatedNames, updatedStudioKeys };
  });

  console.log(JSON.stringify({ saved: true, ...summary }, null, 2));
}

if (!process.argv.includes('--apply-only')) {
  await buildBatch3Cutouts();
}

if (process.argv.includes('--apply')) {
  await applyToFirestore();
}
process.exit(0);
