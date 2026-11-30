import './studio-runtime.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
const { getFirebaseAdminDb } = await import('../src/lib/firebase-admin.ts');
const { buildCampaignCatalog } = await import('../src/lib/campaign-looks.ts');
const { NEW_ARRIVALS, NEW_ARRIVAL_PRODUCTS } = await import('../src/lib/new-arrivals.ts');
const { normalizeStudioProduct } = await import('../src/lib/studio-types.ts');
const db = getFirebaseAdminDb();
const homeRef = db.doc('site/homepage');
const homeSnap = await homeRef.get();
if (!homeSnap.exists) throw new Error('Homepage catalog missing.');
const original = homeSnap.data();
const studioSnap = await db.collection('studio_products').get();
await mkdir('.backups/clothing-catalog', { recursive: true });
await writeFile(`.backups/clothing-catalog/before-${Date.now()}.json`, JSON.stringify({ homepage: original, studio: studioSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })) }, null, 2));
const campaign = buildCampaignCatalog(original.looks, original.runwayProducts, original.railCategories);
const records = new Map(studioSnap.docs.map(doc => [doc.id, doc.data()]));
const timestamp = new Date().toISOString();
let order = Math.min(0, ...[...records.values()].map(doc => doc.order ?? 0));
const descriptors = [];
for (const product of Object.values(campaign.runwayProducts)) {
  if (NEW_ARRIVAL_PRODUCTS[product.id] || /bucket hat/i.test(product.name)) continue;
  descriptors.push({ key: product.id, name: product.name, price: product.price, image: product.image, cat: /jorts|jeans|trousers/i.test(product.name) ? 'k' : /crossbody|bag/i.test(product.name) ? 'g' : 't' });
}
for (const [category, data] of Object.entries(campaign.railCategories)) {
  for (const item of data.items) for (const color of item.colorways?.length ? item.colorways : [{ imageUrl: item.imageUrl, backImageUrl: item.backImageUrl, label: '' }]) {
    if (!color.imageUrl) continue;
    descriptors.push({ key: `linox-${color.imageUrl.split('/').pop().replace(/\.[^.]+$/, '')}`, name: `${item.name}${color.label ? ` — ${color.label}` : ''}`, price: Number(item.price.replace(/[^\d.]/g, '')) || 0, image: color.imageUrl, back: color.backImageUrl, cat: ['trousers', 'jorts'].includes(category) ? 'k' : 't' });
  }
}
await mkdir('public/assets/new-arrivals/studio', { recursive: true });
for (const item of NEW_ARRIVALS) {
  for (const part of ['jacket', 'bottom']) {
    const images = {};
    for (const face of ['front', 'back']) {
      const source = `public/assets/new-arrivals/${item.key}-${face}.webp`;
      const metadata = await sharp(source).metadata();
      const split = item.family === 'short' ? 320 : item.family === 'long' ? 310 : 400;
      const top = part === 'jacket' ? 0 : split;
      const height = part === 'jacket' ? split : metadata.height - split;
      const path = `/assets/new-arrivals/studio/${item.key}-${part}-${face}.webp`;
      await sharp(source).extract({ left: 0, top, width: metadata.width, height }).webp({ quality: 95 }).toFile(`public${path}`);
      images[face] = path;
    }
    descriptors.push({ key: `linox-tracksuit-${item.key}-${part}`, name: `${item.name.replace('Tracksuit', part === 'jacket' ? 'Jacket' : item.family === 'short' ? 'Shorts' : 'Trousers')} — ${item.color}`, cat: part === 'jacket' ? 't' : 'k', image: images.front, back: images.back, price: 0 });
  }
}
let added = 0;
for (const descriptor of descriptors) {
  const existing = [...records.values()].find(doc => (doc.product.imageUrl ?? doc.product.img ?? doc.product.assets?.cutoutUrl) === descriptor.image || doc.product.key === descriptor.key);
  if (existing) continue;
  const product = normalizeStudioProduct({
    key: descriptor.key, name: descriptor.name, cat: descriptor.cat, gender: /women/i.test(descriptor.name) ? 'female' : 'male',
    price: descriptor.price, store: 'linox', storeLabel: 'LINØX', c: 0, r: 0,
    imageUrl: descriptor.image, garmentPhotoType: 'flat-lay', tags: ['street', /tracksuit|technical/i.test(descriptor.name) ? 'technical' : 'casual'],
    model3d: { style: descriptor.cat === 'k' ? 'wide-pant' : descriptor.cat === 'g' ? 'crossbody' : 'tshirt', color: '#30343A', fabric: 'cotton', swatches: ['#30343A'] },
    source: 'admin', published: true, budgetEligible: true, maxBudgetTier: 600000,
    assets: { originalUrl: descriptor.image, cutoutUrl: descriptor.image, thumbUrl: descriptor.image,
      spinFrames: [{ angleDeg: 0, url: descriptor.image, kind: 'garment', source: 'uploaded' }, ...(descriptor.back ? [{ angleDeg: 180, url: descriptor.back, kind: 'garment', source: 'uploaded' }] : [])], overrides: { cutout: true } },
    createdAt: timestamp, updatedAt: timestamp,
  });
  records.set(product.key, { order: --order, product }); added++;
}
for (const [id, record] of records) records.set(id, { ...record, product: normalizeStudioProduct(record.product) });
// Every URL is backed by a real local file before records can be published.
for (const { product } of records.values()) {
  const url = product.imageUrl;
  if (url?.startsWith('/assets/')) await readFile(resolve('public', `.${url}`));
}
if (!process.argv.includes('--apply')) { console.log(JSON.stringify({ dryRun: true, added, studioCount: records.size, homeProducts: Object.keys(campaign.runwayProducts).length })); }
else {
  await db.runTransaction(async tx => {
    const currentHome = (await tx.get(homeRef)).data();
    const currentStudio = await tx.get(db.collection('studio_products'));
    const currentById = new Map(currentStudio.docs.map(doc => [doc.id, doc.data()]));
    tx.update(homeRef, { ...buildCampaignCatalog(currentHome.looks, currentHome.runwayProducts, currentHome.railCategories), 'hero.subtitle': 'Six looks. The street edit. Discover the details.', updatedAt: timestamp });
    for (const [key, record] of records) {
      const current = currentById.get(key);
      const next = current ? { ...current, product: normalizeStudioProduct(current.product) } : record;
      tx.set(db.doc(`studio_products/${key}`), JSON.parse(JSON.stringify(next)));
    }
  });
  const home = (await homeRef.get()).data();
  const saved = await db.collection('studio_products').get();
  console.log(JSON.stringify({ saved: true, added, homepageLooks: home.looks.length, homepageProducts: Object.keys(home.runwayProducts).length, studioCount: saved.size, malformed: saved.docs.filter(doc => !Array.isArray(doc.data().product.tags) || !doc.data().product.model3d).length }));
}
process.exit(0);
