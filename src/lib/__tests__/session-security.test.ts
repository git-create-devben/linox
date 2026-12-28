import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fb = vi.hoisted(() => ({
  configured: true,
  decoded: {} as Record<string, unknown>,
  createSessionCookie: vi.fn(async () => 'cookie'),
  revokeRefreshTokens: vi.fn(async () => undefined),
}));

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('@/lib/firebase-admin', () => ({
  isFirebaseAdminConfigured: () => fb.configured,
  syncUserProfileServer: async () => undefined,
  getFirebaseAdminAuth: () => ({
    verifyIdToken: async () => fb.decoded,
    verifySessionCookie: async () => fb.decoded,
    createSessionCookie: fb.createSessionCookie,
    revokeRefreshTokens: fb.revokeRefreshTokens,
  }),
}));

import { verifyAdminRequest } from '@/lib/admin-auth';
import {
  ADMIN_SESSION_MAX_AGE_SECONDS,
  createSessionFromIdToken,
  revokeAdminSessions,
  SESSION_MAX_AGE_SECONDS,
  verifySessionCookieValue,
} from '@/lib/session';

const ADMIN = 'owner@gmail.com';
const SECRET = 's'.repeat(64);

function account(email: string, provider: 'google.com' | 'password', extra = {}) {
  return {
    uid: 'u1',
    email,
    email_verified: true,
    name: 'Someone',
    auth_time: Math.floor(Date.now() / 1000),
    firebase: { sign_in_provider: provider },
    ...extra,
  };
}

function forgedCookie(secret: string): string {
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      v: 1, uid: 'attacker', email: ADMIN, name: 'x', provider: 'google', photoURL: null,
      emailVerified: true, admin: true, iat: now, exp: now + 999,
    })
  ).toString('base64url');
  return `hs.${payload}.${crypto.createHmac('sha256', secret).update(payload).digest('base64url')}`;
}

beforeEach(() => {
  fb.configured = true;
  vi.clearAllMocks();
  vi.stubEnv('ADMIN_EMAILS', ADMIN);
  vi.stubEnv('SESSION_SECRET', SECRET);
  vi.stubEnv('ADMIN_ALLOW_PASSWORD_SIGNIN', '');
});
afterEach(() => vi.unstubAllEnvs());

describe('admin access', () => {
  it('denies a verified password account registered with an admin email', async () => {
    fb.decoded = account(ADMIN, 'password');
    expect(await verifySessionCookieValue('fb.x')).toMatchObject({ isAdmin: false });

    const cookie = await verifyAdminRequest(
      new Request('https://linox.ng/api/admin/orders', { headers: { cookie: 'linox_session=fb.x' } })
    );
    expect(cookie).toMatchObject({ ok: false, status: 403 });
    const bearer = await verifyAdminRequest(
      new Request('https://linox.ng/api/admin/orders', { headers: { authorization: 'Bearer t' } })
    );
    expect(bearer).toMatchObject({ ok: false, status: 403 });
  });

  it('ignores a client that claims it signed in with Google', async () => {
    fb.decoded = account(ADMIN, 'password');
    const spoofed = { provider: 'google' } as { fullName?: string };
    const result = await createSessionFromIdToken('token', spoofed);
    expect(result).toMatchObject({ ok: true, session: { isAdmin: false, provider: 'password' } });
  });

  it('allows the admin through Google, a custom claim, or the explicit opt-out', async () => {
    fb.decoded = account(ADMIN, 'google.com');
    expect(await verifySessionCookieValue('fb.x')).toMatchObject({ isAdmin: true });
    fb.decoded = account('ops@linox.ng', 'password', { admin: true });
    expect(await verifySessionCookieValue('fb.x')).toMatchObject({ isAdmin: true });
    fb.decoded = account(ADMIN, 'password');
    vi.stubEnv('ADMIN_ALLOW_PASSWORD_SIGNIN', 'true');
    expect(await verifySessionCookieValue('fb.x')).toMatchObject({ isAdmin: true });
  });

  it('never makes other Google accounts or unverified emails admins', async () => {
    fb.decoded = account('attacker@gmail.com', 'google.com');
    expect(await verifySessionCookieValue('fb.x')).toMatchObject({ isAdmin: false });
    fb.decoded = account(ADMIN, 'google.com', { email_verified: false });
    expect(await verifySessionCookieValue('fb.x')).toBeNull();
  });

  it('blocks cross-site admin writes', async () => {
    fb.decoded = account(ADMIN, 'google.com');
    const attempt = (origin: string) =>
      verifyAdminRequest(
        new Request('https://linox.ng/api/admin/homepage', {
          method: 'PUT',
          headers: { cookie: 'linox_session=fb.x', host: 'linox.ng', origin },
        })
      );
    expect(await attempt('https://evil.example')).toMatchObject({ ok: false, code: 'CSRF_ORIGIN_MISMATCH' });
    expect(await attempt('https://linox.ng')).toMatchObject({ ok: true });
  });
});

describe('session cookies', () => {
  it('rejects self-signed cookies when Firebase Admin is configured, even with the real secret', async () => {
    expect(await verifySessionCookieValue(forgedCookie(SECRET))).toBeNull();
  });

  it('without Firebase Admin, accepts only cookies signed with the real secret', async () => {
    fb.configured = false;
    expect(await verifySessionCookieValue(forgedCookie(SECRET))).toMatchObject({ uid: 'attacker' });
    expect(await verifySessionCookieValue(forgedCookie('w'.repeat(64)))).toBeNull();
  });

  it('gives admins a shorter session than customers', async () => {
    fb.decoded = account(ADMIN, 'google.com');
    expect(await createSessionFromIdToken('t')).toMatchObject({ maxAge: ADMIN_SESSION_MAX_AGE_SECONDS });
    expect(fb.createSessionCookie).toHaveBeenLastCalledWith('t', {
      expiresIn: ADMIN_SESSION_MAX_AGE_SECONDS * 1000,
    });
    fb.decoded = account('ada@example.com', 'password');
    expect(await createSessionFromIdToken('t')).toMatchObject({ maxAge: SESSION_MAX_AGE_SECONDS });
  });

  it('revokes admin sessions on sign-out, leaves customers alone, and never throws', async () => {
    fb.decoded = account('ada@example.com', 'password');
    await revokeAdminSessions(await verifySessionCookieValue('fb.x'));
    await revokeAdminSessions(null);
    expect(fb.revokeRefreshTokens).not.toHaveBeenCalled();

    fb.decoded = account(ADMIN, 'google.com');
    fb.revokeRefreshTokens.mockRejectedValueOnce(new Error('offline'));
    await expect(revokeAdminSessions(await verifySessionCookieValue('fb.x'))).resolves.toBeUndefined();
    expect(fb.revokeRefreshTokens).toHaveBeenCalledWith('u1');
  });
});
