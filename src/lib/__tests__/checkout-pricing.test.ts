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

  it('resolves distinct rail items in the same category without spriteIndex collision', () => {
    const cat = catalog();
    cat.railCategories.shirts.items.push({
      name: 'Ribbed Crop Vest',
      price: '₦95,000',
      spriteIndex: 10,
    });
    const lines = parse([
      { type: 'rail', id: 'shirts-0-M-BLACK', size: 'M', colorway: 'BLACK', spriteIndex: 0, quantity: 1 },
      { type: 'rail', id: 'shirts-10-L-BLACK', size: 'L', colorway: 'BLACK', spriteIndex: 10, quantity: 1 },
    ]);
    const r = priceCheckout(lines, cat);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.items.map((i) => [i.name, i.price])).toEqual([
      ['Skull Tee', 81500],
      ['Ribbed Crop Vest', 95000],
    ]);
    expect(r.value.amountKobo).toBe((81500 + 95000) * 100);
  });

  it('applies Runway bundle discount only when all buyable pieces of a look are in the bag', () => {
    const jacket = runwayProduct({
      id: 'jacket',
      name: 'Studio Jacket',
      price: 200000,
      variants: [{ id: 2001, a: true, o: ['L'] }],
    });
    const cap = runwayProduct({
      id: 'cap',
      name: 'Sold Out Cap',
      price: 50000,
      soldOut: true,
      variants: [{ id: 3001, a: false, o: ['OS'] }],
    });
    const cat = catalog();
    cat.runwayProducts.jacket = jacket;
    cat.runwayProducts.cap = cap;
    cat.runwayLooks = [
      {
        key: 'look-1',
        name: 'Look 1',
        description: 'Look 1 description',
        image640: '/assets/look1-640.webp',
        image1080: '/assets/look1-1080.webp',
        pins: [
          { productId: 'jordan', x: 10, y: 20 },
          { productId: 'jacket', x: 50, y: 40 },
          { productId: 'cap', x: 80, y: 10 },
        ],
      },
    ];
    cat.bundleDiscountPct = 10;

    // Full buyable set (jordan 223,500 + jacket 200,000 = 423,500 -> 10% off = 42,350 -> 381,150)
    const full = priceCheckout(
      parse([
        { type: 'runway', variantId: 1001, quantity: 1 },
        { type: 'runway', variantId: 2001, quantity: 1 },
      ]),
      cat
    );
    expect(full.ok).toBe(true);
    if (!full.ok) return;
    expect(full.value.bundleDiscountNaira).toBe(42350);
    expect(full.value.subtotal).toBe(381150);
    expect(full.value.amountKobo).toBe(38_115_000);

    // Partial set (missing jacket) receives no bundle discount
    const partial = priceCheckout(parse([{ type: 'runway', variantId: 1001, quantity: 1 }]), cat);
    expect(partial.ok).toBe(true);
    if (!partial.ok) return;
    expect(partial.value.bundleDiscountNaira).toBe(0);
    expect(partial.value.subtotal).toBe(223500);

    // bundleDiscountPct = 0 applies no discount even when full look is present
    const disabled = priceCheckout(
      parse([
        { type: 'runway', variantId: 1001, quantity: 1 },
        { type: 'runway', variantId: 2001, quantity: 1 },
      ]),
      { ...cat, bundleDiscountPct: 0 }
    );
    expect(disabled.ok).toBe(true);
    if (!disabled.ok) return;
    expect(disabled.value.bundleDiscountNaira).toBe(0);
    expect(disabled.value.subtotal).toBe(423500);
  });

  it('applies per-product discounts across all 4 product types and composes with look bundles', () => {
    const cat = catalog();
    cat.runwayProducts.jordan = runwayProduct({ price: 200000, discountPct: 25 }); // 150,000
    cat.runwayProducts.jacket = runwayProduct({
      id: 'jacket',
      name: 'Studio Jacket',
      price: 100000,
      discountPct: 10, // 90,000
      variants: [{ id: 2001, a: true, o: ['L'] }],
    });
    cat.runwayLooks = [
      {
        key: 'look-d',
        name: 'Look D',
        description: '',
        image640: '/a.webp',
        image1080: '/a.webp',
        pins: [
          { productId: 'jordan', x: 20, y: 20 },
          { productId: 'jacket', x: 60, y: 60 },
        ],
      },
    ];
    cat.bundleDiscountPct = 10; // 10% off (150,000 + 90,000 = 240,000) -> 24,000
    cat.railCategories.shirts.items[0].discountPct = 20; // 81,500 -> 65,200
    cat.shelfProducts.caps[0].discountPct = 50; // 93,000 -> 46,500
    cat.studioProducts.t1.discountPct = 10; // 45,000.5 -> 40,500.45

    const r = priceCheckout(
      parse([
        { type: 'runway', variantId: 1001, quantity: 1 },
        { type: 'runway', variantId: 2001, quantity: 1 },
        { type: 'rail', id: 'shirts-0-M-BLACK', size: 'M', colorway: 'BLACK', spriteIndex: 0, quantity: 1 },
        { type: 'shelf', id: 'cap-blue-S/M-BLACK', size: 'S/M', colorway: 'BLACK', quantity: 1 },
        { type: 'studio', key: 't1', quantity: 1 },
      ]),
      cat
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.items.map((i) => i.price)).toEqual([150000, 90000, 65200, 46500, 40500.45]);
    expect(r.value.bundleDiscountNaira).toBe(24000);
    // 150000 + 90000 + 65200 + 46500 + 40500.45 - 24000 = 368200.45
    expect(r.value.amountKobo).toBe(36_820_045);
  });

  it('rejects archived products across all 4 product types', () => {
    const cat = catalog();
    cat.runwayProducts.jordan.archived = true;
    cat.railCategories.shirts.items[0].archived = true;
    cat.shelfProducts.caps[0].archived = true;
    cat.studioProducts.t1.archived = true;

    expect(priceCheckout(parse([{ type: 'runway', variantId: 1001, quantity: 1 }]), cat).ok).toBe(false);
    expect(
      priceCheckout(parse([{ type: 'rail', id: 'shirts-0-M-BLACK', size: 'M', colorway: 'BLACK', spriteIndex: 0, quantity: 1 }]), cat).ok
    ).toBe(false);
    expect(
      priceCheckout(parse([{ type: 'shelf', id: 'cap-blue-S/M-BLACK', size: 'S/M', colorway: 'BLACK', quantity: 1 }]), cat).ok
    ).toBe(false);
    expect(priceCheckout(parse([{ type: 'studio', key: 't1', quantity: 1 }]), cat).ok).toBe(false);
  });

  it('rejects unavailable sizes and quantities exceeding availablePieces across cart lines', () => {
    const cat = catalog();
    cat.railCategories.shirts.items[0].availableSizes = ['L'];
    cat.shelfProducts.caps[0].availableSizes = ['OS'];
    expect(
      priceCheckout(parse([{ type: 'rail', id: 'shirts-0-M-BLACK', size: 'M', colorway: 'BLACK', spriteIndex: 0, quantity: 1 }]), cat).ok
    ).toBe(false);
    expect(
      priceCheckout(parse([{ type: 'shelf', id: 'cap-blue-S/M-BLACK', size: 'S/M', colorway: 'BLACK', quantity: 1 }]), cat).ok
    ).toBe(false);

    // Split across two colorways of the same limited-stock rail item
    cat.railCategories.shirts.items[0].availableSizes = undefined;
    cat.railCategories.shirts.items[0].availablePieces = 2;
    const over = priceCheckout(
      parse([
        { type: 'rail', id: 'shirts-0-M-BLACK', size: 'M', colorway: 'BLACK', spriteIndex: 0, quantity: 1 },
        { type: 'rail', id: 'shirts-0-L-BLACK', size: 'L', colorway: 'BLACK', spriteIndex: 0, quantity: 2 },
      ]),
      cat
    );
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.message).toContain('Only 2 pieces of Skull Tee');
  });

  it('supports custom sizes like XXL and rejects sizes absent from item.sizes', () => {
    const cat = catalog();
    cat.railCategories.shirts.items[0].sizes = ['S', 'M', 'L', 'XL', 'XXL'];
    cat.shelfProducts.caps[0].sizes = ['S/M', 'M/L', 'XXL'];

    const okRes = priceCheckout(
      parse([
        { type: 'rail', id: 'shirts-0-XXL-BLACK', size: 'XXL', colorway: 'BLACK', spriteIndex: 0, quantity: 1 },
        { type: 'shelf', id: 'cap-blue-XXL-BLACK', size: 'XXL', colorway: 'BLACK', quantity: 1 },
      ]),
      cat
    );
    expect(okRes.ok).toBe(true);

    const badRes = priceCheckout(
      parse([
        { type: 'rail', id: 'shirts-0-3XL-BLACK', size: '3XL', colorway: 'BLACK', spriteIndex: 0, quantity: 1 },
      ]),
      cat
    );
    expect(badRes.ok).toBe(false);
  });

  it('rejects rail lines targeting the removed archive category', () => {
    const cat = catalog();
    const res = priceCheckout(
      parse([
        { type: 'rail', id: 'archive-0-M-BLACK', size: 'M', colorway: 'BLACK', spriteIndex: 0, quantity: 1 },
      ]),
      cat
    );
    expect(res.ok).toBe(false);
  });
});

