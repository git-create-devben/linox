import './studio-runtime.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { Client, handle_file } from '@gradio/client';

const { getFirebaseAdminDb } = await import('../src/lib/firebase-admin.ts');

const MANIFEST_PATH = path.resolve('public/assets/studio-layers/manifest.json');
const MODEL_ASSETS = {
  marcus: 'public/assets/maison/male-base-linox.png',
  sora: 'public/assets/maison/base.webp',
};

const PRIORITY_KEYS = [
  'linox-tracksuit-white-blue-jacket',
  'linox-tracksuit-black-reflective-jacket',
  'linox-body-hug-mens-soft-pink',
  'linox-body-hug-womens-soft-pink',
  'linox-body-hug-womens-black',
  'linox-body-hug-womens-white',
  'linox-body-hug-womens-ash-grey',
  'linox-tracksuit-black-crimson-jacket',
  'linox-tracksuit-blue-yellow-jacket',
  'linox-tracksuit-pine-black-jacket',
  'linox-tracksuit-rust-black-jacket',
  'linox-camo-zip-cargo-jorts',
  'linox-varsity-chenille-carpenter-jorts',
];

const BODY_HUG_FRONT_CROPS = [
  [/\/body-hug\/mens-.*-front/, { left: 24, top: 105, width: 391, height: 461 }],
  [/\/body-hug\/womens-.*-front/, { left: 16, top: 143, width: 408, height: 332 }],
];

function parseArg(name) {
  const prefix = `--${name}=`;
  return process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) ?? null;
}

