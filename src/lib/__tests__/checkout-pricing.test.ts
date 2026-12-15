import { describe, expect, it } from 'vitest';
import {
  parseCheckoutLines,
  priceCheckout,
  type CheckoutLine,
  type PricingCatalog,
} from '@/lib/checkout-pricing';
import type { RunwayProduct } from '@/types/catalog';

function runwayProduct(over: Partial<RunwayProduct> = {}): RunwayProduct {
  return {
    id: 'jordan',
    name: 'Air Jordan 12',
    vendor: 'LINØX',
    type: 'Shoes',
    price: 223500,
    priceStr: '₦223,500',
    image: '/assets/jordan.webp',
    w: 1, h: 1, sw: 1, sh: 1,
    legend: 'Shoe size',
    sizes: ['42', '43'],
    variants: [
      { id: 1001, a: true, o: ['42'] },
      { id: 1002, a: false, o: ['43'] },
    ],
    url: '/',
    ...over,
  };
}

function catalog(): PricingCatalog {
  return {
    runwayProducts: { jordan: runwayProduct() },
    railCategories: {
      shirts: { key: 'shirts', label: 'Shirts', title: 'Shirts.', items: [{ name: 'Skull Tee', price: '₦81,500', spriteIndex: 0 }] },
      trousers: { key: 'trousers', label: 'Trousers', title: 'Trousers.', items: [] },
      jorts: { key: 'jorts', label: 'Jorts', title: 'Jorts.', items: [] },
      hoodies: { key: 'hoodies', label: 'Hoodies', title: 'Hoodies.', items: [] },
      tracksuits: { key: 'tracksuits', label: 'Tracksuits', title: 'Tracksuits.', items: [] },
      outerwear: { key: 'outerwear', label: 'Outerwear', title: 'Outerwear.', items: [] },
      archive: { key: 'archive', label: 'Archive', title: 'Archive.', items: [] },
    },
    shelfProducts: {
      caps: [{ id: 'cap-blue', dept: 'caps', subCat: '6-panel', name: 'Blue Cap', priceStr: '₦93,000', price: 93000, imageUrl: '/c.svg', story: '' }],
      bags: [],
      shoes: [],
    },
    studioProducts: {
      t1: { key: 't1', name: 'Studio Tee', price: 45000.5, storeLabel: 'NORRA', published: true },
      hidden: { key: 'hidden', name: 'Draft', price: 10000, storeLabel: 'NORRA', published: false },
    },
  };
}

function parse(raw: unknown): CheckoutLine[] {
  const r = parseCheckoutLines(raw);
  if (!r.ok) throw new Error(r.message);
  return r.value;
}

describe('parseCheckoutLines', () => {
  it('rejects an empty or non-array bag', () => {
    expect(parseCheckoutLines([]).ok).toBe(false);
    expect(parseCheckoutLines('nope').ok).toBe(false);
  });

  it('rejects bad quantities', () => {
    for (const quantity of [0, -1, 21, 1.5, '3']) {
      expect(parseCheckoutLines([{ type: 'studio', key: 't1', quantity }]).ok).toBe(false);
    }
  });

  it('rejects unknown item types and path-like keys', () => {
    expect(parseCheckoutLines([{ type: 'gift', quantity: 1 }]).ok).toBe(false);
    expect(parseCheckoutLines([{ type: 'studio', key: '../../x', quantity: 1 }]).ok).toBe(false);
  });

  it('ignores any price the client tries to send', () => {
    const lines = parse([{ type: 'studio', key: 't1', quantity: 1, price: 1 }]);
    expect(lines[0]).toEqual({ type: 'studio', key: 't1', quantity: 1 });
  });

  it('accepts sizes containing a slash', () => {
    const lines = parse([{ type: 'shelf', id: 'cap-blue-S/M-BLACK', size: 'S/M', colorway: 'BLACK', quantity: 1 }]);
    expect(lines).toHaveLength(1);
  });

  it('accepts shelf colorways containing spaces and slashes and resolves colorway image', () => {
    const cat = catalog();
    cat.shelfProducts.caps.push({
      id: 'cap-sun-visor',
      dept: 'caps',
      subCat: 'technical',
      name: 'LINØX Sun Visor',
      priceStr: '₦65,000',
      price: 65000,
      imageUrl: '/assets/drop/caps/linox-visor-cream-black.webp',
      colorways: [
        { key: 'cream-black', label: 'Cream / Black', swatch: '#EAE3D2', imageUrl: '/assets/drop/caps/linox-visor-cream-black.webp' },
        { key: 'crimson-cream', label: 'Crimson / Cream', swatch: '#B31B24', imageUrl: '/assets/drop/caps/linox-visor-crimson-cream.webp' },
      ],
      story: '',
    });
    const lines = parse([
      {
        type: 'shelf',
        id: 'cap-sun-visor-M/L-CRIMSON / CREAM',
        size: 'M/L',
        colorway: 'CRIMSON / CREAM',
        quantity: 1,
      },
    ]);
    const priced = priceCheckout(lines, cat);
    expect(priced.ok).toBe(true);
    if (!priced.ok) return;
    expect(priced.value.items[0].imageUrl).toBe('/assets/drop/caps/linox-visor-crimson-cream.webp');
    expect(priced.value.items[0].price).toBe(65000);
  });
});

