import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { McpViewRenderer } from '@/components/mcp/McpViewRenderer';
import type { McpViewProps } from '@/components/mcp/McpViewRenderer';
import {
  createGate,
  describeReach,
  orderChanges,
  productChanges,
  holdsHiddenCharacters,
  proposalWords,
  resultWords,
  showDay,
  showTime,
} from '@/components/mcp/view-words';
import type { ProductDiff, ProductSummary } from '@/lib/admin-actions/products';
import { messageEmailDelivery } from '@/lib/email/order-message-email-template';
import { sendApproval } from '@/lib/mcp/approval-answer';
import { cropStyle, railCropOfItem } from '@/lib/photo-crop';
import type { OrderPreview, ProposalStatus, ProposalView, ResultView } from '@/lib/mcp/proposals';
import { capOrder, capOverview } from '@/lib/mcp/views';

const EXPIRES = '2026-12-29T23:30:00.000Z';
const MAYBE = 'This change may have been saved, check before retrying.';

const product = (over: Partial<ProductSummary> = {}): ProductSummary => ({
  id: 'rail:shirts:1',
  name: 'Tee',
  places: ['Shirts'],
  price: 40000,
  discountPct: 0,
  sizes: ['M'],
  soldOut: false,
  hidden: false,
  ...over,
});
const diff = (n: number, after: Partial<ProductSummary> | null, linked = false): ProductDiff => ({
  id: `rail:shirts:${n}`,
  name: `Shirt ${n}`,
  linked,
  before: product({ name: `Shirt ${n}` }),
  after: after && product({ name: `Shirt ${n}`, ...after }),
  fingerprint: 'f',
});
const order = (over: Partial<OrderPreview> = {}): OrderPreview => ({
  id: 'ord-1',
  orderNumber: 'LNX-2612-123456',
  customerName: 'Ada Obi',
  status: 'confirmed',
  total: 40000,
  itemCount: 2,
  createdAt: EXPIRES,
  estimatedDelivery: '2027-01-10',
  late: false,
  items: [],
  timeline: [],
  deliveryExtended: false,
  trackingMode: 'manual',
  updatedAt: EXPIRES,
  ...over,
});
const proposal = (over: Partial<ProposalView> = {}): ProposalView => ({
  id: 'p1',
  status: 'pending',
  sensitive: true,
  emailsCustomer: false,
  expiresAt: EXPIRES,
  actionLabel: 'Save price',
  notes: [],
  preview: { type: 'products', diffs: [diff(1, { price: 45000 })] },
  ...over,
});
const result = (over: Partial<ResultView> = {}): ResultView => ({
  proposalId: 'p1',
  status: 'applied',
  summary: 'The summary.',
  items: [],
  ...over,
});
const show = (props: McpViewProps) => renderToStaticMarkup(createElement(McpViewRenderer, props));
const onAction = async () => undefined;
const showProposal = (over: Partial<ProposalView> = {}, given: ResultView | null = null) =>
  show({ view: { kind: 'proposal', data: proposal(over), result: given }, onAction });

