import { NextResponse } from 'next/server';
import { getUserProfileServer } from '@/lib/firebase-admin';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import {
  adminSignInHint,
  buildSessionCookieOptions,
  createSessionFromIdToken,
  getSessionFromRequest,
  isSameOriginRequest,
  revokeAdminSessions,
  sessionToAuthUser,
} from '@/lib/session';
import type { AuthUser } from '@/types/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function hydrateAuthUserWithProfile(
  session: NonNullable<Awaited<ReturnType<typeof getSessionFromRequest>>>
): Promise<AuthUser> {
  const adminHint = adminSignInHint(session);
  const baseUser: AuthUser = {
    ...sessionToAuthUser(session),
    ...(adminHint ? { adminHint } : {}),
  };
  try {
    const profile = await getUserProfileServer({
      uid: session.uid,
      fallbackName: baseUser.name,
      fallbackEmail: baseUser.email,
      fallbackProvider: baseUser.provider,
      fallbackPhotoURL: baseUser.photoURL,
    });
    const resolvedName = profile.name || baseUser.name;
    const parts = resolvedName.trim().split(/\s+/).filter(Boolean);
    const initials =
      parts.length === 0
        ? 'LX'
        : parts.length === 1
          ? parts[0].slice(0, 2).toUpperCase()
          : `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    return {
      ...baseUser,
      name: resolvedName,
      avatarInitials: initials,
      phone: profile.phone,
      shippingAddress: profile.shippingAddress,
    };
  } catch {
    return baseUser;
  }
}

/** Return the active user session verified strictly from the HttpOnly cookie. */
export async function GET(req: Request) {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { authenticated: false, user: null, isAdmin: false },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const user = await hydrateAuthUserWithProfile(session);

  return NextResponse.json(
    {
      authenticated: true,
      user,
      isAdmin: session.isAdmin,
      mode: session.mode,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

/** Exchange a verified Firebase ID token for an HttpOnly session cookie. */
export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { error: 'CSRF_ORIGIN_MISMATCH', message: 'Invalid request origin.' },
      { status: 403 }
    );
  }

  // Generous: many phones share one IP on Nigerian mobile networks.
  const limit = checkRateLimit({
    key: `session:ip:${getClientIp(req)}`,
    limit: 60,
    windowMs: 10 * 60 * 1000,
  });
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'RATE_LIMITED', message: 'Too many sign-in attempts. Please wait a few minutes.' },
      { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  try {
    const body = (await req.json()) as {
      idToken?: unknown;
      fullName?: unknown;
    };

    if (typeof body?.idToken !== 'string' || !body.idToken.trim()) {
      return NextResponse.json(
        { error: 'TOKEN_REQUIRED', message: 'Sign-in credential is required.' },
        { status: 400 }
      );
    }

    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : undefined;

    const created = await createSessionFromIdToken(body.idToken, { fullName });
    if (!created.ok) {
      return NextResponse.json(
        { error: created.code, message: created.message },
        { status: created.status }
      );
    }

    const user = await hydrateAuthUserWithProfile(created.session);

    const res = NextResponse.json(
      {
        ok: true,
        authenticated: true,
        user,
        isAdmin: created.session.isAdmin,
        syncedProfile: created.syncedProfile,
        mode: created.session.mode,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
    res.cookies.set({
      ...buildSessionCookieOptions(req, created.maxAge),
      value: created.cookieValue,
    });
    return res;
  } catch {
    return NextResponse.json(
      { error: 'INVALID_BODY', message: 'Invalid sign-in request.' },
      { status: 400 }
    );
  }
}

/** Clear the HttpOnly session cookie to sign the user out. */
export async function DELETE(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { error: 'CSRF_ORIGIN_MISMATCH', message: 'Invalid request origin.' },
      { status: 403 }
    );
  }

  await revokeAdminSessions(await getSessionFromRequest(req));

  const res = NextResponse.json(
    { ok: true, authenticated: false },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
  res.cookies.set({
    ...buildSessionCookieOptions(req, 0),
    value: '',
  });
  return res;
}