function rgbDist(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function resolveSpaceFileUrl(item, spaceRoot) {
  if (!item) return null;
  if (typeof item === 'string') {
    if (item.startsWith('http://') || item.startsWith('https://')) return item;
    return spaceRoot ? `${spaceRoot.replace(/\/$/, '')}/file=${item.replace(/^\/+/, '')}` : null;
  }
  if (typeof item === 'object') {
    if (typeof item.url === 'string' && item.url.startsWith('http')) return item.url;
    if (typeof item.path === 'string' && spaceRoot) {
      return item.path.startsWith('http')
        ? item.path
        : `${spaceRoot.replace(/\/$/, '')}/file=${item.path.replace(/^\/+/, '')}`;
    }
  }
  return null;
}

function getHfHeaders() {
  const token = process.env.HF_TOKEN?.trim();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function readManifest() {
  try {
    const parsed = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function prepareGarmentBuffer(product) {
  const url = product.assets?.cutoutUrl ?? product.assets?.originalUrl ?? product.imageUrl;
  if (!url?.startsWith('/assets/') || url.includes('..')) {
    throw new Error(`Expected local garment asset for ${product.key}: ${url}`);
  }
  const raw = await readFile(`public${url}`);
  const bodyHugCrop = BODY_HUG_FRONT_CROPS.find(([re]) => re.test(url))?.[1];
  const img = bodyHugCrop ? sharp(raw).extract(bodyHugCrop) : sharp(raw).rotate();
  return img
    .resize(768, 1024, { fit: 'contain', background: '#FFFFFF' })
    .flatten({ background: '#FFFFFF' })
    .png()
    .toBuffer();
}

async function prepareModelInput(influencerId) {
  const raw = await readFile(MODEL_ASSETS[influencerId]);
  const model768 = await sharp(raw)
    .rotate()
    .resize(768, 1024, { fit: 'contain', background: '#DCE6EA' })
    .flatten({ background: '#DCE6EA' })
    .png()
    .toBuffer();
  const base680 = await sharp(raw)
    .rotate()
    .resize(680, 1024, { fit: 'fill' })
    .flatten({ background: '#DCE6EA' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const baseRawAlpha = await sharp(raw)
    .rotate()
    .resize(680, 1024, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer();
  base680.alpha = baseRawAlpha;
  return { model768, base680 };
}

async function runFreeVirtualTryOn(modelPng, garmentPng, product, steps) {
  const token = process.env.HF_TOKEN?.trim();
  const opts = token ? { token } : undefined;
  const modelBlob = new Blob([new Uint8Array(modelPng)], { type: 'image/png' });
  const garmentBlob = new Blob([new Uint8Array(garmentPng)], { type: 'image/png' });

  try {
    const client = await Client.connect('franciszzj/Leffa', opts);
    const result = await client.predict('/leffa_predict_vt', {
      src_image_path: handle_file(modelBlob),
      ref_image_path: handle_file(garmentBlob),
      ref_acceleration: false,
      step: steps,
      scale: 2.5,
      seed: 42,
      vt_model_type: product.cat === 'k' ? 'dress_code' : 'viton_hd',
      vt_garment_type: product.cat === 'k' ? 'lower_body' : 'upper_body',
      vt_repaint: false,
    });
    const arr = Array.isArray(result.data) ? result.data : [];
    const root = client.config?.root ?? 'https://franciszzj-leffa.hf.space';
    const outUrl = resolveSpaceFileUrl(arr[0], root);
    if (!outUrl) throw new Error('Leffa returned no output image URL');
    const res = await fetch(outUrl, { headers: getHfHeaders() });
    if (!res.ok) throw new Error(`Leffa output fetch failed (${res.status})`);
    return { buffer: Buffer.from(await res.arrayBuffer()), model: 'franciszzj/Leffa' };
  } catch (err) {
    if (product.cat === 't' && !/quota|limit/i.test(String(err))) {
      const idmClient = await Client.connect('yisol/IDM-VTON', opts);
      const result = await idmClient.predict('/tryon', [
        { background: handle_file(modelBlob), layers: [], composite: null },
        handle_file(garmentBlob),
        product.name,
        true,
        false,
        steps,
        42,
      ]);
      const arr = Array.isArray(result.data) ? result.data : [];
      const root = idmClient.config?.root ?? 'https://yisol-idm-vton.hf.space';
      const outUrl = resolveSpaceFileUrl(arr[0], root);
      if (!outUrl) throw new Error('IDM-VTON returned no output image URL');
      const res = await fetch(outUrl, { headers: getHfHeaders() });
      if (!res.ok) throw new Error(`IDM-VTON output fetch failed (${res.status})`);
      return { buffer: Buffer.from(await res.arrayBuffer()), model: 'yisol/IDM-VTON' };
    }
    throw err;
  }
}

function dilateMask(src, w, h, radius) {
  const dst = new Uint8Array(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let on = 0;
      for (let dy = -radius; dy <= radius && !on; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          if (nx >= 0 && nx < w && src[ny * w + nx] > 127) {
            on = 255;
            break;
          }
        }
      }
      dst[y * w + x] = on;
    }
  }
  return dst;
}

function erodeMask(src, w, h, radius) {
  const dst = new Uint8Array(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let all = 255;
      for (let dy = -radius; dy <= radius && all; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) {
          all = 0;
          break;
        }
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w || src[ny * w + nx] <= 127) {
            all = 0;
            break;
          }
        }
      }
      dst[y * w + x] = all;
    }
  }
  return dst;
}

/**
 * Extracts a clean 680x1024 RGBA WebP overlay containing only the changed garment region,
 * keeping the avatar face, hands/accessories, and studio background 100% intact.
 */
async function extractGarmentOverlayWebp(dressedBuf, base680, influencerId, cat) {
  const w = 680;
  const h = 1024;
  const dressed680 = await sharp(dressedBuf)
    .resize(768, 1024, { fit: 'fill' })
    .extract({ left: 44, top: 0, width: w, height: h })
    .ensureAlpha()
    .raw()
    .toBuffer();

  // Flood-fill studio background from outer borders without leaking into light garments over the avatar.
  const bg = [dressed680[0], dressed680[1], dressed680[2]];
  const baseData = base680.data;
  const baseAlpha = base680.alpha;
  const isBg = new Uint8Array(w * h);
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  const push = (idx) => {
    if (visited[idx]) return;
    visited[idx] = 1;
    const p = idx * 4;
    const bgDist = rgbDist(dressed680[p], dressed680[p + 1], dressed680[p + 2], bg[0], bg[1], bg[2]);
    const baseDiff = rgbDist(dressed680[p], dressed680[p + 1], dressed680[p + 2], baseData[p], baseData[p + 1], baseData[p + 2]);
    const isModelPixel = baseAlpha[p + 3] >= 32;
    if (bgDist <= 22 && (!isModelPixel || baseDiff <= 22)) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) push(idx - 1);
    if (x < w - 1) push(idx + 1);
    if (y > 0) push(idx - w);
    if (y < h - 1) push(idx + w);
  }

  const headCutoff = Math.round(h * (influencerId === 'sora' ? 0.175 : 0.165));
  const yMin = cat === 'k' ? Math.round(h * 0.40) : headCutoff;
  const yMax = cat === 'k' ? Math.round(h * 0.89) : Math.round(h * 0.58);

  const mask = new Uint8Array(w * h);
  for (let y = yMin; y < yMax; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (isBg[idx]) continue;
      const p = idx * 4;
      const dist = rgbDist(
        dressed680[p],
        dressed680[p + 1],
        dressed680[p + 2],
        baseData[p],
        baseData[p + 1],
        baseData[p + 2]
      );
      if (dist > 17) mask[idx] = 255;
    }
  }

  // Seal small interior pixels and enclosed holes (e.g. white chest panel over white undershirt)
  const closed = erodeMask(dilateMask(mask, w, h, 3), w, h, 2);
  const exterior = new Uint8Array(w * h);
  const extQueue = new Int32Array(w * h);
  let extHead = 0;
  let extTail = 0;
  const pushExt = (idx) => {
    if (exterior[idx] || closed[idx] > 127) return;
    exterior[idx] = 1;
    extQueue[extTail++] = idx;
  };
  for (let x = 0; x < w; x++) {
    pushExt(yMin * w + x);
    pushExt((yMax - 1) * w + x);
  }
  for (let y = yMin; y < yMax; y++) {
    pushExt(y * w);
    pushExt(y * w + w - 1);
  }
  while (extHead < extTail) {
    const idx = extQueue[extHead++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) pushExt(idx - 1);
    if (x < w - 1) pushExt(idx + 1);
    if (y > yMin) pushExt(idx - w);
    if (y < yMax - 1) pushExt(idx + w);
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (y < yMin || y >= yMax || isBg[idx]) {
        closed[idx] = 0;
      } else if (!exterior[idx]) {
        closed[idx] = 255;
      }
    }
  }

  // Smooth mask boundary for natural blend onto base photo
  const { data: blurredAlpha, info: alphaInfo } = await sharp(Buffer.from(closed), {
    raw: { width: w, height: h, channels: 1 },
  })
    .blur(2.0)
    .raw()
    .toBuffer({ resolveWithObject: true });

  const rgba = Buffer.from(dressed680);
  const stride = alphaInfo.channels;
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4 + 3] = isBg[i] ? 0 : blurredAlpha[i * stride];
  }

  return sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
    .webp({ quality: 90, alphaQuality: 95 })
    .toBuffer();
}

