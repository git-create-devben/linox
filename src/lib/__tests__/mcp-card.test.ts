import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, resetMemoryFirestore } from './helpers/memory-firestore';

vi.mock('@/lib/firebase-admin', async () => ({
  ...(await import('./helpers/memory-firestore')).memoryFirebaseAdmin(),
  getFirebaseAdminAuth: () => ({
    getUser: async (uid: string) => ({ uid, email: 'owner@linox.test', emailVerified: true }),
  }),
}));
// Drawing has its own tests, and photos would be fetched from the network.
vi.mock('@/lib/mcp/render-picture', () => ({ renderPicture: async () => null }));
vi.mock('@/lib/email/send-email', () => ({ sendEmail: vi.fn(async () => ({ sent: true, id: 'm' })) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/studio-asset-storage', () => ({ deleteProductAssets: vi.fn() }));

import { buildCard } from '../../../scripts/build-mcp-card.mjs';
import { POST } from '@/app/api/mcp/route';
import { McpViewRenderer } from '@/components/mcp/McpViewRenderer';
import type { OrderSummary, ShownItem } from '@/lib/admin-actions/orders';
import type { ProductSummary } from '@/lib/admin-actions/products';
import { HOMEPAGE_DOC_PATH } from '@/lib/homepage-store';
import { CARD_URI, cardHtml } from '@/lib/mcp/card-resource';
import type { McpScope } from '@/lib/mcp/config';
import { createCode, exchangeCode } from '@/lib/mcp/oauth-store';
import { applyProposal } from '@/lib/mcp/proposals';
import type { OrderPreview, ProposalView, ResultView } from '@/lib/mcp/proposals';
import { splitCustomerText, toMcpView } from '@/lib/mcp/view-data';
import type { McpView, ShownOrder } from '@/lib/mcp/view-data';
import { loadView } from '@/lib/mcp/view-page';
import type { PhotoCrop } from '@/lib/photo-crop';
import { checkChange, createCheckQueue, photoAddress, readView, sendAnswer } from '@/mcp-card/card-calls';
import { cardProps, INITIAL_CARD, mayBeAnsweredElsewhere, noteToSend, reduceCard } from '@/mcp-card/card-state';
import type { CardEvent, CardState } from '@/mcp-card/card-state';
import type { LinoxOrder } from '@/types/orders';

const ORIGIN = 'https://linox.test';
const RESOURCE = `${ORIGIN}/api/mcp`;
const VERIFIER = 'v'.repeat(43);
const NOW = new Date('2026-12-29T10:00:00.000Z');
const STORED = '2026-12-20T23:30:00.000Z';
const ID = 'ord-00000000000000000001';
const PRIVATE = /ada@example\.test|08031234567|Marina|chi@example\.test|08099998888|Broad Street/i;

const storedOrder: LinoxOrder = {
  id: ID,
  orderNumber: 'LNX-2612-123456',
  userId: 'customer-uid',
  customerName: 'Ada Obi',
  customerEmail: 'ada@example.test',
  customerPhone: '08031234567',
  shippingAddress: '1 Marina Road',
  items: [
    { id: 'rail-shirts-1-M-BLACK', name: 'Tee', size: 'M', category: 'Shirts', quantity: 2, price: 20000 },
    { id: 'rw-2-L-RED', name: 'Cap', quantity: 1, price: 0 },
  ],
  subtotal: 40000,
  currency: 'NGN',
  paymentStatus: 'paid',
  paidAt: STORED,
  status: 'confirmed',
  estimatedDelivery: '2099-01-10',
  deliveryExtended: false,
  trackingMode: 'manual',
  timeline: [{ id: 'e1', status: 'confirmed', title: 'Confirmed', at: STORED, actor: 'system' }],
  messages: [],
  createdAt: STORED,
  updatedAt: STORED,
};

function putStore() {
  db.docs.set(`orders/${ID}`, storedOrder);
  const keys = ['shirts', 'trousers', 'jorts', 'hoodies', 'tracksuits', 'outerwear'];
  const items = [1, 2].map((n) => ({
    name: `Shirt ${n}`,
    price: '₦40,000',
    spriteIndex: n,
    availablePieces: n,
  }));
  db.docs.set(HOMEPAGE_DOC_PATH, {
    updatedAt: STORED,
    looks: [],
    runwayProducts: {},
    railCategories: Object.fromEntries(
      keys.map((key) => [key, { key, label: key, title: key, items: key === 'shirts' ? items : [] }])
    ),
    shelfProducts: { caps: [], bags: [], shoes: [] },
  });
}

/** Connect an app through the real sign-in store. */
async function connect(ui = true, scopes: McpScope[] = ['admin:read', 'admin:write']) {
  const code = await createCode({
    grant: { uid: 'u1', email: 'owner@linox.test', provider: 'google', clientId: 'mcp_desk', clientName: 'Desk', scopes },
    redirectUri: 'https://desk.example/cb',
    codeChallenge: createHash('sha256').update(VERIFIER).digest('base64url'),
    resource: RESOURCE,
  });
  const asked = { code, clientId: 'mcp_desk', codeVerifier: VERIFIER, resource: RESOURCE };
  return { token: (await exchangeCode(asked)).accessToken, ui };
}
type App = Awaited<ReturnType<typeof connect>>;

const send = (app: App | null, method: string, params: Record<string, unknown>) =>
  POST(
    new Request(RESOURCE, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(app ? { authorization: `Bearer ${app.token}` } : {}),
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': method,
        ...(typeof (params.name ?? params.uri) === 'string'
          ? { 'mcp-name': String(params.name ?? params.uri) }
          : {}),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'desk', version: '1' },
            'io.modelcontextprotocol/clientCapabilities': app?.ui
              ? { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }
              : {},
          },
        },
      }),
    })
  );
async function rpc<T>(app: App, method: string, params: Record<string, unknown> = {}): Promise<T> {
  const text = await (await send(app, method, params)).text();
  const data = text.split('\n').find((line) => line.startsWith('data: {'));
  const reply = JSON.parse(data ? data.slice(6) : text) as { result?: T; error?: { message: string } };
  if (!reply.result) throw new Error(reply.error?.message ?? 'no result');
  return reply.result;
}
interface ToolReply {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
}
const call = (app: App, name: string, args: Record<string, unknown> = {}) =>
  rpc<ToolReply>(app, 'tools/call', { name, arguments: args });
