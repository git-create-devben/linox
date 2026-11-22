import crypto from 'node:crypto';
import type { LinoxOrder } from '@/types/orders';

/** The fields of a Paystack transaction (from GET /transaction/verify) that decide payment. */
export interface PaystackChargeSummary {
  reference: string;
  status: string;
  /** Amount in kobo. */
  amount: number;
  currency: string;
  id?: number;
  channel?: string;
  paidAt?: string | null;
}

export type ApplyChargeOutcome =
  | { kind: 'already_paid' }
  | { kind: 'rejected'; reason: string; order: LinoxOrder }
  | { kind: 'paid'; order: LinoxOrder };

/**
 * Decide what a Paystack charge means for an order. Pure: no I/O.
 * An order only becomes paid when the charge succeeded for exactly the expected
 * reference, currency and kobo amount we stored when checkout started.
 */
export function applyPaystackCharge(
  order: LinoxOrder,
  charge: PaystackChargeSummary,
  via: 'webhook' | 'verify',
  nowIso: string
): ApplyChargeOutcome {
  if (order.paymentStatus === 'paid') return { kind: 'already_paid' };

  const expected = order.payment;
  let reason: string | null = null;
  if (!expected || expected.provider !== 'paystack') reason = 'order_not_paystack';
  else if (charge.reference !== expected.reference) reason = 'reference_mismatch';
  else if (charge.status !== 'success') reason = `charge_${charge.status || 'unknown'}`;
  else if (charge.currency !== order.currency) reason = 'currency_mismatch';
  else if (!Number.isSafeInteger(charge.amount) || charge.amount !== expected.amountKobo)
    reason = 'amount_mismatch';

  if (reason) {
    // A charge that is merely not successful yet (abandoned/failed) does not taint the order.
    const isMismatch = reason.endsWith('_mismatch') || reason === 'order_not_paystack';
    return {
      kind: 'rejected',
      reason,
      order: isMismatch && expected
        ? { ...order, payment: { ...expected, mismatchReason: reason }, updatedAt: nowIso }
        : order,
    };
  }

  const paidAt = charge.paidAt && !Number.isNaN(Date.parse(charge.paidAt)) ? charge.paidAt : nowIso;
  return {
    kind: 'paid',
    order: {
      ...order,
      paymentStatus: 'paid',
      paidAt,
      status: 'confirmed',
      payment: {
        ...expected!,
        transactionId: charge.id,
        channel: charge.channel,
        confirmedVia: via,
        mismatchReason: undefined,
      },
      timeline: [
        ...order.timeline,
        {
          id: `evt_${crypto.randomBytes(4).toString('hex')}`,
          status: 'confirmed',
          title: 'Order Confirmed',
          note: 'Payment received via Paystack. Your LINOX pieces are queued for studio preparation.',
          at: paidAt,
          actor: 'system',
        },
      ],
      updatedAt: nowIso,
    },
  };
}
