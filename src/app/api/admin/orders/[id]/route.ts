import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin-auth';
import { resolveAppOrigin } from '@/lib/app-origin';
import { notifyOrderStatusChange } from '@/lib/email/order-notifications';
import {
  getOrderById,
  updateOrderTracking,
  type UpdateOrderTrackingInput,
} from '@/lib/orders-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Update an order's tracking stage, estimated delivery date, or carrier details. */
export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  try {
    const body = (await req.json()) as UpdateOrderTrackingInput;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'INVALID_BODY', message: 'Invalid update payload.' },
        { status: 400 }
      );
    }

    const previous = await getOrderById(id);
    const order = previous ? await updateOrderTracking(id, body) : null;
    if (!previous || !order) {
      return NextResponse.json(
        { error: 'ORDER_NOT_FOUND', message: 'Order not found.' },
        { status: 404 }
      );
    }
    await notifyOrderStatusChange(previous.status, order, resolveAppOrigin(req.url));

    return NextResponse.json({ order });
  } catch (err) {
    console.error('[LINOX Admin Orders] Failed to update order:', err);
    return NextResponse.json(
      { error: 'ADMIN_ORDER_UPDATE_FAILED', message: 'Unable to update order.' },
      { status: 500 }
    );
  }
}
