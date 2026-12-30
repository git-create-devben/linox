import { createHash } from 'node:crypto';
import type { ReactElement } from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, resetMemoryFirestore } from './helpers/memory-firestore';

const mocks = vi.hoisted(() => ({
  cookie: undefined as string | undefined,
  decoded: {} as Record<string, unknown>,
  firestoreDown: false,
  collections: [] as string[],
}));
vi.mock('@/lib/firebase-admin', async () => {
  const memory = (await import('./helpers/memory-firestore')).memoryFirebaseAdmin();
  return {
    getFirebaseAdminDb: () => {
      if (mocks.firestoreDown) throw new Error('secret-host unreachable');
      const real = memory.getFirebaseAdminDb();
      return {
        ...real,
        collection: (name: string) => {
          mocks.collections.push(name);
          return real.collection(name);
        },
      };
    },
    isFirebaseAdminConfigured: () => true,
    getFirebaseAdminAuth: () => ({
      verifySessionCookie: async () => mocks.decoded,
      getUser: async (uid: string) => ({ uid, email: 'owner@linox.test', emailVerified: true }),
    }),
  };
});
vi.mock('@/lib/email/send-email', () => ({ sendEmail: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/studio-asset-storage', () => ({ deleteProductAssets: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (mocks.cookie ? { value: mocks.cookie } : undefined) }),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  useRouter: () => ({ refresh: () => undefined }),
}));
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: null, openAuthModal: () => undefined, signOut: async () => undefined }),
}));

import ApprovePage, { metadata as approveMetadata } from '@/app/admin/ai/approve/[id]/page';
import ViewPage, { metadata as viewMetadata } from '@/app/admin/ai/view/[kind]/[[...id]]/page';
import * as approveRoute from '@/app/api/admin/ai/approve/route';
import { McpViewRenderer } from '@/components/mcp/McpViewRenderer';
import type { ProductSummary } from '@/lib/admin-actions/products';
import { sendEmail } from '@/lib/email/send-email';
import { HOMEPAGE_DOC_PATH } from '@/lib/homepage-store';
import { createCode, exchangeCode, revokeGrant } from '@/lib/mcp/oauth-store';
import type { McpGrant } from '@/lib/mcp/oauth-store';
import { createProposal, getProposal } from '@/lib/mcp/proposals';
import type { Change, ProposalView } from '@/lib/mcp/proposals';
import { viewLink } from '@/lib/mcp/view-link';
import { capOrder, capOverview } from '@/lib/mcp/views';
import type { McpView } from '@/lib/mcp/view-data';
import type { LinoxOrder } from '@/types/orders';
import nextConfig from '../../../next.config';

const ORIGIN = 'https://linox.test';
const RESOURCE = `${ORIGIN}/api/mcp`;
const VERIFIER = 'v'.repeat(43);
const NOW = new Date('2026-12-29T10:00:00.000Z');
const STORED = '2026-12-20T23:30:00.000Z';
const ID = 'ord-00000000000000000001';
const MISSING = 'This change can’t be found';
const PRIVATE = /ada@example\.test|08031234567|Marina|chi@example\.test|08099998888|Broad Street/i;

const order = (over: Partial<LinoxOrder> = {}): LinoxOrder => ({
  id: ID,
  orderNumber: 'LNX-2612-123456',
  userId: 'customer-uid',
  customerName: 'Ada Obi',
  customerEmail: 'ada@example.test',
  customerPhone: '08031234567',
  shippingAddress: '1 Marina Road',
  items: [{ id: 'rail-shirts-1-M-BLACK', name: 'Tee', size: 'M', quantity: 2, price: 20000 }],
  subtotal: 40000,
  currency: 'NGN',
  paymentStatus: 'paid',
  paidAt: STORED,
  status: 'confirmed',
  estimatedDelivery: '2099-01-10',
  deliveryExtended: false,
  trackingMode: 'manual',
  timeline: [],
  messages: [],
  createdAt: STORED,
  updatedAt: STORED,
  ...over,
});
const putOrder = (over: Partial<LinoxOrder> = {}) => {
  const saved = order(over);
  db.docs.set(`orders/${saved.id}`, saved);
};
const storedOrder = () => db.docs.get(`orders/${ID}`) as LinoxOrder;
const putShirts = () => {
  const keys = ['shirts', 'trousers', 'jorts', 'hoodies', 'tracksuits', 'outerwear'];
  const shirts = [1, 2, 3].map((n) => ({ name: `Shirt ${n}`, price: '₦40,000', spriteIndex: n }));
  db.docs.set(HOMEPAGE_DOC_PATH, {
    updatedAt: STORED,
    looks: [],
    runwayProducts: {},
    railCategories: Object.fromEntries(
      keys.map((key) => [key, { key, label: key, title: key, items: key === 'shirts' ? shirts : [] }])
    ),
    shelfProducts: { caps: [], bags: [], shoes: [] },
  });
};

