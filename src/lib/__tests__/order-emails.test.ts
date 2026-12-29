import { beforeEach, describe, expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => [] as Array<Record<string, string>>);
vi.mock('@/lib/email/send-email', () => ({
  sendEmail: async (message: Record<string, string>) => {
    sent.push(message);
    return { sent: true, id: 'email-1' };
  },
}));

import { readEmailConfig } from '@/lib/email/email-config';
import {
  escapeHtml,
  orderConfirmedEmail,
  orderStatusEmail,
  statusEmailLines,
} from '@/lib/email/order-email-templates';
import {
  notifyOrderConfirmed,
  notifyOrderStatusChange,
  shouldEmailStatusChange,
} from '@/lib/email/order-notifications';
import type { LinoxOrder } from '@/types/orders';

const ORIGIN = 'https://linox.ng';

function order(overrides: Partial<LinoxOrder> = {}): LinoxOrder {
  return {
    id: 'ord-abcdef12',
    orderNumber: 'LNX-2611-123456',
    userId: 'u1',
    customerName: 'Ada<i>x</i> Obi',
    customerEmail: 'ada@example.test',
    shippingAddress: '12 Allen Ave, Ikeja',
    items: [{ id: 'tee', name: 'Archive Tee', size: 'M', quantity: 2, price: 45000 }],
    subtotal: 90000,
    currency: 'NGN',
    paymentStatus: 'paid',
    paidAt: '2026-11-24T10:00:00.000Z',
    status: 'confirmed',
    estimatedDelivery: '2026-11-29',
    deliveryExtended: false,
    trackingMode: 'manual',
    timeline: [],
    messages: [],
    createdAt: '2026-11-24T09:59:00.000Z',
    updatedAt: '2026-11-24T10:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  sent.length = 0;
});

describe('readEmailConfig', () => {
  it('needs both an API key and a sender', () => {
    expect(readEmailConfig({ RESEND_API_KEY: 're_x' })).toBeNull();
    expect(readEmailConfig({ EMAIL_FROM: 'LINØX <orders@linox.ng>' })).toBeNull();
    expect(
      readEmailConfig({ RESEND_API_KEY: ' re_x ', EMAIL_FROM: 'LINØX <orders@linox.ng>', EMAIL_REPLY_TO: '' })
    ).toEqual({ apiKey: 're_x', from: 'LINØX <orders@linox.ng>' });
  });
});

describe('order email templates', () => {
  it('escapes HTML special characters', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;'
    );
  });

  it('renders the receipt with line totals, total and tracking link, escaping customer text', () => {
    const email = orderConfirmedEmail(order(), ORIGIN);
    expect(email.subject).toBe('Order LNX-2611-123456 confirmed');
    expect(email.html).toContain('Archive Tee (M) × 2');
    expect(email.html).toContain('₦90,000');
    expect(email.html).toContain('https://linox.ng/orders');
    expect(email.html).toContain('Thank you, Ada&lt;i&gt;x&lt;/i&gt;.');
    expect(email.html).not.toContain('<i>x</i>');
    expect(email.text).toContain('- Archive Tee (M) x 2: ₦90,000');
  });

  it('includes carrier details on a shipped update and drops the ETA once delivered', () => {
    const shipped = orderStatusEmail(
      order({ status: 'shipped', carrier: 'GIG', trackingNumber: 'GIG123', trackingUrl: 'https://gig.test/t' }),
      ORIGIN
    );
    expect(shipped.subject).toBe('Your LINØX order LNX-2611-123456: Shipped');
    expect(shipped.text).toContain('GIG tracking number: GIG123');
    expect(shipped.text).toContain('Estimated delivery: 2026-11-29');

    const delivered = orderStatusEmail(order({ status: 'delivered' }), ORIGIN);
    expect(delivered.text).not.toContain('Estimated delivery');
  });
});

