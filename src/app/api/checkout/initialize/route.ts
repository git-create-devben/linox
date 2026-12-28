import { NextResponse } from 'next/server';
import { resolveAppOrigin } from '@/lib/app-origin';
import { parseCheckoutLines, priceCheckout } from '@/lib/checkout-pricing';
import { checkDurableRateLimit } from '@/lib/durable-rate-limit';
import {
  sanitizeDeliveryAddress,
  sanitizeDeliveryPhone,
  updateUserDeliveryProfileServer,
} from '@/lib/firebase-admin';
import { getHomePageConfig } from '@/lib/homepage-store';
import { createOrder, newOrderId } from '@/lib/orders-store';
import { initializeTransaction, isPaystackCheckoutUrl, isPaystackConfigured } from '@/lib/paystack';
import { getSessionFromRequest, isSameOriginRequest } from '@/lib/session';
import { holdStock, releaseStock } from '@/lib/stock';
import { getStudioProductMap } from '@/lib/studio-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Start a Paystack checkout for the signed-in customer's bag.
 * Prices are computed here from our catalog; the client only sends item ids and quantities.
 */
export async function POST(req: Request) {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Sign in to place an order.' },
      { status: 401 }
    );
  }
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { error: 'CSRF_ORIGIN_MISMATCH', message: 'Invalid request origin.' },
      { status: 403 }
    );
  }
  if (!isPaystackConfigured()) {
    console.error(
      '[LINOX Checkout] PAYSTACK_SECRET_KEY is missing, or is a test key in production.'
    );
    return NextResponse.json(
      { error: 'PAYMENTS_UNAVAILABLE', message: 'Payments are temporarily unavailable.' },
      { status: 503 }
    );
  }

  let body: {
    shippingAddress?: unknown;
    customerPhone?: unknown;
    customerName?: unknown;
    items?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'BAD_REQUEST', message: 'Invalid request.' }, { status: 400 });
  }

  const shippingAddress = sanitizeDeliveryAddress(body?.shippingAddress);
  if (!shippingAddress) {
    return NextResponse.json(
      { error: 'ADDRESS_REQUIRED', message: 'Enter a valid delivery address.' },
      { status: 400 }
    );
  }

  const customerPhone = sanitizeDeliveryPhone(body?.customerPhone);
  if (!customerPhone) {
    return NextResponse.json(
      {
        error: 'PHONE_REQUIRED',
        message: 'Enter a valid phone / call number for delivery (at least 7 digits).',
      },
      { status: 400 }
    );
  }

  const parsed = parseCheckoutLines(body?.items);
  if (!parsed.ok) {
    return NextResponse.json({ error: 'INVALID_ITEMS', message: parsed.message }, { status: 400 });
  }

  const orderId = newOrderId();
  let held = false;
  try {
    // Every start writes an order and calls Paystack, so one account cannot loop it.
    const limit = await checkDurableRateLimit({
      key: `checkout:uid:${session.uid}`,
      limit: 20,
      windowMs: 60 * 60 * 1000,
    });
    if (!limit.ok) {
      return NextResponse.json(
        {
          error: 'RATE_LIMITED',
          message: 'Too many checkout attempts. Please wait a while and try again.',
        },
        { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': String(limit.retryAfterSec) } }
      );
    }

    const [homeConfig, studioProducts] = await Promise.all([
      getHomePageConfig(),
      getStudioProductMap(),
    ]);
    const priced = priceCheckout(parsed.value, {
      runwayProducts: homeConfig.runwayProducts,
      railCategories: homeConfig.railCategories,
      shelfProducts: homeConfig.shelfProducts,
      studioProducts,
      runwayLooks: homeConfig.looks,
      bundleDiscountPct: homeConfig.hero.bundleDiscountPct,
    });
    if (!priced.ok) {
      return NextResponse.json({ error: 'ITEMS_UNAVAILABLE', message: priced.message }, { status: 409 });
    }

    // Set the pieces aside before the customer can pay, so two people cannot buy the same one.
    const hold = await holdStock({ orderId, uid: session.uid, items: priced.value.items });
    if (!hold.ok) {
      return NextResponse.json({ error: 'ITEMS_UNAVAILABLE', message: hold.message }, { status: 409 });
    }
    held = true;

    const customerName =
      typeof body.customerName === 'string' && body.customerName.trim().length >= 2
        ? body.customerName.trim()
        : session.name;

    const order = await createOrder({
      heldOrderId: orderId,
      userId: session.uid,
      customerName,
      customerEmail: session.email,
      customerPhone,
      shippingAddress,
      items: priced.value.items,
      paymentStatus: 'pending',
      expectedAmountKobo: priced.value.amountKobo,
      discountNaira: priced.value.bundleDiscountNaira,
    });

    // Save the customer's delivery address and phone number on their profile for future checkouts
    await updateUserDeliveryProfileServer({
      uid: session.uid,
      email: session.email,
      provider: session.provider,
      photoURL: session.photoURL,
      fallbackName: customerName,
      phone: customerPhone,
      shippingAddress,
    }).catch((err) => {
      console.warn('[LINOX Checkout] Profile delivery sync skipped:', err);
    });

    const tx = await initializeTransaction({
      email: session.email,
      amountKobo: priced.value.amountKobo,
      reference: order.id,
      callbackUrl: `${resolveAppOrigin(req.url)}/checkout/callback`,
      metadata: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        userId: session.uid,
        customerPhone,
      },
    });

    if (!isPaystackCheckoutUrl(tx.authorizationUrl)) {
      throw new Error(`Unexpected Paystack authorization URL host: ${tx.authorizationUrl}`);
    }

    return NextResponse.json(
      {
        authorizationUrl: tx.authorizationUrl,
        reference: order.id,
        orderNumber: order.orderNumber,
        amountKobo: priced.value.amountKobo,
      },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[LINOX Checkout] Failed to start checkout:', err);
    if (held) {
      // The customer never got a payment link. If this fails too, the hold simply expires.
      await releaseStock(orderId).catch((releaseErr) => {
        console.error('[LINOX Stock] Could not release a hold:', releaseErr);
      });
    }
    return NextResponse.json(
      { error: 'CHECKOUT_FAILED', message: 'Unable to start payment right now. Please try again.' },
      { status: 502 }
    );
  }
}
