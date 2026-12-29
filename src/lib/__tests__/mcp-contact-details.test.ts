import { afterEach, describe, expect, it, vi } from 'vitest';
import { holdsAnyContact } from '@/lib/mcp/contact-details';
import { logFailure } from '@/lib/mcp/http';

describe('holdsAnyContact', () => {
  it('counts a phone number that only begins like a date, an order number or an amount', () => {
    for (const text of [
      '0803-12-34567',
      '0803-12-34-567',
      'Call 0803-12-34 567',
      'LNX-0803-1234567',
      '₦08031234567',
      'NGN 8031234567',
      '₦803-123-4567',
      '₦803123456\u200b7',
      '₦80312 345678',
      'NGN 803123456 7',
      '₦803 123 4567',
      '₦80312 - 345 - 678',
      '₦80,312,345 678',
      '080-29-12-2026',
      '29-12-20267',
      'ada@example.test',
    ]) {
      expect(holdsAnyContact(text), text).toBe(true);
    }
  });

  it('does not count whole dates, order numbers and amounts', () => {
    for (const text of [
      'Arrives 2026-12-29.',
      'Order LNX-2612-123456, by 2026-12-29',
      '₦1500000',
      'NGN 1,500,000',
      'Paid ₦1,500,000.50, thank you.',
      'ngn 1500000',
      '₦25,000',
      '₦1,500,000 2026-12-29',
      '₦1500000 29-12-2026',
      '₦1500000 - 2 pieces',
      '₦1500000-₦2000000',
      '₦25000 and ₦30000',
      '29-12-2026',
      'By 29/12/2026, please.',
      '12/29/2026',
      '5.1.2027',
    ]) {
      expect(holdsAnyContact(text), text).toBe(false);
    }
  });
});

describe('logFailure', () => {
  afterEach(() => vi.restoreAllMocks());
  const logged = (err: unknown) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    logFailure('Step', err);
    const [args] = log.mock.calls;
    log.mockRestore();
    return args;
  };
  const failure = (code: unknown) => Object.assign(new Error('secret-token'), { code });

  it('adds a code that is a number or a short plain word, never the message', () => {
    expect(logged(failure(14))).toEqual(['[LINOX MCP] Step failed:', 'Error', 14]);
    for (const code of ['ECONNRESET', 'auth/user-not-found', 'DEADLINE_EXCEEDED']) {
      expect(logged(failure(code))).toEqual(['[LINOX MCP] Step failed:', 'Error', code]);
    }
  });

  it('leaves out any other code', () => {
    for (const code of ['ada@example.test', 'two words', 'x'.repeat(41), '', {}, null, undefined]) {
      expect(logged(failure(code))).toEqual(['[LINOX MCP] Step failed:', 'Error']);
    }
    expect(logged('secret-token')).toEqual(['[LINOX MCP] Step failed:', 'string']);
    expect(logged(null)).toEqual(['[LINOX MCP] Step failed:', 'object']);
  });
});
