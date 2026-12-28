import { describe, expect, it } from 'vitest';
import { getDefaultHomePageConfig } from '../homepage-normalize';
import { linkLookbookPieces } from '../lookbook-products';
import { parseCheckoutLines, priceCheckout } from '../checkout-pricing';
import {
  buildStoreBagLine,
  findProductRefByName,
  getStoreProduct,
  listStoreProductOptions,
  splitProductRef,
  storeProductColorways,
  storeProductSizes,
  type StoreProductSource,
} from '../store-products';
import type { LookbookEntry } from '@/types/lookbook';

const home = getDefaultHomePageConfig();
const slash = {
  name: 'LINØX Carpenter Jorts (Slash Edition)',
  price: '₦35,000',
  imageUrl: '/ash.webp',
  colorways: [
    { key: 'ash-grey', label: 'ASH GREY', swatch: '#999', imageUrl: '/ash.webp' },
    { key: 'jet-black', label: 'JET BLACK', swatch: '#000', imageUrl: '/jet.webp' },
  ],
};
const store: StoreProductSource = {
  shelfProducts: {
    ...home.shelfProducts,
    caps: [{ ...home.shelfProducts.caps[0], id: 'cap-a', name: 'Cadet Cap', price: 18000, priceStr: '₦18,000' }],
  },
  railCategories: {
    ...home.railCategories,
    shirts: { ...home.railCategories.shirts, items: [{ name: 'Free Tee', price: '₦0', spriteIndex: 3 }] },
    trousers: { ...home.railCategories.trousers, items: [{ ...slash, spriteIndex: 7 }] },
    jorts: { ...home.railCategories.jorts, items: [{ ...slash, spriteIndex: 4, discountPct: 10 }] },
    hoodies: { ...home.railCategories.hoodies, items: [] },
    tracksuits: { ...home.railCategories.tracksuits, items: [] },
    outerwear: { ...home.railCategories.outerwear, items: [] },
  },
  runwayProducts: {
    slash: {
      ...Object.values(home.runwayProducts)[0],
      id: 'slash',
      name: 'LINØX Slash Jorts — Ash Grey',
      image: '/ash.webp',
      price: 35000,
      variants: [{ id: 1, a: true, o: ['M'] }],
    },
    bag: {
      ...Object.values(home.runwayProducts)[0],
      id: 'bag',
      name: 'Crossbody',
      image: '/bag.webp',
      price: 9000,
      sizes: ['OS'],
      variants: [{ id: 2, a: true, o: ['OS'] }],
    },
  },
};
const look = (pieces: LookbookEntry['pieces']): LookbookEntry => ({
  id: 'l', title: 'L', caption: '', collection: 'C', imageUrl: '/l.webp', fit: 'cover', published: true, pieces,
});

describe('store products', () => {
  it('finds a product by name, through its campaign photo when the rail name differs', () => {
    expect(findProductRefByName(store, 'LINØX Slash Jorts — Ash Grey')).toBe('rail:jorts:4#ash-grey');
    expect(findProductRefByName(store, 'cadet cap')).toBe('shelf:cap-a');
    expect(findProductRefByName(store, 'Crossbody')).toBe('runway:bag');
    expect(findProductRefByName(store, 'Nothing like it')).toBeNull();
  });

  it('lists each product once with one option per colour, and every option opens', () => {
    const options = listStoreProductOptions(store);
    const refs = options.map((o) => o.ref);
    expect(refs).toContain('rail:jorts:4#jet-black');
    expect(refs.some((r) => r.startsWith('rail:trousers'))).toBe(false);
    expect(refs).not.toContain('runway:slash');
    expect(options.find((o) => o.ref === 'rail:shirts:3')?.label).toContain('no price yet');
    for (const ref of refs) expect(getStoreProduct(store, ref), ref).not.toBeNull();
  });

  it('ignores malformed refs', () => {
    for (const ref of ['', 'rail', 'rail:constructor:0', 'rail:jorts:99', 'shelf:', 'x:y']) {
      expect(getStoreProduct(store, ref), ref).toBeNull();
    }
  });

  it('builds bag lines that checkout prices correctly', () => {
    const priced = (ref: string) => {
      const product = getStoreProduct(store, ref)!;
      const { colorwayKey } = splitProductRef(ref);
      const line = buildStoreBagLine(product, storeProductSizes(product)[0], colorwayKey)!;
      const raw =
        line.type === 'variant'
          ? { type: 'runway', variantId: line.id, quantity: 1 }
          : { ...line.payload, type: line.payload.sourceType, quantity: 1 };
      const parsed = parseCheckoutLines([raw]);
      if (!parsed.ok) throw new Error(parsed.message);
      const result = priceCheckout(parsed.value, { ...store, studioProducts: {} });
      if (!result.ok) throw new Error(result.message);
      return result.value;
    };
    const jorts = priced('rail:jorts:4#jet-black');
    expect(jorts.subtotal).toBe(31500);
    expect(jorts.items[0].imageUrl).toBe('/jet.webp');
    const cap = getStoreProduct(store, 'shelf:cap-a')!;
    expect(priced(`shelf:cap-a#${storeProductColorways(cap)[0]?.key ?? ''}`).items[0].name).toBe('Cadet Cap');
    expect(priced('runway:bag').subtotal).toBe(9000);
  });
});

describe('linkLookbookPieces', () => {
  it('links by choice or name, and drops links that shoppers cannot buy', () => {
    const { entries, products } = linkLookbookPieces(
      [
        look([
          { label: 'Slash', productRef: 'rail:jorts:4#jet-black' },
          { label: 'Cadet Cap' },
          { label: 'Crossbody', productRef: '' },
          { label: 'Gone', productRef: 'rail:jorts:50' },
          { label: 'Free Tee' },
        ]),
      ],
      store
    );
    expect(entries[0].pieces).toEqual([
      { label: 'Slash', productRef: 'rail:jorts:4#jet-black' },
      { label: 'Cadet Cap', productRef: 'shelf:cap-a' },
      { label: 'Crossbody' },
      { label: 'Gone' },
      { label: 'Free Tee' },
    ]);
    expect(products.map((p) => p.ref)).toEqual(['rail:jorts:4', 'shelf:cap-a']);
  });
});