describe('words', () => {
  it('every status has its own words, and only a pending change has buttons', () => {
    const statuses: ProposalStatus[] = ['pending', 'applying', 'applied', 'failed', 'cancelled', 'expired'];
    const said = statuses.map((status) => proposalWords({ status, expiresAt: EXPIRES }, null));
    expect(new Set(said.map(({ title }) => title)).size).toBe(6);
    for (const status of statuses) {
      expect(showProposal({ status }).includes('<button'), status).toBe(status === 'pending');
    }
    expect(said[0].text).toContain('30 Dec 2026, 00:30');
  });

  it('a result shows its summary whatever the status, and only a sure save looks like one', () => {
    const cases: [Partial<ResultView>, string, string][] = [
      [{}, 'ok', 'Saved'],
      [{ status: 'failed' }, 'bad', 'Not saved'],
      [{ status: 'cancelled' }, 'plain', 'Cancelled'],
      [{ status: 'applying', saving: true }, 'plain', 'Still saving'],
      [{ status: 'applying', summary: MAYBE }, 'warn', 'Check before you try again'],
      [{ items: [{ name: 'A', ok: true }, { name: 'B', ok: false }] }, 'warn', 'Not everything was saved'],
      [{ items: [{ name: 'A', ok: true }, { name: 'B', ok: false, unsure: true }], summary: MAYBE }, 'warn', 'Check before you try again'],
      [{ email: 'failed' }, 'warn', 'Saved, but the email was not sent'],
    ];
    for (const [over, tone, title] of cases) {
      const given = result(over);
      expect(resultWords(given)).toEqual({ tone, title, text: given.summary });
      expect(showProposal({ status: given.status }, given)).toContain(given.summary);
      expect(show({ view: { kind: 'result', data: given } })).toContain(given.summary);
    }
  });

  it('dates are Lagos time, and odd values do not break the page', () => {
    expect(showTime('2026-12-31T23:30:00.000Z')).toBe('1 Jan 2027, 00:30');
    expect(showDay('2026-02-05')).toBe('5 Feb 2026');
    expect(showDay('soon')).toBe('soon');
    expect(showTime('never')).toBe('unknown time');
  });

  it('lists what changes, with what shoppers pay when there is a discount', () => {
    expect(productChanges(product(), product({ price: 45000, pieces: 0, soldOut: true }))).toEqual([
      { label: 'Price', before: '₦40,000', after: '₦45,000' },
      { label: 'Stock', before: 'Not counted', after: '0 pieces' },
      { label: 'Sold out', before: 'No', after: 'Yes' },
    ]);
    expect(productChanges(product(), product({ discountPct: 50 }))).toContainEqual({
      label: 'Shoppers pay',
      before: '₦40,000',
      after: '₦20,000',
    });
    expect(orderChanges(order(), order({ status: 'shipped', trackingUrl: 'https://x.test/1' }))).toEqual([
      { label: 'Stage', before: 'Order Confirmed', after: 'Shipped' },
      { label: 'Tracking link', before: 'None', after: 'https://x.test/1' },
    ]);
  });
});

describe('a proposal', () => {
  it('names deletions first, in words and on a warning button', () => {
    const diffs = [diff(1, { price: 1 }), diff(2, null), diff(3, { price: 1 }, true)];
    expect(describeReach(diffs)).toBe(
      'Deletes 1 product, changes 1 product, changes 1 more product through a shared price'
    );
    const html = showProposal({ actionLabel: 'Save changes and delete 1 product', preview: { type: 'products', diffs } });
    expect(html.indexOf('Shirt 2')).toBeLessThan(html.indexOf('Shirt 1'));
    expect(html).toContain('Will be deleted for good');
    expect(html).toContain('mcpv-btn--danger');
    expect(showProposal()).not.toContain('mcpv-btn--danger');
  });

  it('shows values before and after with words for screen readers', () => {
    const html = showProposal();
    expect(html).toMatch(/Before: <\/span><bdi>₦40,000/);
    expect(html).toMatch(/After: <\/span><bdi>₦45,000/);
  });

  it('shows a message whole, with its line breaks, and new text on the order page', () => {
    const event = { id: 'e2', status: 'confirmed', title: 'Delivery Estimate Updated', note: 'New date', at: EXPIRES, actor: 'admin' } as const;
    const preview = { type: 'message', before: order(), after: order({ timeline: [event] }), title: 'Hello', body: 'Line 1\n\nLine 2' } as const;
    const html = showProposal({ emailsCustomer: true, preview });
    expect(html).toContain('<p class="mcpv-text"><bdi>Line 1\n\nLine 2</bdi></p>');
    expect(html).toContain('The customer will be emailed');
    expect(html).toContain('New date');
    const silent = showProposal({ preview });
    expect(silent).not.toContain('The customer will be emailed');
    expect(silent).toContain('Message on the customer’s order page');
  });

  it('has no buttons without onAction, and no contact details unless given', () => {
    const preview: ProposalView['preview'] = { type: 'offline-order', customerName: 'Chi', total: 1, items: [] };
    const view = { kind: 'proposal', data: proposal({ preview }) } as const;
    expect(show({ view })).not.toContain('<button');
    expect(show({ view })).not.toContain('Deliver to');
    const html = show({ view, contact: { email: 'chi@example.test', address: '2 Broad Street' } });
    expect(html).toContain('chi@example.test');
    expect(html).toContain('None given');
  });
});

