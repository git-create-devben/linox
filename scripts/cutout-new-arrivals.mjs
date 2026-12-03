import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'public/assets/new-arrivals');
const QA_DIR = path.join(ROOT, 'tmp/new-arrivals-qa');
const UPSCALED_DIR = path.join(QA_DIR, 'upscaled');
const VISION_DIR = path.join(QA_DIR, 'vision');
const VISION_BIN = path.join(ROOT, 'tmp/vision-cutout');

const KEYS = [
  'black-crimson',
  'blue-yellow',
  'pine-black',
  'rust-black',
  'black-reflective',
];
const FACES = ['front', 'back'];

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
  const stepX = Math.max(1, Math.floor(w / 60));
  const stepY = Math.max(1, Math.floor(h / 60));
  for (let x = 0; x < w; x += stepX) {
    sample(x, 3);
    sample(x, h - 4);
  }
  for (let y = 0; y < h; y += stepY) {
    sample(3, y);
    sample(w - 4, y);
  }
  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const mid = Math.floor(rs.length / 2);
  return [rs[mid], gs[mid], bs[mid]];
}

/**
 * Separable [0.25, 0.5, 0.25] alpha feather on boundary pixels only (alpha < 255 or next to transparent),
 * preserving solid 255 inside the garment core while smoothing outer silhouettes.
 */
