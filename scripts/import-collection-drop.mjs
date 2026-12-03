import './studio-runtime.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);

const USER_UPLOADS =
  '/Users/devben/.gemini/antigravity/brain/e746fbe9-ec81-4834-a3f6-23898199d6ff/.user_uploaded';

const MAGENTA_WHITE_SOURCES = {
  'sleeveless-tee/crisp-white/front':
    '/Users/devben/.gemini/antigravity/brain/e746fbe9-ec81-4834-a3f6-23898199d6ff/sleeveless_tee_crisp_white_front_ig_1796126866478.jpg',
  'sleeveless-tee/crisp-white/back':
    '/Users/devben/.gemini/antigravity/brain/e746fbe9-ec81-4834-a3f6-23898199d6ff/sleeveless_tee_crisp_white_back_ig_1796126870936.jpg',
  'crewneck-sweatshirt/optic-white/front':
    '/Users/devben/.gemini/antigravity/brain/e746fbe9-ec81-4834-a3f6-23898199d6ff/crewneck_sweatshirt_optic_white_front_ig_1796126879202.jpg',
  'crewneck-sweatshirt/optic-white/back':
    '/Users/devben/.gemini/antigravity/brain/e746fbe9-ec81-4834-a3f6-23898199d6ff/crewneck_sweatshirt_optic_white_back_ig_1796126868657.jpg',
};

const CANVAS_W = 900;
const CANVAS_H = 1140;

const HANGER_BOX = {
  photo: { top: 18, maxW: 836, maxH: 1090 },
  shoulder: { top: 82, maxW: 840, maxH: 960 },
  tank: { top: 28, maxW: 720, maxH: 1040 },
  clip: { top: 40, maxW: 780, maxH: 1060 },
};

/**
 * 11 new styles (29 colorways, 58 front/back WebPs) + 5 existing body-hug colorways (10 WebPs) to re-clean.
 */
