import { expect, it } from 'vitest';
// The build-time module is plain ESM so Node can run it before deployment.
import { createGarmentGeometry, encodeGarmentGlb, garmentPattern } from '../../../scripts/local-garment-mesh.mjs';

it('exports bounded real-volume patterns with finite coordinates and legal indices', () => {
  for (const pattern of ['tee','crop','tank','jacket','shorts','trousers']) {
    const geometry = createGarmentGeometry(pattern);
    const p = geometry.getAttribute('position');
    expect([...p.array].every(Number.isFinite)).toBe(true);
    expect(geometry.boundingBox!.max.z - geometry.boundingBox!.min.z).toBeGreaterThan(.1);
    const jpeg = Buffer.from([0xff,0xd8,0xff,0xd9]);
    const bytes = encodeGarmentGlb(geometry, [jpeg,jpeg], '#333333');
    expect(bytes.toString('ascii',0,4)).toBe('glTF');
    expect(bytes.readUInt32LE(8)).toBe(bytes.length);
    const json = JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
    expect(json.extras).toMatchObject({approximate:true,rigged:false});
    expect(json.images).toHaveLength(2);
    const binaryStart = 28 + bytes.readUInt32LE(12);
    for(const primitive of json.meshes[0].primitives) {
      const accessor=json.accessors[primitive.indices], view=json.bufferViews[accessor.bufferView];
      for(let index=0;index<accessor.count;index++) expect(bytes.readUInt32LE(binaryStart+view.byteOffset+index*4)).toBeLessThan(p.count);
    }
    for(const view of json.bufferViews) {
      expect(view.byteOffset%4).toBe(0);
      expect(view.byteOffset+view.byteLength).toBeLessThanOrEqual(json.buffers[0].byteLength);
    }
    geometry.dispose();
  }
});
it('chooses shorter cuts and sleeveless patterns from catalog descriptors', () => {
  expect(garmentPattern('Body-Hug Crop Top','t')).toBe('crop');
  expect(garmentPattern('Graphic Rib Tank','t')).toBe('tank');
  expect(garmentPattern('Camo Jorts','k')).toBe('shorts');
  expect(garmentPattern('Technical Long Trousers','k')).toBe('trousers');
});
