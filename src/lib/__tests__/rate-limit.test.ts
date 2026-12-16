import { beforeEach, describe, expect, it } from 'vitest';
import { checkRateLimit, getClientIp, resetRateLimits } from '@/lib/rate-limit';

beforeEach(() => {
  resetRateLimits();
});

describe('rate-limit', () => {
  it('allows requests within the limit and blocks once exceeded until window expires', () => {
    const t0 = 1_000_000;
    const r1 = checkRateLimit({ key: 'test-key', limit: 2, windowMs: 60_000, now: t0 });
    const r2 = checkRateLimit({ key: 'test-key', limit: 2, windowMs: 60_000, now: t0 + 1000 });
    const r3 = checkRateLimit({ key: 'test-key', limit: 2, windowMs: 60_000, now: t0 + 2000 });

    expect(r1.ok).toBe(true);
    expect(r1.remaining).toBe(1);
    expect(r2.ok).toBe(true);
    expect(r2.remaining).toBe(0);
    expect(r3.ok).toBe(false);
    expect(r3.retryAfterSec).toBe(58);

    const afterExpiry = checkRateLimit({ key: 'test-key', limit: 2, windowMs: 60_000, now: t0 + 60_000 });
    expect(afterExpiry.ok).toBe(true);
    expect(afterExpiry.remaining).toBe(1);
  });

  it('extracts client ip from proxy headers safely', () => {
    const req1 = new Request('https://example.com', {
      headers: { 'x-nf-client-connection-ip': '203.0.113.10', 'x-forwarded-for': '198.51.100.2' },
    });
    expect(getClientIp(req1)).toBe('203.0.113.10');

    const req2 = new Request('https://example.com', {
      headers: { 'x-forwarded-for': '198.51.100.2, 10.0.0.1' },
    });
    expect(getClientIp(req2)).toBe('198.51.100.2');

    expect(getClientIp(new Request('https://example.com'))).toBe('unknown');
  });
});
