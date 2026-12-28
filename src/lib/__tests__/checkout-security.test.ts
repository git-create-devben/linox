import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ docs: new Map<string, unknown>() }));
vi.mock('@/lib/firebase-admin', () => ({
  getFirebaseAdminDb: () => ({
    collection: (name: string) => ({ doc: (id: string) => `${name}/${id}` }),
    runTransaction: async <T,>(
      fn: (tx: {
        get: (ref: string) => Promise<{ exists: boolean; data: () => unknown }>;
        set: (ref: string, value: unknown) => void;
      }) => Promise<T>
    ) =>
      fn({
        get: async (ref) => ({ exists: db.docs.has(ref), data: () => db.docs.get(ref) }),
        set: (ref, value) => void db.docs.set(ref, value),
      }),
  }),
}));

import { checkDurableRateLimit } from '@/lib/durable-rate-limit';
import { resolvePaystackSecretKey } from '@/lib/paystack';
import { buildContentSecurityPolicy } from '@/lib/security-headers';

beforeEach(() => db.docs.clear());

describe('Paystack key mode', () => {
  const prod = { NODE_ENV: 'production' };

  it('refuses a test key in production, where test cards would create free orders', () => {
    expect(resolvePaystackSecretKey({ ...prod, PAYSTACK_SECRET_KEY: 'sk_test_x' })).toBeNull();
    expect(resolvePaystackSecretKey({ ...prod, PAYSTACK_SECRET_KEY: 'pk_live_x' })).toBeNull();
    expect(resolvePaystackSecretKey(prod)).toBeNull();
  });

  it('accepts a live key, or a test key only with the explicit opt-in', () => {
    expect(resolvePaystackSecretKey({ ...prod, PAYSTACK_SECRET_KEY: ' sk_live_x ' })).toBe('sk_live_x');
    expect(
      resolvePaystackSecretKey({ ...prod, PAYSTACK_SECRET_KEY: 'sk_test_x', PAYSTACK_ALLOW_TEST_MODE: 'true' })
    ).toBe('sk_test_x');
    expect(
      resolvePaystackSecretKey({ ...prod, PAYSTACK_SECRET_KEY: 'sk_test_x', PAYSTACK_ALLOW_TEST_MODE: 'false' })
    ).toBeNull();
    expect(resolvePaystackSecretKey({ NODE_ENV: 'development', PAYSTACK_SECRET_KEY: 'sk_test_x' })).toBe('sk_test_x');
  });
});

describe('checkDurableRateLimit', () => {
  it('blocks past the limit, keeps accounts separate, and resets after the window', async () => {
    const hit = (key: string, now: number) => checkDurableRateLimit({ key, limit: 2, windowMs: 60_000, now });
    expect(await hit('a', 0)).toEqual({ ok: true });
    expect(await hit('a', 1000)).toEqual({ ok: true });
    expect(await hit('a', 2000)).toEqual({ ok: false, retryAfterSec: 58 });
    expect(await hit('b', 2000)).toEqual({ ok: true });
    expect(await hit('a', 60_000)).toEqual({ ok: true });
  });
});

describe('Content-Security-Policy', () => {
  const env = { NODE_ENV: 'production', NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'linox.firebaseapp.com' };

  it('blocks foreign scripts, exfiltration and framing while allowing Google sign-in', () => {
    const csp = buildContentSecurityPolicy(env);
    const directive = (name: string) => csp.split('; ').find((d) => d.startsWith(`${name} `));
    expect(directive('script-src')).toBe("script-src 'self' 'unsafe-inline' https://apis.google.com");
    expect(directive('connect-src')).not.toMatch(/ https:( |$)|\*|ws:/);
    expect(directive('frame-src')).toBe('frame-src https://linox.firebaseapp.com');
    expect(directive('frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(directive('form-action')).toBe("form-action 'self'");
  });

  it('cannot be widened by a malformed auth domain', () => {
    const csp = buildContentSecurityPolicy({ ...env, NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "x; script-src *" });
    expect(csp).toContain("frame-src 'none'");
    expect(csp).not.toContain('script-src *');
  });
});
