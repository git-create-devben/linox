import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, resetMemoryFirestore } from './helpers/memory-firestore';

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/memory-firestore')).memoryFirebaseAdmin()
);
vi.mock('@/lib/email/send-email', () => ({ sendEmail: vi.fn() }));
vi.mock('@/lib/admin-auth', () => ({
  verifyAdminRequest: async () => ({ ok: true, admin: { uid: 'u1', email: 'admin@linox.test' } }),
}));

import { POST as postMessage } from '@/app/api/admin/orders/[id]/message/route';
import { PATCH as patchOrder } from '@/app/api/admin/orders/[id]/route';
import { GET as getOrders, POST as postOrder } from '@/app/api/admin/orders/route';
import {
  applyOfflineOrder,
  applyOrderChange,
  applyOrderMessage,
  findOrders,
  getOrderDetail,
  previewOrderChange,
} from '@/lib/admin-actions/orders';
import { sendEmail } from '@/lib/email/send-email';
import { MAX_PRODUCT_PRICE_NGN } from '@/lib/money';
import type { CreateOrderInput, UpdateOrderTrackingInput } from '@/lib/orders-store';
import type { LinoxOrder, OrderStatus } from '@/types/orders';

const ORIGIN = 'https://linox.test';
const STORED = '2026-01-01T00:00:00.000Z';
const ID = 'ord-00000000000000000001';
const SECOND = 'ord-00000000000000000002';
const UNPAID = 'ord-00000000000000000003';
const MISSING = 'ord-99999999999999999999';

function order(id: string, over: Partial<LinoxOrder> = {}): LinoxOrder {
  return {
    id,
    orderNumber: 'LNX-2612-123456',
    userId: null,
    customerName: 'Ada Obi',
    customerEmail: 'ada@example.test',
    customerPhone: '08000000000',
    shippingAddress: '1 Marina Road',
    items: [{ id: 'tee', name: 'Tee', quantity: 2, price: 10000 }],
    subtotal: 20000,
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
  };
}

const put = (value: LinoxOrder) => db.docs.set(`orders/${value.id}`, value);
const stored = (id = ID) => db.docs.get(`orders/${id}`) as LinoxOrder;
/** Another writer changes the order. */
function touch(change: Partial<LinoxOrder>) {
  put({ ...stored(), ...change });
  db.versions.set(`orders/${ID}`, (db.versions.get(`orders/${ID}`) ?? 0) + 1);
}
const emails = () => vi.mocked(sendEmail).mock.calls.length;
const snapshot = () => JSON.stringify([...db.docs]);

beforeEach(() => {
  resetMemoryFirestore();
  vi.mocked(sendEmail).mockReset().mockResolvedValue({ sent: true, id: 'mail-1' });
  put(order(ID));
  put(
    order(SECOND, {
      orderNumber: 'LNX-2612-773456',
      customerName: 'Bola Ade',
      status: 'shipped',
      estimatedDelivery: '2020-01-01',
      createdAt: '2026-01-02T00:00:00.000Z',
    })
  );
  put(
    order(UNPAID, {
      orderNumber: 'LNX-2612-999999',
      customerName: 'Unpaid Person',
      paymentStatus: 'pending',
      paidAt: null,
    })
  );
});

const ids = async (input: Parameters<typeof findOrders>[0]) =>
  (await findOrders(input)).orders.map((o) => o.id);

