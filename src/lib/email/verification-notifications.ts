import { randomUUID } from 'node:crypto';
import type { ActionCodeSettings } from 'firebase-admin/auth';
import { getFirebaseAdminAuth } from '@/lib/firebase-admin';
import { sendEmail, type SendEmailResult } from './send-email';
import { verificationEmail } from './verification-email-template';

const CONTINUE_URL_ERRORS = new Set([
  'auth/unauthorized-continue-uri',
  'auth/invalid-continue-uri',
  'auth/missing-continue-uri',
]);

export interface VerificationDeps {
  verifyIdToken: (
    idToken: string
  ) => Promise<{ uid: string; email?: string; email_verified?: boolean; name?: string }>;
  generateLink: (email: string, settings?: ActionCodeSettings) => Promise<string>;
  send: typeof sendEmail;
}

function defaultDeps(): VerificationDeps {
  const auth = getFirebaseAdminAuth();
  return {
    verifyIdToken: (token) => auth.verifyIdToken(token),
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
 * Never throws; `sent: false` tells the caller to fall back to Firebase's own email.
 */
export async function sendVerificationEmail(
  idToken: string,
  continueUrl: string,
  deps: VerificationDeps = defaultDeps()
): Promise<SendEmailResult> {
  let token: Awaited<ReturnType<VerificationDeps['verifyIdToken']>>;
  try {
    token = await deps.verifyIdToken(idToken);
  } catch {
    return { sent: false, reason: 'invalid_token' };
  }
  if (!token.email) return { sent: false, reason: 'no_email' };
  if (token.email_verified) return { sent: false, reason: 'already_verified' };

  let link: string;
  try {
    link = await linkFor(deps, token.email, continueUrl);
  } catch (err) {
    console.error('[LINOX Email] Could not create verification link:', errorCode(err) || err);
    return { sent: false, reason: 'link_failed' };
  }

  return deps.send({
    to: token.email,
    ...verificationEmail(link, token.name),
    // Each request carries a fresh one-time link, so every send is its own message.
    idempotencyKey: `verify-email/${token.uid}/${randomUUID()}`,
  });
}
