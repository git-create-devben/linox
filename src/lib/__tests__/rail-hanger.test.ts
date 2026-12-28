import { describe, expect, it } from 'vitest';
import { getDefaultHomePageConfig, normalizeHomePageConfig } from '../homepage-normalize';
import { ADMIN_PIECE_TYPE } from '../new-arrivals';
import { applyProductPlacements } from '../product-placement';
import { resolveHangerKind } from '../rail-hanger';

const upload = '/api/studio/assets/home/products/new.webp?v=1';

describe('clothing rail hangers', () => {
  it('draws a hanger that suits the category on uploaded photos', () => {
    expect(resolveHangerKind(upload, 'shirts')).toBe('shoulder');
    expect(resolveHangerKind(upload, 'outerwear')).toBe('shoulder');
    expect(resolveHangerKind(upload, 'hoodies')).toBe('tracksuit');
    expect(resolveHangerKind(upload, 'jorts')).toBe('clip');
  });

  it('draws none when the uploaded photo already has one', () => {
    expect(resolveHangerKind(upload, 'shirts', true)).toBeUndefined();
  });

  it('leaves built-in photos as they were', () => {
    expect(resolveHangerKind('/assets/drop/linox-vintage-washed-tee-charcoal-front.webp', 'shirts')).toBeUndefined();
    expect(resolveHangerKind('/assets/drop/linox-camo-zip-cargo-jorts.webp', 'jorts')).toBe('clip');
    expect(resolveHangerKind(undefined, 'shirts')).toBeUndefined();
  });

  it('keeps the choice when saving, for rail items and placed pieces', () => {
    const config = getDefaultHomePageConfig();
    config.railCategories.shirts.items[0] = {
      ...config.railCategories.shirts.items[0], imageUrl: upload, photoHasHanger: true,
    };
    config.runwayProducts['new-piece'] = {
      ...Object.values(config.runwayProducts)[0],
      id: 'new-piece', name: 'New piece', type: ADMIN_PIECE_TYPE, image: upload,
      showIn: ['clothing:hoodies'], photoHasHanger: true,
    };
    const saved = normalizeHomePageConfig(config);
    expect(saved.railCategories.shirts.items[0].photoHasHanger).toBe(true);
    expect(saved.railCategories.shirts.items[1].photoHasHanger).toBeUndefined();
    expect(applyProductPlacements(saved).railCategories.hoodies.items[0].photoHasHanger).toBe(true);
  });
});