function smoothAlphaBoundary(rgbaBuf, w, h) {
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

/**
 * Combines Apple Vision foreground mask + studio paper flood-fill so:
 *  - both jacket and bottoms (all components area >= 150) stay opaque,
 *  - thin drawstrings / hem toggles near silhouette that match non-bg contrast stay sharp,
 *  - pale paper borders / enclosed sleeve or leg gaps are cleanly keyed out,
 *  - semi-transparent perimeter pixels are color-decontaminated against studio paper.
 */
async function buildTracksuitCutout(upscaledPngPath, visionPngPath) {
  const orig = await sharp(upscaledPngPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const vis = await sharp(visionPngPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = orig.info.width;
  const h = orig.info.height;
  const total = w * h;
  const data = Buffer.from(orig.data);
  const visData = vis.data;
  const [bgR, bgG, bgB] = estimateBorderBg(data, w, h);
  const bgLum = luminance(bgR, bgG, bgB);

  const isStudioPaper = (idx, distMax = 18, satMax = 14) => {
    const p = idx * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const lum = luminance(r, g, b);
    return dist <= distMax && sat <= satMax && lum >= bgLum - 22;
  };

  // Start from Vision alpha, restoring sharp upscaled RGB, clearing definite exterior paper
  const extPaper = new Uint8Array(total);
  const queue = new Int32Array(total);
  let qh = 0;
  let qt = 0;
  const pushExt = (idx) => {
    if (!extPaper[idx] && visData[idx * 4 + 3] < 180 && isStudioPaper(idx, 20, 14)) {
      extPaper[idx] = 1;
      queue[qt++] = idx;
    }
  };
  for (let x = 0; x < w; x++) {
    pushExt(x);
    pushExt((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y++) {
    pushExt(y * w);
    pushExt(y * w + (w - 1));
  }
  while (qh < qt) {
    const idx = queue[qh++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) pushExt(idx - 1);
    if (x < w - 1) pushExt(idx + 1);
    if (y > 0) pushExt(idx - w);
    if (y < h - 1) pushExt(idx + w);
  }

  // Build refined alpha: trust Vision mask, strip residual pale paper fringe and exterior paper
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    let a = visData[p + 3];
    if (extPaper[i]) {
      a = 0;
    } else if (a < 210 && isStudioPaper(i, 24, 15)) {
      a = 0;
    } else if (a < 18) {
      a = 0;
    }
    data[p + 3] = a;
  }

  // Clear enclosed background paper pockets (e.g. between pants legs or under sleeve folds)
  const pocketVisited = new Uint8Array(total);
  for (let y = 4; y < h - 4; y += 3) {
    for (let x = 4; x < w - 4; x += 3) {
      const seed = y * w + x;
      if (pocketVisited[seed] || data[seed * 4 + 3] === 0) continue;
      // Only seed enclosed pockets where Vision alpha was low AND pixel strongly matches studio paper
      if (visData[seed * 4 + 3] < 48 && isStudioPaper(seed, 18, 12)) {
        let ph = 0;
        let pt = 0;
        queue[pt++] = seed;
        pocketVisited[seed] = 1;
        while (ph < pt) {
          const idx = queue[ph++];
          data[idx * 4 + 3] = 0;
          const cx = idx % w;
          const cy = (idx - cx) / w;
          const tryPush = (nIdx) => {
            if (
              !pocketVisited[nIdx] &&
              data[nIdx * 4 + 3] > 0 &&
              visData[nIdx * 4 + 3] < 160 &&
              isStudioPaper(nIdx, 22, 14)
            ) {
              pocketVisited[nIdx] = 1;
              queue[pt++] = nIdx;
            }
          };
          if (cx > 0) tryPush(idx - 1);
          if (cx < w - 1) tryPush(idx + 1);
          if (cy > 0) tryPush(idx - w);
          if (cy < h - 1) tryPush(idx + w);
        }
      }
    }
  }

  // Connected-component filter: keep ALL significant components (area >= 150)
  // so jacket, bottoms, and any separated hardware/toggles stay intact while stray specks vanish.
  const fgMask = new Uint8Array(total);
  for (let i = 0; i < total; i++) if (data[i * 4 + 3] > 20) fgMask[i] = 1;
  const ccVisited = new Uint8Array(total);
  const keep = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (!fgMask[i] || ccVisited[i]) continue;
    let ch = 0;
    let ct = 0;
    queue[ct++] = i;
    ccVisited[i] = 1;
    const pixels = [];
    while (ch < ct) {
      const idx = queue[ch++];
      pixels.push(idx);
      const x = idx % w;
      const y = (idx - x) / w;
      if (x > 0 && fgMask[idx - 1] && !ccVisited[idx - 1]) { ccVisited[idx - 1] = 1; queue[ct++] = idx - 1; }
      if (x < w - 1 && fgMask[idx + 1] && !ccVisited[idx + 1]) { ccVisited[idx + 1] = 1; queue[ct++] = idx + 1; }
      if (y > 0 && fgMask[idx - w] && !ccVisited[idx - w]) { ccVisited[idx - w] = 1; queue[ct++] = idx - w; }
      if (y < h - 1 && fgMask[idx + w] && !ccVisited[idx + w]) { ccVisited[idx + w] = 1; queue[ct++] = idx + w; }
    }
    if (pixels.length >= 150) {
      for (const idx of pixels) keep[idx] = 1;
    }
  }
  for (let i = 0; i < total; i++) {
    if (!keep[i] && data[i * 4 + 3] > 0) data[i * 4 + 3] = 0;
  }

  // Color decontamination on perimeter semi-transparent pixels (remove pale paper fringe)
  const copy = Buffer.from(data);
  for (let y = 3; y < h - 3; y++) {
    for (let x = 3; x < w - 3; x++) {
      const i = y * w + x;
      const p = i * 4;
      const a = copy[p + 3];
      if (a === 0 || a >= 245) continue;

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let count = 0;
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
      if (count > 0) {
        const fgR = sumR / count;
        const fgG = sumG / count;
        const fgB = sumB / count;
        const alpha = a / 255;
        // Blend edge RGB slightly toward nearby opaque fabric so anti-aliased edge never haloes pale grey
        const weight = Math.min(1, (255 - a) / 140) * 0.78;
        data[p] = Math.round(copy[p] * (1 - weight) + fgR * weight);
        data[p + 1] = Math.round(copy[p + 1] * (1 - weight) + fgG * weight);
        data[p + 2] = Math.round(copy[p + 2] * (1 - weight) + fgB * weight);
        // Slightly tighten very faint pale fringe
        if (alpha < 0.35 && isStudioPaper(i, 36, 18)) {
          data[p + 3] = Math.round(a * 0.45);
        }
      }
    }
  }

  smoothAlphaBoundary(data, w, h);

  // Clean zero-RGB on fully transparent pixels for smaller WebP & crisp premultiply behavior
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    if (data[p + 3] === 0) {
      data[p] = 0;
      data[p + 1] = 0;
      data[p + 2] = 0;
    }
  }

  return sharp(data, { raw: { width: w, height: h, channels: 4 } });
}

async function buildContactSheet(entries, outPath) {
  const cols = 5;
  const rows = 2;
  const cellW = 280;
  const cellH = 440;
  const pad = 18;
  const width = cols * cellW + (cols + 1) * pad;
  const height = rows * cellH + (rows + 1) * pad;

  const svgBg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="ice" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#c4d6db"/>
        <stop offset="100%" stop-color="#dce7ea"/>
      </linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#ice)"/>
  </svg>`;

  const composites = [];
  for (let idx = 0; idx < entries.length; idx++) {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x0 = pad + col * (cellW + pad);
    const y0 = pad + row * (cellH + pad);
    const thumb = await sharp(entries[idx].outPath)
      .resize({ width: cellW - 16, height: cellH - 36, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    const labelSvg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${cellW}" height="24"><text x="${cellW / 2}" y="16" font-family="ui-monospace, monospace" font-size="13" fill="#0d1117" text-anchor="middle">${entries[idx].name}</text></svg>`,
    );
    composites.push({ input: thumb, left: x0 + 8, top: y0 + 4 });
    composites.push({ input: labelSvg, left: x0, top: y0 + cellH - 26 });
  }

  await sharp(Buffer.from(svgBg)).composite(composites).png().toFile(outPath);
}

