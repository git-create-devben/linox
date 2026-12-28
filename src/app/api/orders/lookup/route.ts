import { NextResponse } from 'next/server';
import { lookupOrderByNumberAndEmail } from '@/lib/orders-store';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { getSessionFromRequest, isSameOriginRequest } from '@/lib/session';
import type { LinoxOrder } from '@/types/orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const WINDOW_MS = 10 * 60 * 1000;
const MAX_EMAIL_LENGTH = 254;
const MAX_ORDER_NUMBER_LENGTH = 40;
const NO_STORE = { 'Cache-Control': 'no-store' };

function maskPhone(phone: string | undefined): string | undefined {
  if (!phone) return undefined;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  return `••••••${digits.slice(-4)}`;
}

function maskAddress(address: string): string {
  const trimmed = address.trim();
  if (!trimmed) return 'Hidden for privacy';
  const parts = trimmed
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return `••••, ${parts[parts.length - 1]}`;
  }
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `•••• ${words[words.length - 1]}`;
  }
  return '••••';
}

function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at <= 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

function redactOrderForGuest(order: LinoxOrder): LinoxOrder {
  return {
    ...order,
    userId: null,
    payment: undefined,
    customerEmail: maskEmail(order.customerEmail),
    customerPhone: maskPhone(order.customerPhone),
    shippingAddress: maskAddress(order.shippingAddress),
  };
}

/** Look up a single order by BOTH order number and matching customer email. */
export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { error: 'CSRF_ORIGIN_MISMATCH', message: 'Invalid request origin.' },
      { status: 403, headers: NO_STORE }
    );
  }

  const clientIp = getClientIp(req);
  const ipLimit = checkRateLimit({
    key: `orders-lookup:ip:${clientIp}`,
    limit: 10,
    windowMs: WINDOW_MS,
  });
  if (!ipLimit.ok) {
    return NextResponse.json(
      {
        error: 'RATE_LIMITED',
        message: 'Too many order lookup attempts. Please wait a few minutes and try again.',
      },
      {
        status: 429,
        headers: { ...NO_STORE, 'Retry-After': String(ipLimit.retryAfterSec) },
      }
    );
  }

  try {
    const body = (await req.json()) as { orderNumber?: unknown; email?: unknown };
    const orderNumber = typeof body?.orderNumber === 'string' ? body.orderNumber.trim() : '';
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

    if (
      !orderNumber ||
      !email ||
      orderNumber.length > MAX_ORDER_NUMBER_LENGTH ||
      email.length > MAX_EMAIL_LENGTH
    ) {
      return NextResponse.json(
        { error: 'FIELDS_REQUIRED', message: 'Enter both your order number and email address.' },
        { status: 400, headers: NO_STORE }
      );
    }

    const emailLimit = checkRateLimit({
      key: `orders-lookup:email:${email}`,
      limit: 5,
      windowMs: WINDOW_MS,
    });
    if (!emailLimit.ok) {
      return NextResponse.json(
        {
          error: 'RATE_LIMITED',
          message: 'Too many lookup attempts for this email. Please wait a few minutes and try again.',
        },
        {
          status: 429,
          headers: { ...NO_STORE, 'Retry-After': String(emailLimit.retryAfterSec) },
        }
      );
    }

    const order = await lookupOrderByNumberAndEmail(orderNumber, email);
    if (!order) {
      return NextResponse.json(
        {
          error: 'ORDER_NOT_FOUND',
          message: 'No order matched that order number and email combination.',
        },
        { status: 404, headers: NO_STORE }
      );
    }

    const session = await getSessionFromRequest(req);
    const isOwner = Boolean(
      session &&
        ((order.userId && session.uid === order.userId) ||
          session.email.toLowerCase() === order.customerEmail.toLowerCase())
    );

    return NextResponse.json(
      { order: isOwner ? order : redactOrderForGuest(order) },
      { headers: NO_STORE }
    );
  } catch {
    return NextResponse.json(
      { error: 'INVALID_REQUEST', message: 'Unable to look up that order.' },
      { status: 400, headers: NO_STORE }
    );
  }
}
