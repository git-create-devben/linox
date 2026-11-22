import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isPaystackCheckoutUrl, isValidPaystackSignature } from '@/lib/paystack';

const SECRET = 'sk_test_dummy_secret_for_unit_tests';
const body = JSON.stringify({ event: 'charge.success', data: { reference: 'ord-abc12345' } });
const sign = (b: string, key = SECRET) => crypto.createHmac('sha512', key).update(b).digest('hex');

describe('isValidPaystackSignature', () => {
  it('accepts a correct signature', () => {
    expect(isValidPaystackSignature(body, sign(body), SECRET)).toBe(true);
  });

  it('rejects a tampered body, wrong key, or missing/garbage signature', () => {
    expect(isValidPaystackSignature(body.replace('ord-abc', 'ord-xyz'), sign(body), SECRET)).toBe(false);
    expect(isValidPaystackSignature(body, sign(body, 'sk_test_other'), SECRET)).toBe(false);
    expect(isValidPaystackSignature(body, null, SECRET)).toBe(false);
    expect(isValidPaystackSignature(body, 'abc', SECRET)).toBe(false);
    expect(isValidPaystackSignature(body, 'z'.repeat(128), SECRET)).toBe(false);
  });
});

describe('isPaystackCheckoutUrl', () => {
  it('only allows https://checkout.paystack.com', () => {
    expect(isPaystackCheckoutUrl('https://checkout.paystack.com/abc123')).toBe(true);
    expect(isPaystackCheckoutUrl('http://checkout.paystack.com/abc123')).toBe(false);
    expect(isPaystackCheckoutUrl('https://checkout.paystack.com.evil.io/x')).toBe(false);
    expect(isPaystackCheckoutUrl('javascript:alert(1)')).toBe(false);
  });
});
