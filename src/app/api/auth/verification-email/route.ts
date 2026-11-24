import { NextResponse } from 'next/server';
import { resolveAppOrigin } from '@/lib/app-origin';
import { readEmailConfig } from '@/lib/email/email-config';
import { sendVerificationEmail } from '@/lib/email/verification-notifications';
import { isFirebaseAdminConfigured } from '@/lib/firebase-admin';
import { isSameOriginRequest } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** Firebase allowlists `localhost` by default, not `127.0.0.1`. */
function continueUrlFor(req: Request): string {
  return resolveAppOrigin(req.url).replace('://127.0.0.1', '://localhost');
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
    idToken = ((await req.json()) as { idToken?: unknown })?.idToken;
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
  const status = result.reason === 'invalid_token' ? 401 : result.reason === 'already_verified' ? 409 : 502;
  return NextResponse.json({ sent: false, reason: result.reason }, { status, headers: NO_STORE });
}
