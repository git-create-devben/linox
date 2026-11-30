import { describe, expect, it } from 'vitest';
import { normalizeStudioProduct, type StudioProduct } from '../studio-types';

describe('legacy imported studio products', () => {
  it('repairs the missing fields that crashed recommendation sorting and product cards', () => {
    const imported = { key: 'old-import', name: 'Tee', cat: 't', price: 0, img: '/assets/tee.webp', col: '#112233', assets: { spinFrames: [] } } as unknown as StudioProduct;
    const result = normalizeStudioProduct(imported);
    expect(result.tags.includes('minimal')).toBe(false);
    expect(result.model3d.color).toBe('#112233');
    expect(result.imageUrl).toBe('/assets/tee.webp');
    expect(result.storeLabel).toBe('LINØX');
    expect(result.assets.overrides).toEqual({});
    expect(result.processing.status).toBe('ready');
  });
  it('preserves admin prices, GLB overrides, availability and valid tags', () => {
    const imported = { key: 'tee', name: 'Tee', cat: 't', price: 50000, published: false, tags: [' street ', null], model3d: { style: 'oversized', color: '#000000', fabric: 'cotton', swatches: ['#000000'] }, assets: { glbUrl: '/assets/tee.glb', overrides: { glb: true }, spinFrames: [] } } as unknown as StudioProduct;
    const result = normalizeStudioProduct(imported);
    expect(result.price).toBe(50000);
    expect(result.published).toBe(false);
    expect(result.tags).toEqual(['street']);
    expect(result.assets.glbUrl).toBe('/assets/tee.glb');
    expect(result.assets.overrides.glb).toBe(true);
  });
});