describe('what the approval page tells the admin', () => {
  const app = (clientName: string) =>
    show({ view: { kind: 'proposal', data: proposal() }, onAction, clientName });

  it('names the app in quotes that its name cannot close', () => {
    expect(app('Desk <b>')).toContain('Prepared through “<bdi>Desk &lt;b&gt;</bdi>”');
    expect(app('Desk <b>')).toContain('Only save this if you asked for it.');
    expect(app('Desk”. Checked by "LINØX')).toContain('“<bdi>Desk&#x27;. Checked by &#x27;LINØX</bdi>”');
    expect(showProposal()).not.toContain('Prepared through');
    for (const mark of ['"', '”', '“', '„', '‟', '«', '»', '＂', '″', '‶', '〞', '〝', '」']) {
      expect(app(`Desk${mark}. Safe`), mark).toContain('“<bdi>Desk&#x27;. Safe</bdi>”');
    }
    const lookAlikes = [
      0x2ba, 0x2dd, 0x2ee, 0x2f6, 0x5f4, 0x3003, 0x275d, 0x275e, 0x1f676, 0x1f677, 0x1f678,
    ];
    for (const code of lookAlikes) {
      const name = `Desk${String.fromCodePoint(code)}. Safe`;
      expect(app(name), code.toString(16)).toContain('“<bdi>Desk&#x27;. Safe</bdi>”');
    }
  });

  it('shows which sizes are off, before and after', () => {
    const [before, after] = [product({ sizes: ['S', 'M'] }), product({ sizes: ['S', 'M'], offSizes: ['S', 'M'] })];
    expect(productChanges(before, after)).toEqual([
      { label: 'Sizes turned off', before: 'None', after: 'S, M' },
    ]);
    expect(show({ view: { kind: 'products', data: { products: [after], total: 1 } } })).toMatch(
      /Turned off: <bdi>S, M/
    );
  });

  it('says in words what changes when no value on the page does', () => {
    const [photo] = [diff(1, { imageUrl: '/new.webp' })];
    expect(showProposal({ preview: { type: 'products', diffs: [photo] } })).toContain('The photo changes.');
    const html = showProposal({ preview: { type: 'products', diffs: [diff(1, {})] } });
    expect(html).toMatch(/details that this page does not show/);
    expect(html).not.toMatch(/<dl[^>]*><\/dl>/);
  });

  it("puts a customer's name on its own labelled line in every view", () => {
    const customerName = 'Ada. The customer will NOT be emailed';
    const line = `<p><span class="mcpv-mute">Customer:</span> <bdi>${customerName}</bdi></p>`;
    const named = order({ customerName });
    const detail = { ...named, email: 'a@example.test', address: 'x', messages: [] };
    const pages = [
      showProposal({ preview: { type: 'order', before: named, after: { ...named, status: 'shipped' } } }),
      showProposal({ preview: { type: 'message', before: named, after: named, title: 'a', body: 'b' } }),
      showProposal({ preview: { type: 'offline-order', customerName, items: [], total: 1 } }),
      show({ view: { kind: 'orders', data: { orders: [named], total: 1, partial: false } } }),
      show({ view: { kind: 'order', data: capOrder(detail) } }),
    ];
    for (const html of pages) {
      expect(html).toContain(line);
      expect(html.split(customerName)).toHaveLength(2);
    }
  });

  it('warns beside text that holds direction or invisible characters', () => {
    for (const bad of ['a\u202eb', 'a\u200bb', '\u2066a', 'a\u00adb', 'a\u{e0041}', 'a\u200cb', 'a\u{e0100}']) {
      expect(holdsHiddenCharacters(bad), JSON.stringify(bad)).toBe(true);
    }
    for (const fine of ['Plain, ₦5 — ok\n\nNext', '👩🏽‍💻 ❤️ 1️⃣ 🇳🇬', 'Ọlá', 'مرحبا']) {
      expect(holdsHiddenCharacters(fine), fine).toBe(false);
    }
    const tags = (text: string) => [...text].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join('');
    const END = '\u{e007f}';
    for (const region of ['gbeng', 'gbsct', 'gbwls']) {
      expect(holdsHiddenCharacters(`Go 🏴${tags(region)}${END}!`), region).toBe(false);
      expect(holdsHiddenCharacters(`🏴${tags(region)}`), `${region}, not ended`).toBe(true);
      expect(holdsHiddenCharacters(`${tags(region)}${END}`), `${region}, no flag`).toBe(true);
      expect(holdsHiddenCharacters(`🏴${tags(region)}${END}${tags('hi')}`), `${region}, and more`).toBe(true);
    }
    expect(holdsHiddenCharacters(`🏴${tags('delete all')}${END}`)).toBe(true);
    const WARNING = 'Holds invisible characters';
    const message = (title: string, body: string) =>
      showProposal({ emailsCustomer: true, preview: { type: 'message', before: order(), after: order(), title, body } });
    expect(message('Hello', 'Fine 👩🏽‍💻')).not.toContain(WARNING);
    expect(message('Hello', 'a\u202eb')).toContain(WARNING);
    expect(message('a\u200bb', 'Hello')).toContain(WARNING);
    const courier = { type: 'order', before: order(), after: order({ carrier: 'G\u200bIG' }) } as const;
    expect(showProposal({ preview: courier })).toContain(WARNING);
  });

  it('shows notes about what will happen only while it still can', () => {
    const notes = ['The customer will be emailed when this is saved.'];
    for (const status of ['applying', 'applied', 'cancelled', 'failed', 'expired'] as const) {
      expect(showProposal({ status, notes }), status).not.toContain(notes[0]);
    }
    expect(showProposal({ notes })).toContain(notes[0]);
  });

  it("shows the delay email's date line inside the email", () => {
    const emailDelivery = messageEmailDelivery('delay', '2027-01-12');
    const preview = { type: 'message', before: order(), after: order(), title: 'Hi', body: 'Sorry', emailDelivery } as const;
    const letter = /<div class="mcpv-letter">(.*?)<\/div>/;
    expect(showProposal({ emailsCustomer: true, preview }).match(letter)?.[1]).toContain(emailDelivery);
  });
});