describe('the stage email', () => {
  /** What a reader sees: no tags, and entities as plain characters. */
  const readable = (html: string) =>
    html
      .replace(/<[^>]*>/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');

  it('shows every line of statusEmailLines in both parts, whichever facts the order has', () => {
    const facts = { carrier: 'GIG <b>&</b>', trackingNumber: 'T-1', trackingUrl: 'https://gig.test/?a=1&b="2"' };
    for (let mask = 0; mask < 8; mask += 1) {
      const some = Object.fromEntries(Object.entries(facts).filter((_, i) => mask & (1 << i)));
      for (const status of ['shipped', 'delivered'] as const) {
        const sample = order({ status, ...some });
        const { html, text } = orderStatusEmail(sample, ORIGIN);
        const lines = Object.values(statusEmailLines(sample)).filter(Boolean);
        for (const fact of Object.values(some)) expect(lines.join('\n')).toContain(fact);
        for (const line of lines) {
          expect(readable(html), `${mask} ${line}`).toContain(line);
          expect(text, `${mask} ${line}`).toContain(line);
        }
        expect(html).not.toContain('<b>');
        expect(html.includes('href="https://gig.test/?a=1&amp;b=&quot;2&quot;"')).toBe('trackingUrl' in some);
      }
    }
  });

  it('links to http and https only, and leaves any other address out of both parts', () => {
    for (const trackingUrl of ['javascript:alert(1)', 'data:text/html,x', ' javascript:https://x.test', '//x.test']) {
      const sample = order({ status: 'shipped', trackingUrl });
      expect(statusEmailLines(sample).link, trackingUrl).toBe('');
      const { html, text } = orderStatusEmail(sample, ORIGIN);
      expect(html + text, trackingUrl).not.toContain(trackingUrl);
    }
  });
});

describe('a stage email with some facts missing', () => {
  const COURIERS = [undefined, 'GIG'];
  const NUMBERS = [undefined, 'T-1'];
  const LINKS = [undefined, 'https://gig.test/1', 'javascript:alert(1)'];
  const DATES = [
    { estimatedDelivery: '2026-11-29' },
    { estimatedDelivery: '' },
    { status: 'delivered' as const },
  ];
  const combinations = COURIERS.flatMap((carrier) =>
    NUMBERS.flatMap((trackingNumber) =>
      LINKS.flatMap((trackingUrl) =>
        DATES.map((date) => ({ status: 'shipped' as const, carrier, trackingNumber, trackingUrl, ...date }))
      )
    )
  );

  it('has no empty link, paragraph or gap, and the same lines in both parts', () => {
    expect(combinations).toHaveLength(36);
    for (const facts of combinations) {
      const label = JSON.stringify(facts);
      const sample = order(facts);
      const { html, text } = orderStatusEmail(sample, ORIGIN);
      expect(html, label).not.toMatch(/href=""|<(p|a)\b[^>]*>\s*<\/\1>|\n\s*\n/);
      expect(html.match(/<a /g), label).toHaveLength(facts.trackingUrl?.startsWith('https') ? 2 : 1);
      const lines = Object.values(statusEmailLines(sample)).filter(Boolean);
      const { carrier, trackingNumber, trackingUrl, status, estimatedDelivery } = facts;
      expect(lines, label).toHaveLength(
        [carrier || trackingNumber, trackingUrl?.startsWith('https'), status !== 'delivered' && estimatedDelivery]
          .filter(Boolean).length
      );
      const seen = html.replace(/<[^>]*>/g, '');
      for (const line of lines) {
        expect(seen, label).toContain(line);
        expect(text.split('\n'), label).toContain(line);
      }
    }
  });
});

describe('order notifications', () => {
  it('emails only paid orders moving into shipped, out for delivery or delivered', () => {
    expect(shouldEmailStatusChange('confirmed', order({ status: 'shipped' }))).toBe(true);
    expect(shouldEmailStatusChange('shipped', order({ status: 'delivered' }))).toBe(true);
    expect(shouldEmailStatusChange('confirmed', order({ status: 'preparing' }))).toBe(false);
    expect(shouldEmailStatusChange('shipped', order({ status: 'shipped' }))).toBe(false);
    expect(
      shouldEmailStatusChange('confirmed', order({ status: 'shipped', paymentStatus: 'pending' }))
    ).toBe(false);
  });

  it('sends the receipt to the customer with a per-order idempotency key', async () => {
    await notifyOrderConfirmed(order(), ORIGIN);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('ada@example.test');
    expect(sent[0].idempotencyKey).toBe('order-confirmed/ord-abcdef12');
  });

  it('sends a stage update keyed by order, stage and save time, and skips non-notifiable changes', async () => {
    const result = await notifyOrderStatusChange('preparing', order({ status: 'shipped' }), ORIGIN);
    expect(result).toEqual({ sent: true, id: 'email-1' });
    expect(sent[0].idempotencyKey).toBe(
      `order-status/ord-abcdef12/shipped/${order().updatedAt}`
    );

    const skipped = await notifyOrderStatusChange('confirmed', order({ status: 'preparing' }), ORIGIN);
    expect(skipped).toEqual({ sent: false, reason: 'not_notifiable' });
    expect(sent).toHaveLength(1);
  });
});
