import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, resetMemoryFirestore } from './helpers/memory-firestore';

vi.mock('@/lib/firebase-admin', async () => ({
  ...(await import('./helpers/memory-firestore')).memoryFirebaseAdmin(),
  getFirebaseAdminAuth: () => ({
    getUser: async (uid: string) => ({ uid, email: 'owner@linox.test', emailVerified: true }),
  }),
}));
vi.mock('@/lib/email/send-email', () => ({ sendEmail: vi.fn(async () => ({ sent: true, id: 'm' })) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/studio-asset-storage', () => ({ deleteProductAssets: vi.fn() }));

import { POST } from '@/app/api/mcp/route';
import type { OrderSummary, ShownItem } from '@/lib/admin-actions/orders';
import type { ProductDiff, ProductSummary } from '@/lib/admin-actions/products';
import { HOMEPAGE_DOC_PATH } from '@/lib/homepage-store';
import { createCode, exchangeCode } from '@/lib/mcp/oauth-store';
import { pictureContent } from '@/lib/mcp/picture-content';
import { createPen, loadFonts } from '@/lib/mcp/picture-font';
import { loadPhotos, photoKey, takeTurns, TILE } from '@/lib/mcp/picture-photos';
import type { OrderPreview, ProposalView, ResultView } from '@/lib/mcp/proposals';
import * as pictures from '@/lib/mcp/render-picture';
import type { McpView, ShownOrder } from '@/lib/mcp/view-data';
import type { LinoxOrder } from '@/types/orders';

const { renderPicture } = pictures;
const ORIGIN = 'https://linox.test';
const RESOURCE = `${ORIGIN}/api/mcp`;
const VERIFIER = 'v'.repeat(43);
const STORED = '2026-12-20T23:30:00.000Z';
const ID = 'ord-00000000000000000001';
const PRIVATE = /ada@example|0?803\D?123\D?4567|Marina|chi@example|08099998888|Broad Street/i;
/** Set to a folder to keep one picture of each kind for a person to look at. */
const SAMPLES = process.env.PICTURE_SAMPLES;

const product: ProductSummary = {
  id: 'rail:shirts:1', name: 'LINØX Àṣọ Òkè Shirt', imageUrl: '/a.webp', places: ['Shirts', 'New arrivals'],
  price: 45000, discountPct: 20, pieces: 3, sizes: ['S', 'M', 'L'], offSizes: ['M'], soldOut: false, hidden: false,
};
const NAMES = [
  'LINØX Àṣọ Òkè Shirt',
  'Ọmọlúàbí Ẹ̀wù Heavyweight Oversized Double-Faced Reversible Panelled Workwear Overshirt with Contrast Stitching',
  'Ụlọ Ịhụnanya Tee',
  'Ƙarfi Ɗinki Ɓangare Hoodie',
  'Averyveryverylongproductnamewithoutanyspacesatallthatmustbreaksomewheresoonerorlater',
  'Cap 🧢 日本',
  'Seventh',
  'Eighth',
];
const products = NAMES.map((name, i): ProductSummary => ({
  ...product,
  id: `rail:shirts:${i + 1}`,
  name,
  imageUrl: i % 3 === 2 ? undefined : '/a.webp',
  crop: i % 3 === 2 ? { sheet: '/sheet.webp', index: 7 } : undefined,
  discountPct: i % 2 ? 0 : 20,
  offSizes: i ? [] : ['M'],
  soldOut: i === 1,
  hidden: i === 2,
  processing: i === 3 ? 'queued' : undefined,
}));
const item: ShownItem = {
  id: 'rail-shirts-1-M-BLACK', name: 'LINØX Tee', size: 'M', category: 'Shirts', quantity: 2, price: 20000,
  imageUrl: '/a.webp',
};
const summary: OrderSummary = {
  id: ID, orderNumber: 'LNX-2612-123456', customerName: 'Ọlámidé Ẹ̀bùn Chukwụemeka', status: 'shipped', total: 1240000,
  itemCount: 2, createdAt: STORED, estimatedDelivery: '2027-01-01', late: true,
};
const preview: OrderPreview = {
  ...summary,
  items: [item],
  timeline: [{ id: 'e', status: 'shipped', title: 'Shipped', at: STORED, actor: 'admin' }],
  deliveryExtended: true,
  previousEstimatedDelivery: '2026-12-30',
  trackingMode: 'carrier',
  carrier: 'GIG Logistics',
  trackingNumber: 'GIG-123',
  trackingUrl: 'https://track.test/1',
  stockShortage: [{ name: 'LINØX Tee', pieces: 1 }],
  updatedAt: STORED,
};
const order: ShownOrder = {
  ...preview,
  email: 'ada@example.test',
  phone: '08031234567',
  address: '1 Marina Road',
  items: Array.from({ length: 8 }, (_, i) => ({ ...item, name: `${item.name} ${i + 1}` })),
  messages: [
    { id: 'm', sender: 'admin', kind: 'note', title: 'Hi', body: 'Call 08031234567', createdAt: STORED, readByCustomer: false },
  ],
  timelineTotal: 1,
  messagesTotal: 1,
  leftOut: [],
};
const diffs = products.map((before, i): ProductDiff => ({
  id: before.id,
  name: before.name,
  imageUrl: before.imageUrl,
  crop: before.crop,
  linked: i === 2,
  before,
  after: i === 7 ? null : { ...before, price: 50000, pieces: 10, sizes: ['S', 'XXL'] },
  fingerprint: 'f',
}));
const proposal = (over: Partial<ProposalView> = {}): Extract<McpView, { kind: 'proposal' }> => ({
  kind: 'proposal',
  data: {
    id: 'p1', status: 'pending', sensitive: true, emailsCustomer: true, expiresAt: '2099-01-01T00:00:00.000Z',
    actionLabel: 'Save changes', notes: ['The customer will be emailed when this is saved.'],
    preview: { type: 'products', diffs },
    ...over,
  },
});
const result: ResultView = {
  proposalId: 'p1', status: 'applied', summary: 'Saved 7 of 8 products.',
  items: NAMES.map((name, i) => ({ name, ok: i !== 7, ...(i === 7 ? { error: 'It changed in the meantime.' } : {}) })),
};
const after: OrderPreview = {
  ...preview,
  status: 'out_for_delivery',
  estimatedDelivery: '2027-01-05',
  timeline: [...preview.timeline, { id: 'n', status: 'out_for_delivery', title: 'Out for Delivery', note: 'Ẹ kú àárọ̀. It is on its way → be home.', at: STORED, actor: 'admin' }],
};
const views: Record<string, McpView> = {
  overview: {
    kind: 'overview',
    asOf: STORED,
    data: {
      days: 7, sales: 12450000, paidOrders: 31, late: 2, soldOut: 4, stuckJobs: 1, partial: true,
      byStage: { confirmed: 4, preparing: 6, shipped: 9, out_for_delivery: 2, delivered: 10 },
      lowStock: products, lowStockTotal: 23, leftOut: [],
    },
  },
  products: { kind: 'products', asOf: STORED, data: { products, total: 130, first: 51 } },
  orders: {
    kind: 'orders', asOf: STORED,
    data: { orders: Array.from({ length: 8 }, (_, i) => ({ ...summary, id: `o${i}`, late: i === 0 })), total: 8, partial: false },
  },
  order: { kind: 'order', asOf: STORED, data: order },
  'change-products': proposal(),
  'change-order': proposal({ actionLabel: 'Save and email customer', preview: { type: 'order', before: preview, after } }),
  'change-message': proposal({
    actionLabel: 'Send message and email customer',
    preview: {
      type: 'message', before: preview, after: preview, title: 'About your order', emailDelivery: 'Estimated delivery: 2027-01-05',
      body: 'Good day,\n\nẸ jọ̀ọ́, your order is a little late “because of the rain” — we’re sorry…\nLINØX',
    },
  }),
  'change-offline-order': proposal({
    actionLabel: 'Log paid order', emailsCustomer: false,
    preview: { type: 'offline-order', customerName: 'Chi Eze', items: [{ ...item, id: '' }], total: 40000 },
  }),
  'hidden-values': proposal({
    actionLabel: 'Mark as out for delivery', sensitive: false,
    preview: {
      type: 'order', before: { ...preview, carrier: 'Ask 08031234567', trackingNumber: '08031234567' },
      after: { ...after, carrier: 'Ask 08099998888', trackingNumber: '08099998888', trackingUrl: 'https://wa.me/2348099998888' },
    },
  }),
  result: { kind: 'result', data: result },
  'result-not-certain': {
    kind: 'result',
    data: {
      ...result, summary: 'Saved 6 of 8 products. 1 was not saved. 1 may have been saved, check before retrying.',
      items: result.items.map((entry, i) => (i === 6 ? { ...entry, ok: false, unsure: true } : entry)),
    },
  },
};

let photo: Buffer;
let sheet: Buffer;
const realFetch = globalThis.fetch;
const fetched = vi.fn<(address: string, init?: RequestInit) => Promise<Response>>();
const reply = (body: Buffer | string, status = 200) =>
  new Response(typeof body === 'string' ? body : new Uint8Array(body), { status });
const solid = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } });

