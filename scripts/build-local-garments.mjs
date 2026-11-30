import './studio-runtime.mjs';
import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { createGarmentGeometry, encodeGarmentGlb, garmentPattern } from './local-garment-mesh.mjs';
const { getFirebaseAdminDb } = await import('../src/lib/firebase-admin.ts');
const db=getFirebaseAdminDb();
const snapshot=await db.collection('studio_products').get();
const targets=snapshot.docs.filter(d=>{const p=d.data().product;return p.source==='admin'&&p.published&&['t','k'].includes(p.cat);});
await mkdir('public/assets/3d/local',{recursive:true});
await mkdir('.backups/clothing-catalog',{recursive:true});
if(process.argv.includes('--apply')) await writeFile(`.backups/clothing-catalog/local-glb-${Date.now()}.json`,JSON.stringify(targets.map(d=>({id:d.id,...d.data()})),null,2));
const BODY_HUG_CROPS = [
  [/\/body-hug\/mens-.*-front/, { left: 24, top: 105, width: 391, height: 461 }],
  [/\/body-hug\/mens-.*-back/, { left: 25, top: 103, width: 390, height: 467 }],
  [/\/body-hug\/womens-.*-front/, { left: 16, top: 143, width: 408, height: 332 }],
  [/\/body-hug\/womens-.*-back/, { left: 25, top: 103, width: 390, height: 333 }],
];
async function artwork(url, bgColor = '#d6d9da') {
  if(!url?.startsWith('/assets/')||url.includes('..')) throw new Error(`Expected local garment asset: ${url}`);
  const input=await readFile(`public${url}`);
  const bodyHugCrop = BODY_HUG_CROPS.find(([pattern]) => pattern.test(url))?.[1];
  if (bodyHugCrop) return sharp(input).extract(bodyHugCrop).flatten({background:bgColor}).resize(512,512,{fit:'fill'}).jpeg({quality:90}).toBuffer();
  const {data,info}=await sharp(input).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const rows=Array(info.height).fill(0);
  for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++) {
    const i=(y*info.width+x)*4;
    if(data[i+3]>100&&Math.min(data[i],data[i+1],data[i+2])<240) rows[y]++;
  }
  const threshold=Math.max(...rows)*.28;
  const top=rows.findIndex(n=>n>threshold), bottom=rows.findLastIndex(n=>n>threshold);
  const crop=top>=0&&bottom>top?{left:0,top,width:info.width,height:bottom-top+1}:{left:0,top:0,width:info.width,height:info.height};
  return sharp(input).extract(crop).flatten({background:'#d6d9da'}).resize(512,512,{fit:'fill'}).jpeg({quality:90}).toBuffer();
}
const report=[];
for(const doc of targets) {
  const p=doc.data().product;
  const source=p.assets?.cutoutUrl??p.imageUrl??p.img;
  const back=p.assets?.spinFrames?.find(f=>f.angleDeg===180)?.url;
  // Do not pretend an unseen back was reconstructed. Plain fabric is used when no back is supplied.
  const fabricBg = p.model3d?.color ?? '#d6d9da';
  const front=await artwork(source, fabricBg);
  const backTexture=back?await artwork(back, fabricBg):await sharp({create:{width:32,height:32,channels:3,background:p.model3d?.color??'#30343a'}}).jpeg({quality:90}).toBuffer();
  const pattern=garmentPattern(p.name,p.cat), geometry=createGarmentGeometry(pattern);
  const binary=encodeGarmentGlb(geometry,[front,backTexture],p.model3d?.color??'#30343a',{productKey:p.key,pattern,backArtwork:!!back});
  geometry.dispose();
  const hash=createHash('sha256').update(binary).digest('hex').slice(0,12);
  const url=`/assets/3d/local/${p.key}.${hash}.glb`;
  await writeFile(`public${url}`,binary);
  if(process.argv.includes('--apply')) await doc.ref.update({'product.assets.glbUrl':url,'product.model3d.glbUrl':url,'product.processing.generateGlb':false,'product.updatedAt':new Date().toISOString()});
  report.push({key:p.key,pattern,url,bytes:binary.length,backArtwork:!!back});
}
await writeFile('public/assets/3d/local/manifest.json',JSON.stringify({generator:'LINØX local garment patterns v1',approximate:true,rigged:false,products:report},null,2));
const activeFiles = new Set(report.map(p => p.url.split('/').pop()));
const existingFiles = await readdir('public/assets/3d/local');
let pruned = 0;
for (const file of existingFiles) {
  if (file.endsWith('.glb') && !activeFiles.has(file)) {
    await unlink(`public/assets/3d/local/${file}`);
    pruned++;
  }
}
console.log(JSON.stringify({saved:process.argv.includes('--apply'),models:report.length,pruned,totalBytes:report.reduce((n,p)=>n+p.bytes,0),largestBytes:Math.max(...report.map(p=>p.bytes)),patterns:[...new Set(report.map(p=>p.pattern))]}));
process.exit(0);
