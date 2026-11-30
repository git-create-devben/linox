import './studio-runtime.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import sharp from 'sharp';

function rgbDist(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Strips solid white backgrounds from flat-lay garment crops via perimeter 4-connected BFS,
 * clears enclosed white hanger pockets, and anti-aliases foreground edges against white halos.
 */
export async function removeWhiteBackground(inputBuf, { tight = false } = {}) {
  const { data, info } = await sharp(inputBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const threshold = tight ? 14 : 22;
  const bgMask = new Uint8Array(w * h);
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) {
        const idx = y * w + x;
        bgMask[idx] = 1;
        visited[idx] = 1;
      }
    }
  }

  const pushIfBg = (idx) => {
    if (visited[idx]) return;
    visited[idx] = 1;
    const p = idx * 4;
    if (rgbDist(data[p], data[p + 1], data[p + 2], 255, 255, 255) <= threshold) {
      bgMask[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 2; x < w - 2; x++) {
    pushIfBg(2 * w + x);
    pushIfBg((h - 3) * w + x);
  }
  for (let y = 2; y < h - 2; y++) {
    pushIfBg(y * w + 2);
    pushIfBg(y * w + (w - 3));
  }
  // Also seed the enclosed white triangle inside the hanger arms (y = 75..115, center x)
  for (let y = 75; y <= 115; y += 5) {
    for (let x = Math.round(w * 0.42); x <= Math.round(w * 0.58); x += 5) {
      const idx = y * w + x;
      const p = idx * 4;
      if (data[p] >= 246 && data[p + 1] >= 246 && data[p + 2] >= 246) {
        pushIfBg(idx);
      }
    }
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 2) pushIfBg(idx - 1);
    if (x < w - 3) pushIfBg(idx + 1);
    if (y > 2) pushIfBg(idx - w);
    if (y < h - 3) pushIfBg(idx + w);
  }

  for (let i = 0; i < w * h; i++) {
    if (bgMask[i]) data[i * 4 + 3] = 0;
  }

  // Gentle 1px edge anti-aliasing on foreground pixels touching transparent background
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      if (bgMask[i]) continue;
      if (bgMask[i - 1] || bgMask[i + 1] || bgMask[i - w] || bgMask[i + w]) {
        const p = i * 4;
        const d = rgbDist(data[p], data[p + 1], data[p + 2], 255, 255, 255);
        if (d < threshold + 16) {
          data[p + 3] = Math.max(0, Math.min(255, Math.round(((d - threshold) / 16) * 220)));
        }
      }
    }
  }

  return sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .webp({ quality: 96, alphaQuality: 100 })
    .toBuffer();
}

const specs = [
  ['mens-soft-pink', 'LINØX Plain Body-Hug Tee', 'Soft Pink', '#e5b5c5', 'male'],
  ['womens-white', 'LINØX Body-Hug Crop Top', 'Crisp White', '#f5f5f3', 'female'],
  ['womens-black', 'LINØX Body-Hug Crop Top', 'Jet Black', '#191919', 'female'],
  ['womens-ash-grey', 'LINØX Body-Hug Crop Top', 'Washed Ash Grey', '#929493', 'female'],
  ['womens-soft-pink', 'LINØX Body-Hug Crop Top', 'Soft Pink', '#e5b5c5', 'female'],
];

if (process.argv.includes('--clean-only')) {
  for (const [key] of specs) {
    for (const face of ['front', 'back']) {
      const file = `public/assets/drop/body-hug/${key}-${face}.webp`;
      const cleaned = await removeWhiteBackground(await readFile(file), { tight: key === 'womens-white' });
      await writeFile(file, cleaned);
    }
  }
  console.log('Cleaned backgrounds on 10 body-hug WebPs.');
  process.exit(0);
}

