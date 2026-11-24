import { randomUUID } from 'node:crypto';
import type { ActionCodeSettings } from 'firebase-admin/auth';
import { getFirebaseAdminAuth } from '@/lib/firebase-admin';
import { sendEmail, type SendEmailResult } from './send-email';
import { verificationEmail } from './verification-email-template';
import { reserveVerificationSend, type QuotaDecision } from './verification-rate-limit';

const CONTINUE_URL_ERRORS = new Set([
  'auth/unauthorized-continue-uri',
  'auth/invalid-continue-uri',
  'auth/missing-continue-uri',
]);

export interface VerificationAccount {
  email?: string;
  emailVerified: boolean;
  disabled: boolean;
  displayName?: string;
}

export interface VerificationDeps {
  /** Must reject expired, forged and revoked tokens. */
  verifyIdToken: (idToken: string) => Promise<{ uid: string }>;
  /** Current account state from Firebase Auth, not the (possibly stale) token claims. */
  getAccount: (uid: string) => Promise<VerificationAccount>;
  reserve: (uid: string) => Promise<QuotaDecision>;
  generateLink: (email: string, settings?: ActionCodeSettings) => Promise<string>;
  send: typeof sendEmail;
}

export type VerificationSendResult =
  | SendEmailResult
  | { sent: false; reason: 'rate_limited'; retryAfterSec: number };

function defaultDeps(): VerificationDeps {
  const auth = getFirebaseAdminAuth();
  return {
    verifyIdToken: (token) => auth.verifyIdToken(token, true),
    getAccount: (uid) => auth.getUser(uid),
    reserve: (uid) => reserveVerificationSend(uid),
    generateLink: (email, settings) => auth.generateEmailVerificationLink(email, settings),
    send: sendEmail,
  };
}

function errorCode(err: unknown): string {
  return err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
    ? err.code
    : '';
}

/** Firebase rejects continue URLs on domains it hasn't allowlisted; fall back to its default page. */
async function linkFor(deps: VerificationDeps, email: string, continueUrl: string): Promise<string> {
  try {
    return await deps.generateLink(email, { url: continueUrl });
  } catch (err) {
    if (CONTINUE_URL_ERRORS.has(errorCode(err))) return deps.generateLink(email);
    throw err;
  }
}

/**
 * Email the signed-in (but unverified) user a branded verification link via Resend.
 *
 * Firebase still creates and checks the one-time link; this only delivers it. Guards:
 * the ID token must be valid and unrevoked, the address comes from the live account
 * (never the request), disabled or verified accounts get nothing, and each account is
 * rate limited. Never throws; `sent: false` lets the caller decide on a fallback.
 */
export async function sendVerificationEmail(
  idToken: string,
  continueUrl: string,
  deps: VerificationDeps = defaultDeps()
): Promise<VerificationSendResult> {
  let uid: string;
  try {
    ({ uid } = await deps.verifyIdToken(idToken));
  } catch {
    return { sent: false, reason: 'invalid_token' };
  }

  let account: VerificationAccount;
  try {
    account = await deps.getAccount(uid);
  } catch {
    return { sent: false, reason: 'invalid_token' };
  }
  if (account.disabled) return { sent: false, reason: 'account_disabled' };
  if (!account.email) return { sent: false, reason: 'no_email' };
  if (account.emailVerified) return { sent: false, reason: 'already_verified' };

  let quota: QuotaDecision;
  try {
    quota = await deps.reserve(uid);
  } catch (err) {
    console.error('[LINOX Email] Verification rate limit unavailable:', errorCode(err) || err);
    return { sent: false, reason: 'rate_limit_unavailable' };
  }
  if (!quota.allowed) {
    return { sent: false, reason: 'rate_limited', retryAfterSec: quota.retryAfterSec };
  }

  let link: string;
  try {
    link = await linkFor(deps, account.email, continueUrl);
  } catch (err) {
    console.error('[LINOX Email] Could not create verification link:', errorCode(err) || err);
    return { sent: false, reason: 'link_failed' };
  }

  return deps.send({
    to: account.email,
    ...verificationEmail(link, account.displayName),
    // Each request carries a fresh one-time link, so every send is its own message.
    idempotencyKey: `verify-email/${uid}/${randomUUID()}`,
  });
}
