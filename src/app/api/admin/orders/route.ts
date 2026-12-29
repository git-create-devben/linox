import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin-auth';
import { saveOfflineOrder } from '@/lib/admin-actions/orders';
import { listAllOrders } from '@/lib/orders-store';
import type { OrderItem } from '@/types/orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** List all customer orders for the Admin Portal. */
export async function GET(req: Request) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  try {
    const orders = await listAllOrders();
    return NextResponse.json({ orders }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[LINOX Admin Orders] Failed to list orders:', err);
    return NextResponse.json(
      { error: 'ADMIN_ORDERS_LOAD_FAILED', message: 'Unable to load orders.' },
      { status: 500 }
    );
  }
}

/** Manually log a new paid order from the Admin Portal (e.g. offline/DM payment). */
export async function POST(req: Request) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      customerName?: unknown;
      customerEmail?: unknown;
      customerPhone?: unknown;
      shippingAddress?: unknown;
      estimatedDelivery?: unknown;
      initialNote?: unknown;
      items?: unknown;
    };

    const customerName =
      typeof body?.customerName === 'string' ? body.customerName.trim() : '';
    const customerEmail =
      typeof body?.customerEmail === 'string' ? body.customerEmail.trim() : '';
    const customerPhone =
      typeof body?.customerPhone === 'string' && body.customerPhone.trim()
        ? body.customerPhone.trim()
        : undefined;
    const shippingAddress =
      typeof body?.shippingAddress === 'string' ? body.shippingAddress.trim() : '';

    if (!customerName || !customerEmail || !shippingAddress) {
      return NextResponse.json(
        {
          error: 'FIELDS_REQUIRED',
          message: 'Customer name, email, and delivery address are required.',
        },
        { status: 400 }
      );
    }

    if (!Array.isArray(body?.items) || body.items.length === 0) {
      return NextResponse.json(
        { error: 'ITEMS_REQUIRED', message: 'Add at least one item to the order.' },
        { status: 400 }
      );
    }

    const order = await saveOfflineOrder({
      userId: null,
      customerName,
      customerEmail,
      customerPhone,
      shippingAddress,
      items: body.items as OrderItem[],
      estimatedDelivery:
        typeof body.estimatedDelivery === 'string' ? body.estimatedDelivery : undefined,
      initialNote: typeof body.initialNote === 'string' ? body.initialNote : undefined,
    });

    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    console.error('[LINOX Admin Orders] Failed to create order:', err);
    return NextResponse.json(
      { error: 'ADMIN_ORDER_CREATE_FAILED', message: 'Unable to create order.' },
      { status: 500 }
    );
  }
}
