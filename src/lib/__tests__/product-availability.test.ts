import { describe, expect, it } from 'vitest';
import { clampDiscountPct, getDiscountedPrice } from '@/lib/money';
import {
  detectSizeScalePreset,
  filterPublicHomePageConfig,
  firstAvailableSize,
  formatAvailablePiecesLabel,
  isItemSoldOut,
  isSizeAvailableForItem,
  normalizeAvailablePieces,
  normalizeAvailableSizes,
  normalizeCustomSizeToken,
  normalizeProductSizes,
  SIZE_SCALE_PRESETS,
} from '@/lib/product-availability';
import { getDefaultHomePageConfig } from '@/lib/homepage-normalize';

describe('money discount helpers', () => {
  it('clamps discount percentages to integer 0..90', () => {
    expect(clampDiscountPct(undefined)).toBe(0);
    expect(clampDiscountPct(-10)).toBe(0);
    expect(clampDiscountPct(Number.NaN)).toBe(0);
    expect(clampDiscountPct(14.6)).toBe(15);
    expect(clampDiscountPct(95)).toBe(90);
  });

  it('computes integer and decimal discounted prices cleanly', () => {
    expect(getDiscountedPrice(0, 20)).toBe(0);
    expect(getDiscountedPrice(100_000, 0)).toBe(100_000);
    expect(getDiscountedPrice(100_000, 25)).toBe(75_000);
    expect(getDiscountedPrice(199_999, 10)).toBe(179_999);
    expect(getDiscountedPrice(45000.5, 10)).toBe(40500.45);
  });
});

describe('product availability helpers', () => {
  it('normalizes availablePieces and rejects invalid/empty values', () => {
    expect(normalizeAvailablePieces(undefined)).toBeUndefined();
    expect(normalizeAvailablePieces(null)).toBeUndefined();
    expect(normalizeAvailablePieces('')).toBeUndefined();
    expect(normalizeAvailablePieces(0)).toBe(0);
    expect(normalizeAvailablePieces(-5)).toBe(0);
    expect(normalizeAvailablePieces(12.9)).toBe(12);
    expect(normalizeAvailablePieces(99999)).toBe(9999);
  });

  it('normalizes availableSizes with canonical all-available undefined', () => {
    const all = ['S', 'M', 'L', 'XL'];
    expect(normalizeAvailableSizes(undefined, all)).toBeUndefined();
    expect(normalizeAvailableSizes(['XL', 'S', 'M', 'L'], all)).toBeUndefined();
    expect(normalizeAvailableSizes(['L', 'S', 'BOGUS'], all)).toEqual(['S', 'L']);
    expect(normalizeAvailableSizes([], all)).toEqual([]);
  });

  it('detects sold-out state from flag, zero pieces, empty sizes, or all-disabled variants', () => {
    expect(isItemSoldOut({})).toBe(false);
    expect(isItemSoldOut({ soldOut: true })).toBe(true);
    expect(isItemSoldOut({ availablePieces: 0 })).toBe(true);
    expect(isItemSoldOut({ availableSizes: [] })).toBe(true);
    expect(isItemSoldOut({ variants: [{ a: false }] })).toBe(true);
    expect(isItemSoldOut({ variants: [{ a: false }, { a: true }], availablePieces: 3 })).toBe(false);
  });

  it('resolves per-size availability and first available size', () => {
    const railItem = { availableSizes: ['L', 'XL'] };
    expect(isSizeAvailableForItem('M', railItem)).toBe(false);
    expect(isSizeAvailableForItem('L', railItem)).toBe(true);
    expect(firstAvailableSize(['S', 'M', 'L', 'XL'], railItem, 'M')).toBe('L');
    expect(firstAvailableSize(['S', 'M', 'L', 'XL'], railItem, 'XL')).toBe('XL');

    const runwayItem = {
      variants: [
        { a: false, o: ['S'] },
        { a: true, o: ['M'] },
      ],
    };
    expect(isSizeAvailableForItem('S', runwayItem)).toBe(false);
    expect(isSizeAvailableForItem('M', runwayItem)).toBe(true);
    expect(firstAvailableSize(['S', 'M'], runwayItem, 'S')).toBe('M');
  });

  it('formats stock labels', () => {
    expect(formatAvailablePiecesLabel(undefined, false)).toBeNull();
    expect(formatAvailablePiecesLabel(3, true)).toBeNull();
    expect(formatAvailablePiecesLabel(0, false)).toBeNull();
    expect(formatAvailablePiecesLabel(1, false)).toBe('1 piece left');
    expect(formatAvailablePiecesLabel(4, false)).toBe('4 pieces left');
    expect(formatAvailablePiecesLabel(12, false)).toBe('12 pieces available');
  });

  it('filters archived and deleted items out of public HomePageConfig and strips stale pins', () => {
    const cfg = getDefaultHomePageConfig();
    const firstId = Object.keys(cfg.runwayProducts)[0];
    cfg.runwayProducts[firstId].archived = true;
    cfg.looks[0] = {
      ...cfg.looks[0],
      pins: [{ productId: firstId, x: 50, y: 50 }],
    };
    cfg.railCategories.shirts.items[0].archived = true;
    cfg.shelfProducts.caps[0].archived = true;
    cfg.deletedProductIds = ['deleted-piece'];

    const filtered = filterPublicHomePageConfig(cfg);
    expect(filtered.runwayProducts[firstId]).toBeUndefined();
    expect(filtered.looks[0].pins).toEqual([]);
    expect(filtered.railCategories.shirts.items.some((i) => i.archived)).toBe(false);
    expect(filtered.shelfProducts.caps.some((i) => i.archived)).toBe(false);
  });

  it('supports size scale enum presets including XXL and custom tokens', () => {
    const ext = SIZE_SCALE_PRESETS.find((p) => p.key === 'APPAREL_EXTENDED');
    expect(ext?.sizes).toContain('XXL');
    expect(detectSizeScalePreset(['S', 'M', 'L', 'XL'])).toBe('APPAREL_STANDARD');
    expect(detectSizeScalePreset(['XS', 'S', 'M', 'L', 'XL', 'XXL'])).toBe('APPAREL_EXTENDED');
    expect(detectSizeScalePreset(['S', 'M', 'XXL', '4XL'])).toBe('CUSTOM');

    expect(normalizeCustomSizeToken(' xxl ')).toBe('XXL');
    expect(normalizeCustomSizeToken('x-large')).toBe('X/LARGE');
    expect(normalizeCustomSizeToken('')).toBeNull();

    expect(normalizeProductSizes(['S', 'M', 'L', 'XL'], ['S', 'M', 'L', 'XL'])).toBeUndefined();
    expect(normalizeProductSizes(['s', 'm', 'l', 'xl', 'xxl', 'XXL'], ['S', 'M', 'L', 'XL'])).toEqual([
      'S',
      'M',
      'L',
      'XL',
      'XXL',
    ]);

    expect(isSizeAvailableForItem('XXL', { sizes: ['S', 'M', 'L', 'XL'] })).toBe(false);
    expect(isSizeAvailableForItem('XXL', { sizes: ['S', 'M', 'L', 'XL', 'XXL'] })).toBe(true);
  });
});