describe('finding orders', () => {
  it('matches LNX-2612-123456 and the ending 3456', async () => {
    expect(await ids({ query: ' lnx-2612-123456 ' })).toEqual([ID]);
    expect(await ids({ query: '123456' })).toEqual([ID]);
    expect((await ids({ query: '3456' })).sort()).toEqual([ID, SECOND]);
    expect(await ids({ query: 'bOlA' })).toEqual([SECOND]);
  });

  it('returns all orders when a short number matches several', async () => {
    expect(await findOrders({ query: '3456' })).toMatchObject({
      orders: [{ id: SECOND }, { id: ID }],
      total: 2,
      partial: false,
    });
  });

  it('filters by stage and lateness, and defaults to 20 results', async () => {
    expect(await ids({ status: 'shipped' })).toEqual([SECOND]);
    expect(await ids({ late: true })).toEqual([SECOND]);
    expect(await ids({ late: false })).toEqual([ID]);
    for (let i = 10; i < 40; i++) put(order(`ord-000000000000000000${i}`));
    const found = await findOrders({});
    expect(found.orders).toHaveLength(20);
    expect(found.total).toBe(32);
    expect((await findOrders({ limit: 3 })).orders).toHaveLength(3);
  });

  it('summary never contains email, phone or address', async () => {
    const [summary] = (await findOrders({ query: '123456' })).orders;
    expect(summary).toEqual({
      id: ID,
      orderNumber: 'LNX-2612-123456',
      customerName: 'Ada Obi',
      status: 'confirmed',
      total: 20000,
      itemCount: 2,
      createdAt: STORED,
      estimatedDelivery: '2099-01-10',
      late: false,
    });
    expect(await getOrderDetail(ID)).toMatchObject({
      email: 'ada@example.test',
      phone: '08000000000',
      address: '1 Marina Road',
      updatedAt: STORED,
    });
  });

  it('sets partial when 500 orders were read', async () => {
    for (let i = 0; i < 496; i++) {
      put(order(`ord-aaaaaaaa${String(i).padStart(8, '0')}`, { orderNumber: `LNX-2601-${100000 + i}` }));
    }
    expect((await findOrders({})).partial).toBe(false);
    // The 500th document read is unpaid, so only 499 paid orders remain.
    put(order('ord-bbbbbbbbbbbbbbbb', { paymentStatus: 'pending' }));
    expect(await findOrders({})).toMatchObject({ total: 498, partial: true });
  });

  it('finds a complete order number older than the newest 500', async () => {
    for (let i = 0; i < 500; i++) {
      put(
        order(`ord-aaaaaaaa${String(i).padStart(8, '0')}`, {
          orderNumber: `LNX-2602-${100000 + i}`,
          createdAt: '2026-06-01T00:00:00.000Z',
        })
      );
    }
    expect((await findOrders({ query: 'Ada' })).orders.map((o) => o.id)).not.toContain(ID);
    expect(await findOrders({ query: 'lnx-2612-123456' })).toMatchObject({
      orders: [{ id: ID }],
      total: 1,
      partial: false,
    });
  });

  it('hides unpaid orders from search, detail and changes', async () => {
    expect((await findOrders({ query: 'Unpaid' })).total).toBe(0);
    expect((await findOrders({ query: 'LNX-2612-999999' })).total).toBe(0);
    expect(await getOrderDetail(UNPAID)).toBeNull();
    const before = snapshot();
    for (const id of [UNPAID, MISSING, 'nonsense']) {
      const notFound = { code: 'ORDER_NOT_FOUND' };
      await expect(previewOrderChange(id, { status: 'shipped' })).rejects.toMatchObject(notFound);
      await expect(
        applyOrderChange(id, { status: 'shipped' }, STORED, ORIGIN)
      ).rejects.toMatchObject(notFound);
      await expect(applyOrderMessage(id, { body: 'Hi' }, STORED, ORIGIN)).rejects.toMatchObject(
        notFound
      );
    }
    expect(snapshot()).toBe(before);
    expect(emails()).toBe(0);
  });
});

