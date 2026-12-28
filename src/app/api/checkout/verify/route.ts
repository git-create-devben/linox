import { NextResponse } from 'next/server';
import { resolveAppOrigin } from '@/lib/app-origin';
import { notifyOrderConfirmed } from '@/lib/email/order-notifications';
import { confirmOrderPayment, getOrderById, isValidOrderId } from '@/lib/orders-store';
import { verifyTransaction } from '@/lib/paystack';
import { getSessionFromRequest } from '@/lib/session';
import { needsStockSettlement, settlePaidOrderStock } from '@/lib/stock';
import type { LinoxOrder } from '@/types/orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Stock trouble must not hide a successful payment; the next webhook or visit tries again. */
async function settleStock(order: LinoxOrder): Promise<void> {
  await settlePaidOrderStock(order).catch((err) => {
    console.error('[LINOX Stock] Deduction failed:', err);
  });
}

/**
 * Called by /checkout/callback after Paystack redirects back.
 * Asks Paystack for the real transaction state; never trusts the redirect itself.
 */
export async function GET(req: Request) {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Sign in to view this payment.' },
      { status: 401 }
    );
  }

  const reference = new URL(req.url).searchParams.get('reference') ?? '';
  if (!isValidOrderId(reference)) {
    return NextResponse.json({ error: 'BAD_REFERENCE', message: 'Unknown payment.' }, { status: 400 });
  }

  const order = await getOrderById(reference);
  if (!order || order.userId !== session.uid) {
    return NextResponse.json({ error: 'NOT_FOUND', message: 'Unknown payment.' }, { status: 404 });
  }

  const noStore = { 'Cache-Control': 'no-store' };
  if (order.paymentStatus === 'paid') {
    if (needsStockSettlement(order)) await settleStock(order);
    return NextResponse.json({ status: 'paid', orderNumber: order.orderNumber }, { headers: noStore });
  }

  try {
    const charge = await verifyTransaction(reference);
    const result = await confirmOrderPayment(charge, 'verify');
    if (result.status === 'paid') {
      // Only the request that flips the order to paid sends the receipt.
      await settleStock(result.order);
      await notifyOrderConfirmed(result.order, resolveAppOrigin(req.url));
    }
    if (result.status === 'paid' || result.status === 'already_paid') {
      return NextResponse.json(
        { status: 'paid', orderNumber: result.order.orderNumber },
        { headers: noStore }
      );
    }
    if (result.status === 'rejected') {
      console.warn(`[LINOX Checkout] Payment ${reference} not accepted: ${result.reason}`);
      const pending = result.reason === 'charge_ongoing' || result.reason === 'charge_pending' ||
        result.reason === 'charge_processing' || result.reason === 'charge_queued';
      return NextResponse.json(
        { status: pending ? 'pending' : 'failed', orderNumber: order.orderNumber },
        { headers: noStore }
      );
    }
    return NextResponse.json({ error: 'NOT_FOUND', message: 'Unknown payment.' }, { status: 404 });
  } catch (err) {
    console.error('[LINOX Checkout] Verify failed:', err);
    // Paystack unreachable: the webhook will still confirm the order.
    return NextResponse.json({ status: 'pending', orderNumber: order.orderNumber }, { headers: noStore });
  }
}
