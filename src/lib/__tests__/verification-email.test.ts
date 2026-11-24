import { describe, expect, it, vi } from 'vitest';
import { verificationEmail } from '@/lib/email/verification-email-template';
import {
  sendVerificationEmail,
  type VerificationDeps,
} from '@/lib/email/verification-notifications';

vi.mock('@/lib/firebase-admin', () => ({ getFirebaseAdminAuth: vi.fn() }));

const LINK = 'https://linox-566da.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=abc';

function deps(overrides: Partial<VerificationDeps> = {}): VerificationDeps {
  return {
    verifyIdToken: vi.fn(async () => ({ uid: 'u1' })),
    getAccount: vi.fn(async () => ({
      email: 'ada@example.com',
      emailVerified: false,
      disabled: false,
      displayName: 'Ada Obi',
    })),
    reserve: vi.fn(async () => ({ allowed: true as const, history: [1] })),
    generateLink: vi.fn(async () => LINK),
    send: vi.fn(async () => ({ sent: true as const, id: 'em_1' })),
    ...overrides,
  };
}

describe('verificationEmail', () => {
  it('greets by first name and links the verification URL', () => {
    const email = verificationEmail(LINK, 'Ada Obi');
    expect(email.subject).toBe('Confirm your LINØX email');
    expect(email.text).toContain('Hi Ada,');
    expect(email.text).toContain(LINK);
    expect(email.html).toContain(`href="${LINK.replace(/&/g, '&amp;')}"`);
  });

  it('escapes the display name in HTML', () => {
    const email = verificationEmail(LINK, '<b>x</b>');
    expect(email.html).toContain('Hi &lt;b&gt;x&lt;/b&gt;,');
    expect(email.html).not.toContain('<b>x</b>');
  });

  it('falls back to "there" with no name', () => {
    expect(verificationEmail(LINK, null).text).toContain('Hi there,');
  });
});

describe('sendVerificationEmail', () => {
  it('sends the link to the token email with a continue URL', async () => {
    const d = deps();
    const result = await sendVerificationEmail('tok', 'https://linox.ng', d);
    expect(result).toEqual({ sent: true, id: 'em_1' });
    expect(d.generateLink).toHaveBeenCalledWith('ada@example.com', { url: 'https://linox.ng' });
    const message = vi.mocked(d.send).mock.calls[0][0];
    expect(message.to).toBe('ada@example.com');
    expect(message.subject).toBe('Confirm your LINØX email');
    expect(message.idempotencyKey).toMatch(/^verify-email\/u1\/[0-9a-f-]{36}$/);
  });

  it('rejects an invalid token without generating a link', async () => {
    const d = deps({ verifyIdToken: vi.fn(async () => Promise.reject(new Error('bad'))) });
    expect(await sendVerificationEmail('tok', 'https://linox.ng', d)).toEqual({
      sent: false,
      reason: 'invalid_token',
    });
    expect(d.generateLink).not.toHaveBeenCalled();
  });

  it('does nothing for an already verified user', async () => {
    const d = deps({
      getAccount: vi.fn(async () => ({ email: 'a@b.co', emailVerified: true, disabled: false })),
    });
    expect(await sendVerificationEmail('tok', 'https://linox.ng', d)).toEqual({
      sent: false,
      reason: 'already_verified',
    });
    expect(d.send).not.toHaveBeenCalled();
  });

  it('reports no_email when the account has no email', async () => {
    const d = deps({
      getAccount: vi.fn(async () => ({ emailVerified: false, disabled: false })),
    });
    expect(await sendVerificationEmail('tok', 'https://linox.ng', d)).toEqual({
      sent: false,
      reason: 'no_email',
    });
  });

  it('uses the live account email, not anything from the token', async () => {
    const d = deps({ verifyIdToken: vi.fn(async () => ({ uid: 'u1', email: 'attacker@evil.test' })) });
    await sendVerificationEmail('tok', 'https://linox.ng', d);
    expect(d.getAccount).toHaveBeenCalledWith('u1');
    expect(vi.mocked(d.send).mock.calls[0][0].to).toBe('ada@example.com');
  });

  it('refuses disabled accounts', async () => {
    const d = deps({
      getAccount: vi.fn(async () => ({ email: 'a@b.co', emailVerified: false, disabled: true })),
    });
    expect(await sendVerificationEmail('tok', 'https://linox.ng', d)).toEqual({
      sent: false,
      reason: 'account_disabled',
    });
    expect(d.reserve).not.toHaveBeenCalled();
  });

  it('treats a deleted account as an invalid token', async () => {
    const d = deps({ getAccount: vi.fn().mockRejectedValue({ code: 'auth/user-not-found' }) });
    expect(await sendVerificationEmail('tok', 'https://linox.ng', d)).toEqual({
      sent: false,
      reason: 'invalid_token',
    });
  });

  it('stops when the account is over its limit', async () => {
    const d = deps({ reserve: vi.fn(async () => ({ allowed: false as const, retryAfterSec: 42 })) });
    expect(await sendVerificationEmail('tok', 'https://linox.ng', d)).toEqual({
      sent: false,
      reason: 'rate_limited',
      retryAfterSec: 42,
    });
    expect(d.generateLink).not.toHaveBeenCalled();
    expect(d.send).not.toHaveBeenCalled();
  });

  it('fails closed when the limiter is unavailable', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const d = deps({ reserve: vi.fn().mockRejectedValue(new Error('firestore down')) });
    expect(await sendVerificationEmail('tok', 'https://linox.ng', d)).toEqual({
      sent: false,
      reason: 'rate_limit_unavailable',
    });
    expect(d.send).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('retries without a continue URL when Firebase rejects the domain', async () => {
    const generateLink = vi
      .fn()
      .mockRejectedValueOnce({ code: 'auth/unauthorized-continue-uri' })
      .mockResolvedValueOnce(LINK);
    const d = deps({ generateLink });
    const result = await sendVerificationEmail('tok', 'https://preview.example', d);
    expect(result).toEqual({ sent: true, id: 'em_1' });
    expect(generateLink).toHaveBeenNthCalledWith(2, 'ada@example.com');
  });

  it('reports link_failed on other link errors', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const d = deps({ generateLink: vi.fn().mockRejectedValue({ code: 'auth/too-many-requests' }) });
    expect(await sendVerificationEmail('tok', 'https://linox.ng', d)).toEqual({
      sent: false,
      reason: 'link_failed',
    });
    expect(d.send).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('passes through a Resend failure so the client can fall back', async () => {
    const d = deps({ send: vi.fn(async () => ({ sent: false as const, reason: 'validation_error' })) });
    expect(await sendVerificationEmail('tok', 'https://linox.ng', d)).toEqual({
      sent: false,
      reason: 'validation_error',
    });
  });
});
