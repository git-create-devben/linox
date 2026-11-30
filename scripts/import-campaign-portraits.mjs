import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import sharp from 'sharp';
import { registerHooks } from 'node:module';

// Match bundler resolution for the shared data modules when running directly in Node.
registerHooks({ resolve(specifier, context, nextResolve) {
  try { return nextResolve(specifier, context); } catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND' || !specifier.startsWith('.')) throw error;
    return nextResolve(`${specifier}.ts`, context);
  }
} });
const { CAMPAIGN_LOOKS, buildCampaignCatalog } = await import('../src/lib/campaign-looks.ts');
const { NEW_ARRIVALS, arrivalImage } = await import('../src/lib/new-arrivals.ts');

// Node 22.18+ supports the shared TypeScript data module without another runner.
process.loadEnvFile('.env.local');
const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const credential = process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY
  ? cert({ projectId, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n') })
  : applicationDefault();
const db = getFirestore(initializeApp({ projectId, credential }), process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID || 'linox');
const ref = db.doc('site/homepage');

// Never publish broken URLs or dimensions that would distort the photos.
for (const look of CAMPAIGN_LOOKS) {
  const image = await readFile(resolve('public', `.${look.image1080}`));
  const meta = await sharp(image).metadata();
  if (!meta.hasAlpha || meta.width !== look.imageWidth || meta.height !== look.imageHeight) {
    throw new Error(`Unexpected campaign asset dimensions or transparency: ${look.key}`);
  }
  for (const piece of look.outfitPieces ?? []) {
    const productImage = await sharp(await readFile(resolve('public', `.${piece.image}`))).metadata();
    if (!productImage.width || !productImage.height) throw new Error(`Missing garment image: ${piece.name}`);
  }
}

for (const item of NEW_ARRIVALS) {
  for (const face of ['front', 'back']) {
    await sharp(await readFile(resolve('public', `.${arrivalImage(item.key, face)}`))).metadata();
  }
}

const snapshot = await ref.get();
if (!snapshot.exists) throw new Error('Homepage document does not exist; refusing to replace it with a partial config.');
const backupDir = resolve('.backups/photo-hero');
await mkdir(backupDir, { recursive: true });
await writeFile(resolve(backupDir, `homepage-${Date.now()}.json`), JSON.stringify(snapshot.data(), null, 2));

if (!process.argv.includes('--apply')) {
  console.log(`Ready to activate exactly ${CAMPAIGN_LOOKS.length} campaign looks. Pass --apply to update the homepage.`);
} else {
  const assetOrigin = process.argv.find((arg) => arg.startsWith('--assets-origin='))?.slice('--assets-origin='.length);
  if (!assetOrigin || new URL(assetOrigin).protocol !== 'https:') {
    throw new Error('Pass --assets-origin=https://your-deployed-site after deploying the code and public assets.');
  }
  for (const look of CAMPAIGN_LOOKS) {
    const response = await fetch(new URL(look.image1080, assetOrigin));
    if (!response.ok) throw new Error(`Campaign photo is not deployed: ${look.key}`);
    const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    if (meta.width !== look.imageWidth || meta.height !== look.imageHeight) {
      throw new Error(`Deployed campaign photo does not match: ${look.key}`);
    }
    for (const piece of look.outfitPieces ?? []) {
      const garmentResponse = await fetch(new URL(piece.image, assetOrigin));
      if (!garmentResponse.ok) throw new Error(`Garment image is not deployed: ${piece.name}`);
      await sharp(Buffer.from(await garmentResponse.arrayBuffer())).metadata();
    }
  }
  for (const item of NEW_ARRIVALS) {
    for (const face of ['front', 'back']) {
      const response = await fetch(new URL(arrivalImage(item.key, face), assetOrigin));
      if (!response.ok) throw new Error(`Arrival artwork is not deployed: ${item.key} ${face}`);
      await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    }
  }
  await db.runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data();
    if (!current || !Array.isArray(current.looks)) throw new Error('Homepage looks are unavailable.');
    tx.update(ref, {
      ...buildCampaignCatalog(current.looks, current.runwayProducts ?? {}, current.railCategories),
      'hero.subtitle': 'Six looks. The street edit. Discover the details.',
      updatedAt: new Date().toISOString(),
    });
  });
  console.log('Activated six campaign looks; archived legacy look data in the backup and preserved products and prices.');
}