const { getFirebaseAdminDb } = await import('../src/lib/firebase-admin.ts');
const { normalizeStudioProduct } = await import('../src/lib/studio-types.ts');
const db = getFirebaseAdminDb();
await mkdir('public/assets/drop/body-hug', { recursive: true });
const timestamp = new Date().toISOString();
const entries = [];
for (const [index, [key, name, label, swatch, gender]] of specs.entries()) {
  const source = `tmp/pdfs/new-lookbook/source-${String(index).padStart(3, '0')}.png`;
  const images = {};
  for (const [face, top, height] of [['front', 155, 600], ['back', 780, 610]]) {
    const url = `/assets/drop/body-hug/${key}-${face}.webp`;
    const cropped = await sharp(source).extract({ left: 140, top, width: 445, height }).png().toBuffer();
    const cleaned = await removeWhiteBackground(cropped, { tight: key === 'womens-white' });
    await writeFile(`public${url}`, cleaned);
    images[face] = url;
  }
  entries.push({ key: `linox-body-hug-${key}`, name, label, swatch, gender, ...images });
}
const homeRef = db.doc('site/homepage');
const home = (await homeRef.get()).data();
const studio = await db.collection('studio_products').get();
await mkdir('.backups/clothing-catalog', { recursive: true });
await writeFile(`.backups/clothing-catalog/body-hug-${Date.now()}.json`, JSON.stringify({ homepage: home, studio: studio.docs.map(d => ({ id: d.id, ...d.data() })) }, null, 2));
if (!process.argv.includes('--apply')) { console.log(JSON.stringify({ dryRun: true, entries })); process.exit(0); }
await db.runTransaction(async tx => {
  const current = (await tx.get(homeRef)).data();
  const existingStudio = await tx.get(db.collection('studio_products'));
  const byId = new Map(existingStudio.docs.map(d => [d.id, d.data()]));
  const items = [...current.railCategories.shirts.items];
  for (const gender of ['male', 'female']) {
    const colors = entries.filter(e => e.gender === gender);
    const existing = items.findIndex(item => item.imageUrl === colors[0].front);
    const next = { ...(existing >= 0 ? items[existing] : { price: '₦0', spriteIndex: 0 }), name: colors[0].name,
      imageUrl: colors[0].front, backImageUrl: colors[0].back,
      colorways: colors.map(e => ({ key: e.key, label: e.label, swatch: e.swatch, imageUrl: e.front, backImageUrl: e.back })) };
    if (existing >= 0) items[existing] = next; else items.push(next);
  }
  tx.update(homeRef, { 'railCategories.shirts.items': items, updatedAt: timestamp });
  for (const e of entries) {
    if (byId.has(e.key)) continue;
    const product = normalizeStudioProduct({ key: e.key, name: `${e.name} — ${e.label}`, cat: 't', gender: e.gender,
      price: 0, store: 'linox', storeLabel: 'LINØX', c: 0, r: 0, imageUrl: e.front,
      tags: ['casual', 'fitted'], model3d: { style: 'tshirt', color: e.swatch, fabric: 'cotton', swatches: [e.swatch] },
      source: 'admin', published: true, budgetEligible: true, maxBudgetTier: 600000, garmentPhotoType: 'flat-lay',
      assets: { originalUrl: e.front, cutoutUrl: e.front, thumbUrl: e.front, overrides: { cutout: true }, spinFrames: [
        { angleDeg: 0, url: e.front, kind: 'garment', source: 'uploaded' }, { angleDeg: 180, url: e.back, kind: 'garment', source: 'uploaded' }] },
      createdAt: timestamp, updatedAt: timestamp });
    tx.set(db.doc(`studio_products/${e.key}`), JSON.parse(JSON.stringify({ order: -100 - entries.indexOf(e), product })));
  }
});
const saved = (await homeRef.get()).data();
const check = await db.collection('studio_products').get();
console.log(JSON.stringify({ saved: true, shirts: saved.railCategories.shirts.items.filter(i => i.imageUrl?.includes('/body-hug/')).map(i => ({ name: i.name, colors: i.colorways.length })), studioAdded: check.docs.filter(d => d.id.startsWith('linox-body-hug-')).length }));
process.exit(0);
