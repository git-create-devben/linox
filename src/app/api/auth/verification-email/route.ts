import { NextResponse } from 'next/server';
import { resolveAppOrigin } from '@/lib/app-origin';
import { readEmailConfig } from '@/lib/email/email-config';
import { sendVerificationEmail } from '@/lib/email/verification-notifications';
import { isFirebaseAdminConfigured } from '@/lib/firebase-admin';
import { isSameOriginRequest } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
/** An ID token is ~1 KB; anything far larger is not a real request. */
const MAX_BODY_BYTES = 8 * 1024;

/** Firebase allowlists `localhost` by default, not `127.0.0.1`. */
function continueUrlFor(req: Request): string {
  return resolveAppOrigin(req.url).replace('://127.0.0.1', '://localhost');
}

function statusFor(reason: string): number {
  if (reason === 'invalid_token') return 401;
  if (reason === 'account_disabled') return 403;
  if (reason === 'already_verified') return 409;
  return 502;
}

/**
 * Send the signed-in user's verification link as a branded LINØX email via Resend.
 * `{ sent: false }` means the client should fall back to Firebase's built-in email.
 */
export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ sent: false, reason: 'origin_mismatch' }, { status: 403, headers: NO_STORE });
  }
  if (!readEmailConfig() || !isFirebaseAdminConfigured()) {
    return NextResponse.json({ sent: false, reason: 'not_configured' }, { status: 503, headers: NO_STORE });
  }

  let idToken: unknown;
  try {
    const raw = await req.text();
    idToken = raw.length <= MAX_BODY_BYTES ? (JSON.parse(raw) as { idToken?: unknown })?.idToken : undefined;
  } catch {
    idToken = undefined;
  }
  if (typeof idToken !== 'string' || !idToken.trim()) {
    return NextResponse.json({ sent: false, reason: 'token_required' }, { status: 400, headers: NO_STORE });
  }

  const result = await sendVerificationEmail(idToken, continueUrlFor(req));
  if (result.sent) {
    return NextResponse.json({ sent: true }, { status: 200, headers: NO_STORE });
  }
  if (result.reason === 'rate_limited' && 'retryAfterSec' in result) {
    return NextResponse.json(
      { sent: false, reason: 'rate_limited', retryAfterSec: result.retryAfterSec },
      { status: 429, headers: { ...NO_STORE, 'Retry-After': String(result.retryAfterSec) } }
    );
  }
  return NextResponse.json(
    { sent: false, reason: result.reason },
    { status: statusFor(result.reason), headers: NO_STORE }
  );
}
