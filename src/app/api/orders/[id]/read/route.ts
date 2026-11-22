import { NextResponse } from 'next/server';
import { markOrderMessagesRead } from '@/lib/orders-store';
import { getSessionFromRequest, isSameOriginRequest } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Mark admin messages on the signed-in customer's order as read. */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Sign in to update order status.' },
      { status: 401 }
    );
  }
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { error: 'CSRF_ORIGIN_MISMATCH', message: 'Invalid request origin.' },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const order = await markOrderMessagesRead(id, { uid: session.uid, email: session.email });
  if (!order) {
    return NextResponse.json(
      { error: 'ORDER_NOT_FOUND', message: 'Order not found.' },
      { status: 404 }
    );
  }

  return NextResponse.json({ order });
}