describe('previewing and applying a change', () => {
  it('emailsCustomer is true for shipped, out_for_delivery and delivered, false for preparing', async () => {
    const before = snapshot();
    const cases: [OrderStatus, boolean][] = [
      ['shipped', true],
      ['out_for_delivery', true],
      ['delivered', true],
      ['preparing', false],
    ];
    for (const [status, emailsCustomer] of cases) {
      expect(await previewOrderChange(ID, { status })).toMatchObject({
        before: { status: 'confirmed' },
        after: { status },
        emailsCustomer,
      });
    }
    expect(snapshot()).toBe(before);
    expect(db.versions.size).toBe(0);
    expect(emails()).toBe(0);
  });

  it('saves what the preview showed and emails once', async () => {
    const patch: UpdateOrderTrackingInput = {
      status: 'shipped',
      estimatedDelivery: '2099-02-01',
      carrier: 'DHL',
      trackingNumber: 'T1',
      trackingUrl: 'https://dhl.test/T1',
      notifyCustomerOnExtend: true,
    };
    const { after } = await previewOrderChange(ID, patch);
    const applied = await applyOrderChange(ID, patch, STORED, ORIGIN);
    const comparable = (detail: typeof after) => ({
      ...detail,
      updatedAt: '',
      timeline: detail.timeline.map((e) => ({ ...e, id: '', at: '' })),
      messages: detail.messages.map((m) => ({ ...m, id: '', createdAt: '' })),
    });
    expect(comparable(applied.order)).toEqual(comparable(after));
    expect(applied.email).toBe('sent');
    expect(emails()).toBe(1);
    expect(stored().status).toBe('shipped');
    expect(applied.order.updatedAt).toBe(stored().updatedAt);
  });

  it('answers not_needed for a change no email applies to', async () => {
    const applied = await applyOrderChange(ID, { status: 'preparing' }, STORED, ORIGIN);
    expect(applied.email).toBe('not_needed');
    expect(emails()).toBe(0);
  });

  it('gives each change a later updatedAt', async () => {
    const future = '2099-01-01T00:00:00.000Z';
    touch({ updatedAt: future });
    const changed = await applyOrderChange(ID, { status: 'preparing' }, future, ORIGIN);
    expect(changed.order.updatedAt).toBe('2099-01-01T00:00:00.001Z');
    const messaged = await applyOrderMessage(ID, { body: 'Hi' }, changed.order.updatedAt, ORIGIN);
    expect(messaged.order.updatedAt).toBe('2099-01-01T00:00:00.002Z');
  });

  it('refuses a change when the order was updated since', async () => {
    const staleChange = { code: 'STALE_CHANGE' };
    const newer = '2026-02-01T00:00:00.000Z';
    touch({ updatedAt: newer });
    for (const expected of [STORED, '']) {
      await expect(
        applyOrderChange(ID, { status: 'shipped' }, expected, ORIGIN)
      ).rejects.toMatchObject(staleChange);
      await expect(applyOrderMessage(ID, { body: 'Hi' }, expected, ORIGIN)).rejects.toMatchObject(
        staleChange
      );
    }
    expect(stored()).toEqual(order(ID, { updatedAt: newer }));

    // Landing between the read and the commit is refused too.
    const latest = '2026-03-01T00:00:00.000Z';
    for (const apply of [
      () => applyOrderChange(ID, { status: 'shipped' }, newer, ORIGIN),
      () => applyOrderMessage(ID, { body: 'Hi' }, newer, ORIGIN),
    ]) {
      put(order(ID, { updatedAt: newer }));
      db.beforeCommit = () => touch({ updatedAt: latest });
      await expect(apply()).rejects.toMatchObject(staleChange);
      expect(stored()).toEqual(order(ID, { updatedAt: latest }));
    }
    expect(emails()).toBe(0);
  });

  it('reports email failed while the order change is kept', async () => {
    vi.mocked(sendEmail).mockResolvedValue({ sent: false, reason: 'email_not_configured' });
    const changed = await applyOrderChange(ID, { status: 'shipped' }, STORED, ORIGIN);
    expect(changed.email).toBe('failed');
    expect(stored().status).toBe('shipped');

    const messaged = await applyOrderMessage(ID, { body: 'Hi' }, changed.order.updatedAt, ORIGIN);
    expect(messaged.email).toBe('failed');
    expect(stored().messages.map((m) => m.body)).toEqual(['Hi']);
  });

  it('rejects an unknown stage and a badly formed date', async () => {
    const before = snapshot();
    const bad: object[] = [
      { status: 'lost' },
      { estimatedDelivery: '2099-1-5' },
      { estimatedDelivery: '2099-02-30' },
      { estimatedDelivery: 'soon' },
      { trackingUrl: 'javascript:alert(1)' },
      { trackingUrl: 'ftp://example.test/a' },
      { trackingUrl: '' },
      { carrier: 'x'.repeat(61) },
      { trackingNumber: 'x'.repeat(101) },
      { status: 'shipped', statusNote: 'x'.repeat(261) },
      { trackingMode: 'pigeon' },
      {},
      { status: 'confirmed' },
      { estimatedDelivery: '2099-01-10' },
      { statusNote: 'nothing else changes' },
    ];
    for (const patch of bad) {
      const input = patch as UpdateOrderTrackingInput;
      const refused = { code: 'INVALID_ORDER_CHANGE' };
      await expect(previewOrderChange(ID, input), JSON.stringify(patch)).rejects.toMatchObject(refused);
      await expect(
        applyOrderChange(ID, input, STORED, ORIGIN),
        JSON.stringify(patch)
      ).rejects.toMatchObject(refused);
    }
    expect(snapshot()).toBe(before);
  });
});

