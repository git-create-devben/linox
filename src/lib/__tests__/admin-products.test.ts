import { describe, expect, it } from 'vitest';
import {
  inSpot,
  isOrderLate,
  listAdminProducts,
  localDay,
  matchesStatus,
  nextOrderStage,
  removeProduct,
  saveRailItem,
  saveRunwayProduct,
  setProductHidden,
  setProductPrice,
} from '@/lib/admin-products';
import { ADMIN_PIECE_TYPE } from '@/lib/new-arrivals';
import type { RailItem, RunwayProduct } from '@/types/catalog';
import type { HomePageConfig } from '@/types/homepage';
import type { LinoxOrder } from '@/types/orders';

const rail = (name: string, extra: Partial<RailItem> = {}): RailItem => ({
  name,
  price: '₦10,000',
  spriteIndex: 0,
  ...extra,
});

const piece = (id: string, extra: Partial<RunwayProduct> = {}): RunwayProduct => ({
  id,
  name: id,
  vendor: 'LINØX',
  type: ADMIN_PIECE_TYPE,
  price: 5000,
  priceStr: '₦5,000',
  image: `/${id}.webp`,
  w: 1,
  h: 1,
  sw: 1,
  sh: 1,
  legend: 'Size',
  sizes: ['M'],
  variants: [{ id: 1, a: true, o: ['M'] }],
  url: '#new-arrivals',
  ...extra,
});

const category = (items: RailItem[]) => ({ items });

const config = {
  looks: [{ key: 'a', name: 'A', pins: [{ productId: 'pinned', x: 1, y: 1 }] }],
  runwayProducts: {
    pinned: piece('pinned', { type: 'Tee' }),
    placed: piece('placed', { showIn: ['clothing:hoodies', 'caps:buckets'] }),
    loose: piece('loose', { type: 'Tee' }),
  },
  railCategories: {
    shirts: category([
      rail('One'),
      rail('Free', { price: '₦0' }),
      rail('Few', { availablePieces: 2 }),
    ]),
    trousers: category([]),
    jorts: category([]),
    hoodies: category([rail('Hood', { spriteIndex: 4 })]),
    tracksuits: category([]),
    outerwear: category([]),
  },
  shelfProducts: {
    caps: [],
    bags: [{ id: 'bag', dept: 'bags', subCat: 'x', name: 'Bag', price: 0, priceStr: '₦0', imageUrl: '/b', story: '' }],
    shoes: [],
  },
} as unknown as HomePageConfig;

const find = (cfg: HomePageConfig, name: string) =>
  listAdminProducts(cfg).find((row) => row.name === name)!;

describe('one product list', () => {
  it('names where each piece shows and flags pieces shown nowhere', () => {
    expect(find(config, 'pinned').spotLabels).toEqual(['Home page look']);
    expect(find(config, 'placed').spotLabels).toEqual(['Hoodies', 'Caps']);
    expect(find(config, 'loose').spotLabels).toEqual([]);
  });

  it('finds placed pieces under their category and keeps unused departments out', () => {
    const names = (spot: string) =>
      listAdminProducts(config).filter((row) => inSpot(row, spot)).map((row) => row.name);
    expect(names('clothing:hoodies')).toEqual(['placed', 'Hood']);
    expect(names('caps')).toEqual(['placed']);
    expect(names('all')).not.toContain('Bag');
    expect(names('bags')).toEqual(['Bag']);
  });

  it('filters by status and ignores hidden pieces except under hidden', () => {
    expect(matchesStatus(find(config, 'Free'), 'unpriced')).toBe(true);
    expect(matchesStatus(find(config, 'Few'), 'low')).toBe(true);
    const hidden = setProductHidden(config, find(config, 'Free').ref, true);
    expect(matchesStatus(find(hidden, 'Free'), 'unpriced')).toBe(false);
    expect(matchesStatus(find(hidden, 'Free'), 'hidden')).toBe(true);
  });
});

describe('product changes', () => {
  it('keeps each list in its own price format', () => {
    const a = setProductPrice(config, find(config, 'Free').ref, '8500');
    expect(a.railCategories.shirts.items[1].price).toBe('₦8,500');
    const b = setProductPrice(config, find(config, 'loose').ref, '8500');
    expect(b.runwayProducts.loose).toMatchObject({ price: 8500, priceStr: '₦8,500' });
  });

  it('takes a deleted piece out of its looks and remembers it', () => {
    const next = removeProduct(config, { source: 'runway', id: 'pinned' });
    expect(next.runwayProducts.pinned).toBeUndefined();
    expect(next.looks[0].pins).toEqual([]);
    expect(next.deletedProductIds).toEqual(['pinned']);
  });

  it('moves a rail item to another category without a sprite clash', () => {
    const next = saveRailItem(config, 'hoodies', rail('One'), { origCat: 'shirts', idx: 0 });
    expect(next.railCategories.shirts.items.map((i) => i.name)).toEqual(['Free', 'Few']);
    expect(next.railCategories.hoodies.items[0]).toMatchObject({ name: 'One', spriteIndex: 5 });
  });

  it('puts new pieces first and edits in place', () => {
    const added = saveRunwayProduct(config, piece('fresh'));
    expect(Object.keys(added.runwayProducts)[0]).toBe('fresh');
    const edited = saveRunwayProduct(config, piece('loose', { name: 'x' }));
    expect(Object.keys(edited.runwayProducts)).toEqual(['pinned', 'placed', 'loose']);
  });
});

describe('orders', () => {
  const order = (status: string, estimatedDelivery: string) =>
    ({ status, estimatedDelivery }) as LinoxOrder;

  it('is late only after the promised day and before delivery', () => {
    const today = localDay(new Date(2026, 0, 5));
    expect(today).toBe('2026-01-05');
    expect(isOrderLate(order('shipped', '2026-01-04'), today)).toBe(true);
    expect(isOrderLate(order('shipped', '2026-01-05'), today)).toBe(false);
    expect(isOrderLate(order('delivered', '2026-01-01'), today)).toBe(false);
  });

  it('steps through the stages and stops at delivered', () => {
    expect(nextOrderStage('confirmed')).toBe('preparing');
    expect(nextOrderStage('delivered')).toBeNull();
  });
});
