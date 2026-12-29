import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin-auth';
import { saveOrderMessage } from '@/lib/admin-actions/orders';
import { resolveAppOrigin } from '@/lib/app-origin';
import type { OrderMessageKind } from '@/types/orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Send a customer-visible message or delivery-extension notice on an order. */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  try {
    const body = (await req.json()) as {
      title?: unknown;
      body?: unknown;
      kind?: unknown;
      newEstimatedDelivery?: unknown;
    };

    const msgBody = typeof body?.body === 'string' ? body.body.trim() : '';
    if (!msgBody) {
      return NextResponse.json(
        { error: 'MESSAGE_REQUIRED', message: 'Write a message for the customer.' },
        { status: 400 }
      );
    }

    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const kind: OrderMessageKind =
      body?.kind === 'delay' || body?.kind === 'note' ? body.kind : 'update';
    const newEstimatedDelivery =
      typeof body?.newEstimatedDelivery === 'string' ? body.newEstimatedDelivery.trim() : undefined;

    const result = await saveOrderMessage(
      id,
      { title, body: msgBody, kind, newEstimatedDelivery },
      resolveAppOrigin(req.url)
    );

    if (!result) {
      return NextResponse.json(
        { error: 'ORDER_NOT_FOUND', message: 'Order not found.' },
        { status: 404 }
      );
    }

    const { order, message, email } = result;
    return NextResponse.json({ order, message, emailed: email.sent }, { status: 201 });
  } catch (err) {
    console.error('[LINOX Admin Orders] Failed to send order message:', err);
    return NextResponse.json(
      { error: 'ORDER_MESSAGE_FAILED', message: 'Unable to send message right now.' },
      { status: 500 }
    );
  }
}
