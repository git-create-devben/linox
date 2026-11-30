import * as THREE from 'three';

/** Reusable closed-volume previews. These are approximate patterns, not fitted avatar skins. */
export function garmentPattern(name, category) {
  if (category === 'k') return /short|jort/i.test(name) ? 'shorts' : 'trousers';
  if (/tank|ribbed.*vest/i.test(name)) return 'tank';
  if (/hood|jacket|varsity|zip/i.test(name)) return 'jacket';
  return /crop/i.test(name) ? 'crop' : 'tee';
}

export function createGarmentGeometry(pattern) {
  let outline;
  if (pattern === 'shorts' || pattern === 'trousers') {
    const hem = pattern === 'shorts' ? -0.36 : -0.83;
    outline = [[-.43,.6],[.43,.6],[.46,.32],[.48,hem],[.06,hem],[.035,-.03],[-.035,-.03],[-.06,hem],[-.48,hem],[-.46,.32]];
  } else {
    const crop = pattern === 'crop', tank = pattern === 'tank', jacket = pattern === 'jacket';
    const hem = crop ? -.36 : -.65;
    const outer = jacket ? .94 : .80;
    const cuff = jacket ? -.48 : .27;
    outline = tank
      ? [[-.35,.63],[-.2,.68],[-.13,.51],[0,.46],[.13,.51],[.2,.68],[.35,.63],[.31,.28],[.43,hem],[-.43,hem],[-.31,.28]]
      : [[-.46,.62],[-.19,.7],[-.13,.645],[0,.63],[.13,.645],[.19,.7],[.46,.62],[outer,cuff],[outer-.17,cuff-.10],[.42,.28],[.43,hem],[-.43,hem],[-.42,.28],[-outer+.17,cuff-.10],[-outer,cuff]];
  }
  const contour = outline.map(([x,y]) => new THREE.Vector2(x,y));
  if (!THREE.ShapeUtils.isClockWise(contour)) contour.reverse();
  const faces = THREE.ShapeUtils.triangulateShape(contour, []);
  const positions=[], uvs=[], groups=[];
  const xs=contour.map(p=>p.x), ys=contour.map(p=>p.y);
  const minX=Math.min(...xs), maxX=Math.max(...xs), minY=Math.min(...ys), maxY=Math.max(...ys);
  const depth = (x,y) => .06 + .075 * Math.max(0, 1-(x/.6)**2);
  function vertex(p, side) {
    positions.push(p.x,p.y,side*depth(p.x,p.y));
    uvs.push(side > 0 ? (p.x-minX)/(maxX-minX) : 1-(p.x-minX)/(maxX-minX), 1-(p.y-minY)/(maxY-minY));
  }
  function triangle(a,b,c,side,steps=2) {
    if (steps) {
      const ab=a.clone().add(b).multiplyScalar(.5), bc=b.clone().add(c).multiplyScalar(.5), ca=c.clone().add(a).multiplyScalar(.5);
      triangle(a,ab,ca,side,steps-1); triangle(ab,b,bc,side,steps-1); triangle(ca,bc,c,side,steps-1); triangle(ab,bc,ca,side,steps-1);
    } else { for(const p of side>0 ? [a,b,c] : [c,b,a]) vertex(p,side); }
  }
  for (const side of [1,-1]) {
    const start=positions.length/3;
    for(const [a,b,c] of faces) triangle(contour[a],contour[b],contour[c],side);
    groups.push({start,count:positions.length/3-start,materialIndex:side>0?0:1});
  }
  const start=positions.length/3;
  for(let i=0;i<contour.length;i++) {
    const a=contour[i], b=contour[(i+1)%contour.length];
    for(const [p,side] of [[a,1],[a,-1],[b,1],[b,1],[a,-1],[b,-1]]) vertex(p,side);
  }
  groups.push({start,count:positions.length/3-start,materialIndex:2});
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  geometry.computeVertexNormals();
  // Smooth the bowed cloth panels without softening the separate seam wall.
  const normals = geometry.getAttribute('normal');
  for (const group of groups.slice(0, 2)) {
    const side = group.materialIndex === 0 ? 1 : -1;
    for (let i = group.start; i < group.start + group.count; i++) {
      const x = positions[i * 3];
      const slope = Math.abs(x) < .6 ? -.15 * x / .36 : 0;
      const normal = new THREE.Vector3(-slope, 0, side).normalize();
      normals.setXYZ(i, normal.x, normal.y, normal.z);
    }
  }
  for(const g of groups) geometry.addGroup(g.start,g.count,g.materialIndex);
  geometry.computeBoundingBox();
  return geometry;
}