const COLLECTION_ITEMS = [
  {
    styleKey: 'contrast-stripe-jersey',
    name: 'LINØX Contrast-Stripe Long-Sleeve Jersey',
    railCat: 'shirts',
    studioCat: 't',
    gender: 'male',
    hanger: 'shoulder',
    mode: 'jersey',
    tags: ['street', 'casual', 'sport'],
    colorways: [
      {
        slug: 'white-black',
        label: 'White / Black',
        swatch: '#f4f4f2',
        front: { src: 'tmp/collection-src/jersey/src-000.png', crop: { left: 20, top: 60, width: 1104, height: 1220 } },
        back: { src: 'tmp/collection-src/jersey/src-000.png', crop: { left: 20, top: 1410, width: 1104, height: 1326 } },
      },
    ],
  },
  {
    styleKey: 'studded-ribbed-tank',
    name: 'LINØX Studded Ribbed Tank',
    railCat: 'shirts',
    studioCat: 't',
    gender: 'female',
    hanger: 'tank',
    mode: 'vision',
    tags: ['casual', 'fitted'],
    colorways: [
      {
        slug: 'optic-white',
        label: 'Optic White',
        swatch: '#f5f5f3',
        front: { src: `${USER_UPLOADS}/media_1796125534975_33fd924f.jpg`, crop: { left: 40, top: 155, width: 340, height: 390 } },
        back: { src: `${USER_UPLOADS}/media_1796125534975_33fd924f.jpg`, crop: { left: 390, top: 155, width: 340, height: 390 } },
      },
    ],
  },
  {
    styleKey: 'sleeveless-tee',
    name: 'LINØX Relaxed Sleeveless Tee',
    railCat: 'shirts',
    studioCat: 't',
    gender: 'male',
    hanger: 'photo',
    mode: 'white-on-light',
    tags: ['street', 'casual'],
    colorways: [
      {
        slug: 'mineral-grey',
        label: 'Mineral Grey',
        swatch: '#3a3c3e',
        front: { src: 'tmp/collection-src/sleeveless/src-000.png', crop: { left: 10, top: 0, width: 430, height: 505 } },
        back: { src: 'tmp/collection-src/sleeveless/src-000.png', crop: { left: 10, top: 500, width: 430, height: 520 } },
      },
      {
        slug: 'espresso-brown',
        label: 'Espresso Brown',
        swatch: '#3f2b24',
        front: { src: 'tmp/collection-src/sleeveless/src-001.png', crop: { left: 10, top: 4, width: 430, height: 590 } },
        back: { src: 'tmp/collection-src/sleeveless/src-001.png', crop: { left: 10, top: 605, width: 430, height: 590 } },
      },
      {
        slug: 'jet-black',
        label: 'Jet Black',
        swatch: '#171717',
        front: { src: 'tmp/collection-src/sleeveless/src-002.png', crop: { left: 455, top: 4, width: 435, height: 590 } },
        back: { src: 'tmp/collection-src/sleeveless/src-002.png', crop: { left: 455, top: 605, width: 435, height: 590 } },
      },
      {
        slug: 'crisp-white',
        label: 'Crisp White',
        swatch: '#f6f6f4',
        front: { src: 'tmp/collection-src/sleeveless/src-003.png', crop: { left: 210, top: 4, width: 476, height: 590 } },
        back: { src: 'tmp/collection-src/sleeveless/src-003.png', crop: { left: 210, top: 605, width: 476, height: 590 } },
      },
    ],
  },
  {
    styleKey: 'palazzo-twill-trouser',
    name: 'LINØX Palazzo Twill Trouser',
    railCat: 'trousers',
    studioCat: 'k',
    gender: 'female',
    hanger: 'clip',
    mode: 'vision',
    tags: ['street', 'tailored'],
    colorways: [
      {
        slug: 'burnt-rust',
        label: 'Burnt Rust',
        swatch: '#b84418',
        front: { src: 'tmp/collection-src/palazzo/src-000.png', crop: { left: 90, top: 135, width: 290, height: 575 } },
        back: { src: 'tmp/collection-src/palazzo/src-000.png', crop: { left: 390, top: 135, width: 290, height: 575 } },
      },
      {
        slug: 'onyx-black',
        label: 'Onyx Black',
        swatch: '#161616',
        front: { src: 'tmp/collection-src/palazzo/src-001.png', crop: { left: 90, top: 135, width: 290, height: 575 } },
        back: { src: 'tmp/collection-src/palazzo/src-001.png', crop: { left: 390, top: 135, width: 290, height: 575 } },
      },
      {
        slug: 'pure-off-white',
        label: 'Pure Off-White',
        swatch: '#f0eee6',
        front: { src: 'tmp/collection-src/palazzo/src-002.png', crop: { left: 85, top: 155, width: 345, height: 675 } },
        back: { src: 'tmp/collection-src/palazzo/src-002.png', crop: { left: 465, top: 155, width: 345, height: 675 } },
      },
      {
        slug: 'royal-cobalt-blue',
        label: 'Royal Cobalt Blue',
        swatch: '#0e3fa8',
        front: { src: 'tmp/collection-src/palazzo/src-003.png', crop: { left: 85, top: 155, width: 345, height: 675 } },
        back: { src: 'tmp/collection-src/palazzo/src-003.png', crop: { left: 465, top: 155, width: 345, height: 675 } },
      },
    ],
  },
  {
    styleKey: 'ribbed-knit-crop-vest',
    name: 'LINØX Ribbed Knit Crop Vest',
    railCat: 'shirts',
    studioCat: 't',
    gender: 'female',
    hanger: 'tank',
    mode: 'knit-vest',
    tags: ['casual', 'fitted'],
    colorways: [
      {
        slug: 'jet-black',
        label: 'Jet Black',
        swatch: '#161616',
        front: { src: `${USER_UPLOADS}/media_1796125588958_f5ffd942.jpg`, crop: { left: 45, top: 155, width: 335, height: 390 } },
        back: { src: `${USER_UPLOADS}/media_1796125588958_f5ffd942.jpg`, crop: { left: 390, top: 155, width: 335, height: 390 } },
      },
    ],
  },
  {
    styleKey: 'chrome-graphic-tee',
    name: 'LINØX Chrome Graphic Tee',
    railCat: 'shirts',
    studioCat: 't',
    gender: 'male',
    hanger: 'shoulder',
    mode: 'vision',
    tags: ['street', 'casual'],
    colorways: [
      {
        slug: 'jet-black',
        label: 'Jet Black',
        swatch: '#161616',
        front: { src: `${USER_UPLOADS}/media_1796125601419_613d9447.jpg`, crop: { left: 40, top: 155, width: 340, height: 355 } },
        back: { src: `${USER_UPLOADS}/media_1796125601419_613d9447.jpg`, crop: { left: 390, top: 155, width: 340, height: 355 } },
      },
    ],
  },
  {
    styleKey: 'crewneck-sweatshirt',
    name: 'LINØX Crewneck Sweatshirt',
    railCat: 'hoodies',
    studioCat: 't',
    gender: 'male',
    hanger: 'photo',
    mode: 'white-on-light',
    tags: ['street', 'casual'],
    colorways: [
      {
        slug: 'jet-black',
        label: 'Jet Black',
        swatch: '#171717',
        front: { src: 'tmp/collection-src/crewneck/src-000.png', crop: { left: 48, top: 20, width: 2150, height: 1410 } },
        back: { src: 'tmp/collection-src/crewneck/src-000.png', crop: { left: 48, top: 1440, width: 2150, height: 1440 } },
      },
      {
        slug: 'espresso-brown',
        label: 'Espresso Brown',
        swatch: '#3b271e',
        front: { src: 'tmp/collection-src/crewneck/src-002.png', crop: { left: 48, top: 20, width: 2150, height: 1410 } },
        back: { src: 'tmp/collection-src/crewneck/src-002.png', crop: { left: 48, top: 1440, width: 2150, height: 1440 } },
      },
      {
        slug: 'washed-charcoal',
        label: 'Washed Charcoal',
        swatch: '#494b4d',
        front: { src: 'tmp/collection-src/crewneck/src-004.png', crop: { left: 48, top: 20, width: 2150, height: 1410 } },
        back: { src: 'tmp/collection-src/crewneck/src-004.png', crop: { left: 48, top: 1440, width: 2150, height: 1440 } },
      },
      {
        slug: 'optic-white',
        label: 'Optic White',
        swatch: '#f6f6f3',
        front: { src: 'tmp/collection-src/crewneck/src-006.png', crop: { left: 48, top: 20, width: 2150, height: 1410 } },
        back: { src: 'tmp/collection-src/crewneck/src-006.png', crop: { left: 48, top: 1440, width: 2150, height: 1440 } },
      },
    ],
  },
  {
    styleKey: 'heavyweight-zip-hoodie',
    name: 'LINØX Heavyweight Zip-Up Hoodie',
    railCat: 'hoodies',
    studioCat: 't',
    gender: 'male',
    hanger: 'shoulder',
    mode: 'vision',
    tags: ['street', 'casual'],
    colorways: [
      {
        slug: 'charcoal-heather',
        label: 'Charcoal Heather',
        swatch: '#52565a',
        front: { src: 'tmp/collection-src/collection11/src-000.png', crop: { left: 40, top: 185, width: 410, height: 345 } },
        back: { src: 'tmp/collection-src/collection11/src-000.png', crop: { left: 450, top: 185, width: 410, height: 345 } },
      },
      {
        slug: 'jet-black',
        label: 'Jet Black',
        swatch: '#171717',
        front: { src: 'tmp/collection-src/collection11/src-001.png', crop: { left: 40, top: 185, width: 410, height: 345 } },
        back: { src: 'tmp/collection-src/collection11/src-001.png', crop: { left: 450, top: 185, width: 410, height: 345 } },
      },
    ],
  },
  {
    styleKey: 'camp-collar-shirt',
    name: 'LINØX Camp-Collar Shirt',
    railCat: 'shirts',
    studioCat: 't',
    gender: 'male',
    hanger: 'shoulder',
    mode: 'vision',
    tags: ['street', 'casual'],
    colorways: [
      {
        slug: 'crimson-red',
        label: 'Crimson Red',
        swatch: '#8b181b',
        front: { src: 'tmp/collection-src/collection11/src-002.png', crop: { left: 40, top: 185, width: 410, height: 415 } },
        back: { src: 'tmp/collection-src/collection11/src-002.png', crop: { left: 450, top: 185, width: 410, height: 415 } },
      },
      {
        slug: 'optic-white',
        label: 'Optic White',
        swatch: '#f5f5f3',
        front: { src: 'tmp/collection-src/collection11/src-003.png', crop: { left: 40, top: 185, width: 410, height: 415 } },
        back: { src: 'tmp/collection-src/collection11/src-003.png', crop: { left: 450, top: 185, width: 410, height: 415 } },
      },
      {
        slug: 'jet-black',
        label: 'Jet Black',
        swatch: '#171717',
        front: { src: 'tmp/collection-src/collection11/src-004.png', crop: { left: 40, top: 185, width: 410, height: 415 } },
        back: { src: 'tmp/collection-src/collection11/src-004.png', crop: { left: 450, top: 185, width: 410, height: 415 } },
      },
      {
        slug: 'espresso-brown',
        label: 'Espresso Brown',
        swatch: '#3f2b22',
        front: { src: 'tmp/collection-src/collection11/src-005.png', crop: { left: 40, top: 185, width: 410, height: 415 } },
        back: { src: 'tmp/collection-src/collection11/src-005.png', crop: { left: 450, top: 185, width: 410, height: 415 } },
      },
    ],
  },
  {
    styleKey: 'lightning-globe-ringer-tank',
    name: 'LINØX Lightning Globe Ringer Tank Top',
    railCat: 'shirts',
    studioCat: 't',
    gender: 'male',
    hanger: 'tank',
    mode: 'vision',
    tags: ['street', 'casual'],
    colorways: [
      {
        slug: 'black-white',
        label: 'Black / White',
        swatch: '#171717',
        front: { src: 'tmp/collection-src/collection11/src-006.png', crop: { left: 120, top: 205, width: 225, height: 312 } },
        back: { src: 'tmp/collection-src/collection11/src-006.png', crop: { left: 120, top: 542, width: 225, height: 286 } },
      },
      {
        slug: 'white-black',
        label: 'White / Black',
        swatch: '#f5f5f3',
        front: { src: 'tmp/collection-src/collection11/src-006.png', crop: { left: 340, top: 205, width: 220, height: 312 } },
        back: { src: 'tmp/collection-src/collection11/src-006.png', crop: { left: 340, top: 542, width: 220, height: 286 } },
      },
      {
        slug: 'red-white',
        label: 'Red / White',
        swatch: '#8e1a1e',
        front: { src: 'tmp/collection-src/collection11/src-006.png', crop: { left: 555, top: 205, width: 225, height: 312 } },
        back: { src: 'tmp/collection-src/collection11/src-006.png', crop: { left: 555, top: 542, width: 225, height: 286 } },
      },
    ],
  },
  {
    styleKey: 'frog-clasp-overshirt',
    name: 'LINØX Frog-Clasp Overshirt',
    railCat: 'outerwear',
    studioCat: 't',
    gender: 'male',
    hanger: 'shoulder',
    mode: 'vision',
    tags: ['street', 'technical'],
    colorways: [
      {
        slug: 'jet-black',
        label: 'Jet Black',
        swatch: '#171717',
        front: { src: 'tmp/collection-src/collection11/src-007.png', crop: { left: 25, top: 185, width: 430, height: 650 } },
        back: { src: 'tmp/collection-src/collection11/src-007.png', crop: { left: 445, top: 185, width: 430, height: 650 } },
      },
      {
        slug: 'optic-white',
        label: 'Optic White',
        swatch: '#f2f2ef',
        front: { src: 'tmp/collection-src/collection11/src-008.png', crop: { left: 25, top: 185, width: 430, height: 650 } },
        back: { src: 'tmp/collection-src/collection11/src-008.png', crop: { left: 445, top: 185, width: 430, height: 650 } },
      },
      {
        slug: 'forest-pine-green',
        label: 'Forest Pine Green',
        swatch: '#1a3625',
        front: { src: 'tmp/collection-src/collection11/src-009.png', crop: { left: 25, top: 185, width: 430, height: 650 } },
        back: { src: 'tmp/collection-src/collection11/src-009.png', crop: { left: 445, top: 185, width: 430, height: 650 } },
      },
      {
        slug: 'espresso-chocolate-brown',
        label: 'Espresso Chocolate Brown',
        swatch: '#33231c',
        front: { src: 'tmp/collection-src/collection11/src-010.png', crop: { left: 25, top: 185, width: 430, height: 650 } },
        back: { src: 'tmp/collection-src/collection11/src-010.png', crop: { left: 445, top: 185, width: 430, height: 650 } },
      },
    ],
  },
];

