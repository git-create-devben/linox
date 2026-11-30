import './studio-runtime.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
const { getFirebaseAdminDb } = await import('../src/lib/firebase-admin.ts');
const { runHfImageTo3DGlb } = await import('../src/lib/hf-studio.ts');
const db = getFirebaseAdminDb();
const snapshot = await db.collection('studio_products').get();
const targets = snapshot.docs.map(doc => doc.data().product).filter(p => p.source === 'admin' && p.published && ['t','k','g'].includes(p.cat));
await mkdir('public/assets/3d/garments', { recursive: true });
await mkdir('.linox-cache', { recursive: true });
function validate(buffer) {
  if (buffer.toString('ascii',0,4) !== 'glTF' || buffer.readUInt32LE(4) !== 2 || buffer.readUInt32LE(8) !== buffer.length) throw new Error('Invalid GLB header or length');
  const json = JSON.parse(buffer.toString('utf8',20,20 + buffer.readUInt32LE(12)));
  if (!json.meshes?.length || !json.accessors?.some(accessor => accessor.type === 'VEC3' && accessor.count > 100)) throw new Error('No usable mesh in GLB');
  return json;
}
let cursor = 0;
let quotaExhausted = false;
const report = [];
async function worker() {
  while (cursor < targets.length && !quotaExhausted) {
    const product = targets[cursor++];
    const file = `public/assets/3d/garments/${product.key}.glb`;
    const url = `/assets/3d/garments/${product.key}.glb`;
    console.log(`START ${cursor}/${targets.length} ${product.key}`);
    try {
      let buffer;
      try { buffer = await readFile(file); validate(buffer); } catch {
        const source = product.assets?.cutoutUrl ?? product.imageUrl;
        if (!source?.startsWith('/assets/')) throw new Error('Generation requires a local garment image');
        const result = await runHfImageTo3DGlb(await readFile(`public${source}`));
        buffer = result.buffer;
        validate(buffer);
        await writeFile(file, buffer);
      }
      const ref = db.doc(`studio_products/${product.key}`);
      await ref.update({ 'product.assets.glbUrl': url, 'product.model3d.glbUrl': url, 'product.processing.generateGlb': true, 'product.updatedAt': new Date().toISOString() });
      report.push({ key: product.key, ok: true, url, bytes: buffer.length });
      console.log(`READY ${product.key} ${buffer.length} bytes`);
    } catch (error) {
      report.push({ key: product.key, ok: false, error: error.message });
      console.log(`FAILED ${product.key}: ${error.message}`);
      if (/quota|runs limit|daily limit/i.test(error.message)) quotaExhausted = true;
    }
    await writeFile('.linox-cache/glb-generation-report.json', JSON.stringify(report, null, 2));
  }
}
await Promise.all([worker(),worker()]);
console.log(JSON.stringify({total:targets.length,ready:report.filter(row=>row.ok).length,failed:report.filter(row=>!row.ok).length,pending:targets.length-report.length}));
process.exit(report.some(row=>!row.ok) ? 1 : 0);