/** Connect an app through the real sign-in store. */
async function connect(uid = 'u1'): Promise<McpGrant> {
  const known = new Set(db.docs.keys());
  const code = await createCode({
    grant: {
      uid,
      email: 'owner@linox.test',
      provider: 'google',
      clientId: 'mcp_desk',
      clientName: 'Desk',
      scopes: ['admin:read', 'admin:write'],
    },
    redirectUri: 'https://desk.example/cb',
    codeChallenge: createHash('sha256').update(VERIFIER).digest('base64url'),
    resource: RESOURCE,
  });
  await exchangeCode({ code, clientId: 'mcp_desk', codeVerifier: VERIFIER, resource: RESOURCE });
  const path = [...db.docs.keys()].find((key) => key.startsWith('mcp_grants/') && !known.has(key));
  return db.docs.get(path ?? '') as McpGrant;
}
const SHIP: Change = {
  type: 'order',
  id: ID,
  patch: { status: 'shipped', carrier: 'GIG', trackingNumber: 'GX-1' },
  expectedUpdatedAt: '',
};
const OFFLINE: Change = {
  type: 'offline-order',
  input: {
    userId: null,
    customerName: 'Chi Eze',
    customerEmail: 'chi@example.test',
    customerPhone: '08099998888',
    shippingAddress: '2 Broad Street',
    items: [{ id: '', name: 'Cap', quantity: 2, price: 5000, size: 'L' }],
  },
};
async function prepare(change: Change = SHIP, uid = 'u1') {
  const grant = await connect(uid);
  const { view } = await createProposal({ grant, origin: ORIGIN, ui: false, startedAt: Date.now() }, change);
  return { id: view.id, grant };
}
const proposal = (id: string) => db.docs.get(`mcp_proposals/${id}`) as Record<string, unknown>;
const change = (id: string, over: Record<string, unknown>) =>
  db.docs.set(`mcp_proposals/${id}`, { ...proposal(id), ...over });