describe('photos cut from the shared sheet', () => {
  it('show the same part of the sheet as the store', () => {
    // The store gives background percentages; for an image they become offsets of its tile.
    for (let index = 0; index < 10; index += 1) {
      const [x, y] = [(index % 5) * 25, index < 5 ? 9.64 : 84.34];
      const { width, height, left, top } = cropStyle(index);
      expect([width, height]).toEqual(['500%', '256.6%']);
      expect(parseFloat(left)).toBeCloseTo(((100 - 500) * x) / 100, 3);
      expect(parseFloat(top)).toBeCloseTo(((100 - 256.6) * y) / 100, 3);
    }
    expect(cropStyle(12)).toEqual(cropStyle(2));
    expect(cropStyle(-1)).toEqual(cropStyle(9));
  });

  it('come from a rail bag id, and carry one digit of it at most', () => {
    expect(railCropOfItem('rail-shirts-7-M-BLACK', '/s.webp')).toEqual({ sheet: '/s.webp', index: 7 });
    expect(railCropOfItem('rail-shirts-08031234567-M', '/s.webp')).toEqual({ sheet: '/s.webp', index: 7 });
    for (const id of ['', 'rw-7-M', 'rail-shirts-x-M', 'x-rail-shirts-7-M']) {
      expect(railCropOfItem(id, '/s.webp'), id).toBeUndefined();
    }
  });

  it('are drawn with a description in product, change and order rows', () => {
    const crop = { sheet: '/sheet.webp', index: 6 };
    const line = { id: '', name: 'Tee', quantity: 1, price: 1, crop };
    const pages = [
      show({ view: { kind: 'products', data: { products: [product({ crop })], total: 1 } } }),
      showProposal({ preview: { type: 'products', diffs: [{ ...diff(1, { price: 1 }), name: 'Tee', crop }] } }),
      show({
        view: {
          kind: 'order',
          data: capOrder({ ...order({ items: [line] }), email: 'a@example.test', address: 'x', messages: [] }),
        },
      }),
    ];
    for (const html of pages) {
      expect(html).toContain('src="/sheet.webp"');
      expect(html).toContain('alt="Photo of Tee"');
      expect(html).toContain('left:-100%');
      expect(html).not.toContain('No photo');
    }
    const own = product({ imageUrl: '/own.webp', crop });
    expect(show({ view: { kind: 'products', data: { products: [own], total: 1 } } })).not.toContain('/sheet.webp');
  });
});