const db = getFirebaseAdminDb();
const snap = await db.collection('studio_products').get();
const allTargets = snap.docs
  .map((d) => d.data().product)
  .filter((p) => p?.source === 'admin' && p.published && ['t', 'k'].includes(p.cat));

const keysArg = parseArg('keys');
const limitArg = Number(parseArg('limit') || '0');
const force = process.argv.includes('--force');
const noCache = process.argv.includes('--no-cache');
const steps = Math.max(30, Math.min(45, Number(parseArg('steps') || '30')));

const priorityRank = new Map(PRIORITY_KEYS.map((k, i) => [k, i]));
allTargets.sort((a, b) => {
  const ra = priorityRank.get(a.key) ?? 9999;
  const rb = priorityRank.get(b.key) ?? 9999;
  if (ra !== rb) return ra - rb;
  return a.key.localeCompare(b.key);
});

const requestedKeys = keysArg ? new Set(keysArg.split(',').map((s) => s.trim()).filter(Boolean)) : null;
const manifest = await readManifest();
const pending = allTargets.filter((p) => {
  if (requestedKeys && !requestedKeys.has(p.key)) return false;
  const influencerId = p.gender === 'female' ? 'sora' : 'marcus';
  return force || !manifest[influencerId]?.[p.key];
});
const queue = limitArg > 0 ? pending.slice(0, limitArg) : pending;

console.log(
  JSON.stringify({
    totalTargets: allTargets.length,
    alreadyBaked: allTargets.length - pending.length,
    queued: queue.length,
    steps,
    hasHfToken: Boolean(process.env.HF_TOKEN?.trim()),
  })
);

const modelInputs = {};
let completed = 0;
let stoppedReason = null;

for (const product of queue) {
  const influencerId = product.gender === 'female' ? 'sora' : 'marcus';
  if (!modelInputs[influencerId]) {
    modelInputs[influencerId] = await prepareModelInput(influencerId);
  }
  const { model768, base680 } = modelInputs[influencerId];

  try {
    const rawCacheDir = path.resolve('.linox-cache', 'avatar-raw', influencerId);
    const rawCachePath = path.join(rawCacheDir, `${product.key}.png`);
    let rawBuffer = null;
    let modelUsed = 'cache:avatar-raw';
    if (!noCache) {
      try {
        rawBuffer = await readFile(rawCachePath);
      } catch {
        rawBuffer = null;
      }
    }
    if (!rawBuffer) {
      const garmentPng = await prepareGarmentBuffer(product);
      const result = await runFreeVirtualTryOn(model768, garmentPng, product, steps);
      rawBuffer = result.buffer;
      modelUsed = result.model;
      await mkdir(rawCacheDir, { recursive: true });
      await writeFile(rawCachePath, rawBuffer);
    }
    const layerWebp = await extractGarmentOverlayWebp(
      rawBuffer,
      base680,
      influencerId,
      product.cat
    );

    const outDir = path.resolve('public', 'assets', 'studio-layers', influencerId);
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, `${product.key}.webp`), layerWebp);

    if (!manifest[influencerId]) manifest[influencerId] = {};
    manifest[influencerId][product.key] = `/assets/studio-layers/${influencerId}/${product.key}.webp`;
    await mkdir(path.dirname(MANIFEST_PATH), { recursive: true });
    await writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2));

    completed++;
    console.log(
      JSON.stringify({
        ok: true,
        completed,
        totalQueued: queue.length,
        key: product.key,
        influencerId,
        model: modelUsed,
        bytes: layerWebp.length,
      })
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ ok: false, key: product.key, influencerId, error: msg }));
    if (/quota|ZeroGPU|limit|429|exceeded/i.test(msg)) {
      stoppedReason = msg;
      break;
    }
  }
}

console.log(
  JSON.stringify({
    done: true,
    completed,
    remaining: Math.max(0, pending.length - completed),
    stoppedReason,
  })
);
process.exit(0);
