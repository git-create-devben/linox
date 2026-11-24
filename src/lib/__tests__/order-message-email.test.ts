import { beforeEach, describe, expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => [] as Array<Record<string, string>>);
vi.mock('@/lib/email/send-email', () => ({
  sendEmail: async (message: Record<string, string>) => {
    sent.push(message);
    return { sent: true, id: 'email-1' };
  },
}));

import { orderMessageEmail } from '@/lib/email/order-message-email-template';
import { notifyOrderMessage } from '@/lib/email/order-notifications';
import type { LinoxOrder, OrderMessage } from '@/types/orders';

const ORIGIN = 'https://linox.ng';

function order(overrides: Partial<LinoxOrder> = {}): LinoxOrder {
  return {
    id: 'ord-abcdef12',
    orderNumber: 'LNX-2611-123456',
    userId: 'u1',
    customerName: 'Ada Obi',
    customerEmail: 'ada@example.test',
    shippingAddress: '12 Allen Ave, Ikeja',
    items: [{ id: 'tee', name: 'Archive Tee', size: 'M', quantity: 1, price: 45000 }],
    subtotal: 45000,
    currency: 'NGN',
    paymentStatus: 'paid',
    paidAt: '2026-11-24T10:00:00.000Z',
    status: 'preparing',
    estimatedDelivery: '2026-12-02',
    deliveryExtended: false,
    trackingMode: 'manual',
    timeline: [],
    messages: [],
    createdAt: '2026-11-24T09:59:00.000Z',
    updatedAt: '2026-11-24T10:00:00.000Z',
    ...overrides,
  };
}

function message(overrides: Partial<OrderMessage> = {}): OrderMessage {
  return {
    id: 'msg_1a2b3c4d',
    sender: 'admin',
    kind: 'update',
    title: 'Message from LINØX',
    body: 'Your tee is being pressed.\nShips Friday.',
    createdAt: '2026-11-24T12:00:00.000Z',
    readByCustomer: false,
    ...overrides,
  };
}

beforeEach(() => {
  sent.length = 0;
});

describe('orderMessageEmail', () => {
  it('includes the message, order number and a link to the orders page', () => {
    const email = orderMessageEmail(order(), message(), ORIGIN);
    expect(email.subject).toBe('Message from LINØX: LINØX order LNX-2611-123456');
    expect(email.html).toContain('Your tee is being pressed.<br>Ships Friday.');
    expect(email.html).toContain('href="https://linox.ng/orders"');
    expect(email.text).toContain('Hi Ada, we sent you a message about your LINØX order LNX-2611-123456:');
    expect(email.text).toContain('Your tee is being pressed.\nShips Friday.');
    expect(email.text).not.toContain('New estimated delivery');
  });

  it('escapes admin-written HTML in the title and body', () => {
    const email = orderMessageEmail(
      order(),
      message({ title: '<script>x</script>', body: '<img src=x onerror=alert(1)>' }),
      ORIGIN
    );
    expect(email.html).not.toContain('<script>');
    expect(email.html).not.toContain('<img');
    expect(email.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('keeps the subject on one line', () => {
    const email = orderMessageEmail(order(), message({ title: 'Hi\r\nBcc: x@evil.test' }), ORIGIN);
    expect(email.subject).toBe('Hi Bcc: x@evil.test: LINØX order LNX-2611-123456');
  });

  it('shows the new delivery date for delay notices', () => {
    const email = orderMessageEmail(order({ estimatedDelivery: '2026-12-09' }), message({ kind: 'delay' }), ORIGIN);
    expect(email.text).toContain('New estimated delivery: 2026-12-09');
    expect(email.html).toContain('New estimated delivery: 2026-12-09');
  });
});

describe('notifyOrderMessage', () => {
  it('emails the order customer with a per-message idempotency key', async () => {
    const result = await notifyOrderMessage(order(), message(), ORIGIN);
    expect(result).toEqual({ sent: true, id: 'email-1' });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('ada@example.test');
    expect(sent[0].idempotencyKey).toBe('order-message/ord-abcdef12/msg_1a2b3c4d');
  });

  it('skips system messages', async () => {
    expect(await notifyOrderMessage(order(), message({ sender: 'system' }), ORIGIN)).toEqual({
      sent: false,
      reason: 'not_notifiable',
    });
    expect(sent).toHaveLength(0);
  });

  it('skips orders without an email', async () => {
    expect(await notifyOrderMessage(order({ customerEmail: '' }), message(), ORIGIN)).toEqual({
      sent: false,
      reason: 'not_notifiable',
    });
    expect(sent).toHaveLength(0);
  });
});