describe('messaging a customer', () => {
  it('saves the message and emails it', async () => {
    const result = await applyOrderMessage(
      ID,
      { title: 't'.repeat(100), body: 'b'.repeat(1000), kind: 'delay', newEstimatedDelivery: '2099-03-01' },
      STORED,
      ORIGIN
    );
    expect(result.email).toBe('sent');
    expect(result.order).toMatchObject({ estimatedDelivery: '2099-03-01', messages: [{ kind: 'delay' }] });
    expect(emails()).toBe(1);
  });

  it('refuses an empty or over-long message and a bad date', async () => {
    const before = snapshot();
    for (const message of [
      { body: '   ' },
      { body: 'b'.repeat(1001) },
      { body: 'Hi', title: 't'.repeat(101) },
    ]) {
      await expect(applyOrderMessage(ID, message, STORED, ORIGIN)).rejects.toMatchObject({
        code: 'INVALID_MESSAGE',
      });
    }
    await expect(
      applyOrderMessage(ID, { body: 'Hi', newEstimatedDelivery: '2099-13-01' }, STORED, ORIGIN)
    ).rejects.toMatchObject({ code: 'INVALID_ORDER_CHANGE' });
    expect(snapshot()).toBe(before);
    expect(emails()).toBe(0);
  });
});

const offline: CreateOrderInput = {
  userId: null,
  customerName: 'Chi Eze',
  customerEmail: 'chi@example.test',
  shippingAddress: '2 Broad Street',
  items: [{ id: 'tee', name: 'Tee', quantity: 20, price: 0 }],
};

describe('offline orders', () => {
  it('an offline order is paid, sends no email and leaves stock alone', async () => {
    db.docs.set('homepage/config', { railCategories: { shirts: { items: [{ availablePieces: 5 }] } } });
    const before = [...db.docs];
    const saved = await applyOfflineOrder({ ...offline, paymentStatus: 'pending', heldOrderId: MISSING });
    expect(saved.id).not.toBe(MISSING);
    expect(stored(saved.id)).toMatchObject({ paymentStatus: 'paid', paidAt: expect.any(String) });
    expect(stored(saved.id).stockState).toBeUndefined();
    expect([...db.docs].filter(([path]) => path !== `orders/${saved.id}`)).toEqual(before);
    expect(emails()).toBe(0);
  });

  it('refuses anything it would otherwise cut, clamp or replace', async () => {
    const item = offline.items[0];
    const bad: Partial<CreateOrderInput>[] = [
      { customerName: ' ' },
      { customerName: 'n'.repeat(101) },
      { customerEmail: 'not-an-email' },
      { customerPhone: '1'.repeat(33) },
      { shippingAddress: '' },
      { shippingAddress: 'a'.repeat(321) },
      { items: [] },
      { items: Array.from({ length: 41 }, () => item) },
      { items: [{ ...item, name: '' }] },
      { items: [{ ...item, name: 'n'.repeat(141) }] },
      { items: [{ ...item, size: 's'.repeat(33) }] },
      { items: [{ ...item, imageUrl: 'javascript:alert(1)' }] },
      { items: [{ ...item, quantity: 0 }] },
      { items: [{ ...item, quantity: 21 }] },
      { items: [{ ...item, quantity: 1.5 }] },
      { items: [{ ...item, price: -1 }] },
      { items: [{ ...item, price: MAX_PRODUCT_PRICE_NGN + 1 }] },
      { items: [{ ...item, price: Number.NaN }] },
      { estimatedDelivery: '2099-02-30' },
      { initialNote: 'n'.repeat(241) },
      { discountNaira: -1 },
      { discountNaira: 1 },
    ];
    const before = snapshot();
    for (const change of bad) {
      await expect(applyOfflineOrder({ ...offline, ...change }), JSON.stringify(change)).rejects.toMatchObject({
        code: 'INVALID_ORDER',
      });
    }
    expect(snapshot()).toBe(before);
  });
});

