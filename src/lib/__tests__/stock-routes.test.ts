import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  holdStock: vi.fn(),
  releaseStock: vi.fn(),
  settlePaidOrderStock: vi.fn(),
  createOrder: vi.fn(),
  initializeTransaction: vi.fn(),
  confirmOrderPayment: vi.fn(),
  notifyOrderConfirmed: vi.fn(),
}));

vi.mock('@/lib/stock', () => ({
  holdStock: m.holdStock,
  releaseStock: m.releaseStock,
  settlePaidOrderStock: m.settlePaidOrderStock,
  needsStockSettlement: (o: { stockState?: string }) => o.stockState === 'held',
}));
vi.mock('@/lib/orders-store', () => ({
  newOrderId: () => 'ord-0123456789abcdef0123',
  createOrder: m.createOrder,
  confirmOrderPayment: m.confirmOrderPayment,
  isValidOrderId: () => true,
}));
vi.mock('@/lib/paystack', () => ({
  isPaystackConfigured: () => true,
  isPaystackCheckoutUrl: () => true,
  initializeTransaction: m.initializeTransaction,
  verifyWebhookSignature: () => true,
  verifyTransaction: vi.fn(async () => ({})),
}));
vi.mock('@/lib/session', () => ({
  getSessionFromRequest: async () => ({ uid: 'u1', email: 'a@example.com', name: 'Ada Buyer' }),
  isSameOriginRequest: () => true,
}));
vi.mock('@/lib/checkout-pricing', () => ({
  parseCheckoutLines: () => ({ ok: true, value: [] }),
  priceCheckout: () => ({
    ok: true,
    value: { items: [{ id: 'rw-1', name: 'Tee', quantity: 1, price: 100 }], amountKobo: 10000, bundleDiscountNaira: 0 },
  }),
}));
vi.mock('@/lib/durable-rate-limit', () => ({ checkDurableRateLimit: async () => ({ ok: true }) }));
vi.mock('@/lib/homepage-store', () => ({ getHomePageConfig: async () => ({ hero: {} }) }));
vi.mock('@/lib/studio-store', () => ({ getStudioProductMap: async () => ({}) }));
vi.mock('@/lib/firebase-admin', () => ({
  sanitizeDeliveryAddress: (v: string) => v,
  sanitizeDeliveryPhone: (v: string) => v,
  updateUserDeliveryProfileServer: async () => {},
}));
vi.mock('@/lib/email/order-notifications', () => ({ notifyOrderConfirmed: m.notifyOrderConfirmed }));

import { POST as checkout } from '@/app/api/checkout/initialize/route';
import { POST as webhook } from '@/app/api/paystack/webhook/route';

const post = (body: unknown) =>
  new Request('https://linox.test/api', { method: 'POST', body: JSON.stringify(body) });
const startCheckout = () => checkout(post({ shippingAddress: '1 Lagos St', customerPhone: '08000000000', items: [] }));
const paidEvent = () => webhook(post({ event: 'charge.success', data: { reference: 'ord-1' } }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  m.holdStock.mockResolvedValue({ ok: true });
  m.releaseStock.mockResolvedValue(undefined);
  m.createOrder.mockImplementation(async ({ heldOrderId }) => ({ id: heldOrderId, orderNumber: 'LNX-1' }));
  m.initializeTransaction.mockResolvedValue({ authorizationUrl: 'https://checkout.paystack.com/x' });
});

describe('checkout start', () => {
  it('holds stock under the same id as the order and payment', async () => {
    expect((await startCheckout()).status).toBe(201);
    const { orderId } = m.holdStock.mock.calls[0][0];
    expect(m.createOrder.mock.calls[0][0].heldOrderId).toBe(orderId);
    expect(m.initializeTransaction.mock.calls[0][0].reference).toBe(orderId);
    expect(m.releaseStock).not.toHaveBeenCalled();
  });

  it('never opens a payment when the pieces are taken', async () => {
    m.holdStock.mockResolvedValue({ ok: false, message: 'Taken' });
    const res = await startCheckout();
    expect(res.status).toBe(409);
    expect((await res.json()).message).toBe('Taken');
    expect(m.createOrder).not.toHaveBeenCalled();
    expect(m.initializeTransaction).not.toHaveBeenCalled();
  });

  it('gives the pieces back when Paystack cannot start the payment', async () => {
    m.initializeTransaction.mockRejectedValue(new Error('down'));
    expect((await startCheckout()).status).toBe(502);
    expect(m.releaseStock).toHaveBeenCalledWith('ord-0123456789abcdef0123');
  });
});

describe('payment webhook', () => {
  const order = { id: 'ord-1', stockState: 'held' };

  it('asks Paystack to retry a failed stock update, then finishes it without a second receipt', async () => {
    m.confirmOrderPayment.mockResolvedValueOnce({ status: 'paid', order });
    m.settlePaidOrderStock.mockRejectedValueOnce(new Error('busy'));
    expect((await paidEvent()).status).toBe(500);
    expect(m.notifyOrderConfirmed).toHaveBeenCalledTimes(1);

    m.confirmOrderPayment.mockResolvedValueOnce({ status: 'already_paid', order });
    m.settlePaidOrderStock.mockResolvedValueOnce(undefined);
    expect((await paidEvent()).status).toBe(200);
    expect(m.settlePaidOrderStock).toHaveBeenCalledTimes(2);
    expect(m.notifyOrderConfirmed).toHaveBeenCalledTimes(1);
  });

  it('leaves orders from before stock holds alone on a repeat event', async () => {
    m.confirmOrderPayment.mockResolvedValue({ status: 'already_paid', order: { id: 'ord-1' } });
    expect((await paidEvent()).status).toBe(200);
    expect(m.settlePaidOrderStock).not.toHaveBeenCalled();
  });
});