describe('priceCheckout', () => {
  it('prices every item type from the catalog and returns exact kobo', () => {
    const lines = parse([
      { type: 'runway', variantId: 1001, quantity: 2 },
      { type: 'rail', id: 'shirts-0-M-BLACK', size: 'M', colorway: 'BLACK', spriteIndex: 0, quantity: 1 },
      { type: 'shelf', id: 'cap-blue-S/M-BLACK', size: 'S/M', colorway: 'BLACK', quantity: 1 },
      { type: 'studio', key: 't1', quantity: 3 },
    ]);
    const r = priceCheckout(lines, catalog());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // 2*223500 + 81500 + 93000 + 3*45000.50 = 756501.50 naira
    expect(r.value.amountKobo).toBe(75_650_150);
    expect(r.value.subtotal).toBe(756_501.5);
    expect(r.value.items.map((i) => i.price)).toEqual([223500, 81500, 93000, 45000.5]);
  });

  it('rejects unknown, sold-out or unpublished items', () => {
    const cat = catalog();
    expect(priceCheckout(parse([{ type: 'runway', variantId: 9999, quantity: 1 }]), cat).ok).toBe(false);
    expect(priceCheckout(parse([{ type: 'runway', variantId: 1002, quantity: 1 }]), cat).ok).toBe(false);
    expect(priceCheckout(parse([{ type: 'studio', key: 'hidden', quantity: 1 }]), cat).ok).toBe(false);
    expect(
      priceCheckout(parse([{ type: 'rail', id: 'toString-0-M-BLACK', size: 'M', colorway: 'BLACK', spriteIndex: 0, quantity: 1 }]), cat).ok
    ).toBe(false);
    expect(
      priceCheckout(parse([{ type: 'shelf', id: 'cap-blue-L-BLACK', size: 'M', colorway: 'BLACK', quantity: 1 }]), cat).ok
    ).toBe(false);
  });

  it('rejects products the admin marked sold out, naming the piece', () => {
    const cat = catalog();
    cat.runwayProducts.jordan = runwayProduct({ soldOut: true });
    cat.railCategories.shirts.items[0].soldOut = true;
    cat.shelfProducts.caps[0].soldOut = true;

    const runway = priceCheckout(parse([{ type: 'runway', variantId: 1001, quantity: 1 }]), cat);
    const rail = priceCheckout(
      parse([{ type: 'rail', id: 'shirts-0-M-BLACK', size: 'M', colorway: 'BLACK', spriteIndex: 0, quantity: 1 }]),
      cat
    );
    const shelf = priceCheckout(
      parse([{ type: 'shelf', id: 'cap-blue-S/M-BLACK', size: 'S/M', colorway: 'BLACK', quantity: 1 }]),
      cat
    );

    expect(runway).toEqual({ ok: false, message: expect.stringContaining('Air Jordan 12') });
    expect(rail).toEqual({ ok: false, message: expect.stringContaining('Skull Tee') });
    expect(shelf).toEqual({ ok: false, message: expect.stringContaining('Blue Cap') });
  });

  it('refuses to charge for a free item', () => {
    const cat = catalog();
    cat.runwayProducts.jordan = runwayProduct({ price: 0 });
    expect(priceCheckout(parse([{ type: 'runway', variantId: 1001, quantity: 1 }]), cat).ok).toBe(false);
  });
});