const request = (body: unknown) =>
  new Request('https://linox.test/api', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const context = (id: string) => ({ params: Promise.resolve({ id }) });

async function answer(response: Response) {
  const body = (await response.json()) as Record<string, unknown>;
  return { status: response.status, keys: Object.keys(body).sort(), body };
}
const failure = (status: number, error: string) => ({
  status,
  keys: ['error', 'message'],
  body: { error },
});

describe('admin order routes', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('the admin routes answer as before', async () => {
    const list = await answer(await getOrders(request({})));
    expect(list).toMatchObject({ status: 200, keys: ['orders'] });
    expect(list.body.orders).toHaveLength(2);

    const newOrder = {
      customerName: 'Chi',
      customerEmail: 'not-an-email',
      shippingAddress: '2 Broad Street',
      items: [{ name: 'Tee', quantity: 99, price: -5 }],
    };
    const created = await answer(await postOrder(request(newOrder)));
    expect(created).toMatchObject({ status: 201, keys: ['order'] });
    expect(created.body.order).toMatchObject({
      paymentStatus: 'paid',
      items: [{ quantity: 20, price: 0 }],
    });
    expect(await answer(await postOrder(request({ ...newOrder, customerName: '' })))).toMatchObject(
      failure(400, 'FIELDS_REQUIRED')
    );
    expect(await answer(await postOrder(request({ ...newOrder, items: [] })))).toMatchObject(
      failure(400, 'ITEMS_REQUIRED')
    );
    expect(await answer(await postOrder(request({ ...newOrder, items: [{}] })))).toMatchObject(
      failure(500, 'ADMIN_ORDER_CREATE_FAILED')
    );
    expect(emails()).toBe(0);

    const patched = await answer(await patchOrder(request({ status: 'shipped' }), context(ID)));
    expect(patched).toMatchObject({ status: 200, keys: ['order'] });
    expect(patched.body.order).toMatchObject({ status: 'shipped', customerEmail: 'ada@example.test' });
    expect(emails()).toBe(1);
    const odd = await answer(
      await patchOrder(request({ status: 'lost', estimatedDelivery: 'soon' }), context(ID))
    );
    expect(odd.body.order).toMatchObject({ status: 'shipped', estimatedDelivery: '2099-01-10' });
    expect(odd.status).toBe(200);
    expect((await patchOrder(request({ status: 'preparing' }), context(UNPAID))).status).toBe(200);
    expect(await answer(await patchOrder(request([]), context(ID)))).toMatchObject(
      failure(400, 'INVALID_BODY')
    );
    expect(await answer(await patchOrder(request({}), context(MISSING)))).toMatchObject(
      failure(404, 'ORDER_NOT_FOUND')
    );
    expect(await answer(await patchOrder(request('{'), context(ID)))).toMatchObject(
      failure(500, 'ADMIN_ORDER_UPDATE_FAILED')
    );

    const sent = await answer(
      await postMessage(request({ body: 'b'.repeat(1001), kind: 'odd' }), context(ID))
    );
    expect(sent).toMatchObject({ status: 201, keys: ['emailed', 'message', 'order'] });
    expect(sent.body).toMatchObject({ emailed: true, message: { kind: 'update', body: 'b'.repeat(1000) } });
    vi.mocked(sendEmail).mockResolvedValue({ sent: false, reason: 'send_failed' });
    const unsent = await answer(await postMessage(request({ body: 'Hi' }), context(ID)));
    expect(unsent).toMatchObject({ status: 201, body: { emailed: false } });
    expect(await answer(await postMessage(request({ body: ' ' }), context(ID)))).toMatchObject(
      failure(400, 'MESSAGE_REQUIRED')
    );
    expect(await answer(await postMessage(request({ body: 'Hi' }), context(MISSING)))).toMatchObject(
      failure(404, 'ORDER_NOT_FOUND')
    );
    expect(await answer(await postMessage(request('{'), context(ID)))).toMatchObject(
      failure(500, 'ORDER_MESSAGE_FAILED')
    );

    db.docs.set('orders/broken', null);
    const failed = await answer(await getOrders(request({})));
    expect(failed).toMatchObject(failure(500, 'ADMIN_ORDERS_LOAD_FAILED'));
  });

  it('the status email follows the stage read while saving', async () => {
    db.beforeCommit = () => touch({ status: 'shipped' });
    const res = await patchOrder(request({ status: 'shipped' }), context(ID));
    expect(res.status).toBe(200);
    expect(emails()).toBe(0);
  });
});