beforeEach(async () => {
  // For samples, the store's own rail sheet stands in for every photo.
  const real = SAMPLES ? readFileSync('public/assets/offcut-sheet.webp') : null;
  photo ??= real ?? (await solid(700, 900, '#884422').webp().toBuffer());
  sheet ??= real ?? (await solid(1000, 500, '#224488').webp().toBuffer());
  fetched.mockReset();
  fetched.mockImplementation(async (address) => reply(address.includes('sheet') ? sheet : photo));
  vi.stubGlobal('fetch', (asked: string | URL | Request, init?: RequestInit) => {
    const address = asked instanceof Request ? asked.url : String(asked);
    // The library that draws holds its own code this way. No network is involved.
    return address.startsWith('data:application/') ? realFetch(address) : fetched(address, init);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const words = (view: McpView, most = 6) => JSON.stringify(pictureContent(view, most));
const size = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];

describe('every kind of picture', () => {
  it('each PNG is under 1 MB and 1200 pixels wide', async () => {
    if (SAMPLES) mkdirSync(SAMPLES, { recursive: true });
    for (const [name, view] of Object.entries(views)) {
      const start = performance.now();
      const png = await renderPicture(view, { site: ORIGIN });
      const took = Math.round(performance.now() - start);
      expect(png?.subarray(1, 4).toString(), name).toBe('PNG');
      if (!png) continue;
      expect(png.byteLength, name).toBeLessThan(1_000_000);
      const [width, height] = size(png);
      expect(width, name).toBe(1200);
      expect(height, name).toBeGreaterThan(300);
      expect(height, name).toBeLessThanOrEqual(6000);
      if (SAMPLES) {
        writeFileSync(path.join(SAMPLES, `${name}.png`), png);
        appendFileSync(path.join(SAMPLES, 'sizes.txt'), `${name}: ${width}x${height}, ${png.byteLength} bytes, ${took} ms\n`);
      }
    }
  }, 60_000);

  it('no picture holds an email, phone or address, wherever it was typed', () => {
    for (const [name, view] of Object.entries(views)) expect(words(view), name).not.toMatch(PRIVATE);
    const leaky: ShownOrder = {
      ...order,
      customerName: 'Ada 0803 123 4567',
      carrier: 'ada@example.test',
      trackingNumber: '08031234567',
      trackingUrl: 'https://track.test/?to=ada@example.test',
      items: [{ ...item, name: 'To 1 Marina Road', size: '08031234567', category: 'ada@example.test' }],
      stockShortage: [{ name: 'ada@example.test', pieces: 1 }],
    };
    const drawn = words({ kind: 'order', data: leaky });
    expect(drawn).not.toMatch(PRIVATE);
    expect(drawn).toContain('email, phone and address');
    const named = { ...product, name: 'Ask chi@example.test', sizes: ['08099998888'] };
    for (const view of [
      { kind: 'products', data: { products: [named], total: 1 } },
      proposal({ preview: { type: 'products', diffs: [{ ...diffs[0], name: named.name, before: product, after: named }] } }),
      { kind: 'result', data: { ...result, summary: `Saved “${named.name}”.`, items: [{ name: named.name, ok: true }, { name: 'x', ok: false, error: named.name }] } },
      { kind: 'orders', data: { orders: [{ ...summary, customerName: 'ada@example.test' }], total: 1, partial: false } },
    ] as McpView[]) {
      expect(words(view), view.kind).not.toMatch(PRIVATE);
    }
  });

  it('a list of number sizes is not taken for a phone number', () => {
    const shoe = { ...product, sizes: ['38', '39', '40', '41', '42', '43', '44', '45'], offSizes: [] };
    const list = words({ kind: 'products', data: { products: [shoe], total: 1 } });
    const change = words(proposal({ preview: { type: 'products', diffs: [{ ...diffs[0], before: shoe, after: { ...shoe, sizes: [...shoe.sizes, '46'] } }] } }));
    for (const drawn of [list, change]) {
      expect(drawn).toContain('38, 39, 40, 41, 42, 43, 44, 45');
      expect(drawn).not.toContain('Hidden');
    }
  });

  it('shows customer names, and what is not known in an old order', () => {
    expect(words(views.orders)).toContain(summary.customerName);
    const old = { ...order, customerName: null, email: null, address: null, stockShortage: null, carrier: null };
    const drawn = words({ kind: 'order', data: old } as unknown as McpView);
    expect(drawn).toContain('Not known');
    expect(drawn).not.toMatch(/undefined|"null"/);
  });

  it('shows at most 6 entries and says how many more there are', () => {
    const entries = (view: McpView) => words(view).match(/"type":"entry"/g)?.length;
    for (const name of ['overview', 'products', 'orders', 'order', 'change-products', 'result']) {
      expect(entries(views[name]), name).toBe(6);
      expect(words(views[name]), name).toMatch(/and \d+ more/);
    }
    expect(words(views.products)).toContain('Showing 51 to 56 of 130 products.');
    expect(words(views.products)).toContain('and 74 more');
    expect(words(views.overview)).toContain('and 17 more');
  });

  it('deletions and failures cannot hide among the entries left out', () => {
    const deleted = (n: number) => diffs.map((diff, i) => (i < n ? { ...diff, after: null } : diff));
    const drawn = words(proposal({ preview: { type: 'products', diffs: deleted(8) } }));
    expect(drawn).toContain('Deletes 8 products');
    expect(drawn).toContain('and 2 more, 2 deletions among them');
    expect(words(views['change-products'])).toContain('Will be deleted for good');
    expect(words(views.result)).toContain('It changed in the meantime.');
    const failed = { ...result, items: result.items.map((entry) => ({ ...entry, ok: false })) };
    expect(words({ kind: 'result', data: failed })).toContain('and 2 more, 2 of them not saved');
  });

  it('a save that is not certain is never called unsaved', () => {
    const items = result.items.map(({ name }) => ({ name, ok: false, unsure: true as const }));
    const drawn = words({ kind: 'result', data: { ...result, items } }, 1);
    expect(drawn).toContain('and 7 more, 7 of them not confirmed as saved');
    const mixed = { ...result, items: [...result.items.slice(6), ...items.slice(0, 2)] };
    expect(words({ kind: 'result', data: mixed }, 0)).toContain('and 4 more, 1 of them not saved, 2 of them not confirmed as saved');
    const unsure = { ...result, items: items.slice(0, 7) };
    const all = words({ kind: 'result', data: unsure }, 6);
    expect(all).toContain('Not confirmed as saved. Check the LINØX page.');
    expect(all).toContain('and 1 more, 1 of them not confirmed as saved');
    expect(all).not.toMatch(/not (everything was )?saved/i);
  });
});

describe('a prepared change', () => {
  const kinds = Object.keys(views).filter((name) => name.startsWith('change-'));

  it('says that it is not saved yet, and who decides', () => {
    for (const name of kinds) {
      expect(words(views[name]), name).toContain('Not saved yet');
      expect(words(views[name]), name).toContain('A person must approve this on the LINØX page');
      expect(words(views[name]), name).not.toMatch(/"(?:Saved|Approved)"|"tone":"ok"/);
    }
    expect(words(proposal({ sensitive: false }))).toContain('It is saved when the app says that the admin agreed.');
  });

  it('holds the facts of the approval page', () => {
    const change = words(views['change-order']);
    for (const text of ['Out for Delivery', '5 Jan 2027', 'GIG Logistics', 'Paid for but out of stock', 'The customer will be emailed', 'Note: added, on the LINØX page', 'history is on the LINØX page', 'Good to know']) {
      expect(change).toContain(text);
    }
    expect(words(views['change-message'])).toContain('Message: added, on the LINØX page');
    expect(words(views['change-message'])).toContain('Estimated delivery: 2027-01-05');
    expect(words(views['change-offline-order'])).toContain('Total: ₦40,000');
    expect(words(views['change-offline-order'])).toContain('are on the LINØX page');
    expect(words(views['change-products'])).toContain('shares this price');
  });

  it('says that a hidden value changed', () => {
    const change = (before: Partial<OrderPreview>, next: Partial<OrderPreview>) =>
      words(proposal({ preview: { type: 'order', before: { ...preview, ...before }, after: { ...after, ...next } } }));
    for (const field of ['carrier', 'trackingNumber', 'trackingUrl'] as const) {
      const link = field === 'trackingUrl' ? 'https://wa.me/' : '';
      const drawn = change({ [field]: `${link}08031234567` }, { [field]: `${link}08099998888` });
      expect(drawn, field).toContain('"before":"Hidden: contact details","after":"Changed, hidden: contact details"');
      expect(drawn, field).not.toMatch(/0803123|0809999|wa\.me/);
      expect(drawn, field).toContain('LINØX page has this text');
    }
    expect(change({ carrier: 'Ask 08031234567' }, { carrier: 'Ask 08031234567' })).not.toContain('"label":"Courier"');
    const sized = (...sizes: string[]) => ({ ...product, sizes });
    const sizes = words(proposal({ preview: { type: 'products', diffs: [{ ...diffs[0], before: sized('S', '08031234567'), after: sized('S', '08099998888') }] } }));
    expect(sizes).toContain('"after":"S, Changed, hidden: contact details"');
  });

  it('the lines of the email hide what the courier fields hide, and say so', () => {
    const drawn = words(proposal({ preview: { type: 'order', before: preview, after: { ...after, carrier: 'Musa 08099998888', trackingNumber: '08099998888', trackingUrl: 'https://wa.me/2348099998888' } } }));
    expect(drawn).not.toMatch(/0?8099998888/);
    expect(drawn).toContain('Carrier tracking: Hidden: contact details');
  });

  it('never draws the text of a message or note, whatever it is given', () => {
    const typed = 'Leave it with the tailor';
    const noted = { ...after, timeline: after.timeline.map((event) => ({ ...event, title: typed, note: typed })) };
    for (const status of ['pending', 'applied', 'cancelled'] as const) {
      for (const preview of [
        { type: 'message', before: noted, after: { ...noted, timeline: [...noted.timeline, { ...noted.timeline[1], id: 'new' }] }, title: typed, body: typed },
        { type: 'order', before: { ...after, timeline: [] }, after: noted },
      ] satisfies ProposalView['preview'][]) {
        const drawn = words(proposal({ status, preview }));
        expect(drawn, status).not.toContain(typed);
        expect(drawn, status).toContain('Out for Delivery');
        expect(drawn, status).toContain(status === 'pending' ? 'Note: added, on the LINØX page' : 'Note: added. The LINØX page of the order has it once it is saved.');
      }
    }
    expect(JSON.stringify([words(views['change-message']), words(views['change-order'])])).not.toMatch(/because of the rain|About your order|be home/);
  });

  it('checks each note once more before it is drawn', () => {
    expect(words(proposal({ notes: ['These change too: "Ask chi@example.test 08099998888".'] }))).not.toMatch(PRIVATE);
  });

  it('no longer says so once it is settled', () => {
    const settled = words({ ...proposal({ status: 'applied' }), result });
    expect(settled).not.toContain('Not saved yet');
    expect(settled).toContain('Not everything was saved');
  });
});

describe('letters', () => {
  it('the font has ₦, Ø, → and the letters of Yoruba, Igbo and Hausa', async () => {
    const { canDraw } = await loadFonts();
    const wanted = '₦Ø→×…“”‘’–—·ẸẹỌọṢṣỊịỤụṄṅƁɓƊɗƘƙƳƴáàāéèńǹ\u0300\u0301\u0304\u0323\ufffd';
    expect([...wanted].filter((char) => !canDraw(char.codePointAt(0) ?? 0))).toEqual([]);
  });

  it('a character the font lacks is marked and never downloaded', async () => {
    const strange = '🧢 👩🏽‍💻 🇳🇬 日本語 العربية עברית हिन्दी 𝒳 ☎️ 1️⃣ ✓ \ue000 \ud800 a\u20dd';
    const all = products.map((entry) => ({ ...entry, name: strange, sizes: [strange], places: [strange] }));
    const list: McpView = { kind: 'products', data: { products: all, total: 8 } };
    const letter = proposal({
      actionLabel: strange,
      notes: [strange],
      preview: { type: 'message', before: { ...preview, customerName: strange }, after, title: strange, body: strange },
    });
    for (const view of [list, letter]) expect(await renderPicture(view)).not.toBeNull();
    expect(fetched).not.toHaveBeenCalled();
    const pen = createPen((await loadFonts()).canDraw, 1000);
    expect(pen.write('Cap 🧢!')).toBe('Cap \ufffd!');
    expect(pen.notes().join()).toContain('cannot show');
  }, 30_000);

  it('keeps the accent of a dotted letter in its place', async () => {
    const pen = createPen((await loadFonts()).canDraw, 1000);
    expect(pen.write('Ẹ̀wù ọ́ ṣ')).toBe('\u00c8\u0323w\u00f9 \u00f3\u0323 \u1e63');
  });

  it('drops direction and invisible characters, and says so', async () => {
    const pen = createPen((await loadFonts()).canDraw, 1000);
    expect(pen.write('a\u202eb\u200b\u2066c\u00ad\u0007\ufeffd\u{e0041}e')).toBe('abcde');
    expect(pen.notes()).toEqual(['Some text holds invisible characters.']);
  });

  it('cuts long text and long columns of lines, and says so', async () => {
    const { canDraw } = await loadFonts();
    const pen = createPen(canDraw, 10);
    expect(pen.write('12345678901')).toBe('1234567890…');
    expect(pen.notes().join()).toContain('cut short');
    const lines = createPen(canDraw, 5000);
    expect(lines.write('a\n'.repeat(500)).split('\n')).toHaveLength(30);
  });

  it('stays within its height, even for the longest text', async () => {
    const long = 'W'.repeat(1000);
    const huge = diffs.map((diff) => ({
      ...diff,
      name: long,
      after: { ...diff.before, name: long, sizes: Array.from({ length: 16 }, () => 'W'.repeat(16)), places: [long] },
    }));
    const png = await renderPicture(proposal({ preview: { type: 'products', diffs: huge } }));
    expect(png && size(png)[1]).toBeLessThanOrEqual(6000);
  }, 30_000);
});

describe('photos', () => {
  const own = { imageUrl: '/a.webp' };
  const load = (...refs: Parameters<typeof loadPhotos>[0]) => loadPhotos(refs, ORIGIN);

  it('come only from the LINØX site, without redirects', async () => {
    await load(
      own,
      ...['https://evil.test/a.png', '//evil.test/a.png', 'http://linox.test/a.png', 'https://linox.test@evil.test/a', 'https://linox.test.evil.test/a', 'https://linox.test:8080/a', 'data:image/png;base64,AAAA', 'file:///etc/passwd', '\\\\evil.test\\a'].map(
        (imageUrl) => ({ imageUrl })
      )
    );
    expect(fetched.mock.calls.map(([address]) => address)).toEqual([`${ORIGIN}/a.webp`]);
    expect(fetched.mock.calls[0][1]).toMatchObject({ redirect: 'error' });
    fetched.mockClear();
    await loadPhotos([own], undefined);
    expect(fetched).not.toHaveBeenCalled();
  });

  it('cuts one picture from a sheet, which is loaded once', async () => {
    const half = await solid(500, 500, '#ff0000').png().toBuffer();
    sheet = await solid(1000, 500, '#0000ff').composite([{ input: half, left: 0, top: 0 }]).webp({ lossless: true }).toBuffer();
    const refs = [0, 4].map((index) => ({ crop: { sheet: '/sheet.webp', index } }));
    const tiles = await load(...refs);
    expect(fetched).toHaveBeenCalledTimes(1);
    const colors = await Promise.all(
      refs.map(async (ref) => {
        const tile = sharp(Buffer.from(tiles.get(photoKey(ref))?.split(',')[1] ?? '', 'base64'));
        expect(await tile.metadata()).toMatchObject({ width: TILE.width, height: TILE.height });
        return (await tile.stats()).dominant;
      })
    );
    expect(colors[0].r).toBeGreaterThan(200);
    expect(colors[1].b).toBeGreaterThan(200);
  });

  it('a refused, broken or oversized photo, or a drawing with links in it, leaves the tile empty', async () => {
    const vast = new ReadableStream<Uint8Array>({
      pull: (stream) => stream.enqueue(new Uint8Array(1024 * 1024)),
    });
    const answers: (() => Promise<Response>)[] = [
      async () => reply('gone', 404),
      async () => reply('not a photo'),
      async () => reply('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><image href="https://evil.test/a.png"/></svg>'),
      async () => new Response(vast),
      async () => Promise.reject(new TypeError('redirected')),
    ];
    for (const answer of answers) {
      fetched.mockImplementation(answer);
      expect((await load(own)).size).toBe(0);
    }
    expect(await renderPicture(views.products, { site: ORIGIN })).not.toBeNull();
  }, 30_000);

  it('at most two are decoded at the same time', async () => {
    const turn = takeTurns(2);
    let [busy, most] = [0, 0];
    const work = (fails: boolean) => turn(async () => {
      most = Math.max(most, (busy += 1));
      await new Promise((resolve) => setTimeout(resolve, 1));
      busy -= 1;
      if (fails) throw new Error('broken');
    });
    const done = await Promise.allSettled([true, false, true, false, false].map(work));
    expect(done.filter(({ status }) => status === 'fulfilled')).toHaveLength(3);
    expect(most).toBe(2);
  });

  it('leaves out a photo of more than about 12 million pixels', async () => {
    fetched.mockImplementation(async (address) =>
      reply(await solid(4032, address.includes('phone') ? 3024 : 3200, '#884422').webp().toBuffer())
    );
    const loaded = await load({ imageUrl: '/phone.webp' }, { imageUrl: '/vast.webp' });
    expect([...loaded.keys()]).toEqual(['/phone.webp']);
  }, 30_000);

  it('a slow photo is given up after 3 seconds, and the others stay', async () => {
    fetched.mockImplementation((address) =>
      address.includes('slow') ? new Promise<Response>(() => undefined) : Promise.resolve(reply(photo))
    );
    const start = Date.now();
    const loaded = await load(own, { imageUrl: '/slow.webp' });
    expect(Date.now() - start).toBeLessThan(3600);
    expect([...loaded.keys()]).toEqual(['/a.webp']);
  }, 10_000);
});

describe('in an answer', () => {
  interface Part { type: string; text?: string; data?: string; mimeType?: string }
  interface Reply { isError?: boolean; content: Part[]; structuredContent?: Record<string, unknown> }
  const stored: LinoxOrder = {
    id: ID, orderNumber: 'LNX-2612-123456', userId: 'c', customerName: 'Ada Obi', customerEmail: 'ada@example.test',
    customerPhone: '08031234567', shippingAddress: '1 Marina Road',
    items: [{ id: 'rail-shirts-1-M-BLACK', name: 'Tee', size: 'M', quantity: 2, price: 20000 }],
    subtotal: 40000, currency: 'NGN', paymentStatus: 'paid', paidAt: STORED, status: 'confirmed',
    estimatedDelivery: '2099-01-10', deliveryExtended: false, trackingMode: 'manual', messages: [],
    timeline: [{ id: 'e1', status: 'confirmed', title: 'Confirmed', at: STORED, actor: 'system' }],
    createdAt: STORED, updatedAt: STORED,
  };

  beforeEach(() => {
    resetMemoryFirestore();
    vi.stubEnv('MCP_ENABLED', 'true');
    vi.stubEnv('APP_URL', ORIGIN);
    vi.stubEnv('URL', '');
    vi.stubEnv('ADMIN_EMAILS', 'owner@linox.test');
    db.docs.set(`orders/${ID}`, stored);
    const items = [1, 2].map((n) => ({ name: `Shirt ${n}`, price: '₦40,000', spriteIndex: n, availablePieces: n }));
    db.docs.set(HOMEPAGE_DOC_PATH, {
      updatedAt: STORED, looks: [], runwayProducts: {}, shelfProducts: { caps: [], bags: [], shoes: [] },
      railCategories: Object.fromEntries(
        ['shirts', 'trousers', 'jorts', 'hoodies', 'tracksuits', 'outerwear'].map((key) => [
          key, { key, label: key, title: key, items: key === 'shirts' ? items : [] },
        ])
      ),
    });
  });

  async function connect(ui: boolean) {
    const code = await createCode({
      grant: { uid: 'u1', email: 'owner@linox.test', provider: 'google', clientId: 'mcp_desk', clientName: 'Desk', scopes: ['admin:read', 'admin:write'] },
      redirectUri: 'https://desk.example/cb',
      codeChallenge: createHash('sha256').update(VERIFIER).digest('base64url'),
      resource: RESOURCE,
    });
    const { accessToken } = await exchangeCode({ code, clientId: 'mcp_desk', codeVerifier: VERIFIER, resource: RESOURCE });
    return async (name: string, args: Record<string, unknown> = {}): Promise<Reply> => {
      const capabilities = ui
        ? { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }
        : {};
      const res = await POST(
        new Request(RESOURCE, {
          method: 'POST',
          headers: {
            'content-type': 'application/json', accept: 'application/json, text/event-stream',
            authorization: `Bearer ${accessToken}`, 'mcp-protocol-version': '2026-07-28',
            'mcp-method': 'tools/call', 'mcp-name': name,
          },
          body: JSON.stringify({
            jsonrpc: '2.0', id: 1, method: 'tools/call',
            params: {
              name, arguments: args,
              _meta: {
                'io.modelcontextprotocol/protocolVersion': '2026-07-28',
                'io.modelcontextprotocol/clientInfo': { name: 'desk', version: '1' },
                'io.modelcontextprotocol/clientCapabilities': capabilities,
              },
            },
          }),
        })
      );
      const text = await res.text();
      const data = text.split('\n').find((row) => row.startsWith('data: {'));
      return (JSON.parse(data ? data.slice(6) : text) as { result: Reply }).result;
    };
  }
  const price = { products: [{ id: 'rail:shirts:1', action: 'update', price: 45000 }] };
  /** Every visual tool, with the page its answer names. */
  async function every(call: Awaited<ReturnType<typeof connect>>) {
    const prepared = await call('change_products', price);
    const calls: [string, Record<string, unknown>, string][] = [
      ['store_overview', { days: 30 }, '/view/overview/30'],
      ['find_products', {}, '/view/products/rail%3Ashirts%3A1'],
      ['find_orders', {}, `/view/orders/${ID}`],
      ['show_order', { order: ID }, `/view/order/${ID}`],
      ['change_products', price, '/approve/'],
      ['change_order', { order: ID, status: 'shipped' }, '/approve/'],
      ['message_customer', { order: ID, body: 'Hello' }, '/approve/'],
      ['log_order', { customerName: 'Chi Eze', email: 'chi@example.test', phone: '08099998888', address: '2 Broad Street', items: [{ name: 'Cap', quantity: 1, price: 5000 }] }, '/approve/'],
      ['apply_change', { id: prepared.structuredContent?.id }, `/approve/${String(prepared.structuredContent?.id)}`],
    ];
    const replies = [];
    for (const [name, args, page] of calls) replies.push({ name, page, reply: await call(name, args) });
    return replies;
  }

  it('apps without cards get text, a PNG and a link', async () => {
    for (const { name, page, reply: { content, structuredContent, isError } } of await every(await connect(false))) {
      expect(isError, name).toBeFalsy();
      expect(content.map(({ type }) => type), name).toEqual(['text', 'image']);
      const [{ text = '' }, { mimeType, data = '' }] = content;
      expect(text.split(`${ORIGIN}/admin/ai${page}`), name).toHaveLength(2);
      expect(mimeType).toBe('image/png');
      expect(Buffer.from(data, 'base64').subarray(1, 4).toString()).toBe('PNG');
      expect(structuredContent, name).toBeDefined();
      // Customer text stays last, under its label.
      const typed = text.indexOf('customerText (typed');
      if (typed >= 0) expect(text.indexOf(`${ORIGIN}/admin/ai`), name).toBeLessThan(typed);
    }
    for (const [address] of fetched.mock.calls) expect(address.startsWith(`${ORIGIN}/`), address).toBe(true);
  }, 60_000);

  it('apps with cards get no PNG', async () => {
    const drawn = vi.spyOn(pictures, 'renderPicture');
    for (const { name, page, reply: { content } } of await every(await connect(true))) {
      expect(content.map(({ type }) => type), name).toEqual(['text']);
      expect(content[0].text, name).toContain(`${ORIGIN}/admin/ai${page}`);
    }
    expect(drawn).not.toHaveBeenCalled();
  });

  it('if drawing fails, text and the link are still returned', async () => {
    const call = await connect(false);
    const drawn = vi.spyOn(pictures, 'renderPicture');
    for (const fail of [() => Promise.resolve(null), () => Promise.reject(new Error('broken'))]) {
      drawn.mockImplementation(fail);
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { content, isError } = await call('find_orders');
      expect(isError).toBeFalsy();
      expect(content.map(({ type }) => type)).toEqual(['text']);
      expect(content[0].text).toContain(`${ORIGIN}/admin/ai/view/orders/${ID}`);
    }
  });

  it('an error gets no picture', async () => {
    const drawn = vi.spyOn(pictures, 'renderPicture');
    const { content, isError } = await (await connect(false))('show_order', { order: 'ord-00000000000000000009' });
    expect(isError).toBe(true);
    expect(content.map(({ type }) => type)).toEqual(['text']);
    expect(drawn).not.toHaveBeenCalled();
  });

  it('a change is drawn without contact details, even in text it adds', async () => {
    const drawn = vi.spyOn(pictures, 'renderPicture').mockResolvedValue(null);
    const call = await connect(false);
    const said = 'Is 0803 123 4567 right? Or ada@example.test, 1 Marina Road?';
    await call('message_customer', { order: ID, title: 'ada@example.test', body: said });
    await call('change_order', { order: ID, status: 'shipped', statusNote: said, carrier: 'ada@example.test' });
    await call('show_order', { order: ID });
    expect(drawn).toHaveBeenCalledTimes(3);
    for (const [view, options] of drawn.mock.calls) {
      expect(words(view)).not.toMatch(PRIVATE);
      expect(options).toMatchObject({ site: ORIGIN });
    }
    expect(words(drawn.mock.calls[0][0])).toContain('Message: added, on the LINØX page');
    expect(words(drawn.mock.calls[1][0])).toContain('Pictures never show contact details');
    drawn.mockClear();
    await call('change_order', { order: ID, status: 'shipped', statusNote: 'Coming to Marina Road today', carrier: 'Musa 08099998888', trackingNumber: '08099998888', trackingUrl: 'https://wa.me/2348099998888' });
    expect(words(drawn.mock.calls[0][0])).not.toMatch(PRIVATE);
    expect(words(drawn.mock.calls[0][0])).not.toContain('2348099998888');
  });

  it('gives up on a drawing that takes too long', async () => {
    fetched.mockImplementation(() => new Promise<Response>(() => undefined));
    const start = Date.now();
    expect(await renderPicture(views.products, { site: ORIGIN, limitMs: 100 })).toBeNull();
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