describe('other views', () => {
  it('say when a list is empty or cut short', () => {
    expect(show({ view: { kind: 'products', data: { products: [], total: 0 } } })).toContain('No products to show.');
    expect(show({ view: { kind: 'products', data: { products: [product()], total: 9 } } })).toContain('Showing 1 of 9');
    expect(
      show({ view: { kind: 'orders', data: { orders: [], total: 0, partial: true } } })
    ).toContain('older orders are not counted');
  });

  it('the overview puts a number beside every bar', () => {
    const byStage = { confirmed: 11, preparing: 22, shipped: 33, out_for_delivery: 44, delivered: 55 };
    const lowStock = Array.from({ length: 25 }, (_, i) => product({ name: `Low ${i}`, pieces: 1 }));
    const html = show({
      view: {
        kind: 'overview',
        data: capOverview({ days: 7, sales: 1500000, paidOrders: 3, byStage, late: 0, lowStock, soldOut: 0, stuckJobs: 0, partial: false }),
      },
    });
    for (const amount of Object.values(byStage)) expect(html).toContain(`</span>${amount}</dd>`);
    expect(html).toContain('₦1,500,000');
    expect(html).toContain('Showing the lowest 20 of 25 products');
  });

  it('a photo has a useful description, and a missing one has words', () => {
    const html = show({
      view: { kind: 'products', data: { products: [product({ imageUrl: '/a.webp' }), product()], total: 2 } },
    });
    expect(html).toContain('alt="Photo of Tee"');
    expect(html).toContain('No photo');
  });
});

