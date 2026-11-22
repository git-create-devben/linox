import { NextResponse } from 'next/server';
import { listOrdersForUser } from '@/lib/orders-store';
import { getSessionFromRequest } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Return the signed-in customer's own orders. */
export async function GET(req: Request) {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Sign in to view your orders.' },
      { status: 401 }
    );
  }

  try {
    const orders = await listOrdersForUser(session.uid, session.email);
    return NextResponse.json({ orders }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[LINOX Orders] Failed to load customer orders:', err);
    return NextResponse.json(
      { error: 'ORDERS_LOAD_FAILED', message: 'Unable to load your orders right now.' },
      { status: 500 }
    );
  }
}

// Orders are created only by /api/checkout/initialize and marked paid only after
// Paystack confirms payment (webhook or verify). There is intentionally no POST here.
