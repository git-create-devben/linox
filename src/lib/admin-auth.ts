import { NextResponse } from 'next/server';
import {
  adminSignInHint,
  getConfiguredAdminEmails,
  getSessionFromRequest,
  isAuthorizedAdminAccount,
  isSameOriginRequest,
  verifyFirebaseIdToken,
} from '@/lib/session';

export interface VerifiedAdminUser {
  uid: string;
  email: string;
  name: string;
  viaClaim: boolean;
}

export type AdminVerifyResult =
  | { ok: true; admin: VerifiedAdminUser }
  | { ok: false; status: 401 | 403 | 500; code: string; message: string; response: NextResponse };

const NOT_ADMIN_MESSAGE = 'This account does not have administrator permissions.';

function makeFail(status: 401 | 403 | 500, code: string, message: string): AdminVerifyResult {
  return {
    ok: false,
    status,
    code,
    message,
    response: NextResponse.json({ error: code, message }, { status }),
  };
}

/**
 * Verify that an incoming `/api/admin/*` request belongs to an authorized administrator.
 * Primary path: HttpOnly `linox_session` cookie (+ Same-Origin CSRF check on mutations).
 * Secondary path: Explicit `Authorization: Bearer <firebaseIdToken>` header.
 */
export async function verifyAdminRequest(req: Request): Promise<AdminVerifyResult> {
  const authHeader = req.headers.get('authorization') ?? '';
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);

  // 1. Primary: HttpOnly session cookie
  if (!bearerMatch?.[1]) {
    const session = await getSessionFromRequest(req);
    if (!session) {
      return makeFail(401, 'UNAUTHORIZED', 'Sign in with an administrator account to continue.');
    }
    if (!isSameOriginRequest(req)) {
      return makeFail(403, 'CSRF_ORIGIN_MISMATCH', 'Cross-site requests to admin endpoints are blocked.');
    }
    if (!session.isAdmin) {
      return makeFail(403, 'FORBIDDEN', adminSignInHint(session) ?? NOT_ADMIN_MESSAGE);
    }

    return {
      ok: true,
      admin: {
        uid: session.uid,
        email: session.email,
        name: session.name || session.email || 'Admin',
        viaClaim: session.viaClaim,
      },
    };
  }

  // 2. Secondary: Explicit Bearer Firebase ID token (CLI / automated clients)
  const verified = await verifyFirebaseIdToken(bearerMatch[1]);
  if (!verified.ok) {
    return makeFail(verified.status, verified.code, verified.message);
  }

  const tok = verified.token;
  const allowlist = getConfiguredAdminEmails();
  const inAllowlist = Boolean(tok.email && allowlist.has(tok.email));

  if (!tok.viaClaim && inAllowlist && !tok.emailVerified) {
    return makeFail(
      403,
      'EMAIL_NOT_VERIFIED',
      'Verify your email address (or sign in with Google) to access the admin workspace.'
    );
  }

  if (!isAuthorizedAdminAccount(tok)) {
    return makeFail(403, 'FORBIDDEN', adminSignInHint(tok) ?? NOT_ADMIN_MESSAGE);
  }

  return {
    ok: true,
    admin: {
      uid: tok.uid,
      email: tok.email,
      name: tok.name || tok.email || 'Admin',
      viaClaim: tok.viaClaim,
    },
  };
}