const idOf = (reply: ToolReply) => String(reply.structuredContent?.id);
const priceChange = (app: App) =>
  call(app, 'change_products', { products: [{ id: 'rail:shirts:1', action: 'update', price: 45000 }] });
const ship = (app: App) => call(app, 'change_order', { order: ID, status: 'shipped' });
const OFFLINE = {
  customerName: 'Chi Eze',
  email: 'chi@example.test',
  phone: '08099998888',
  address: '2 Broad Street',
  items: [{ name: 'Cap', quantity: 2, price: 5000, size: 'L' }, { name: 'Belt', quantity: 1, price: 1 }],
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  resetMemoryFirestore();
  vi.stubEnv('MCP_ENABLED', 'true');
  vi.stubEnv('APP_URL', ORIGIN);
  vi.stubEnv('URL', '');
  vi.stubEnv('ADMIN_EMAILS', 'owner@linox.test');
  putStore();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('the bundle', () => {
  /**
   * Text inside React, the schema library and the card library: names of formats, a page about
   * errors, a pattern for number addresses and an example. No browser ever loads them.
   */
  const NEVER_LOADED = ['www.w3.org', 'react.dev', 'json-schema.org', '[${e}]', '*.example.com'];

  it('the bundle is under 600 KB', async () => {
    const html = await buildCard();
    expect(Buffer.byteLength(html)).toBeLessThan(600 * 1024);
    expect(Buffer.byteLength(html)).toBeGreaterThan(100 * 1024);
  });

  it('holds all code inline, with no outside address and nothing that ends it early', async () => {
    const html = await buildCard();
    const hosts = [...html.matchAll(/(?:https?|wss?):\/\/([^\s"'`/]*)/g)].map(([, host]) => host);
    expect(hosts.filter((host) => !NEVER_LOADED.includes(host))).toEqual([]);
    const [, style] = /<style>([\s\S]*?)<\/style>/.exec(html) ?? [];
    expect(style).toContain('.mcpv');
    expect(style).not.toMatch(/@import|url\(|@font-face/);
    expect(html).not.toMatch(/sourceMappingURL|<link|<script[^>]* src|process\.env/);
    // Nothing in the code can reach the network by itself.
    expect(html).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon|EventSource|importScripts|\bimport\(/);
    // Two scripts, the address and the code, and one style. Anything else would end one early.
    expect(html.match(/<\/script/gi)).toHaveLength(2);
    expect(html.match(/<\/style/gi)).toHaveLength(1);
    expect(html).not.toContain('<!--');
  });

  it('escapes what would end its script or style', async () => {
    const html = await buildCard(
      `document.title = '</script><!--</SCRIPT>' + /<\\/script/.source + String.raw\`x\`;`
    );
    expect(html.match(/<\/script/gi)).toHaveLength(2);
    expect(html).not.toContain('<!--');
    const code = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? '';
    const page = { title: '' };
    new Function('document', code)(page);
    expect(page.title).toBe('</script><!--</SCRIPT><\\/scriptx');
  });

  it('starts without making code from text, which apps do not allow', async () => {
    const code = /<script>([\s\S]*)<\/script>/.exec(await buildCard())?.[1] ?? '';
    const asked = vi.fn();
    const page = { getElementById: vi.fn(() => null) };
    new Function('document', 'Function', code)(page, asked);
    expect(page.getElementById.mock.calls).toEqual([['linox-site'], ['root']]);
    expect(asked).not.toHaveBeenCalled();
  });

  it('fails on server code, Next.js, Firebase and settings', async () => {
    for (const source of [
      `import Link from 'next/link'; console.log(Link);`,
      `import { getAuth } from 'firebase/auth'; console.log(getAuth);`,
      `import { getFirestore } from 'firebase-admin/firestore'; console.log(getFirestore);`,
      `import { readFileSync } from 'node:fs'; console.log(readFileSync);`,
      `import crypto from 'crypto'; console.log(crypto);`,
      `import { McpServer } from '@modelcontextprotocol/server'; console.log(McpServer);`,
      `import { createMcpHandler } from 'mcp-handler'; console.log(createMcpHandler);`,
      `import { getProposal } from '@/lib/mcp/proposals'; console.log(getProposal);`,
      `import { addDays } from '@/lib/orders-store'; console.log(addDays);`,
      `import { sendEmail } from '@/lib/email/send-email'; console.log(sendEmail);`,
      `console.log(process.env.SESSION_SECRET);`,
      `const { env } = process; console.log(env.SESSION_SECRET);`,
      `console.log(globalThis.process?.env);`,
      `import '@/no/such/file';`,
      `const broken = ;`,
    ]) {
      await expect(buildCard(source), source).rejects.toThrow();
    }
  });
});

describe('the resource', () => {
  interface Read {
    contents: { uri: string; mimeType: string; text: string; _meta: { ui: unknown } }[];
  }
  const readCard = async (app: App) =>
    (await rpc<Read>(app, 'resources/read', { uri: CARD_URI })).contents;

  it('the card resource is text/html;profile=mcp-app with all code inline', async () => {
    const contents = await readCard(await connect());
    expect(contents).toHaveLength(1);
    const [{ uri, mimeType, text }] = contents;
    expect({ uri, mimeType }).toEqual({
      uri: 'ui://linox/card-v1.html',
      mimeType: 'text/html;profile=mcp-app',
    });
    expect(text).toMatch(/^<!doctype html>/i);
    expect(text).toMatch(/<script>[\s\S]{100000,}<\/script>/);
    expect(text).toMatch(/<style>[\s\S]*\.mcpv[\s\S]*<\/style>/);
    expect(text).not.toMatch(/<script[^>]* src|<link/);
    expect(text).toContain(`<script type="application/json" id="linox-site">"${ORIGIN}"</script>`);
  });

  it('the card may load files only from the LINØX address, and connect to nothing', async () => {
    const app = await connect();
    const ui = {
      csp: { resourceDomains: [ORIGIN], connectDomains: [], frameDomains: [] },
      prefersBorder: false,
    };
    expect((await readCard(app))[0]._meta.ui).toEqual(ui);
    const { resources } = await rpc<{ resources: object[] }>(app, 'resources/list');
    expect(resources).toMatchObject([
      { uri: CARD_URI, mimeType: 'text/html;profile=mcp-app', _meta: { ui } },
    ]);
  });

  it('is served to signed-in connections only, and holds nothing about the store', async () => {
    expect((await send(null, 'resources/read', { uri: CARD_URI })).status).toBe(401);
    const [{ text }] = await readCard(await connect(true, ['admin:read']));
    expect(text).toBe((await readCard(await connect(true)))[0].text);
    expect(text).not.toMatch(PRIVATE);
  });

  it('writes the address so that it cannot end the script', () => {
    const html = cardHtml('https://x.test/</script><script>alert(1)//$&');
    expect(html.match(/<\/script/gi)).toHaveLength(2);
    const written = /id="linox-site">(.*?)<\/script>/.exec(html)?.[1] ?? '';
    expect(JSON.parse(written)).toBe('https://x.test/</script><script>alert(1)//$&');
  });

  it('offers no updates that nobody would send', async () => {
    const { capabilities } = await rpc<{ capabilities: object }>(await connect(), 'server/discover');
    expect(JSON.stringify(capabilities)).not.toMatch(/"listChanged":true|"subscribe":true/);
  });

  it('is named by every visual tool, only for apps that show cards', async () => {
    interface Listed {
      tools: { name: string; _meta?: { ui?: { resourceUri?: string; visibility?: string[] } } }[];
    }
    const listed = async (ui: boolean) =>
      (await rpc<Listed>(await connect(ui), 'tools/list')).tools.map(
        ({ name, _meta }) => [name, _meta?.ui] as const
      );
    const visual = [
      'store_overview', 'find_products', 'find_orders', 'show_order',
      'change_products', 'change_order', 'message_customer', 'log_order', 'apply_change',
    ];
    expect(Object.fromEntries(await listed(true))).toEqual({
      ...Object.fromEntries(visual.map((name) => [name, { resourceUri: CARD_URI }])),
      cancel_change: { visibility: ['app'] },
      check_change: { visibility: ['app'] },
    });
    expect(Object.fromEntries(await listed(false))).toEqual(
      Object.fromEntries(visual.map((name) => [name, undefined]))
    );
  });
});

const crop: PhotoCrop = { sheet: '/sheet.webp', index: 3 };
const product: Required<ProductSummary> = {
  id: 'rail:shirts:1', name: 'Tee', imageUrl: '/a.webp', crop, places: ['Shirts'], price: 1, discountPct: 2,
  pieces: 3, sizes: ['M'], offSizes: ['M'], soldOut: true, hidden: true, processing: 'queued',
};
const item: Required<ShownItem> = {
  id: 'rail-shirts-1-M-BLACK', name: 'Tee', size: 'M', category: 'Shirts', quantity: 1, price: 2,
  imageUrl: '/a.webp', crop,
};
const { size: _size, ...bare } = item;
const summary: Required<OrderSummary> = {
  id: 'ord-1', orderNumber: 'LNX-1', customerName: 'Ada', status: 'shipped', total: 1, itemCount: 2,
  createdAt: STORED, estimatedDelivery: '2027-01-01', late: true,
};
const orderPreview: Required<OrderPreview> = {
  ...summary,
  items: [item, { ...bare, id: 'rw-2--RED' }],
  timeline: [{ id: 'e', status: 'shipped', title: 't', note: 'n', at: STORED, actor: 'carrier' }],
  deliveryExtended: true,
  previousEstimatedDelivery: '2026-12-30',
  trackingMode: 'carrier',
  carrier: 'GIG',
  trackingNumber: '1',
  trackingUrl: 'https://track.test/1',
  stockShortage: [{ name: 'Tee', pieces: 1 }],
  updatedAt: STORED,
};
const fullOrder: Required<ShownOrder> = {
  ...orderPreview,
  email: 'ada@example.test',
  phone: '08031234567',
  address: '1 Marina Road',
  messages: [{ id: 'm', sender: 'admin', kind: 'delay', title: 't', body: 'b', createdAt: STORED, readByCustomer: true }],
  timelineTotal: 30,
  messagesTotal: 1,
  leftOut: ['Showing 20 of 30'],
};
const result: Required<ResultView> = {
  proposalId: 'p1', status: 'applied', summary: 'Saved “Tee”.', email: 'sent', saving: true,
  items: [{ name: 'Tee', ok: false, error: 'e' }],
};
const proposal = (over: Partial<ProposalView> = {}): ProposalView => ({
  id: 'p1',
  status: 'pending',
  sensitive: false,
  emailsCustomer: false,
  expiresAt: '2099-01-01T00:00:00.000Z',
  actionLabel: 'Save price',
  notes: ['A note'],
  preview: {
    type: 'products',
    diffs: [
      { id: product.id, name: 'Tee', imageUrl: '/a.webp', crop, linked: true, before: product, after: null, fingerprint: 'f' },
      { id: 'x', name: 'Two', linked: false, before: product, after: { ...product, price: 9 }, fingerprint: 'g' },
    ],
  },
  ...over,
});
const APPROVE = `${ORIGIN}/admin/ai/approve/p1`;
type ProposalOf = Extract<McpView, { kind: 'proposal' }>;
const ordinary: ProposalOf = { kind: 'proposal', data: proposal() };
const sensitive: ProposalOf = {
  kind: 'proposal',
  data: proposal({ sensitive: true, actionLabel: 'Delete product' }),
  approveUrl: APPROVE,
};
/** As it arrives in the card: written as JSON on the way. */
const wire = (view: McpView): Record<string, unknown> => {
  const { facts, customerText } = splitCustomerText(view);
  return JSON.parse(JSON.stringify({ kind: view.kind, ...facts, customerText }));
};

describe('reading a result', () => {
  const previews: ProposalView['preview'][] = [
    proposal().preview,
    { type: 'order', before: orderPreview, after: { ...orderPreview, status: 'delivered' } },
    { type: 'message', before: orderPreview, after: orderPreview, title: 't', body: 'b', emailDelivery: 'd' },
    { type: 'offline-order', customerName: 'Chi', items: [{ ...item, id: '' }, { ...bare, id: '' }], total: 5 },
  ];
  const byStage = { confirmed: 1, preparing: 2, shipped: 3, out_for_delivery: 4, delivered: 5 };
  const views: McpView[] = [
    {
      kind: 'overview',
      data: {
        days: 7, sales: 1, paidOrders: 2, byStage, late: 3, lowStock: [product], soldOut: 4, stuckJobs: 5,
        partial: true, lowStockTotal: 21, leftOut: ['x'],
      },
      asOf: STORED,
    },
    { kind: 'products', data: { products: [product], total: 9 }, asOf: STORED },
    { kind: 'orders', data: { orders: [summary, { ...summary, id: 'ord-2', customerName: 'Chi' }], total: 2, partial: true }, asOf: STORED },
    { kind: 'order', data: fullOrder, asOf: STORED },
    ...previews.map((preview): McpView => ({ kind: 'proposal', data: proposal({ preview }) })),
    { ...sensitive, result },
    { kind: 'result', data: result },
  ];

  it('gives back every field of every view and every kind of change', () => {
    for (const view of views) {
      const label = `${view.kind} ${view.kind === 'proposal' ? view.data.preview.type : ''}`;
      expect(toMcpView(wire(view)), label).toEqual(view);
    }
  });

  it('structuredContent matches McpView for every visual tool', async () => {
    const app = await connect();
    const calls: [string, Record<string, unknown>][] = [
      ['store_overview', {}],
      ['find_products', {}],
      ['find_orders', {}],
      ['show_order', { order: ID }],
      ['change_products', { products: [{ id: 'rail:shirts:1', action: 'update', price: 45000 }, { id: 'rail:shirts:2', action: 'delete' }] }],
      ['change_order', { order: ID, status: 'shipped', carrier: 'GIG', statusNote: 'On its way' }],
      ['message_customer', { order: ID, body: 'Late', kind: 'delay', newEstimatedDelivery: '2099-02-01' }],
      ['log_order', OFFLINE],
      ['apply_change', { id: idOf(await priceChange(app)) }],
      ['check_change', { id: idOf(await ship(app)) }],
    ];
    for (const [name, args] of calls) {
      const { structuredContent, isError } = await call(app, name, args);
      expect(isError, name).toBeFalsy();
      const view = toMcpView(structuredContent);
      expect(view, name).not.toBeNull();
      if (view) expect(wire(view), name).toEqual(structuredContent);
      expect(renderToStaticMarkup(createElement(McpViewRenderer, { view: view ?? views[0] })), name).toContain('<h1');
    }
    const shown = toMcpView((await call(app, 'show_order', { order: ID })).structuredContent);
    expect(shown).toMatchObject({
      data: { customerName: 'Ada Obi', address: '1 Marina Road', items: [{ id: 'rail-shirts-1-M-BLACK', size: 'M' }, { id: 'rw-2-L-RED' }] },
    });
  });

  /** Stored orders are passed on as they are, so an old one can lack fields or hold null. */
  const oldOrder = (gone: null | undefined) => ({
    ...fullOrder,
    items: [{ ...item, category: gone, imageUrl: gone, crop: undefined }],
    timeline: [{ ...fullOrder.timeline[0], note: gone, actor: gone }],
    messages: [{ ...fullOrder.messages[0], sender: gone, kind: gone, readByCustomer: gone }],
    phone: gone, carrier: gone, trackingNumber: gone, trackingUrl: gone, stockShortage: gone,
    previousEstimatedDelivery: gone, estimatedDelivery: gone, deliveryExtended: gone, trackingMode: gone,
    createdAt: gone, updatedAt: gone,
  });

  it('draws an old order that lacks fields, and says what is not known', () => {
    for (const gone of [null, undefined]) {
      const view = toMcpView(wire({ kind: 'order', data: oldOrder(gone) } as unknown as McpView));
      expect(view, String(gone)).not.toBeNull();
      const html = renderToStaticMarkup(createElement(McpViewRenderer, { view: view ?? views[0] }));
      expect(html).toContain('Delivery date not known');
      expect(html).toContain('unknown time');
      expect(html).not.toMatch(/undefined|null|, by |Delayed|Delivery by/);
    }
    const strange = { ...fullOrder, timeline: [{ ...fullOrder.timeline[0], actor: 'robot' }] };
    expect(toMcpView(wire({ kind: 'order', data: strange } as unknown as McpView))).toMatchObject({
      data: { timeline: [{ title: 't', actor: undefined }] },
    });
  });

  it('an old order without a name, email or address does not blank the card', () => {
    const nameless = { ...fullOrder, customerName: null, email: null, address: null };
    const { messages: _, email: _e, phone: _p, address: _a, ...before } = nameless;
    const old = [
      { kind: 'order', data: nameless },
      { kind: 'orders', data: { orders: [{ ...summary, customerName: null }], total: 1, partial: false } },
      { kind: 'proposal', data: proposal({ preview: { type: 'order', before, after: before } as never }) },
    ] as unknown as McpView[];
    for (const view of old) {
      const read = toMcpView(wire(view));
      expect(read, view.kind).not.toBeNull();
      // The signed-in page draws the stored values themselves.
      for (const drawn of [read ?? views[0], view]) {
        const html = renderToStaticMarkup(createElement(McpViewRenderer, { view: drawn }));
        expect(html, view.kind).toMatch(/Customer:<\/span> <bdi>Not known/);
        expect(html, view.kind).not.toMatch(/undefined|null/);
      }
    }
  });

  it('draws a change to an old order as the signed-in page does', () => {
    const { messages: _, email: _e, phone: _p, address: _a, ...before } = oldOrder(null);
    const after = { ...before, status: 'delivered', estimatedDelivery: '2027-02-01' };
    const view = toMcpView(
      wire({ kind: 'proposal', data: proposal({ preview: { type: 'order', before, after } as never }) })
    );
    const html = renderToStaticMarkup(createElement(McpViewRenderer, { view: view ?? views[0] }));
    expect(html).toMatch(/Not known.*1 Feb 2027/);
    expect(html).not.toMatch(/undefined|null/);
  });

  it('never fills in what a person approves or relies on', () => {
    const order = wire(views[3]).order as object;
    for (const field of ['id', 'orderNumber', 'status', 'total', 'itemCount', 'late']) {
      expect(toMcpView({ ...wire(views[3]), order: { ...order, [field]: null } }), field).toBeNull();
    }
    for (const field of ['id', 'status', 'sensitive', 'emailsCustomer', 'expiresAt', 'actionLabel', 'notes']) {
      expect(toMcpView({ ...wire(ordinary), [field]: null }), field).toBeNull();
    }
    for (const field of ['price', 'discountPct', 'soldOut', 'hidden', 'name']) {
      const diffs = [{ id: 'x', name: 'x', linked: false, before: product, after: { ...product, [field]: null }, fingerprint: 'f' }];
      expect(toMcpView({ ...wire(ordinary), preview: { type: 'products', diffs } }), field).toBeNull();
    }
  });

  it('says when the store data was read, in the card and on the signed-in page', async () => {
    const app = await connect();
    const calls: [string, Record<string, unknown>, Parameters<typeof loadView>][] = [
      ['store_overview', {}, ['overview', []]],
      ['find_products', {}, ['products', ['rail:shirts:1']]],
      ['find_orders', {}, ['orders', [ID]]],
      ['show_order', { order: ID }, ['order', [ID]]],
    ];
    for (const [name, args, link] of calls) {
      const inCard = toMcpView((await call(app, name, args)).structuredContent);
      const onPage = (await loadView(...link))?.view;
      for (const view of [inCard, onPage]) {
        expect(view, name).toMatchObject({ asOf: NOW.toISOString() });
        const html = renderToStaticMarkup(createElement(McpViewRenderer, { view: view ?? views[4] }));
        expect(html, name).toContain('As of 29 Dec 2026, 11:00, Lagos time.');
      }
    }
    const { asOf: _, ...older } = wire(views[1]);
    const view = toMcpView(older);
    expect(renderToStaticMarkup(createElement(McpViewRenderer, { view: view ?? views[4] }))).not.toContain('As of');
  });

  it('the tools can tell of an old order that lacks its dates', async () => {
    const { createdAt: _, estimatedDelivery: _e, updatedAt: _u, ...old } = storedOrder;
    db.docs.set(`orders/${ID}`, { ...old, timeline: [{ id: 'e1', status: 'confirmed', title: 'Confirmed' }] });
    const reply = await call(await connect(), 'show_order', { order: ID });
    expect(reply.isError).toBeFalsy();
    expect(reply.content[0].text).toContain('delivery date not known');
    expect(reply.content[0].text).not.toMatch(/undefined|null|by undefined/);
    expect(toMcpView(reply.structuredContent)).not.toBeNull();
  });

  it('the tools can tell of an old order without a name or contact details', async () => {
    const nameless = { ...storedOrder, customerName: null, customerEmail: null, shippingAddress: null };
    db.docs.set(`orders/${ID}`, nameless);
    const app = await connect();
    const calls: [string, Record<string, unknown>][] = [
      ['find_orders', {}],
      ['find_orders', { query: 'LNX' }],
      ['show_order', { order: ID }],
      ['change_order', { order: ID, estimatedDelivery: '2099-02-01' }],
    ];
    for (const [name, args] of calls) {
      const reply = await call(app, name, args);
      expect(reply.isError, name).toBeFalsy();
      expect(toMcpView(reply.structuredContent), name).not.toBeNull();
    }
    expect((await call(app, 'find_orders', { query: 'null' })).structuredContent).toMatchObject({ total: 0 });
  });

  it('gives null for data it does not know', () => {
    const orders = wire(views[2]);
    const order = wire(views[3]);
    const odd: unknown[] = [
      undefined, null, 1, 'x', [], {}, { kind: 'poem' }, { kind: 'overview' }, { kind: 'products', products: 'x', total: 1 },
      { ...orders, customerText: undefined },
      { ...orders, customerText: (orders.customerText as unknown[]).slice(1) },
      { ...orders, customerText: [...(orders.customerText as unknown[])].reverse() },
      { ...order, customerText: { ...(order.customerText as object), items: [] } },
      { ...wire(ordinary), status: 'approved' },
      { ...wire(ordinary), preview: { type: 'refund' } },
      { ...wire(ordinary), expiresAt: 5 },
    ];
    for (const data of odd) expect(toMcpView(data), JSON.stringify(data)?.slice(0, 90)).toBeNull();
  });

  it('accepts no approval address but its own', () => {
    expect(readView(wire(sensitive), ORIGIN)).toEqual(sensitive);
    const other = 'https://evil.test/admin/ai/approve/p1';
    for (const approveUrl of [other, `${ORIGIN}.evil.test/admin/ai/approve/p1`, `${ORIGIN}/admin/ai/approve/p2`, 'javascript:1', undefined]) {
      expect(readView({ ...wire(sensitive), approveUrl }, ORIGIN), String(approveUrl)).toBeNull();
    }
    expect(readView({ ...wire(ordinary), approveUrl: other }, ORIGIN)).toBeNull();
  });
});

describe('photos', () => {
  it('relative photo addresses become full LINØX addresses, and other hosts are dropped', () => {
    expect(photoAddress('/a b.webp?v=1', ORIGIN)).toBe(`${ORIGIN}/a%20b.webp?v=1`);
    expect(photoAddress('assets/a.webp', ORIGIN)).toBe(`${ORIGIN}/assets/a.webp`);
    expect(photoAddress(`${ORIGIN}/a.webp`, ORIGIN)).toBe(`${ORIGIN}/a.webp`);
    for (const other of [
      'https://evil.test/a.webp', '//evil.test/a.webp', '\\\\evil.test\\a.webp', `${ORIGIN}.evil.test/a.webp`,
      'https://linox.test@evil.test/a', 'https://u:p@linox.test/a', 'http://linox.test/a.webp', 'https://linox.test:8443/a',
      'data:image/png;base64,AA', `blob:${ORIGIN}/x`, 'javascript:alert(1)', 'https://',
    ]) {
      expect(photoAddress(other, ORIGIN), other).toBeUndefined();
    }
    const show = (over: Partial<ProductSummary>) =>
      renderToStaticMarkup(
        createElement(McpViewRenderer, {
          view: { kind: 'products', data: { products: [{ ...product, ...over }], total: 1 } },
          photoAddress: (address) => photoAddress(address, ORIGIN),
        })
      );
    expect(show({})).toContain(`src="${ORIGIN}/a.webp"`);
    expect(show({ imageUrl: undefined })).toContain(`src="${ORIGIN}/sheet.webp"`);
    const dropped = show({ imageUrl: 'https://evil.test/a.webp' });
    expect(dropped).toContain('No photo');
    expect(dropped).not.toContain('<img');
  });
});

describe('answering from the card', () => {
  const reply = (view: McpView) => vi.fn(async () => ({ content: [], structuredContent: wire(view) }));
  const refusal = (text: string) => vi.fn(async () => ({ isError: true, content: [{ type: 'text', text }] }));
  const done: McpView = { kind: 'result', data: { ...result, saving: undefined } };

  it('saves an ordinary change, and cancels either kind', async () => {
    const save = reply(done);
    expect(await sendAnswer(ordinary.data, 'approve', save)).toMatchObject({ status: 'answered', result: { summary: 'Saved “Tee”.' } });
    expect(save.mock.calls).toEqual([['apply_change', { id: 'p1' }]]);
    for (const { data } of [ordinary, sensitive]) {
      const cancel = reply(done);
      await sendAnswer(data, 'cancel', cancel);
      expect(cancel.mock.calls).toEqual([['cancel_change', { id: 'p1' }]]);
    }
  });

  it('never tries to save a sensitive change', async () => {
    const save = reply(done);
    expect(await sendAnswer(sensitive.data, 'approve', save)).toMatchObject({ status: 'failed' });
    expect(save).not.toHaveBeenCalled();
  });

  it('a lost or failed reply never reads as "not saved"', async () => {
    const sends = [
      vi.fn(async () => Promise.reject(new Error('Nothing was saved'))),
      refusal('Something went wrong. Nothing was changed.'),
      refusal('The app says: not saved.'),
      vi.fn(async () => null),
      vi.fn(async () => ({ content: [] })),
      reply({ kind: 'result', data: { ...result, proposalId: 'p2' } }),
      reply(ordinary),
    ];
    for (const send of sends) {
      const outcome = await sendAnswer(ordinary.data, 'approve', send);
      expect(outcome).toMatchObject({
        status: 'failed',
        refresh: false,
        message: expect.stringContaining('may have gone through'),
      });
      expect(JSON.stringify(outcome)).not.toMatch(/not saved|nothing was/i);
    }
  });

  it("shows the server's own refusal without its code, and then asks again", async () => {
    const outcome = await sendAnswer(ordinary.data, 'approve', refusal('This change was cancelled. Nothing was saved. (PROPOSAL_CANCELLED)'));
    expect(outcome).toEqual({ status: 'failed', message: 'This change was cancelled. Nothing was saved.', refresh: true });
  });

  it('a check gives the change as it is now, or says that it failed', async () => {
    const asked = reply({ ...sensitive, result });
    expect(await checkChange('p1', asked, ORIGIN)).toEqual({ view: { ...sensitive, result } });
    expect(asked.mock.calls).toEqual([['check_change', { id: 'p1' }]]);
    for (const send of [
      vi.fn(async () => Promise.reject(new Error('offline'))),
      reply(done),
      reply({ kind: 'proposal', data: proposal({ id: 'p2' }) }),
    ]) {
      expect(await checkChange('p1', send, ORIGIN)).toEqual({ problem: expect.stringMatching(/did not answer/) });
    }
    expect(await checkChange('p1', refusal('It was not found. (PROPOSAL_NOT_FOUND)'), ORIGIN)).toEqual({ problem: 'It was not found.' });
  });
});

describe('the card', () => {
  const run = (events: CardEvent[], from: CardState = INITIAL_CARD) => events.reduce(reduceCard, from);
  const received = (view: McpView | null): CardEvent => ({ type: 'received', view });
  const checked = (view: ProposalOf): CardEvent => ({ type: 'checked', view });
  const settled = (view: ProposalOf, status: ProposalView['status'], given?: ResultView): ProposalOf => ({
    ...view,
    data: { ...view.data, status },
    ...(given ? { result: given } : {}),
  });
  const actions = { answer: async () => undefined, check: () => undefined, review: () => undefined };
  const show = (state: CardState) => {
    const props = cardProps(state, actions, ORIGIN);
    return props ? renderToStaticMarkup(createElement(McpViewRenderer, props)) : state.notice;
  };
  const buttons = (html: string) =>
    [...html.matchAll(/<button[^>]*?(?:aria-disabled="(\w+)")?[^>]*>([^<]*)</g)].map(
      ([tag, , label]) => `${label}${tag.includes('aria-disabled="true"') ? ' (off)' : ''}`
    );

  it('says in words that it waits, that nothing came, and that it cannot show something', () => {
    expect(show(INITIAL_CARD)).toMatch(/waiting/i);
    const silent = run([{ type: 'silent' }]);
    expect(show(silent)).toMatch(/nothing arrived/i);
    expect(show(run([received(null)]))).toMatch(/cannot show.*read the reply/i);
    expect(show(run([{ type: 'stopped' }]))).toMatch(/stopped/i);
    // Late data still shows, and the timer does not hide data that came in time.
    expect(show(run([received(ordinary)], silent))).toContain('Save price');
    expect(run([received(ordinary), { type: 'silent' }]).view).toEqual(ordinary);
  });

  it('the buttons of a pending change wait for the check', () => {
    const fresh = run([received(ordinary)]);
    expect(buttons(show(fresh))).toEqual(['Save price (off)', 'Don’t save (off)']);
    expect(show(fresh)).toContain('Checking this change');
    const ready = run([checked(ordinary)], fresh);
    expect(buttons(show(ready))).toEqual(['Save price', 'Don’t save']);

    const failed = run([{ type: 'checkFailed', id: 'p1', problem: 'LINØX did not answer.' }], fresh);
    expect(show(failed)).toContain('LINØX did not answer.');
    expect(buttons(show(failed))).toEqual(['Check again', 'Save price (off)', 'Don’t save (off)']);
    expect(show(failed)).toContain('the buttons do not work yet');
    const again = run([{ type: 'checking', id: 'p1' }], failed);
    expect(buttons(show(again))).toContain('Checking… (off)');
    expect(buttons(show(run([checked(ordinary)], again)))).toEqual(['Save price', 'Don’t save']);
  });

  it('a result sent again, as from an old chat, has to be checked again', () => {
    const saved = run([received(ordinary), checked(settled(ordinary, 'applied', result))]);
    expect(buttons(show(run([received(ordinary)], saved)))).toEqual(['Save price (off)', 'Don’t save (off)']);
  });

  it('a sensitive change has a way to LINØX and never a save button', () => {
    const states: CardState[] = [];
    const events: CardEvent[] = [
      received(sensitive), checked(sensitive), { type: 'opened', id: 'p1' }, { type: 'notOpened', id: 'p1' },
      { type: 'checking', id: 'p1' }, { type: 'checkFailed', id: 'p1', problem: 'No.' }, checked(sensitive),
    ];
    events.reduce((state, event) => {
      states.push(reduceCard(state, event));
      return states[states.length - 1];
    }, INITIAL_CARD);
    for (const state of states) {
      expect(show(state)).not.toMatch(/<button[^>]*>Delete product/);
      expect(show(state)).toContain('Review and approve on LINØX');
    }
    expect(buttons(show(states[1]))).toEqual(['Review and approve on LINØX', 'Don’t save']);
    // Once opened, it may be answered there at any moment.
    expect(buttons(show(states[2]))).toEqual(['Check again', 'Review and approve on LINØX', 'Don’t save']);
    expect(show(states[2])).not.toContain(APPROVE);
    // No answer from the app is no refusal, so the words are true in both cases.
    expect(show(states[3])).toContain(APPROVE);
    expect(show(states[3])).toContain('If the page did not open, copy this address');
    expect(show(states[3])).not.toMatch(/did not open the page/);
  });

  it('the way to LINØX works before the check, during it and after it failed', () => {
    const fresh = run([received(sensitive)]);
    const failed = run([{ type: 'checkFailed', id: 'p1', problem: 'No.' }], fresh);
    expect(buttons(show(fresh))).toEqual(['Review and approve on LINØX', 'Don’t save (off)']);
    expect(buttons(show(failed))).toEqual(['Check again', 'Review and approve on LINØX', 'Don’t save (off)']);
    for (const state of [fresh, failed]) {
      expect(show(state)).toMatch(/LINØX page/);
      expect(show(state)).not.toMatch(/the buttons (work as soon|do not work)/i);
    }
    for (const status of ['applied', 'applying', 'cancelled', 'expired', 'failed'] as const) {
      expect(buttons(show(run([checked(settled(sensitive, status))], fresh)))).not.toContain('Review and approve on LINØX');
    }
  });

  it('may be answered elsewhere from the press on, not only once the app has replied', () => {
    const ready = run([received(sensitive), checked(sensitive)]);
    expect(mayBeAnsweredElsewhere(ready)).toBe(false);
    const pressed = run([{ type: 'opening', id: 'p1' }], ready);
    expect(mayBeAnsweredElsewhere(pressed)).toBe(true);
    expect(show(pressed)).not.toContain(APPROVE);
    for (const type of ['opened', 'notOpened'] as const) {
      expect(mayBeAnsweredElsewhere(run([{ type, id: 'p1' }], pressed))).toBe(true);
      expect(run([{ type, id: 'p2' }], pressed)).toEqual(pressed);
    }
    expect(mayBeAnsweredElsewhere(run([checked(settled(sensitive, 'applied'))], pressed))).toBe(false);
  });

  it('tells the AI which change it means, and nothing a customer wrote', () => {
    const saved = run([received(ordinary), checked(settled(ordinary, 'applied', { ...result, saving: undefined, summary: 'Ada Obi', items: [] }))]);
    expect(noteToSend(saved)).toEqual({
      outcome: 'Saved',
      text: 'LINØX card: change p1 (“Save price”). Outcome: Saved. This says nothing about any other change.',
    });
  });

  it('tells the AI each new outcome once, however it came to be known', () => {
    const saving: ResultView = { ...result, status: 'applying', items: [] };
    const saved: ResultView = { ...result, saving: undefined, items: [] };
    /** The outcomes that the AI is told, as main.tsx does it. */
    const told = (events: CardEvent[]) => {
      const sent: string[] = [];
      events.reduce((before, event) => {
        const state = reduceCard(before, event);
        const note = noteToSend(state);
        if (!note) return state;
        sent.push(note.outcome);
        return reduceCard(state, { type: 'told', outcome: note.outcome });
      }, INITIAL_CARD);
      return sent;
    };
    const open = [received(ordinary), checked(ordinary)];
    expect(told(open)).toEqual([]);
    expect(told([...open, { type: 'answered', result: saved }, checked(settled(ordinary, 'applied', saved))])).toEqual(['Saved']);
    expect(told([...open, { type: 'answered', result: saving }, checked(settled(ordinary, 'applying', saving)), checked(settled(ordinary, 'applied', saved))])).toEqual(['Still saving', 'Saved']);
    // "Don't save" was refused because the change is already saved, and the check says so.
    expect(told([...open, { type: 'checking', id: 'p1' }, checked(settled(ordinary, 'applied', saved))])).toEqual(['Saved']);
    // The AI got this result itself, and only what follows is new to it.
    const own: McpView = { kind: 'result', data: saving };
    expect(told([received(own)])).toEqual([]);
    expect(told([received(own), checked(settled(ordinary, 'applying', saving)), checked(settled(ordinary, 'applied', saved))])).toEqual(['Saved']);
    expect(told([received({ kind: 'result', data: saved })])).toEqual([]);
  });

  it('a result that is still saving can be checked again', () => {
    const saving: ResultView = { ...result, status: 'applying', items: [] };
    const state = run([received({ kind: 'result', data: saving })]);
    expect(buttons(show(state))).toEqual(['Check again']);
    const asking = run([{ type: 'checking', id: 'p1' }], state);
    expect(buttons(show(asking))).toEqual(['Checking… (off)']);
    const failed = run([{ type: 'checkFailed', id: 'p1', problem: 'LINØX did not answer.' }], asking);
    expect(show(failed)).toContain('LINØX did not answer.');
    expect(buttons(show(failed))).toEqual(['Check again']);
    const saved = checked(settled(ordinary, 'applied', { ...result, saving: undefined, items: [] }));
    expect(show(run([saved], failed))).toContain('Saved “Tee”.');
    expect(buttons(show(run([saved], failed)))).toEqual([]);
    const other = checked({ ...ordinary, data: proposal({ id: 'p2', status: 'applied' }) });
    expect(run([other], state)).toEqual(state);
    const settledResult = run([received({ kind: 'result', data: { ...result, saving: undefined } })]);
    expect(run([saved], settledResult)).toEqual(settledResult);
  });

  it('an answer shows its result, and a slower check cannot bring the buttons back', () => {
    const saved = run([
      received(ordinary), checked(ordinary), { type: 'answered', result: { ...result, saving: undefined, items: [] } },
    ]);
    expect(show(saved)).toContain('Saved “Tee”.');
    expect(buttons(show(saved))).toEqual([]);
    for (const late of [checked(ordinary), checked(settled(ordinary, 'applying')), { type: 'checkFailed', id: 'p1', problem: 'x' } as const]) {
      expect(buttons(show(run([late], saved)))).toEqual([]);
      expect(show(run([late], saved))).toContain('Saved “Tee”.');
    }
    const other = { ...ordinary, data: proposal({ id: 'p2' }) };
    expect(run([checked(other), { type: 'answered', result: { ...result, proposalId: 'p2' } }], saved)).toEqual(saved);
  });

  it('while another approval is saving, it offers to check again', () => {
    const saving = settled(ordinary, 'applying', { ...result, status: 'applying', items: [] });
    const state = run([received(ordinary), checked(saving)]);
    expect(buttons(show(state))).toEqual(['Check again']);
    expect(show(run([checked(settled(ordinary, 'applied', { ...result, saving: undefined }))], state))).toContain('Saved “Tee”.');
  });

  it('takes the light or dark setting of the app', () => {
    const view: McpView = { kind: 'result', data: result };
    const themed = (theme?: 'light' | 'dark') =>
      renderToStaticMarkup(createElement(McpViewRenderer, { view, theme }));
    expect(themed('dark')).toMatch(/^<div class="mcpv" data-theme="dark">/);
    expect(themed('light')).toMatch(/^<div class="mcpv" data-theme="light">/);
    expect(themed()).toMatch(/^<div class="mcpv">/);
  });

  it('nothing but a change can be answered', () => {
    const done: McpView = { kind: 'result', data: { ...result, saving: undefined } };
    const props = cardProps(run([received(done)]), actions, ORIGIN);
    expect(props).not.toHaveProperty('onAction');
    expect(show(run([received(done)]))).not.toContain('<button');
  });
});

describe('one check at a time', () => {
  it('a second look during a check asks nothing', () => {
    const queue = createCheckQueue();
    const isLatest = queue.start('p1');
    expect(queue.start('p1')).toBeNull();
    expect(isLatest?.()).toBe(true);
    expect(queue.start('p1')).not.toBeNull();
  });

  it('a check from before the approval page never swallows the look on coming back', () => {
    const queue = createCheckQueue();
    const early = queue.start('p1');
    queue.away();
    // The app may answer that the page opened while the person is still there.
    expect(queue.start('p1')).toBeNull();
    queue.back();
    const look = queue.start('p1');
    expect(look).not.toBeNull();
    // Browsers tell of one return twice.
    queue.back();
    expect(queue.start('p1')).toBeNull();
    // The early answer may miss what happened there, so it no longer counts.
    expect(early?.()).toBe(false);
    expect(look?.()).toBe(true);
  });

  it('an answer still counts when no newer check has started', () => {
    const queue = createCheckQueue();
    const early = queue.start('p1');
    queue.away();
    queue.back();
    expect(early?.()).toBe(true);
  });
});

describe('check_change', () => {
  it('shows a change and its outcome, with no contact details', async () => {
    const app = await connect();
    const { structuredContent: prepared } = await call(app, 'log_order', OFFLINE);
    const id = String(prepared?.id);
    const before = JSON.stringify([...db.docs].filter(([key]) => key.startsWith('mcp_proposals/')));
    const pending = await call(app, 'check_change', { id });
    expect(pending.structuredContent).toEqual(prepared);
    expect(JSON.stringify(pending)).not.toMatch(PRIVATE);
    expect(JSON.stringify([...db.docs].filter(([key]) => key.startsWith('mcp_proposals/')))).toBe(before);

    await applyProposal({ id, uid: 'u1', via: 'page', origin: ORIGIN });
    const settledReply = await call(app, 'check_change', { id });
    expect(settledReply.structuredContent).toMatchObject({ kind: 'proposal', status: 'applied', result: { status: 'applied' } });
    expect(settledReply.structuredContent).not.toHaveProperty('approveUrl');
    expect(settledReply.content[0].text).toContain('Saved');
    expect(JSON.stringify(settledReply)).not.toMatch(PRIVATE);
  });

  it('tells of a cancelled and an expired change', async () => {
    const app = await connect();
    const [first, second] = [idOf(await priceChange(app)), idOf(await ship(app))];
    await call(app, 'cancel_change', { id: first });
    expect((await call(app, 'check_change', { id: first })).structuredContent).toMatchObject({ status: 'cancelled' });
    vi.advanceTimersByTime(15 * 60 * 1000);
    expect((await call(app, 'check_change', { id: second })).structuredContent).toMatchObject({ status: 'expired' });
  });

  it('hides contact details in a change once its time ran out, as when it is settled', async () => {
    const app = await connect();
    const prepared = await call(app, 'change_order', {
      order: ID, status: 'shipped', statusNote: 'The rider will call 08031234567',
    });
    const id = idOf(prepared);
    expect(JSON.stringify(await call(app, 'check_change', { id }))).toMatch(PRIVATE);
    vi.advanceTimersByTime(15 * 60 * 1000);
    const late = await call(app, 'check_change', { id });
    expect(late.structuredContent).toMatchObject({ status: 'expired', preview: { type: 'order' } });
    expect(JSON.stringify(late)).not.toMatch(PRIVATE);
    expect(toMcpView(late.structuredContent)).not.toBeNull();
  });

  it('answers only the connection that prepared the change, if it may change things', async () => {
    const app = await connect();
    const id = idOf(await priceChange(app));
    const unknown = await call(app, 'check_change', { id: '00000000-0000-4000-8000-000000000000' });
    expect(unknown).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('PROPOSAL_NOT_FOUND') }] });
    expect(await call(await connect(), 'check_change', { id })).toEqual(unknown);
    for (const other of [await connect(false), await connect(true, ['admin:read'])]) {
      const reply = await call(other, 'check_change', { id }).catch(() => ({ isError: true }));
      expect(reply.isError).toBe(true);
    }
  });
});

describe('the build', () => {
  it('runs when it is started through a link', () => {
    const root = path.resolve(__dirname, '../../..');
    const folder = mkdtempSync(path.join(tmpdir(), 'linox-card-'));
    try {
      symlinkSync(root, path.join(folder, 'repo'));
      const script = path.join(folder, 'repo/scripts/build-mcp-card.mjs');
      expect(execFileSync(process.execPath, [script], { encoding: 'utf8' })).toMatch(/card is ready/i);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('the generated file is kept out of git and made before everything that needs it', () => {
    const root = path.resolve(__dirname, '../../..');
    expect(readFileSync(path.join(root, '.gitignore'), 'utf8')).toContain('src/lib/mcp/card.generated.ts');
    expect(existsSync(path.join(root, 'src/lib/mcp/card.generated.ts'))).toBe(true);
    const { scripts } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    for (const name of ['dev', 'prebuild', 'lint', 'test']) {
      expect(scripts[name], name).toContain('build:mcp-card');
    }
  });
});
