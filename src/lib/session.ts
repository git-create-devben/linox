import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import type { AuthProviderKind, AuthUser } from '@/types/auth';
import {
  getFirebaseAdminAuth,
  isFirebaseAdminConfigured,
  syncUserProfileServer,
} from '@/lib/firebase-admin';

export const SESSION_COOKIE_NAME = 'linox_session';
export const SESSION_MAX_AGE_SECONDS = 5 * 24 * 60 * 60; // 5 days
/** Admin cookies can change prices and orders, so a stolen one must stop working sooner. */
export const ADMIN_SESSION_MAX_AGE_SECONDS = 24 * 60 * 60; // 1 day

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

const globalCertCache = globalThis as typeof globalThis & {
  __linoxFirebaseCertCache?: CertCache;
};

interface FirebaseJwtHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface FirebaseJwtPayload {
  aud?: string;
  iss?: string;
  sub?: string;
  exp?: number;
  iat?: number;
  auth_time?: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  admin?: boolean;
  firebase?: {
    sign_in_provider?: string;
  };
}

interface SignedSessionPayload {
  v: 1;
  uid: string;
  email: string;
  name: string;
  provider: AuthProviderKind;
  photoURL: string | null;
  emailVerified: true;
  admin: boolean;
  iat: number;
  exp: number;
}

export interface VerifiedIdToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  photoURL: string | null;
  provider: AuthProviderKind;
  viaClaim: boolean;
  authTime: number;
}

export interface VerifiedSession {
  uid: string;
  email: string;
  name: string;
  provider: AuthProviderKind;
  photoURL: string | null;
  emailVerified: true;
  isAdmin: boolean;
  viaClaim: boolean;
  mode: 'firebase-admin' | 'signed-cookie';
}

export type IdTokenVerifyResult =
  | { ok: true; token: VerifiedIdToken }
  | { ok: false; status: 401 | 500; code: string; message: string };

export type SessionCreateResult =
  | {
      ok: true;
      cookieValue: string;
      maxAge: number;
      session: VerifiedSession;
      syncedProfile: boolean;
    }
  | { ok: false; status: 400 | 401 | 403 | 500; code: string; message: string };

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
    const buf = Buffer.from(padded, 'base64');
    return JSON.parse(buf.toString('utf8')) as T;
  } catch {
    return null;
  }
}

function decodeBase64UrlBuffer(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded, 'base64');
}

function encodeBase64UrlJson(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'LX';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function nameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? '';
  const words = local
    .split(/[._-]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (words.length === 0) return 'LINØX Member';
  return words
    .slice(0, 2)
    .map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function sanitizePhotoUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  if (!trimmed.startsWith('https://') && !trimmed.startsWith('http://')) return null;
  return trimmed;
}

/** Convert a verified server session into the public AuthUser client shape (no tokens/secrets). */
export function sessionToAuthUser(session: VerifiedSession): AuthUser {
  const displayName = session.name.trim() || (session.email ? nameFromEmail(session.email) : 'LINØX Member');
  return {
    id: session.uid,
    name: displayName,
    email: session.email,
    provider: session.provider,
    avatarInitials: getInitials(displayName),
    photoURL: session.photoURL,
    emailVerified: session.emailVerified,
  };
}

/** Return the server-only set of normalized allowlisted admin emails. */
export function getConfiguredAdminEmails(): Set<string> {
  const raw = process.env.ADMIN_EMAILS ?? '';
  return new Set(
    raw
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean)
  );
}

/** True when a verified account's email is on the ADMIN_EMAILS allowlist. */
function isAllowlistedAdminEmail(email: string, emailVerified: boolean): boolean {
  const normalized = email.trim().toLowerCase();
  return Boolean(normalized) && emailVerified && getConfiguredAdminEmails().has(normalized);
}

function isAdminPasswordSignInAllowed(): boolean {
  return (process.env.ADMIN_ALLOW_PASSWORD_SIGNIN ?? '').trim().toLowerCase() === 'true';
}

