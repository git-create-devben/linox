import { NextResponse } from 'next/server';
import { resolveAppOrigin } from '@/lib/app-origin';
import { notifyOrderConfirmed } from '@/lib/email/order-notifications';
import { confirmOrderPayment, isValidOrderId } from '@/lib/orders-store';
import { isPaystackConfigured, verifyTransaction, verifyWebhookSignature } from '@/lib/paystack';
import { needsStockSettlement, settlePaidOrderStock } from '@/lib/stock';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Paystack webhook. Set this URL in Paystack Dashboard -> Settings -> API Keys & Webhooks:
 *   https://<your-domain>/api/paystack/webhook
 *
 * 1. Reject anything without a valid HMAC-SHA512 signature.
 * 2. Re-fetch the transaction from Paystack (don't trust the event body for money).
 * 3. Mark the order paid idempotently. Return 5xx only when a retry could help.
 */
export async function POST(req: Request) {
  if (!isPaystackConfigured()) {
    return NextResponse.json({ ok: false }, { status: 503 });
  }

  const rawBody = await req.text();
  if (!verifyWebhookSignature(rawBody, req.headers.get('x-paystack-signature'))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  let event: { event?: string; data?: { reference?: string } };
  try {
    event = JSON.parse(rawBody) as typeof event;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  // Acknowledge events we don't act on so Paystack stops retrying them.
  if (event.event !== 'charge.success') {
    return NextResponse.json({ ok: true });
  }

  const reference = event.data?.reference ?? '';
  if (!isValidOrderId(reference)) {
    console.warn('[LINOX Paystack] charge.success for a reference that is not a LINØX order:', reference);
    return NextResponse.json({ ok: true });
  }

  try {
    const charge = await verifyTransaction(reference);
    const result = await confirmOrderPayment(charge, 'webhook');
    let stockError: unknown = null;
    if (result.status === 'paid' || (result.status === 'already_paid' && needsStockSettlement(result.order))) {
      await settlePaidOrderStock(result.order).catch((err) => {
        stockError = err;
      });
    }
    if (result.status === 'paid') {
      // Only the request that flips the order to paid sends the receipt.
      await notifyOrderConfirmed(result.order, resolveAppOrigin(req.url));
    } else if (result.status === 'rejected') {
      console.error(`[LINOX Paystack] Charge ${reference} rejected: ${result.reason}`);
    } else if (result.status === 'not_found') {
      console.error(`[LINOX Paystack] Charge ${reference} has no matching order.`);
    }
    // The receipt is sent either way; failing here makes Paystack retry, which finishes the stock.
    if (stockError) throw stockError;
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[LINOX Paystack] Webhook processing failed (Paystack will retry):', err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