const signIn = (over: Record<string, unknown> = {}) => {
  mocks.cookie = 'fb.x';
  mocks.decoded = {
    uid: 'u1',
    email: 'owner@linox.test',
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' },
    ...over,
  };
};
const answer = (body: unknown, headers: Record<string, string> = {}) =>
  approveRoute.POST(
    new Request(`${ORIGIN}/api/admin/ai/approve`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: 'linox.test',
        origin: ORIGIN,
        ...(mocks.cookie ? { cookie: `linox_session=${mocks.cookie}` } : {}),
        ...headers,
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );
const approve = (id: string) => answer({ id, decision: 'approve' });
const read = async (res: Response) =>
  (await res.json()) as { error?: string; message?: string; result?: Record<string, unknown> };
const showApproval = async (id: string) =>
  renderToStaticMarkup((await ApprovePage({ params: Promise.resolve({ id }) })) as ReactElement);
/** Next.js passes address parts to a page still encoded. */
const showView = async (kind: string, ...ids: string[]) =>
  renderToStaticMarkup(
    (await ViewPage({
      params: Promise.resolve({ kind, id: ids.length ? ids.map(encodeURIComponent) : undefined }),
    })) as ReactElement
  );
const show = (view: McpView) =>
  renderToStaticMarkup(createElement(McpViewRenderer, { view, onAction: async () => undefined }));

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  resetMemoryFirestore();
  mocks.cookie = undefined;
  mocks.firestoreDown = false;
  vi.stubEnv('MCP_ENABLED', 'true');
  vi.stubEnv('APP_URL', ORIGIN);
  vi.stubEnv('URL', '');
  vi.stubEnv('ADMIN_EMAILS', 'owner@linox.test');
  vi.mocked(sendEmail).mockReset().mockResolvedValue({ sent: true, id: 'mail-1' });
  logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  putOrder();
  putShirts();
  signIn();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('POST /api/admin/ai/approve', () => {
  it("approving needs an admin session, same origin and the proposal's own admin", async () => {
    const { id } = await prepare();
    mocks.cookie = undefined;
    expect((await approve(id)).status).toBe(401);
    signIn({ email: 'customer@example.test' });
    expect((await approve(id)).status).toBe(403);
    signIn();
    const body = { id, decision: 'approve' };
    expect((await answer(body, { origin: 'https://evil.example' })).status).toBe(403);
    // A bearer token is refused even beside a good cookie.
    expect((await answer(body, { authorization: 'Bearer x' })).status).toBe(401);
    signIn({ uid: 'u2' });
    expect((await approve(id)).status).toBe(404);
    expect(storedOrder().status).toBe('confirmed');

    signIn();
    const res = await approve(id);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await read(res)).toEqual({
      result: expect.objectContaining({ proposalId: id, status: 'applied', email: 'sent' }),
    });
    expect(storedOrder().status).toBe('shipped');
  });

  it('answers 404 while the MCP is off', async () => {
    const { id } = await prepare();
    vi.stubEnv('MCP_ENABLED', '');
    expect((await approve(id)).status).toBe(404);
    expect(storedOrder().status).toBe('confirmed');
  });

  it('two presses save and email once, and get the same result', async () => {
    const { id } = await prepare();
    const replies = await Promise.all([approve(id), approve(id)]);
    expect(replies.map((res) => res.status)).toEqual([200, 200]);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect((await read(await approve(id))).result).toMatchObject({ status: 'applied' });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('cancel saves nothing, and the change can then not be approved', async () => {
    const { id } = await prepare();
    const { result } = await read(await answer({ id, decision: 'cancel' }));
    expect(result).toEqual({
      proposalId: id,
      status: 'cancelled',
      summary: 'Cancelled. Nothing was saved.',
      items: [],
    });
    const late = await approve(id);
    expect(late.status).toBe(409);
    expect((await read(late)).message).toMatch(/cancelled/);
    expect(storedOrder().status).toBe('confirmed');
  });

  it('refuses plainly after expiry, a disconnected app or a cancel that came too late', async () => {
    const expired = await prepare();
    vi.setSystemTime(NOW.getTime() + 16 * 60 * 1000);
    expect((await read(await approve(expired.id))).message).toMatch(/expired.*Nothing was saved/);
    const cut = await prepare();
    await revokeGrant(cut.grant.id, 'u1');
    expect((await read(await approve(cut.id))).message).toMatch(/disconnected/);
    const done = await prepare();
    await approve(done.id);
    const late = await answer({ id: done.id, decision: 'cancel' });
    expect(late.status).toBe(409);
    expect((await read(late)).message).toMatch(/already approved/);
  });

  it('takes an id and a decision, and nothing else', async () => {
    const { id } = await prepare();
    for (const body of [
      'not json',
      'null',
      [],
      { id },
      { id, decision: 'yes' },
      { id: 5, decision: 'approve' },
      { id, decision: 'approve', via: 'card' },
    ]) {
      const res = await answer(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect((await read(res)).message).toBeTruthy();
    }
    expect((await answer({ id, decision: 'approve' }, { 'content-type': 'text/plain' })).status).toBe(400);
    for (const odd of ['', '../orders/x', 'a/b', 'x'.repeat(5000)]) {
      expect((await approve(odd)).status, odd.slice(0, 20)).toBe(404);
    }
    expect(storedOrder().status).toBe('confirmed');
  });

  it('gives and logs no detail when the store cannot be reached', async () => {
    const { id } = await prepare();
    mocks.firestoreDown = true;
    const res = await approve(id);
    expect(res.status).toBe(503);
    const { message } = await read(res);
    expect(message).toMatch(/try again/i);
    expect(message).not.toContain('secret-host');
    expect(JSON.stringify(logged.mock.calls)).not.toContain('secret-host');
  });
});

describe('the approval page', () => {
  it('shows what will change, and a visit changes nothing', async () => {
    const { id } = await prepare();
    const before = JSON.stringify([...db.docs]);
    const html = await showApproval(id);
    for (const text of [
      'Mark as shipped and email customer',
      'Don’t save',
      'LNX-2612-123456',
      'Ada Obi',
      'The customer will be emailed',
      'GIG tracking number: GX-1',
      '29 Dec 2026, 11:15',
      'Prepared through “<bdi>Desk</bdi>”',
    ]) {
      expect(html).toContain(text);
    }
    expect(html).not.toMatch(PRIVATE);
    expect(JSON.stringify([...db.docs])).toBe(before);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('shows the contact details of an offline order only while it waits', async () => {
    const { id } = await prepare(OFFLINE);
    const html = await showApproval(id);
    for (const text of ['chi@example.test', '08099998888', '2 Broad Street', 'Log paid order']) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain('not shown here');
    await approve(id);
    const after = await showApproval(id);
    expect(after).toContain('as paid. Stock was not reduced');
    expect(after).not.toMatch(PRIVATE);
    expect(after).not.toContain('<button');
  });

  it('loads nothing for a signed-out visitor or a customer', async () => {
    const { id } = await prepare();
    for (const visit of [() => (mocks.cookie = undefined), () => signIn({ email: 'c@example.test' })]) {
      visit();
      mocks.collections = [];
      const pages = [await showApproval(id), await showView('order', ID), await showView('orders', ID)];
      for (const html of pages) {
        expect(html).toMatch(/Sign in|Sign out/);
        expect(html).not.toMatch(/Ada|LNX-|Save|shipped/);
      }
      expect(mocks.collections).toEqual([]);
    }
  });

  it("another admin's change, a made-up one and a malformed id look the same", async () => {
    const { id } = await prepare();
    signIn({ uid: 'u2' });
    const pages = await Promise.all(
      [id, '00000000-0000-4000-8000-000000000000', '..%2Forders', '%'].map(showApproval)
    );
    expect(new Set(pages).size).toBe(1);
    expect(pages[0]).toContain(MISSING);
    expect(pages[0]).toMatch(/history or the order/);
  });

  it('warns when a stored result says the change may have been saved', async () => {
    const { id } = await prepare();
    const summary = 'This change may have been saved, check before retrying.';
    change(id, { status: 'applying', applyingAt: NOW.getTime(), change: null, result: { proposalId: id, status: 'applying', summary, items: [] } });
    const html = await showApproval(id);
    expect(html).toContain(summary);
    expect(html).toContain('mcpv-banner--warn');
    expect(html).not.toMatch(/<button|Still saving/);
  });

  it('offers "Check again" while another approval is still saving, and not once that broke off', async () => {
    const { id } = await prepare();
    change(id, { status: 'applying', applyingAt: NOW.getTime(), change: null });
    const saving = await showApproval(id);
    expect(saving).toContain('Still saving');
    expect(saving).toContain('Check again');
    expect(saving).not.toContain('Mark as shipped and email customer</button>');
    change(id, { applyingAt: NOW.getTime() - 3 * 60 * 1000 });
    const broken = await showApproval(id);
    expect(broken).toContain('may have been saved');
    expect(broken).not.toContain('Check again');
  });

  it('says so when the store cannot be reached', async () => {
    mocks.firestoreDown = true;
    const html = await showApproval('00000000-0000-4000-8000-000000000000');
    expect(html).toContain('Try again');
    expect(html).not.toContain(MISSING);
    expect(JSON.stringify(logged.mock.calls)).not.toContain('secret-host');
  });
});

describe('the view pages', () => {
  it('show fresh data for the ids in the link', async () => {
    putOrder({ id: 'ord-00000000000000000002', orderNumber: 'LNX-2612-000002', customerName: 'Bo' });
    const orders = await showView('orders', ID, 'ord-00000000000000000002');
    expect(orders).toContain('LNX-2612-123456');
    expect(orders).toContain('LNX-2612-000002');
    expect(orders).not.toMatch(PRIVATE);
    const products = await showView('products', 'rail:shirts:2');
    expect(products).toContain('Shirt 2');
    expect(products).not.toContain('Shirt 1');
    const one = await showView('order', ID);
    for (const text of ['ada@example.test', '08031234567', '1 Marina Road', 'rail-shirts-1-M-BLACK']) {
      expect(one).toContain(text);
    }
    expect(await showView('overview', '30')).toContain('30 days');
    expect(await showView('overview')).toContain('7 days');
  });

  it('show the shared-sheet photo of a rail product and of an ordered one', async () => {
    const part = 'src="/assets/offcut-sheet.webp"';
    expect(await showView('products', 'rail:shirts:2')).toContain(part);
    expect(await showView('order', ID)).toContain(part);
    // Settled changes keep no bag ids, but still show the photo.
    putOrder();
    const { id } = await prepare({ type: 'products', edits: [{ id: 'rail:shirts:1', action: 'update', price: 45000 }], expected: {} });
    expect(await showApproval(id)).toContain(part);
    await approve(id);
    expect(await showApproval(id)).toContain(part);
  });

  it('leave out unknown and malformed ids in words', async () => {
    const orders = await showView('orders', ID, 'ord-ffffffffffffffffffff', '../x');
    expect(orders).toContain('LNX-2612-123456');
    expect(orders).toMatch(/2 orders in this link can’t be found/);
    const products = await showView('products', 'rail:shirts:99');
    expect(products).toMatch(/1 product in this link can’t be found/);
    for (const bad of ['../x', 'ord-ffffffffffffffffffff']) {
      expect(await showView('order', bad)).toContain('This order can’t be found');
    }
    expect(await showView('order')).toContain('This order can’t be found');
    expect(await showView('overview', '900')).toMatch(/shows 7 days/);
    const broken = await ViewPage({ params: Promise.resolve({ kind: 'orders', id: ['%E0%A4%A'] }) });
    expect(renderToStaticMarkup(broken as ReactElement)).toMatch(/1 order in this link can’t be found/);
  });

  it('an unpaid order is not shown', async () => {
    putOrder({ paymentStatus: 'pending', paidAt: null });
    expect(await showView('orders', ID)).not.toContain('Ada Obi');
    expect(await showView('order', ID)).toContain('This order can’t be found');
  });

  it('do not read the store once per id, and show at most 20', async () => {
    const id = (n: number) => `ord-${String(n).padStart(20, '0')}`;
    const ids = Array.from({ length: 25 }, (_, i) => id(i + 1));
    ids.forEach((each, i) => putOrder({ id: each, orderNumber: `LNX-2612-${String(i + 1).padStart(6, '0')}` }));
    db.reads = 0;
    const html = await showView('orders', ...ids);
    expect(db.reads).toBe(1);
    expect(html.match(/LNX-2612-\d{6}/g)).toHaveLength(20);
    expect(html).toMatch(/first 20/);
    db.reads = 0;
    await showView('products', 'rail:shirts:1', 'rail:shirts:2', 'rail:shirts:3');
    const forThree = db.reads;
    db.reads = 0;
    await showView('products', 'rail:shirts:1');
    expect(db.reads).toBe(forThree);
  });

  it('answer 404 for other kinds, and while the MCP is off', async () => {
    await expect(showView('proposal', 'x')).rejects.toThrow('NOT_FOUND');
    await expect(showView('constructor')).rejects.toThrow('NOT_FOUND');
    vi.stubEnv('MCP_ENABLED', 'false');
    await expect(showView('orders', ID)).rejects.toThrow('NOT_FOUND');
    await expect(showApproval('x')).rejects.toThrow('NOT_FOUND');
  });

  it('are not indexed, tell other sites nothing, and have fixed titles', async () => {
    for (const metadata of [approveMetadata, viewMetadata]) {
      expect(metadata.robots).toEqual({ index: false, follow: false });
      expect(typeof metadata.title).toBe('string');
      expect(metadata.formatDetection).toEqual({ telephone: false, address: false, email: false });
    }
    const rules = (await nextConfig.headers?.()) ?? [];
    expect(rules.find((rule) => rule.source === '/admin/ai/:path*')?.headers).toEqual([
      { key: 'Referrer-Policy', value: 'same-origin' },
    ]);
  });
});

const summary = (over: Partial<ProductSummary> = {}): ProductSummary => ({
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
const proposalView = (over: Partial<ProposalView>): McpView => ({
  kind: 'proposal',
  data: {
    id: 'p1',
    status: 'pending',
    sensitive: true,
    emailsCustomer: false,
    expiresAt: '2026-12-29T10:15:00.000Z',
    actionLabel: 'Save price for 2 products',
    notes: [],
    preview: { type: 'products', diffs: [] },
    ...over,
  },
});
const detail = () => {
  const { customerEmail, customerPhone, shippingAddress, subtotal, ...rest } = order();
  return {
    ...rest,
    email: customerEmail,
    phone: customerPhone,
    address: shippingAddress,
    total: subtotal,
    itemCount: 2,
    late: false,
  };
};

describe('viewLink', () => {
  it('viewLink contains ids only, never names, emails or search text', () => {
    const products = Array.from({ length: 25 }, (_, i) =>
      summary({ id: `rail:shirts:${i}`, name: 'Secret name' })
    );
    const link = viewLink(ORIGIN, { kind: 'products', data: { products, total: 25 } });
    expect(link).toBe(
      `${ORIGIN}/admin/ai/view/products/${products.slice(0, 20).map((p) => encodeURIComponent(p.id)).join('/')}`
    );
    const { email: _e, phone: _p, address: _a, ...listed } = detail();
    expect(
      viewLink(ORIGIN, { kind: 'orders', data: { orders: [listed], total: 1, partial: false } })
    ).toBe(`${ORIGIN}/admin/ai/view/orders/${ID}`);
    expect(viewLink(ORIGIN, { kind: 'order', data: capOrder(detail()) })).toBe(
      `${ORIGIN}/admin/ai/view/order/${ID}`
    );
    const overview = capOverview({
      days: 30, sales: 0, paidOrders: 0, late: 0, lowStock: [summary()], soldOut: 0, stuckJobs: 0, partial: false,
      byStage: { confirmed: 0, preparing: 0, shipped: 0, out_for_delivery: 0, delivered: 0 },
    });
    expect(viewLink(ORIGIN, { kind: 'overview', data: overview })).toBe(`${ORIGIN}/admin/ai/view/overview/30`);
    expect(viewLink(ORIGIN, proposalView({}))).toBe(`${ORIGIN}/admin/ai/approve/p1`);
    expect(
      viewLink(ORIGIN, { kind: 'result', data: { proposalId: 'p1', status: 'applied', summary: 'Ada', items: [] } })
    ).toBe(`${ORIGIN}/admin/ai/approve/p1`);
    expect(viewLink(ORIGIN, { kind: 'products', data: { products: [summary({ id: 'runway:a/b?c' })], total: 1 } })).toBe(
      `${ORIGIN}/admin/ai/view/products/runway%3Aa%2Fb%3Fc`
    );
  });
});

describe('McpViewRenderer', () => {
  it('McpViewRenderer escapes HTML in customer names and notes', () => {
    const bad = '<img src=x onerror=alert(1)>';
    const [before, after] = [detail(), detail()].map((each) => ({ ...each, customerName: bad }));
    const event = { id: 'e1', status: 'shipped', title: 'Shipped', note: bad, at: STORED, actor: 'admin' } as const;
    const html =
      show(proposalView({ notes: [bad], preview: { type: 'message', before, after: { ...after, timeline: [event] }, title: bad, body: bad } })) +
      show({ kind: 'order', data: capOrder({ ...before, address: bad, trackingUrl: 'https://x.test/<b>', timeline: [event] }) });
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<b>');
    expect(html).toContain('<bdi>&lt;img src=x onerror=alert(1)&gt;</bdi>');
    // No text becomes a link, not even a tracking address.
    expect(html).not.toContain('<a ');
  });

  it('the proposal view names every linked product and says when a customer will be emailed', async () => {
    const diff = (n: number, linked: boolean) => ({
      id: `rail:shirts:${n}`,
      name: `Shirt ${n}`,
      linked,
      before: summary({ name: `Shirt ${n}` }),
      after: summary({ name: `Shirt ${n}`, price: 45000 }),
      fingerprint: 'f',
    });
    const products = show(
      proposalView({ preview: { type: 'products', diffs: [diff(1, false), ...Array.from({ length: 30 }, (_, i) => diff(i + 2, true))] } })
    );
    for (let n = 1; n <= 31; n += 1) expect(products).toContain(`<bdi>Shirt ${n}</bdi>`);
    expect(products.match(/Also changes, because it shares this price/g)).toHaveLength(30);
    expect(products).not.toContain('The customer will be emailed');

    const { id } = await prepare();
    const own = await getProposal(id, 'u1');
    expect(show({ kind: 'proposal', data: own!.view })).toContain('The customer will be emailed');
  });
});
