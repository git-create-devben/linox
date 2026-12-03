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
 * 5 styles, 14 colorways, 28 front/back WebP assets extracted from the two
 * photo-hanger lookbook PDFs, matching the exact paths registered in Firestore.
 */
const HANGER_BATCH_1 = [
  {
    styleKey: 'chrome-graphic-tee',
    colorways: [
      {
        slug: 'jet-black',
        src: 'tmp/hanger-drop-src/tee/page-000.png',
        front: { left: 60, top: 205, width: 380, height: 425 },
        back: { left: 455, top: 205, width: 380, height: 425 },
      },
    ],
  },
  {
    styleKey: 'heavyweight-zip-hoodie',
    colorways: [
      {
        slug: 'charcoal-heather',
        src: 'tmp/hanger-drop-src/batch/page-000.png',
        stripTopRule: true,
        front: { left: 32, top: 234, width: 416, height: 518 },
        back: { left: 448, top: 234, width: 416, height: 518 },
      },
      {
        slug: 'jet-black',
        src: 'tmp/hanger-drop-src/batch/page-001.png',
        stripTopRule: true,
        front: { left: 32, top: 235, width: 416, height: 518 },
        back: { left: 448, top: 235, width: 416, height: 518 },
      },
    ],
  },
  {
    styleKey: 'camp-collar-shirt',
    colorways: [
      {
        slug: 'crimson-red',
        src: 'tmp/hanger-drop-src/batch/page-002.png',
        stripTopRule: true,
        front: { left: 50, top: 232, width: 398, height: 528 },
        back: { left: 448, top: 232, width: 398, height: 528 },
      },
      {
        slug: 'optic-white',
        src: 'tmp/hanger-drop-src/batch/page-003.png',
        darkBg: true,
        front: { left: 50, top: 278, width: 398, height: 520 },
        back: { left: 448, top: 278, width: 398, height: 520 },
      },
      {
        slug: 'jet-black',
        src: 'tmp/hanger-drop-src/batch/page-004.png',
        front: { left: 50, top: 276, width: 398, height: 512 },
        back: { left: 448, top: 276, width: 398, height: 512 },
      },
      {
        slug: 'espresso-brown',
        src: 'tmp/hanger-drop-src/batch/page-005.png',
        stripTopHeaderArtifacts: true,
        front: { left: 50, top: 238, width: 398, height: 536 },
        back: { left: 448, top: 238, width: 398, height: 536 },
      },
    ],
  },
  {
    styleKey: 'lightning-globe-ringer-tank',
    colorways: [
      {
        slug: 'black-white',
        src: 'tmp/hanger-drop-src/batch/page-006.png',
        front: { left: 135, top: 256, width: 205, height: 280 },
        back: { left: 135, top: 554, width: 205, height: 242 },
      },
      {
        slug: 'white-black',
        src: 'tmp/hanger-drop-src/batch/page-006.png',
        creamKeyMatte: true,
        front: { left: 345, top: 296, width: 205, height: 238 },
        back: { left: 345, top: 591, width: 205, height: 223 },
      },
      {
        slug: 'red-white',
        src: 'tmp/hanger-drop-src/batch/page-006.png',
        front: { left: 555, top: 256, width: 205, height: 280 },
        back: { left: 555, top: 554, width: 205, height: 242 },
      },
    ],
  },
  {
    styleKey: 'frog-clasp-overshirt',
    colorways: [
      {
        slug: 'jet-black',
        src: 'tmp/hanger-drop-src/batch/page-007.png',
        stripTopHeaderArtifacts: true,
        front: { left: 44, top: 252, width: 404, height: 545 },
        back: { left: 448, top: 299, width: 404, height: 498 },
      },
      {
        slug: 'optic-white',
        src: 'tmp/hanger-drop-src/batch/page-008.png',
        darkBg: true,
        front: { left: 44, top: 276, width: 404, height: 524 },
        back: { left: 448, top: 276, width: 404, height: 524 },
      },
      {
        slug: 'forest-pine-green',
        src: 'tmp/hanger-drop-src/batch/page-009.png',
        front: { left: 44, top: 270, width: 404, height: 535 },
        back: { left: 448, top: 270, width: 404, height: 535 },
      },
      {
        slug: 'espresso-chocolate-brown',
        src: 'tmp/hanger-drop-src/batch/page-010.png',
        stripTopRule: true,
        front: { left: 32, top: 235, width: 416, height: 515 },
        back: { left: 448, top: 235, width: 416, height: 515 },
      },
    ],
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
 * Clean non-garment rule lines / header bleeds at the very top of a crop
 * before Apple Vision runs, keeping the central hanger hook column intact.
 */
async function preprocessCrop(cropBuf, opts) {
  if (!opts.stripTopRule && !opts.stripTopHeaderArtifacts) {
    return cropBuf;
  }
  const { data, info } = await sharp(cropBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const buf = Buffer.from(data);
  const [bgR, bgG, bgB] = estimateBorderBg(buf, w, h);

  if (opts.stripTopRule) {
    const hookX0 = Math.round(w * 0.44);
    const hookX1 = Math.round(w * 0.56);
    for (let y = 0; y < Math.min(28, h); y++) {
      let darkCount = 0;
      for (let x = 0; x < w; x++) {
        if (x >= hookX0 && x <= hookX1) continue;
        const p = (y * w + x) * 4;
        if (Math.hypot(buf[p] - bgR, buf[p + 1] - bgG, buf[p + 2] - bgB) > 25) {
          darkCount++;
        }
      }
      if (darkCount > w * 0.45) {
        for (let x = 0; x < w; x++) {
          if (x >= hookX0 && x <= hookX1) continue;
          const p = (y * w + x) * 4;
          buf[p] = bgR;
          buf[p + 1] = bgG;
          buf[p + 2] = bgB;
        }
      }
    }
  }

  if (opts.stripTopHeaderArtifacts) {
    const hookX0 = Math.round(w * 0.43);
    const hookX1 = Math.round(w * 0.57);
    for (let y = 0; y < Math.min(20, h); y++) {
      for (let x = 0; x < w; x++) {
        if (x >= hookX0 && x <= hookX1) continue;
        const p = (y * w + x) * 4;
        buf[p] = bgR;
        buf[p + 1] = bgG;
        buf[p + 2] = bgB;
      }
    }
  }

  return sharp(buf, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

/**
 * Exterior flood-fill matte for crisp white garments photographed on a warm cream backdrop
 * (e.g. Page 7 White/Black Ringer Tank), preserving 100% of white ribbed fabric & hanger arms.
 */
async function matteWhiteOnCream(rawCropBuf) {
  const { data, info } = await sharp(rawCropBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const total = w * h;
  const out = Buffer.from(data);
  const [bgR, bgG, bgB] = estimateBorderBg(out, w, h);

  // Cream backdrop is warm (R & G >= B + 11) whereas white tank fabric & its neutral fold shadows have warmth <= 5
  const isBgPixel = (idx) => {
    const p = idx * 4;
    const r = out[p], g = out[p + 1], b = out[p + 2];
    const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
    const warmth = (r + g) * 0.5 - b;
    const lum = luminance(r, g, b);
    return warmth >= 6 && dist <= 26 && lum >= 195 && lum <= 242;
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

  // Strip 1px thin exterior shadow threads via 1px erode -> keep largest component -> 1px dilate back within fg
  const rawFg = new Uint8Array(total);
  for (let i = 0; i < total; i++) if (!ext[i]) rawFg[i] = 1;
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
      out[p + 3] = nearBg ? 205 : 255;
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * Cleans Vision's RGBA PNG while preserving the real photographic hanger:
 * - restores exact source RGB inside the alpha matte
 * - keeps main garment component + centered narrow top hanger hook component(s)
 * - clears any enclosed light studio triangle trapped inside hanger arms (skipped on darkBg)
 * - decontaminates edge pixels against the estimated studio background
 */
async function polishPhotoHangerCutout(rawCropBuf, visionPngBuf, opts) {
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

  if (opts.stripTopRule) {
    for (let y = 0; y < Math.min(20, h); y++) {
      for (let x = 0; x < w; x++) {
        if (x >= Math.round(w * 0.43) && x <= Math.round(w * 0.57)) continue;
        data[(y * w + x) * 4 + 3] = 0;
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
      // Only keep narrow centered wire hooks, not wide detached clamp bars
      const isTopHook =
        comp.maxY < h * 0.34 &&
        cx > w * 0.36 &&
        cx < w * 0.64 &&
        compW < w * 0.18 &&
        comp.area >= 20;
      if (isTopHook) {
        for (const idx of comp.pixels) keep[idx] = 1;
      }
    }
  }
  for (let i = 0; i < total; i++) {
    if (!keep[i] && data[i * 4 + 3] > 20) data[i * 4 + 3] = 0;
  }

  // On light backdrops, clear any enclosed pale studio triangle inside the hanger arms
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
    for (let y = Math.round(h * 0.05); y <= Math.round(h * 0.28); y += 3) {
      for (let x = Math.round(w * 0.35); x <= Math.round(w * 0.65); x += 3) {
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

async function generateContactSheets(entries) {
  await mkdir('tmp/hanger-drop-qa', { recursive: true });
  const cellW = 240;
  const cellH = 320;
  const cols = 6;
  const perSheet = 18;
  for (let s = 0; s < entries.length; s += perSheet) {
    const slice = entries.slice(s, s + perSheet);
    const rows = Math.ceil(slice.length / cols);
    const width = cols * cellW;
    const height = rows * cellH;
    const composites = [];
    for (let i = 0; i < slice.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = col * cellW;
      const y = row * cellH;
      const thumb = await sharp(slice[i].file)
        .resize(cellW - 20, cellH - 42, { fit: 'inside' })
        .png()
        .toBuffer({ resolveWithObject: true });
      const tx = x + Math.round((cellW - thumb.info.width) / 2);
      const ty = y + 8 + Math.round((cellH - 42 - thumb.info.height) / 2);
      composites.push({ input: thumb.data, left: tx, top: ty });

      const svgLabel = Buffer.from(
        `<svg width="${cellW}" height="28"><text x="${cellW / 2}" y="18" text-anchor="middle" font-family="monospace" font-size="10" fill="#161A1C">${slice[i].label.replace(/&/g, '&amp;')}</text></svg>`
      );
      composites.push({ input: svgLabel, left: x, top: y + cellH - 30 });
    }
    const sheetPath = `tmp/hanger-drop-qa/sheet-${Math.floor(s / perSheet) + 1}.png`;
    await sharp({
      create: { width, height, channels: 4, background: { r: 220, g: 227, b: 232, alpha: 1 } },
    })
      .composite(composites)
      .png()
      .toFile(sheetPath);
    console.log(`QA sheet written: ${sheetPath} (${slice.length} items)`);
  }
}

async function main() {
  await mkdir('tmp/hanger-drop-src/crops', { recursive: true });
  await mkdir('tmp/hanger-drop-src/vision', { recursive: true });
  await mkdir('public/assets/drop/collection', { recursive: true });

  const jobs = [];
  const manifest = [];

  for (const style of HANGER_BATCH_1) {
    for (const cw of style.colorways) {
      for (const face of ['front', 'back']) {
        const cropPath = `tmp/hanger-drop-src/crops/${style.styleKey}-${cw.slug}-${face}.png`;
        const visionPath = `tmp/hanger-drop-src/vision/${style.styleKey}-${cw.slug}-${face}.png`;
        const outFile = `public/assets/drop/collection/${style.styleKey}-${cw.slug}-${face}.webp`;
        const rawCrop = await sharp(cw.src).extract(cw[face]).png().toBuffer();
        const cleanedCrop = await preprocessCrop(rawCrop, cw);
        await writeFile(cropPath, cleanedCrop);
        if (!cw.creamKeyMatte) {
          manifest.push({ input: resolve(cropPath), output: resolve(visionPath) });
        }
        jobs.push({
          label: `${style.styleKey}/${cw.slug}/${face}`,
          cropPath,
          visionPath,
          outFile,
          opts: cw,
        });
      }
    }
  }

  const manifestPath = 'tmp/hanger-drop-src/vision-manifest.json';
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`Running Apple Vision on ${manifest.length} photo-hanger garment crops...`);
  const { stdout } = await execFileAsync('./tmp/vision-cutout', [manifestPath]);
  if (stdout.trim()) console.log(stdout.trim());

  const qaEntries = [];
  for (const job of jobs) {
    const cropBuf = await readFile(job.cropPath);
    const refined = job.opts.creamKeyMatte
      ? await matteWhiteOnCream(cropBuf)
      : await polishPhotoHangerCutout(cropBuf, await readFile(job.visionPath), job.opts);
    await frameTo900x1140(refined.data, refined.width, refined.height, job.outFile);
    qaEntries.push({ file: job.outFile, label: job.label });
  }

  await generateContactSheets(qaEntries);
  console.log(`Generated ${jobs.length} photo-hanger WebP cutouts.`);
}

await main();
process.exit(0);