async function main() {
  fs.mkdirSync(UPSCALED_DIR, { recursive: true });
  fs.mkdirSync(VISION_DIR, { recursive: true });

  const jobs = [];
  for (const key of KEYS) {
    for (const face of FACES) {
      const name = `${key}-${face}`;
      const srcPath = path.join(SRC_DIR, `${name}.webp`);
      const upscaledPath = path.join(UPSCALED_DIR, `${name}.png`);
      const visionPath = path.join(VISION_DIR, `${name}.png`);
      const outPath = path.join(SRC_DIR, `${name}-cutout-v2.webp`);

      const meta = await sharp(srcPath).metadata();
      const targetW = meta.width * 3;
      const targetH = meta.height * 3;
      await sharp(srcPath)
        .resize(targetW, targetH, { kernel: sharp.kernel.lanczos3 })
        .png()
        .toFile(upscaledPath);

      jobs.push({ name, srcPath, upscaledPath, visionPath, outPath, targetW, targetH });
    }
  }

  const visionInputJson = path.join(QA_DIR, 'vision-jobs.json');
  fs.writeFileSync(
    visionInputJson,
    JSON.stringify(jobs.map((j) => ({ input: j.upscaledPath, output: j.visionPath })), null, 2),
  );
  console.log(`Running Apple Vision on ${jobs.length} upscaled tracksuits...`);
  execFileSync(VISION_BIN, [visionInputJson], { stdio: 'inherit' });

  for (const job of jobs) {
    const pipeline = await buildTracksuitCutout(job.upscaledPath, job.visionPath);
    await pipeline
      .webp({ nearLossless: true, quality: 90, alphaQuality: 100, effort: 6 })
      .toFile(job.outPath);
    const size = fs.statSync(job.outPath).size;
    console.log(`Wrote ${path.relative(ROOT, job.outPath)} (${job.targetW}x${job.targetH}, ${(size / 1024).toFixed(1)} KB)`);
  }

  const sheetPath = path.join(QA_DIR, 'sheet-1.png');
  await buildContactSheet(jobs, sheetPath);
  console.log(`QA sheet written to ${path.relative(ROOT, sheetPath)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
