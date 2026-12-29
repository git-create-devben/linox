import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { McpViewRenderer } from '@/components/mcp/McpViewRenderer';
import type { McpViewProps } from '@/components/mcp/McpViewRenderer';
import {
  createGate,
  describeReach,
  orderChanges,
  productChanges,
  proposalWords,
  resultWords,
  showDay,
  showTime,
} from '@/components/mcp/view-words';
import type { ProductDiff, ProductSummary } from '@/lib/admin-actions/products';
import { sendApproval } from '@/lib/mcp/approval-answer';
import type { OrderPreview, ProposalStatus, ProposalView, ResultView } from '@/lib/mcp/proposals';
import { capOverview } from '@/lib/mcp/views';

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
    expect(proposalWords({ status: 'pending', expiresAt: EXPIRES }, null, true).title).toBe('Expired');
  });

  it('a result shows its summary whatever the status, and only a sure save looks like one', () => {
    const cases: [Partial<ResultView>, string, string][] = [
      [{}, 'ok', 'Saved'],
      [{ status: 'failed' }, 'bad', 'Not saved'],
      [{ status: 'cancelled' }, 'plain', 'Cancelled'],
      [{ status: 'applying', saving: true }, 'plain', 'Still saving'],
      [{ status: 'applying', summary: MAYBE }, 'warn', 'Check before you try again'],
      [{ items: [{ name: 'A', ok: true }, { name: 'B', ok: false }] }, 'warn', 'Not everything was saved'],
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