/**
 * Determine whether a verified account qualifies for admin access.
 *
 * Allowlisted emails must sign in with Google. Anyone can register an admin's address with
 * their own password; one mistaken click on the "verify email" message would then make the
 * attacker an admin. Google sign-in proves control of the mailbox owner's account (and its 2FA).
 * `provider` must come from the verified token, never from the request.
 */
export function isAuthorizedAdminAccount(params: {
  email: string;
  emailVerified: boolean;
  viaClaim: boolean;
  provider: AuthProviderKind;
}): boolean {
  if (params.viaClaim) return true;
  if (!isAllowlistedAdminEmail(params.email, params.emailVerified)) return false;
  return params.provider === 'google' || isAdminPasswordSignInAllowed();
}

/** Explain a denial to an allowlisted admin who signed in with a password; null otherwise. */
export function adminSignInHint(params: {
  email: string;
  emailVerified: boolean;
  viaClaim: boolean;
  provider: AuthProviderKind;
}): string | null {
  if (isAuthorizedAdminAccount(params)) return null;
  return isAllowlistedAdminEmail(params.email, params.emailVerified)
    ? 'Sign out, then use “Continue with Google” to open the admin workspace.'
    : null;
}

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  const cached = globalCertCache.__linoxFirebaseCertCache;
  if (!forceRefresh && cached && cached.expiresAt > now) {
    return cached.certs;
  }

  const res = await fetch(FIREBASE_CERTS_URL, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Unable to fetch Firebase public certificates (${res.status})`);
  }

  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') ?? '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;

  globalCertCache.__linoxFirebaseCertCache = {
    certs,
    expiresAt: now + maxAgeSec * 1000,
  };
  return certs;
}

/**
 * Cryptographically verify a Firebase Auth ID token.
 * Uses Firebase Admin SDK (`checkRevoked: true`) when configured, otherwise verifies
 * the RS256 JWT signature and standard claims against Google's official x509 certificates.
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<IdTokenVerifyResult> {
  const trimmed = idToken.trim();
  if (!trimmed) {
    return { ok: false, status: 401, code: 'UNAUTHORIZED', message: 'Missing authentication token.' };
  }

  if (isFirebaseAdminConfigured()) {
    try {
      const decoded = await getFirebaseAdminAuth().verifyIdToken(trimmed, true);
      const email = (decoded.email ?? '').trim().toLowerCase();
      const signInProvider = decoded.firebase?.sign_in_provider;
      const provider: AuthProviderKind = signInProvider === 'google.com' ? 'google' : 'password';
      return {
        ok: true,
        token: {
          uid: decoded.uid,
          email,
          emailVerified: decoded.email_verified === true,
          name: (typeof decoded.name === 'string' && decoded.name.trim()) || (email ? nameFromEmail(email) : 'LINØX Member'),
          photoURL: sanitizePhotoUrl(decoded.picture),
          provider,
          viaClaim: decoded.admin === true,
          authTime: decoded.auth_time ?? Math.floor(Date.now() / 1000),
        },
      };
    } catch {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_TOKEN',
        message: 'Your session has expired. Please sign in again.',
      };
    }
  }

  const parts = trimmed.split('.');
  if (parts.length !== 3) {
    return { ok: false, status: 401, code: 'INVALID_TOKEN', message: 'Invalid sign-in session. Please try again.' };
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<FirebaseJwtHeader>(headerB64);
  const payload = decodeBase64UrlJson<FirebaseJwtPayload>(payloadB64);
  if (!header || !payload || header.alg !== 'RS256' || !header.kid) {
    return { ok: false, status: 401, code: 'INVALID_TOKEN', message: 'Invalid sign-in session. Please try again.' };
  }

  const projectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
  if (!projectId) {
    console.error('[LINOX Session] Missing FIREBASE_PROJECT_ID / NEXT_PUBLIC_FIREBASE_PROJECT_ID.');
    return {
      ok: false,
      status: 500,
      code: 'AUTH_MISCONFIGURED',
      message: 'Authentication service is temporarily unavailable.',
    };
  }

  let cert: string | undefined;
  try {
    const certs = await getFirebasePublicCerts(false);
    cert = certs[header.kid];
    if (!cert) {
      const refreshed = await getFirebasePublicCerts(true);
      cert = refreshed[header.kid];
    }
  } catch (err) {
    console.error('[LINOX Session] Unable to fetch verification keys:', err);
    return {
      ok: false,
      status: 500,
      code: 'CERT_FETCH_FAILED',
      message: 'Authentication service is temporarily unavailable.',
    };
  }

  if (!cert) {
    return { ok: false, status: 401, code: 'UNKNOWN_KEY', message: 'Your session could not be verified. Please sign in again.' };
  }

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = decodeBase64UrlBuffer(sigB64);
  const verified = crypto.verify('RSA-SHA256', signingInput, cert, signature);
  if (!verified) {
    return { ok: false, status: 401, code: 'INVALID_SIGNATURE', message: 'Your session could not be verified. Please sign in again.' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;

  if (payload.aud !== projectId || payload.iss !== expectedIssuer) {
    return { ok: false, status: 401, code: 'INVALID_CLAIMS', message: 'Your session could not be verified. Please sign in again.' };
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    return { ok: false, status: 401, code: 'INVALID_SUBJECT', message: 'Your session could not be verified. Please sign in again.' };
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return { ok: false, status: 401, code: 'TOKEN_EXPIRED', message: 'Session expired. Please sign in again.' };
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    return { ok: false, status: 401, code: 'INVALID_IAT', message: 'Your session could not be verified. Please sign in again.' };
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    return { ok: false, status: 401, code: 'INVALID_AUTH_TIME', message: 'Your session could not be verified. Please sign in again.' };
  }

  const email = (payload.email ?? '').trim().toLowerCase();
  const signInProvider = payload.firebase?.sign_in_provider;
  const provider: AuthProviderKind = signInProvider === 'google.com' ? 'google' : 'password';

  return {
    ok: true,
    token: {
      uid: payload.sub,
      email,
      emailVerified: payload.email_verified === true,
      name: (typeof payload.name === 'string' && payload.name.trim()) || (email ? nameFromEmail(email) : 'LINØX Member'),
      photoURL: sanitizePhotoUrl(payload.picture),
      provider,
      viaClaim: payload.admin === true,
      authTime: typeof payload.auth_time === 'number' ? payload.auth_time : payload.iat,
    },
  };
}

function getSigningSecret(): string | null {
  const secret = (process.env.SESSION_SECRET ?? '').trim();
  if (secret.length >= 32) return secret;
  return null;
}

function signPayload(payloadB64: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

/**
 * Exchange a verified, freshly authenticated Firebase ID token for an HttpOnly session cookie.
 * Strictly requires `email_verified === true`.
 */
export async function createSessionFromIdToken(
  idToken: string,
  overrides?: { fullName?: string }
): Promise<SessionCreateResult> {
  const verified = await verifyFirebaseIdToken(idToken);
  if (!verified.ok) {
    return { ok: false, status: verified.status, code: verified.code, message: verified.message };
  }

  const tok = verified.token;
  if (!tok.emailVerified) {
    return {
      ok: false,
      status: 403,
      code: 'EMAIL_NOT_VERIFIED',
      message: 'Please verify your email address before signing in.',
    };
  }

  // Require recent sign-in (within 10 minutes) before minting a multi-day HttpOnly cookie
  const nowSec = Math.floor(Date.now() / 1000);
  if (nowSec - tok.authTime > 600) {
    return {
      ok: false,
      status: 401,
      code: 'RECENT_LOGIN_REQUIRED',
      message: 'Recent sign-in required. Please sign in again.',
    };
  }

  const displayName =
    overrides?.fullName?.trim().slice(0, 100) ||
    tok.name ||
    (tok.email ? nameFromEmail(tok.email) : 'LINØX Member');
  const provider = tok.provider;
  const isAdmin = isAuthorizedAdminAccount({
    email: tok.email,
    emailVerified: true,
    viaClaim: tok.viaClaim,
    provider,
  });
  const maxAge = isAdmin ? ADMIN_SESSION_MAX_AGE_SECONDS : SESSION_MAX_AGE_SECONDS;

  if (isFirebaseAdminConfigured()) {
    try {
      const adminAuth = getFirebaseAdminAuth();
      const fbCookie = await adminAuth.createSessionCookie(idToken.trim(), {
        expiresIn: maxAge * 1000,
      });

      let syncedProfile = false;
      try {
        await syncUserProfileServer({
          uid: tok.uid,
          email: tok.email,
          name: displayName,
          provider,
          photoURL: tok.photoURL,
        });
        syncedProfile = true;
      } catch (syncErr) {
        console.warn('Server Firestore profile sync failed:', syncErr);
      }

      return {
        ok: true,
        cookieValue: `fb.${fbCookie}`,
        maxAge,
        syncedProfile,
        session: {
          uid: tok.uid,
          email: tok.email,
          name: displayName,
          provider,
          photoURL: tok.photoURL,
          emailVerified: true,
          isAdmin,
          viaClaim: tok.viaClaim,
          mode: 'firebase-admin',
        },
      };
    } catch (err) {
      console.error('[LINOX Session] Failed to create Firebase session cookie:', err);
      return {
        ok: false,
        status: 500,
        code: 'SESSION_CREATE_FAILED',
        message: 'Unable to start your session. Please try again.',
      };
    }
  }

  const secret = getSigningSecret();
  if (!secret) {
    console.error(
      '[LINOX Session] Missing SESSION_SECRET (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) in server environment.'
    );
    return {
      ok: false,
      status: 500,
      code: 'SESSION_MISCONFIGURED',
      message: 'Authentication service is temporarily unavailable.',
    };
  }

  const payload: SignedSessionPayload = {
    v: 1,
    uid: tok.uid,
    email: tok.email,
    name: displayName,
    provider,
    photoURL: tok.photoURL,
    emailVerified: true,
    admin: tok.viaClaim,
    iat: nowSec,
    exp: nowSec + maxAge,
  };
  const payloadB64 = encodeBase64UrlJson(payload);
  const sig = signPayload(payloadB64, secret);

  return {
    ok: true,
    cookieValue: `hs.${payloadB64}.${sig}`,
    maxAge,
    syncedProfile: false,
    session: {
      uid: payload.uid,
      email: payload.email,
      name: payload.name,
      provider: payload.provider,
      photoURL: payload.photoURL,
      emailVerified: true,
      isAdmin,
      viaClaim: payload.admin,
      mode: 'signed-cookie',
    },
  };
}

/** Verify an incoming `linox_session` HttpOnly cookie value. Returns null if invalid or expired. */
export async function verifySessionCookieValue(
  rawCookie: string | undefined | null
): Promise<VerifiedSession | null> {
  if (!rawCookie || typeof rawCookie !== 'string') return null;

  if (rawCookie.startsWith('fb.')) {
    if (!isFirebaseAdminConfigured()) return null;
    const fbCookie = rawCookie.slice(3);
    if (!fbCookie) return null;
    try {
      const decoded = await getFirebaseAdminAuth().verifySessionCookie(fbCookie, true);
      if (decoded.email_verified !== true) return null;
      const email = (decoded.email ?? '').trim().toLowerCase();
      const signInProvider = decoded.firebase?.sign_in_provider;
      const provider: AuthProviderKind = signInProvider === 'google.com' ? 'google' : 'password';
      const viaClaim = decoded.admin === true;
      return {
        uid: decoded.uid,
        email,
        name:
          (typeof decoded.name === 'string' && decoded.name.trim()) ||
          (email ? nameFromEmail(email) : 'LINØX Member'),
        provider,
        photoURL: sanitizePhotoUrl(decoded.picture),
        emailVerified: true,
        isAdmin: isAuthorizedAdminAccount({ email, emailVerified: true, viaClaim, provider }),
        viaClaim,
        mode: 'firebase-admin',
      };
    } catch {
      return null;
    }
  }

  if (rawCookie.startsWith('hs.')) {
    // Only minted when Firebase Admin is absent. Accepting them alongside it would let a leaked
    // SESSION_SECRET forge any account, admins included, with no way to revoke it.
    if (isFirebaseAdminConfigured()) return null;
    const secret = getSigningSecret();
    if (!secret) return null;
    const parts = rawCookie.split('.');
    if (parts.length !== 3) return null;
    const [, payloadB64, sigB64] = parts;
    if (!payloadB64 || !sigB64) return null;

    const expectedSig = signPayload(payloadB64, secret);
    const sigBuf = Buffer.from(sigB64, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const payload = decodeBase64UrlJson<SignedSessionPayload>(payloadB64);
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !payload ||
      payload.v !== 1 ||
      !payload.uid ||
      !payload.email ||
      payload.emailVerified !== true ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec
    ) {
      return null;
    }

    const provider: AuthProviderKind = payload.provider === 'google' ? 'google' : 'password';
    return {
      uid: payload.uid,
      email: payload.email,
      name: payload.name,
      provider,
      photoURL: sanitizePhotoUrl(payload.photoURL),
      emailVerified: true,
      isAdmin: isAuthorizedAdminAccount({
        email: payload.email,
        emailVerified: true,
        viaClaim: payload.admin === true,
        provider,
      }),
      viaClaim: payload.admin === true,
      mode: 'signed-cookie',
    };
  }

  return null;
}

/** Parse a specific cookie value from a raw `Cookie` HTTP header string. */
export function extractCookieFromHeader(
  cookieHeader: string | null | undefined,
  name: string
): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      const raw = pair.slice(idx + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return null;
}

/** Read and verify the HttpOnly session cookie directly from a `Request` object. */
export async function getSessionFromRequest(req: Request): Promise<VerifiedSession | null> {
  const raw = extractCookieFromHeader(req.headers.get('cookie'), SESSION_COOKIE_NAME);
  return verifySessionCookieValue(raw);
}

/**
 * End an admin's session everywhere on sign-out, so a copied cookie dies with it.
 * Customers keep their other devices signed in. Never throws: sign-out must always succeed.
 */
export async function revokeAdminSessions(session: VerifiedSession | null): Promise<void> {
  if (!session?.isAdmin || session.mode !== 'firebase-admin') return;
  try {
    await getFirebaseAdminAuth().revokeRefreshTokens(session.uid);
  } catch (err) {
    console.error('[LINOX Session] Could not revoke admin sessions:', err);
  }
}

/** Read and verify the HttpOnly session cookie inside a Next.js Server Component or Route Handler. */
export async function getServerSession(): Promise<VerifiedSession | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionCookieValue(raw);
}

/** Determine whether outgoing session cookies should carry the `Secure` attribute. */
export function isSecureRequest(req: Request): boolean {
  if (process.env.NODE_ENV === 'production') return true;
  if (req.headers.get('x-forwarded-proto') === 'https') return true;
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Standard HttpOnly cookie attributes for `linox_session`. */
export function buildSessionCookieOptions(req: Request, maxAge: number) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure: isSecureRequest(req),
    maxAge,
  };
}

/**
 * Enforce Same-Origin CSRF validation for cookie-authenticated state-changing requests.
 * Checks `Origin` (or `Referer`) host against `Host` and configured `APP_URL` / `URL` hosts.
 */
export function isSameOriginRequest(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const allowedHosts = new Set<string>();
  const directHost = (req.headers.get('host') || '').split(',')[0]?.trim().toLowerCase();
  if (directHost) allowedHosts.add(directHost);

  let hasConfiguredOrigin = false;
  for (const candidate of [process.env.APP_URL, process.env.URL]) {
    const trimmed = (candidate ?? '').trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        allowedHosts.add(parsed.host.toLowerCase());
        hasConfiguredOrigin = true;
      }
    } catch {
      // Ignore malformed origin URL
    }
  }

  // Only fall back to X-Forwarded-Host when no explicit APP_URL / URL origin is configured.
  if (!hasConfiguredOrigin) {
    const forwardedHost = (req.headers.get('x-forwarded-host') || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (forwardedHost) allowedHosts.add(forwardedHost);
  }

  if (allowedHosts.size === 0) return false;

  const origin = req.headers.get('origin');
  if (origin) {
    try {
      return allowedHosts.has(new URL(origin).host.toLowerCase());
    } catch {
      return false;
    }
  }

  const referer = req.headers.get('referer');
  if (referer) {
    try {
      return allowedHosts.has(new URL(referer).host.toLowerCase());
    } catch {
      return false;
    }
  }

  return false;
}