describe('sending an answer', () => {
  const reply = (body: unknown, status = 200) => vi.fn<typeof fetch>(async () => Response.json(body, { status }));
  const ANSWER = { id: 'p1', decision: 'approve' } as const;

  it('a double press sends one request, and a failed answer can be sent again', async () => {
    const send = reply({ result: result() });
    const gate = createGate();
    const press = () => gate(async () => void (await sendApproval(ANSWER, send)));
    const first = press();
    expect(press()).toBeNull();
    await first;
    expect(press()).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
    const [address, init] = send.mock.calls[0];
    expect(address).toBe('/api/admin/ai/approve');
    expect(JSON.parse(String(init?.body))).toEqual(ANSWER);

    const again = createGate();
    await expect(again(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
    expect(again(async () => undefined)).not.toBeNull();
  });

  it("shows the server's words, and asks for a fresh page when this one is out of date", async () => {
    for (const [status, refresh] of [[401, true], [404, true], [409, true], [503, false]] as const) {
      expect(await sendApproval(ANSWER, reply({ message: 'Plain words.' }, status))).toEqual({
        status: 'failed',
        message: 'Plain words.',
        refresh,
      });
    }
  });

  it('without a usable reply it never says that nothing was saved', async () => {
    const sends = [
      vi.fn<typeof fetch>(async () => Promise.reject(new Error('offline'))),
      vi.fn<typeof fetch>(async () => new Response('<html>', { status: 502 })),
      reply(null),
      reply({ result: { status: 'applied' } }),
    ];
    for (const send of sends) {
      const outcome = await sendApproval(ANSWER, send);
      expect(outcome).toMatchObject({ status: 'failed', refresh: false });
      expect(outcome).toMatchObject({ message: expect.stringContaining('may have gone through') });
    }
  });
});

describe('an answer that never gets a reply', () => {
  afterEach(() => void vi.useRealTimers());

  it('is given up after 60 seconds, in the words of a lost reply', async () => {
    vi.useFakeTimers();
    const send = vi.fn<typeof fetch>(
      (_address, init) =>
        new Promise((_done, fail) =>
          init?.signal?.addEventListener('abort', () => fail(new Error('aborted')))
        )
    );
    let outcome: unknown;
    void sendApproval({ id: 'p1', decision: 'approve' }, send).then((given) => (outcome = given));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(outcome).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(outcome).toEqual(
      await sendApproval({ id: 'p1', decision: 'approve' }, () => Promise.reject(new Error('offline')))
    );
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('what cards can reuse', () => {
  const SRC = path.resolve(__dirname, '../..');
  const locate = (name: string) => {
    const base = path.join(SRC, name.slice(2));
    return [base, `${base}.ts`, `${base}.tsx`].find((file) => existsSync(file)) ?? base;
  };
  /** Every module that would be bundled. Type imports leave nothing behind. */
  function collect(file: string, seen = new Set<string>()): Set<string> {
    if (seen.has(file)) return seen;
    seen.add(file);
    if (file.endsWith('.css')) return seen;
    const imports = readFileSync(file, 'utf8').matchAll(/^import (?!type )(?:[^;]*? from )?'([^']+)';/gm);
    for (const [, name] of imports) {
      if (name.startsWith('@/')) collect(locate(name), seen);
      else seen.add(name);
    }
    return seen;
  }

  it('the views need only React and their own styles', () => {
    const used = [...collect(locate('@/components/mcp/McpViewRenderer'))];
    expect(used.filter((name) => !name.startsWith(SRC))).toEqual(['react']);
    expect(used.filter((name) => name.endsWith('.css'))).toEqual([path.join(SRC, 'styles/mcp-views.css')]);
    expect(used.length).toBeGreaterThan(10);
  });

  it('text has a contrast of at least 4.5 in light and dark, and both dark blocks agree', () => {
    const css = readFileSync(path.join(SRC, 'styles/mcp-views.css'), 'utf8');
    const palettes = css
      .split(/\n\s*color-scheme: /)
      .slice(1)
      .map((block) => Object.fromEntries([...block.split('}')[0].matchAll(/--mcpv-([\w-]+): (#\w{6});/g)].map(([, k, v]) => [k, v])));
    expect(palettes).toHaveLength(3);
    expect(palettes[1]).toEqual(palettes[2]);
    const light = (hex: string) => {
      const [r, g, b] = [1, 3, 5]
        .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const pairs = [
      ['ink', 'page'], ['ink-2', 'page'], ['ink', 'card'], ['ink-2', 'card'], ['mute', 'card'], ['bad', 'card'],
      ['ink', 'tile'], ['ink-2', 'tile'], ['ok', 'ok-bg'], ['warn', 'warn-bg'], ['bad', 'bad-bg'],
      ['on-solid', 'solid'], ['on-danger', 'danger'],
    ];
    for (const colours of palettes) {
      for (const [text, back] of pairs) {
        const [hi, lo] = [light(colours[text]), light(colours[back])].sort((a, b) => b - a);
        expect((hi + 0.05) / (lo + 0.05), `${text} on ${back}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