const BODY_HUG_SPECS = [
  ['mens-soft-pink', 'tmp/pdfs/new-lookbook/source-000.png'],
  ['womens-white', 'tmp/pdfs/new-lookbook/source-001.png'],
  ['womens-black', 'tmp/pdfs/new-lookbook/source-002.png'],
  ['womens-ash-grey', 'tmp/pdfs/new-lookbook/source-003.png'],
  ['womens-soft-pink', 'tmp/pdfs/new-lookbook/source-004.png'],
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
    sample(x, 1);
    sample(x, h - 2);
  }
  for (let y = 0; y < h; y += Math.max(1, Math.floor(h / 40))) {
    sample(1, y);
    sample(w - 2, y);
  }
  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const mid = Math.floor(rs.length / 2);
  return [rs[mid], gs[mid], bs[mid]];
}

/**
 * Dedicated matte for the black Ribbed Knit Crop Vest on a white mannequin:
 * keeps dark knit pixels + small enclosed interior holes (white LINØX lettering)
 * while stripping all exterior white mannequin torso, arms, and open neckline.
 */
async function cutoutKnitVest(cropBuf) {
  const { data, info } = await sharp(cropBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const total = w * h;

  const dark = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    if (luminance(data[p], data[p + 1], data[p + 2]) < 92) dark[i] = 1;
  }

  // Morphological opening (erode 2px, dilate 2px) strips thin mannequin shadow lines on outer sides
  const morphPass = (src, requireAll) => {
    const dst = new Uint8Array(total);
    for (let y = 2; y < h - 2; y++) {
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x;
        let ok = requireAll ? 1 : 0;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const v = src[(y + dy) * w + (x + dx)];
            if (requireAll && !v) { ok = 0; break; }
            if (!requireAll && v) { ok = 1; break; }
          }
          if (requireAll ? !ok : ok) break;
        }
        dst[i] = ok;
      }
    }
    return dst;
  };
  const opened = morphPass(morphPass(dark, true), false);

  // Keep largest dark connected component (the knit vest)
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let bestPixels = [];
  for (let i = 0; i < total; i++) {
    if (!opened[i] || visited[i]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;
    const comp = [];
    while (head < tail) {
      const cIdx = queue[head++];
      comp.push(cIdx);
      const x = cIdx % w;
      const y = (cIdx - x) / w;
      if (x > 0 && opened[cIdx - 1] && !visited[cIdx - 1]) { visited[cIdx - 1] = 1; queue[tail++] = cIdx - 1; }
      if (x < w - 1 && opened[cIdx + 1] && !visited[cIdx + 1]) { visited[cIdx + 1] = 1; queue[tail++] = cIdx + 1; }
      if (y > 0 && opened[cIdx - w] && !visited[cIdx - w]) { visited[cIdx - w] = 1; queue[tail++] = cIdx - w; }
      if (y < h - 1 && opened[cIdx + w] && !visited[cIdx + w]) { visited[cIdx + w] = 1; queue[tail++] = cIdx + w; }
    }
    if (comp.length > bestPixels.length) bestPixels = comp;
  }

  const fg = new Uint8Array(total);
  for (const idx of bestPixels) fg[idx] = 1;

  // Dilate 1px + fill tiny 1px pinholes
  const closed = new Uint8Array(fg);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (fg[i]) continue;
      let neighbors = 0;
      if (fg[i - 1]) neighbors++;
      if (fg[i + 1]) neighbors++;
      if (fg[i - w]) neighbors++;
      if (fg[i + w]) neighbors++;
      if (neighbors >= 3) closed[i] = 1;
    }
  }

  // Find enclosed non-dark components not connected to image borders -> keep small ones (LINØX letters)
  const extVisited = new Uint8Array(total);
  let qh = 0;
  let qt = 0;
  const pushExt = (idx) => {
    if (extVisited[idx] || closed[idx]) return;
    extVisited[idx] = 1;
    queue[qt++] = idx;
  };
  for (let x = 0; x < w; x++) { pushExt(x); pushExt((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { pushExt(y * w); pushExt(y * w + (w - 1)); }
  while (qh < qt) {
    const idx = queue[qh++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) pushExt(idx - 1);
    if (x < w - 1) pushExt(idx + 1);
    if (y > 0) pushExt(idx - w);
    if (y < h - 1) pushExt(idx + w);
  }
  for (let i = 0; i < total; i++) {
    if (!closed[i] && !extVisited[i]) closed[i] = 1;
  }

  // Soft 1.5px anti-aliased alpha + decontaminate boundary against white mannequin
  const out = Buffer.from(data);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = i * 4;
      if (!closed[i]) {
        out[p + 3] = 0;
        continue;
      }
      const nearBg =
        x <= 1 || y <= 1 || x >= w - 2 || y >= h - 2 ||
        !closed[i - 1] || !closed[i + 1] || !closed[i - w] || !closed[i + w];
      if (nearBg) {
        const lum = luminance(out[p], out[p + 1], out[p + 2]);
        if (lum > 105) {
          const t = Math.max(0, Math.min(1, (215 - lum) / 110));
          out[p] = 24;
          out[p + 1] = 24;
          out[p + 2] = 24;
          out[p + 3] = Math.round(t * 215);
        } else {
          out[p + 3] = 235;
        }
      } else {
        out[p + 3] = 255;
      }
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * Continuous magenta (#FF00FF) chroma-key + despill for white-on-light garments:
 * leaves red chest graphics untouched (b ~ g so min(r, b) - g ~ 0) while removing
 * 100% of pure magenta background and pink edge fringe.
 */
async function cutoutMagentaKey(imgBuf) {
  const { data, info } = await sharp(imgBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const total = w * h;
  const out = Buffer.from(data);

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const r = out[p];
    const g = out[p + 1];
    const b = out[p + 2];
    const m = Math.min(r, b) - g;
    if (m >= 180) {
      out[p + 3] = 0;
    } else if (m > 18) {
      const alpha = Math.round(Math.max(0, Math.min(1, (180 - m) / (180 - 18))) * 255);
      out[p] = Math.min(r, g + 8);
      out[p + 2] = Math.min(b, g + 8);
      out[p + 3] = alpha;
    } else {
      out[p + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * Cleans Vision's RGBA PNG:
 * - removes alpha dust (< 12)
 * - keeps main component (+ optional centered top hanger hook for photo-hanger items)
 * - for jersey, clears dark hanger/slatted wall remnant above collar if any
 * - for photo-hanger items, opens trapped grey studio pocket inside hanger arms
 * - decontaminates semi-transparent edge pixels using nearest opaque interior pixel
 */
async function polishVisionCutout(rawCropBuf, visionPngBuf, { hanger, mode }) {
  const orig = await sharp(rawCropBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const vis = await sharp(visionPngBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = vis.info.width;
  const h = vis.info.height;
  const total = w * h;
  const data = Buffer.from(vis.data);
  const [bgR, bgG, bgB] = estimateBorderBg(orig.data, w, h);

  // Restore original crisp RGB on pixels with alpha > 0 (Vision CIBlendWithMask is straight RGB, keep exact source pixels)
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    data[p] = orig.data[p];
    data[p + 1] = orig.data[p + 1];
    data[p + 2] = orig.data[p + 2];
    if (data[p + 3] < 14) data[p + 3] = 0;
  }

  // For jersey (shot on dark slatted wall with black hanger), strip dark hanger/hook above collar
  if (mode === 'jersey') {
    // BFS distance from bright white jersey fabric (L > 180) up to 24px;
    // dark pixels in the top-center hanger zone (>24px from white fabric) are hanger/wall and cleared.
    const dist = new Int16Array(total).fill(-1);
    const dQueue = new Int32Array(total);
    let dh = 0, dt = 0;
    for (let i = 0; i < total; i++) {
      const p = i * 4;
      if (data[p + 3] > 30 && luminance(data[p], data[p + 1], data[p + 2]) > 180) {
        dist[i] = 0;
        dQueue[dt++] = i;
      }
    }
    while (dh < dt) {
      const idx = dQueue[dh++];
      if (dist[idx] >= 24) continue;
      const x = idx % w;
      const y = (idx - x) / w;
      const nd = dist[idx] + 1;
      const push = (ni) => {
        if (dist[ni] === -1) {
          dist[ni] = nd;
          dQueue[dt++] = ni;
        }
      };
      if (x > 0) push(idx - 1);
      if (x < w - 1) push(idx + 1);
      if (y > 0) push(idx - w);
      if (y < h - 1) push(idx + w);
    }
    for (let y = 0; y < Math.round(h * 0.28); y++) {
      for (let x = Math.round(w * 0.36); x <= Math.round(w * 0.64); x++) {
        const i = y * w + x;
        const p = i * 4;
        if (dist[i] === -1 && luminance(data[p], data[p + 1], data[p + 2]) < 155) {
          data[p + 3] = 0;
        }
      }
    }
  }

  // For white garments on light-grey studio walls, strip flat border-matched exterior pixels
  if (mode === 'white-on-light') {
    const extVis = new Uint8Array(total);
    const eq = new Int32Array(total);
    let eh = 0, et = 0;
    const isWall = (idx) => {
      const p = idx * 4;
      if (data[p + 3] === 0) return true;
      const r = data[p], g = data[p + 1], b = data[p + 2];
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      const d = Math.hypot(r - bgR, g - bgG, b - bgB);
      return sat <= 12 && d <= 10;
    };
    for (let x = 0; x < w; x++) {
      if (isWall(x)) { extVis[x] = 1; eq[et++] = x; }
      const bIdx = (h - 1) * w + x;
      if (isWall(bIdx)) { extVis[bIdx] = 1; eq[et++] = bIdx; }
    }
    for (let y = 1; y < h - 1; y++) {
      const lIdx = y * w;
      if (isWall(lIdx)) { extVis[lIdx] = 1; eq[et++] = lIdx; }
      const rIdx = y * w + (w - 1);
      if (isWall(rIdx)) { extVis[rIdx] = 1; eq[et++] = rIdx; }
    }
    while (eh < et) {
      const idx = eq[eh++];
      data[idx * 4 + 3] = 0;
      const x = idx % w;
      const y = (idx - x) / w;
      const push = (ni) => {
        if (!extVis[ni] && isWall(ni)) { extVis[ni] = 1; eq[et++] = ni; }
      };
      if (x > 0) push(idx - 1);
      if (x < w - 1) push(idx + 1);
      if (y > 0) push(idx - w);
      if (y < h - 1) push(idx + w);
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
      const isTopHook =
        hanger === 'photo' &&
        comp.maxY < h * 0.32 &&
        cx > w * 0.3 &&
        cx < w * 0.7 &&
        comp.area >= 40;
      const isMajorPart = comp.area >= total * 0.03; // e.g., twin trouser legs if separated at hem
      if (isTopHook || isMajorPart) {
        for (const idx of comp.pixels) keep[idx] = 1;
      }
    }
  }
  for (let i = 0; i < total; i++) {
    if (!keep[i] && data[i * 4 + 3] > 20) data[i * 4 + 3] = 0;
  }

  // For photo-hanger garments, clear any enclosed pale studio triangle inside the hanger arms
  if (hanger === 'photo') {
    const pocketVisited = new Uint8Array(total);
    let qh = 0, qt = 0;
    const isPaleBg = (idx) => {
      const p = idx * 4;
      if (data[p + 3] === 0) return false;
      const r = data[p], g = data[p + 1], b = data[p + 2];
      const lum = luminance(r, g, b);
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
      return lum >= 205 && sat <= 18 && dist <= 34;
    };
    for (let y = Math.round(h * 0.07); y <= Math.round(h * 0.24); y += 4) {
      for (let x = Math.round(w * 0.38); x <= Math.round(w * 0.62); x += 4) {
        const idx = y * w + x;
        if (!pocketVisited[idx] && isPaleBg(idx)) {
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
        if (!pocketVisited[nIdx] && isPaleBg(nIdx)) {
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

  // Edge color decontamination: replace background-tinted RGB on semi-transparent boundary pixels
  const copy = Buffer.from(data);
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const p = i * 4;
      const a = copy[p + 3];
      if (a === 0 || a >= 242) continue;

      const bgDist = Math.hypot(copy[p] - bgR, copy[p + 1] - bgG, copy[p + 2] - bgB);
      // Search nearest opaque interior pixel in 3px radius
      let sumR = 0, sumG = 0, sumB = 0, count = 0;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const ni = (y + dy) * w + (x + dx);
          const np = ni * 4;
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
        // If edge pixel looks blended toward background, pull its RGB toward interior garment color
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

/**
 * Trims transparent padding and frames the cutout onto a clean 900x1140 transparent canvas.
 */
async function frameTo900x1140(rgbaBuf, w, h, hanger, outWebpPath) {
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

  const box = HANGER_BOX[hanger];
  const resized = await sharp(trimmed)
    .resize(box.maxW, box.maxH, { fit: 'inside', kernel: 'lanczos3' })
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
    .composite([{ input: resized.data, left, top: box.top }])
    .webp({ quality: 96, alphaQuality: 100 })
    .toFile(outWebpPath);
}

async function generateContactSheets(entries) {
  await mkdir('tmp/collection-qa', { recursive: true });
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
        `<svg width="${cellW}" height="28"><text x="${cellW / 2}" y="18" text-anchor="middle" font-family="monospace" font-size="11" fill="#161A1C">${slice[i].label.replace(/&/g, '&amp;')}</text></svg>`
      );
      composites.push({ input: svgLabel, left: x, top: y + cellH - 30 });
    }
    const sheetPath = `tmp/collection-qa/sheet-${Math.floor(s / perSheet) + 1}.png`;
    await sharp({
      create: { width, height, channels: 4, background: { r: 220, g: 227, b: 232, alpha: 1 } },
    })
      .composite(composites)
      .png()
      .toFile(sheetPath);
    console.log(`QA sheet written: ${sheetPath} (${slice.length} items)`);
  }
}

async function buildAllCutouts() {
  await mkdir('tmp/collection-src/crops', { recursive: true });
  await mkdir('tmp/collection-src/proxies', { recursive: true });
  await mkdir('tmp/collection-src/vision', { recursive: true });
  await mkdir('public/assets/drop/collection', { recursive: true });
  await mkdir('public/assets/drop/body-hug', { recursive: true });

  const jobs = [];
  const visionManifest = [];

  for (const style of COLLECTION_ITEMS) {
    for (const cw of style.colorways) {
      const isWhiteOnLight = style.mode === 'white-on-light' && /white/i.test(cw.slug);
      for (const face of ['front', 'back']) {
        const spec = cw[face];
        const cropPath = `tmp/collection-src/crops/${style.styleKey}-${cw.slug}-${face}.png`;
        const visionPath = `tmp/collection-src/vision/${style.styleKey}-${cw.slug}-${face}.png`;
        const outUrl = `/assets/drop/collection/${style.styleKey}-${cw.slug}-${face}.webp`;
        const magentaSrc = MAGENTA_WHITE_SOURCES[`${style.styleKey}/${cw.slug}/${face}`];
        if (!magentaSrc) {
          const cropBuf = await sharp(spec.src).extract(spec.crop).png().toBuffer();
          await writeFile(cropPath, cropBuf);
          if (style.mode !== 'knit-vest' && !process.argv.includes('--white-only')) {
            visionManifest.push({ input: resolve(cropPath), output: resolve(visionPath) });
          }
        }
        jobs.push({
          label: `${style.styleKey}/${cw.slug}/${face}`,
          cropPath,
          visionPath,
          magentaSrc,
          outUrl,
          outFile: `public${outUrl}`,
          hanger: style.hanger,
          mode: magentaSrc ? 'magenta-key' : style.mode === 'white-on-light' ? 'vision' : style.mode,
        });
      }
    }
  }

  // Re-clean the 10 body-hug WebPs from source-000..004 with unclipped hook padding
  for (const [key, srcPath] of BODY_HUG_SPECS) {
    for (const [face, top, height] of [['front', 130, 635], ['back', 760, 705]]) {
      const cropPath = `tmp/collection-src/crops/body-hug-${key}-${face}.png`;
      const visionPath = `tmp/collection-src/vision/body-hug-${key}-${face}.png`;
      const outUrl = `/assets/drop/body-hug/${key}-${face}.webp`;
      if (!process.argv.includes('--white-only')) {
        const cropBuf = await sharp(srcPath).extract({ left: 115, top, width: 495, height }).png().toBuffer();
        await writeFile(cropPath, cropBuf);
        visionManifest.push({ input: resolve(cropPath), output: resolve(visionPath) });
      }
      jobs.push({
        label: `body-hug/${key}/${face}`,
        cropPath,
        visionPath,
        outUrl,
        outFile: `public${outUrl}`,
        hanger: 'photo',
        mode: 'vision',
      });
    }
  }

  const whiteOnly = process.argv.includes('--white-only');
  if (!whiteOnly && visionManifest.length > 0) {
    const manifestPath = 'tmp/collection-src/vision-manifest.json';
    await writeFile(manifestPath, JSON.stringify(visionManifest, null, 2));
    console.log(`Running Apple Vision on ${visionManifest.length} garment crops...`);
    const { stdout } = await execFileAsync('./tmp/vision-cutout', [manifestPath]);
    if (stdout.trim()) console.log(stdout.trim());
  }

  const qaEntries = [];
  for (const job of jobs) {
    if (job.magentaSrc) {
      const refined = await cutoutMagentaKey(await readFile(job.magentaSrc));
      await frameTo900x1140(refined.data, refined.width, refined.height, job.hanger, job.outFile);
    } else if (!whiteOnly) {
      const cropBuf = await readFile(job.cropPath);
      const refined =
        job.mode === 'knit-vest'
          ? await cutoutKnitVest(cropBuf)
          : await polishVisionCutout(cropBuf, await readFile(job.visionPath), {
              hanger: job.hanger,
              mode: job.mode,
            });
      await frameTo900x1140(refined.data, refined.width, refined.height, job.hanger, job.outFile);
    }
    qaEntries.push({ file: job.outFile, label: job.label });
  }
  console.log(`${whiteOnly ? 'Updated 4 white-on-light' : `Generated ${jobs.length}`} studio WebP cutouts.`);
  await generateContactSheets(qaEntries);
}

async function applyToFirestore() {
  const { getFirebaseAdminDb } = await import('../src/lib/firebase-admin.ts');
  const { normalizeStudioProduct } = await import('../src/lib/studio-types.ts');
  const db = getFirebaseAdminDb();
  const homeRef = db.doc('site/homepage');
  const homeSnap = await homeRef.get();
  if (!homeSnap.exists) throw new Error('Homepage catalog missing.');
  const original = homeSnap.data();
  const studioSnap = await db.collection('studio_products').get();

  await mkdir('.backups/clothing-catalog', { recursive: true });
  await writeFile(
    `.backups/clothing-catalog/collection-drop-${Date.now()}.json`,
    JSON.stringify(
      { homepage: original, studio: studioSnap.docs.map((d) => ({ id: d.id, ...d.data() })) },
      null,
      2
    )
  );

  // Verify every referenced asset file exists on disk before publishing
  for (const style of COLLECTION_ITEMS) {
    for (const cw of style.colorways) {
      for (const face of ['front', 'back']) {
        const path = `public/assets/drop/collection/${style.styleKey}-${cw.slug}-${face}.webp`;
        await readFile(resolve(path));
      }
    }
  }

  const timestamp = new Date().toISOString();
  const summary = await db.runTransaction(async (tx) => {
    const currentHome = (await tx.get(homeRef)).data();
    const currentStudio = await tx.get(db.collection('studio_products'));
    const studioById = new Map(currentStudio.docs.map((d) => [d.id, d.data()]));
    let nextOrder = Math.min(0, ...[...studioById.values()].map((d) => d.order ?? 0));

    const updatedCategories = { ...currentHome.railCategories };
    const counts = {};

    for (const style of COLLECTION_ITEMS) {
      const catKey = style.railCat;
      const cat = updatedCategories[catKey] ?? {
        key: catKey,
        label: catKey.charAt(0).toUpperCase() + catKey.slice(1),
        title: `${catKey.charAt(0).toUpperCase() + catKey.slice(1)}.`,
        items: [],
      };
      const items = [...(cat.items ?? [])];
      const colorways = style.colorways.map((cw) => ({
        key: `linox-col-${style.styleKey}-${cw.slug}`,
        label: cw.label,
        swatch: cw.swatch,
        imageUrl: `/assets/drop/collection/${style.styleKey}-${cw.slug}-front.webp`,
        backImageUrl: `/assets/drop/collection/${style.styleKey}-${cw.slug}-back.webp`,
      }));
      const first = colorways[0];
      const existingIdx = items.findIndex(
        (item) => item.name === style.name || item.imageUrl === first.imageUrl
      );
      const nextItem = {
        ...(existingIdx >= 0 ? items[existingIdx] : { price: '₦0', spriteIndex: 0 }),
        name: style.name,
        imageUrl: first.imageUrl,
        backImageUrl: first.backImageUrl,
        colorways,
      };
      if (existingIdx >= 0) items[existingIdx] = nextItem;
      else items.push(nextItem);
      updatedCategories[catKey] = { ...cat, items };
      counts[catKey] = items.length;

      for (const cw of style.colorways) {
        const key = `linox-col-${style.styleKey}-${cw.slug}`;
        const frontUrl = `/assets/drop/collection/${style.styleKey}-${cw.slug}-front.webp`;
        const backUrl = `/assets/drop/collection/${style.styleKey}-${cw.slug}-back.webp`;
        const existingRecord = studioById.get(key);
        const existingPrice = existingRecord?.product?.price ?? 0;
        const product = normalizeStudioProduct({
          ...(existingRecord?.product ?? {}),
          key,
          name: `${style.name} — ${cw.label}`,
          cat: style.studioCat,
          gender: style.gender,
          price: existingPrice,
          store: 'linox',
          storeLabel: 'LINØX',
          c: 0,
          r: 0,
          imageUrl: frontUrl,
          tags: style.tags,
          model3d: {
            style: style.studioCat === 'k' ? 'wide-pant' : 'tshirt',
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
    }

    tx.update(homeRef, {
      railCategories: updatedCategories,
      updatedAt: timestamp,
    });
    return counts;
  });

  const savedHome = (await homeRef.get()).data();
  const savedStudio = await db.collection('studio_products').get();
  console.log(
    JSON.stringify(
      {
        saved: true,
        railCounts: Object.fromEntries(
          Object.entries(savedHome.railCategories).map(([k, v]) => [k, v.items.length])
        ),
        updatedCounts: summary,
        studioTotal: savedStudio.size,
      },
      null,
      2
    )
  );
}

if (!process.argv.includes('--apply-only')) {
  await buildAllCutouts();
}

if (process.argv.includes('--apply')) {
  await applyToFirestore();
} else {
  console.log(
    JSON.stringify({
      dryRun: true,
      styles: COLLECTION_ITEMS.length,
      colorways: COLLECTION_ITEMS.reduce((sum, s) => sum + s.colorways.length, 0),
      bodyHugRecleaned: BODY_HUG_SPECS.length * 2,
    })
  );
}
process.exit(0);