/** Encode standard glTF 2.0 with embedded JPEG textures; no browser, GPU, AI or exporter shim. */
export function encodeGarmentGlb(geometry, textures, color, extras={}) {
  const chunks=[], views=[], accessors=[];
  let byteLength=0;
  function append(bytes,target) {
    const data=Buffer.from(bytes); const padded=Buffer.alloc(Math.ceil(data.length/4)*4); data.copy(padded);
    const index=views.length; views.push({buffer:0,byteOffset:byteLength,byteLength:data.length,...(target?{target}:{})});
    chunks.push(padded); byteLength+=padded.length; return index;
  }
  for(const [attribute,type] of [['position','VEC3'],['normal','VEC3'],['uv','VEC2']]) {
    const attr=geometry.getAttribute(attribute), index=append(Buffer.from(attr.array.buffer,attr.array.byteOffset,attr.array.byteLength),34962);
    accessors.push({bufferView:index,componentType:5126,count:attr.count,type,...(attribute==='position'?{min:geometry.boundingBox.min.toArray(),max:geometry.boundingBox.max.toArray()}: {})});
  }
  const images=textures.map(bytes=>({bufferView:append(bytes),mimeType:'image/jpeg'}));
  const rgb=new THREE.Color(color).toArray();
  const json={asset:{version:'2.0',generator:'LINØX local garment patterns v1'},scene:0,scenes:[{nodes:[0]}],
    nodes:[{mesh:0,name:'Local garment preview'}],meshes:[{primitives:geometry.groups.map(g=>({attributes:{POSITION:0,NORMAL:1,TEXCOORD_0:2},mode:4,material:g.materialIndex,
      indices:(()=>{const values=Uint32Array.from({length:g.count},(_,i)=>g.start+i);const idx=accessors.length;accessors.push({bufferView:append(Buffer.from(values.buffer),34963),componentType:5125,count:g.count,type:'SCALAR'});return idx;})()}))}],
    materials:[0,1].map(index=>({name:index?'Back artwork':'Front artwork',doubleSided:true,pbrMetallicRoughness:{baseColorTexture:{index},metallicFactor:0,roughnessFactor:.9}})).concat([{name:'Fabric seams',doubleSided:true,pbrMetallicRoughness:{baseColorFactor:[...rgb,1],metallicFactor:0,roughnessFactor:.9}}]),
    textures:images.map((_,source)=>({sampler:0,source})),samplers:[{magFilter:9729,minFilter:9987,wrapS:33071,wrapT:33071}],images,
    buffers:[{byteLength}],bufferViews:views,accessors,extras:{...extras,approximate:true,rigged:false}};
  const raw=Buffer.from(JSON.stringify(json));const meta=Buffer.alloc(Math.ceil(raw.length/4)*4,0x20);raw.copy(meta);
  const bin=Buffer.concat(chunks);const out=Buffer.alloc(12+8+meta.length+8+bin.length);
  out.write('glTF');out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);out.writeUInt32LE(meta.length,12);out.writeUInt32LE(0x4e4f534a,16);meta.copy(out,20);
  const offset=20+meta.length;out.writeUInt32LE(bin.length,offset);out.writeUInt32LE(0x004e4942,offset+4);bin.copy(out,offset+8);return out;
}
