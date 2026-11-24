import { describe, expect, it, vi } from 'vitest';
import {
  decideVerificationQuota,
  VERIFY_COOLDOWN_MS,
  VERIFY_MAX_PER_WINDOW,
  VERIFY_WINDOW_MS,
} from '@/lib/email/verification-rate-limit';

vi.mock('@/lib/firebase-admin', () => ({ getFirebaseAdminDb: vi.fn() }));

const NOW = 10_000_000;

describe('decideVerificationQuota', () => {
  it('allows the first send and records it', () => {
    expect(decideVerificationQuota([], NOW)).toEqual({ allowed: true, history: [NOW] });
  });

  it('blocks a second send inside the cooldown', () => {
    expect(decideVerificationQuota([NOW - 20_000], NOW)).toEqual({ allowed: false, retryAfterSec: 40 });
  });

  it('allows a send once the cooldown has passed', () => {
    const last = NOW - VERIFY_COOLDOWN_MS;
    expect(decideVerificationQuota([last], NOW)).toEqual({ allowed: true, history: [last, NOW] });
  });

  it('blocks after the hourly maximum until the oldest send ages out', () => {
    const sends = Array.from({ length: VERIFY_MAX_PER_WINDOW }, (_, i) => NOW - 50 * 60_000 + i * 120_000);
    expect(decideVerificationQuota(sends, NOW)).toEqual({ allowed: false, retryAfterSec: 600 });
  });

  it('drops sends older than the window', () => {
    const old = NOW - VERIFY_WINDOW_MS - 1;
    expect(decideVerificationQuota([old, old, old, old, old], NOW)).toEqual({
      allowed: true,
      history: [NOW],
    });
  });

  it('ignores corrupt and future timestamps', () => {
    expect(decideVerificationQuota([Number.NaN, NOW + 5_000], NOW)).toEqual({
      allowed: true,
      history: [NOW],
    });
  });
});