describe('priceCheckout colour and size choices', () => {
  const swatch = '#000000';

  function colourCatalog(): PricingCatalog {
    const cat = catalog();
    cat.railCategories.shirts.items.push({
      name: 'Camo Tee',
      price: '₦90,000',
      spriteIndex: 1,
      colorways: [{ key: 'arctic', label: 'Arctic / Camo', swatch, imageUrl: '/arctic.webp' }],
    });
    cat.shelfProducts.caps.push({
      ...cat.shelfProducts.caps[0],
      id: 'cap-visor',
      name: 'Sun Visor',
      colorways: [{ key: 'cream-black', label: 'Cream / Black', swatch, imageUrl: '/cream.webp' }],
    });
    return cat;
  }

  const rail = (spriteIndex: number, size: string, colorway: string) => ({
    type: 'rail', id: `shirts-${spriteIndex}-${size}-${colorway}`, size, colorway, spriteIndex, quantity: 1,
  });
  const shelf = (productId: string, size: string, colorway: string) => ({
    type: 'shelf', id: `${productId}-${size}-${colorway}`, size, colorway, quantity: 1,
  });
  const price = (line: unknown) => priceCheckout(parse([line]), colourCatalog());
  const storedId = (line: unknown) => {
    const r = price(line);
    if (!r.ok) throw new Error(r.message);
    return r.value.items[0].id;
  };

  it.each([
    ['rail item with colours', rail(1, 'M', 'call 0800 now'), 'Camo Tee'],
    ['rail item without colours', rail(0, 'M', 'call 0800 now'), 'Skull Tee'],
    ['shelf item with colours', shelf('cap-visor', 'OS', 'call 0800 now'), 'Sun Visor'],
    ['shelf item without colours', shelf('cap-blue', 'OS', 'call 0800 now'), 'Blue Cap'],
  ])('refuses an unknown colour on a %s', (_label, line, name) => {
    expect(price(line)).toEqual({
      ok: false,
      message: `${name} (call 0800 now) is no longer available. Remove it from your bag and try again.`,
    });
  });

  it('refuses a colour that only another product offers', () => {
    expect(price(rail(1, 'M', 'CREAM / BLACK')).ok).toBe(false);
    expect(price(shelf('cap-visor', 'OS', 'ARCTIC / CAMO')).ok).toBe(false);
  });

  it.each([
    ['rail', rail(0, 'ship to me', 'BLACK'), 'Skull Tee'],
    ['shelf', shelf('cap-blue', 'ship to me', 'BLACK'), 'Blue Cap'],
  ])('refuses a made-up size on a %s product with no sizes', (_label, line, name) => {
    expect(price(line)).toEqual({
      ok: false,
      message: `${name} (ship to me) is no longer available. Remove it from your bag and try again.`,
    });
  });

  it('accepts every size the storefront shows for a product with no sizes', () => {
    for (const size of ['S', 'M', 'L', 'XL']) {
      expect(storedId(rail(0, size, 'BLACK'))).toBe(`rail-shirts-0-${size}-BLACK`);
    }
    for (const size of ['S/M', 'M/L', 'OS']) {
      expect(storedId(shelf('cap-blue', size, 'BLACK'))).toBe(`shelf-cap-blue-${size}-BLACK`);
    }
  });

  it('stores the catalog label for a colour sent in another letter case or by key', () => {
    for (const sent of ['ARCTIC / CAMO', 'arctic / camo', 'ARCTIC']) {
      expect(storedId(rail(1, 'M', sent))).toBe('rail-shirts-1-M-Arctic / Camo');
    }
    for (const sent of ['CREAM / BLACK', 'cream / black', 'CREAM-BLACK']) {
      expect(storedId(shelf('cap-visor', 'OS', sent))).toBe('shelf-cap-visor-OS-Cream / Black');
    }
  });

  it('keeps the house colours the storefront offers on a product with no colours', () => {
    expect(storedId(rail(0, 'M', 'black'))).toBe('rail-shirts-0-M-BLACK');
    expect(storedId(rail(0, 'M', 'ECRU'))).toBe('rail-shirts-0-M-ECRU');
    expect(storedId(shelf('cap-blue', 'OS', 'black'))).toBe('shelf-cap-blue-OS-BLACK');
  });

  // The storefront shares one colour state, so a plain tee added after browsing
  // caps is saved with the cap's colour key while the shopper sees BLACK.
  it('checks out a product with no colours saved with a colour left over from another product', () => {
    expect(storedId(rail(0, 'M', 'CREAM-BLACK'))).toBe('rail-shirts-0-M-BLACK');
    expect(storedId(shelf('cap-blue', 'OS', 'ARCTIC'))).toBe('shelf-cap-blue-OS-BLACK');
  });
});
