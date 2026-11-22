import { describe, expect, it } from 'vitest';
import { applyPaystackCharge, type PaystackChargeSummary } from '@/lib/order-payment';
import type { LinoxOrder } from '@/types/orders';

const NOW = '2026-11-21T12:00:00.000Z';

function pendingOrder(): LinoxOrder {
  return {
    id: 'ord-0123456789abcdef0123',
    orderNumber: 'LNX-2611-123456',
    userId: 'u1',
    customerName: 'Ada',
    customerEmail: 'ada@example.com',
    shippingAddress: '1 Marina, Lagos',
    items: [{ id: 'rw-1', name: 'Tee', quantity: 1, price: 45000 }],
    subtotal: 45000,
    currency: 'NGN',
    paymentStatus: 'pending',
    paidAt: null,
    payment: { provider: 'paystack', reference: 'ord-0123456789abcdef0123', amountKobo: 4_500_000 },
    status: 'confirmed',
    estimatedDelivery: '2026-11-26',
    deliveryExtended: false,
    trackingMode: 'manual',
    timeline: [],
    messages: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function charge(over: Partial<PaystackChargeSummary> = {}): PaystackChargeSummary {
  return {
    reference: 'ord-0123456789abcdef0123',
    status: 'success',
    amount: 4_500_000,
    currency: 'NGN',
    id: 42,
    channel: 'card',
    paidAt: '2026-11-21T11:59:00.000Z',
    ...over,
  };
}

describe('applyPaystackCharge', () => {
  it('marks the order paid when reference, currency and amount all match', () => {
    const out = applyPaystackCharge(pendingOrder(), charge(), 'webhook', NOW);
    expect(out.kind).toBe('paid');
    if (out.kind !== 'paid') return;
    expect(out.order.paymentStatus).toBe('paid');
    expect(out.order.paidAt).toBe('2026-11-21T11:59:00.000Z');
    expect(out.order.payment).toMatchObject({ transactionId: 42, channel: 'card', confirmedVia: 'webhook' });
    expect(out.order.timeline).toHaveLength(1);
  });

  it('is idempotent for an order that is already paid', () => {
    const first = applyPaystackCharge(pendingOrder(), charge(), 'webhook', NOW);
    if (first.kind !== 'paid') throw new Error('expected paid');
    expect(applyPaystackCharge(first.order, charge(), 'verify', NOW).kind).toBe('already_paid');
  });

  it.each([
    ['amount_mismatch', { amount: 100 }],
    ['currency_mismatch', { currency: 'USD' }],
    ['reference_mismatch', { reference: 'ord-ffffffffffffffffffff' }],
  ])('rejects and flags %s', (reason, over) => {
    const out = applyPaystackCharge(pendingOrder(), charge(over), 'webhook', NOW);
    expect(out).toMatchObject({ kind: 'rejected', reason });
    if (out.kind !== 'rejected') return;
    expect(out.order.paymentStatus).toBe('pending');
    expect(out.order.payment?.mismatchReason).toBe(reason);
  });

  it('rejects an unsuccessful charge without flagging the order', () => {
    const order = pendingOrder();
    const out = applyPaystackCharge(order, charge({ status: 'abandoned' }), 'verify', NOW);
    expect(out).toMatchObject({ kind: 'rejected', reason: 'charge_abandoned' });
    if (out.kind !== 'rejected') return;
    expect(out.order).toBe(order);
  });
});
