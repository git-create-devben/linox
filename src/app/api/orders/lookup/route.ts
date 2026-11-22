import { NextResponse } from 'next/server';
import { lookupOrderByNumberAndEmail } from '@/lib/orders-store';
import { isSameOriginRequest } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Look up a single order by BOTH order number and matching customer email. */
export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { error: 'CSRF_ORIGIN_MISMATCH', message: 'Invalid request origin.' },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as { orderNumber?: unknown; email?: unknown };
    const orderNumber = typeof body?.orderNumber === 'string' ? body.orderNumber.trim() : '';
    const email = typeof body?.email === 'string' ? body.email.trim() : '';

    if (!orderNumber || !email) {
      return NextResponse.json(
        { error: 'FIELDS_REQUIRED', message: 'Enter both your order number and email address.' },
        { status: 400 }
      );
    }

    const order = await lookupOrderByNumberAndEmail(orderNumber, email);
    if (!order) {
      return NextResponse.json(
        {
          error: 'ORDER_NOT_FOUND',
          message: 'No order matched that order number and email combination.',
        },
        { status: 404 }
      );
    }

    return NextResponse.json({ order }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json(
      { error: 'INVALID_REQUEST', message: 'Unable to look up that order.' },
      { status: 400 }
    );
  }
}
