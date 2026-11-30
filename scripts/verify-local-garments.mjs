import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const manifest=JSON.parse(await readFile('public/assets/3d/local/manifest.json','utf8'));
if(!manifest.products?.length) throw new Error('Local garment manifest is empty');
const expectedFiles = new Set();
for(const product of manifest.products) {
  if(!/^\/assets\/3d\/local\/[a-z0-9-]+\.[a-f0-9]{12}\.glb$/.test(product.url)) throw new Error(`Invalid asset URL: ${product.url}`);
  expectedFiles.add(product.url.split('/').pop());
  const binary=await readFile(`public${product.url}`);
  if(binary.toString('ascii',0,4)!=='glTF'||binary.readUInt32LE(4)!==2||binary.readUInt32LE(8)!==binary.length) throw new Error(`Invalid GLB: ${product.key}`);
  const hash=createHash('sha256').update(binary).digest('hex').slice(0,12);
  if(!product.url.endsWith(`.${hash}.glb`)) throw new Error(`Asset content hash mismatch: ${product.key}`);
  const json=JSON.parse(binary.toString('utf8',20,20+binary.readUInt32LE(12)));
  if(!json.meshes?.length||!json.images?.length) throw new Error(`Missing mesh or artwork: ${product.key}`);
}
const diskFiles = (await readdir('public/assets/3d/local')).filter(name => name.endsWith('.glb'));
const staleFiles = diskFiles.filter(name => !expectedFiles.has(name));
if (staleFiles.length) throw new Error(`Unreferenced local GLB files on disk: ${staleFiles.join(', ')}`);
console.log(`Verified ${manifest.products.length} deployable local garment GLBs.`);
