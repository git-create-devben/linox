import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { getSessionFromRequest, isSameOriginRequest } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const WAITLIST_COLLECTION = 'studio_waitlist';

function hashEmail(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

/** Check whether the currently signed-in account is already on the Studio waitlist. */
export async function GET(req: Request) {
  const session = await getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json({ joined: false }, { headers: { 'Cache-Control': 'no-store' } });
  }

  try {
    const email = session.email.trim().toLowerCase();
    const docRef = getFirebaseAdminDb().collection(WAITLIST_COLLECTION).doc(hashEmail(email));
    const snap = await docRef.get();
    return NextResponse.json(
      { joined: snap.exists, email },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[LINOX Studio Waitlist] Status check failed:', err);
    return NextResponse.json({ joined: false }, { headers: { 'Cache-Control': 'no-store' } });
  }
}

/** Add either the signed-in account email (one-click) or a guest email to the Studio waitlist. */
export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { error: 'CSRF_ORIGIN_MISMATCH', message: 'Invalid request origin.' },
      { status: 403 }
    );
  }

  const clientIp = getClientIp(req);
  const ipLimit = checkRateLimit({
    key: `studio-waitlist:ip:${clientIp}`,
    limit: 8,
    windowMs: 10 * 60 * 1000,
  });
  if (!ipLimit.ok) {
    return NextResponse.json(
      {
        error: 'RATE_LIMITED',
        message: 'Too many waitlist requests. Please wait a few minutes and try again.',
      },
      {
        status: 429,
        headers: { 'Cache-Control': 'no-store', 'Retry-After': String(ipLimit.retryAfterSec) },
      }
    );
  }

  const session = await getSessionFromRequest(req);
  let email = session?.email ? session.email.trim().toLowerCase() : '';

  if (!email) {
    let body: { email?: unknown } = {};
    try {
      body = (await req.json()) as { email?: unknown };
    } catch {
      body = {};
    }
    if (typeof body.email !== 'string') {
      return NextResponse.json(
        { error: 'EMAIL_REQUIRED', message: 'Enter a valid email address to join the waitlist.' },
        { status: 400 }
      );
    }
    const candidate = body.email.trim().toLowerCase();
    if (!candidate || candidate.length > 180 || !EMAIL_RE.test(candidate)) {
      return NextResponse.json(
        { error: 'EMAIL_INVALID', message: 'Please enter a valid email address.' },
        { status: 400 }
      );
    }
    email = candidate;
  }

  try {
    const docRef = getFirebaseAdminDb().collection(WAITLIST_COLLECTION).doc(hashEmail(email));
    const snap = await docRef.get();
    const now = new Date().toISOString();
    const alreadyJoined = snap.exists;
    const existingJoinedAt =
      alreadyJoined && typeof snap.get('joinedAt') === 'string'
        ? (snap.get('joinedAt') as string)
        : now;

    await docRef.set(
      {
        email,
        uid: session?.uid ?? null,
        name: session?.name ?? null,
        source: session ? 'account' : 'guest',
        joinedAt: existingJoinedAt,
        updatedAt: now,
      },
      { merge: true }
    );

    return NextResponse.json(
      { ok: true, email, alreadyJoined },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[LINOX Studio Waitlist] Save failed:', err);
    return NextResponse.json(
      { error: 'WAITLIST_SAVE_FAILED', message: 'Unable to save your waitlist spot right now.' },
      { status: 500 }
    );
  }
}
