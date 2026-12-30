import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProductSummary } from '@/lib/admin-actions/products';
import {
  HIDDEN_TEXT,
  holdsAnyContact,
  keepCarrier,
  keepName,
  keepReference,
  keepText,
} from '@/lib/mcp/contact-details';
import { logFailure } from '@/lib/mcp/http';
import { keepDiff } from '@/lib/mcp/kept-form';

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
      '08-03-2012 345',
      '08.03.2012 345',
      '08-03-2012 345 2 pieces',
      '080 20-12-2012',
      '+234 8.03.2012 345',
      '00234 8-03-2012 345',
      '+234 (0) 8-03-2012 345',
      'Call 07/08/2012 345.',
      '08-03-2012 ٣٤٥',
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
      '08-03-2026, 100 pieces',
      '08-03-2026 - 10-03-2026',
      '08-03-2026 - 10-3-2026',
      '08/03/2026–12/4/2026',
      '2026-08-03 - 2026-08-10',
      '08-03-2026 10:30',
      '08.03.2026 10.30',
      '08-03-2026 10:30-12:30',
      '08-03-2026 ₦25,000',
      'LNX-2612-080345, by 08-03-2026',
    ]) {
      expect(holdsAnyContact(text), text).toBe(false);
    }
  });
});

describe('holdsAnyContact on long text', () => {
  it('stays quick on long runs of digits, separators and near matches', () => {
    // The longest text any tool takes is a tracking link of 2,048 characters. This is far longer.
    const LONG = 50_000;
    for (const part of ['0', '8', ' ', '-', '0 ', '08 ', '234 ', '2 3 4 0 ', '08-03-2012 ', '₦1 ', '₦1 1', '0' + ' '.repeat(500)]) {
      for (const text of [part.repeat(LONG / part.length), `0803${part.repeat(LONG / part.length)}x`]) {
        const start = performance.now();
        holdsAnyContact(text);
        expect(performance.now() - start, JSON.stringify(part)).toBeLessThan(500);
      }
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

describe('what pictures and the history keep', () => {
  const ada = { email: 'ada@example.test', phone: '08031234567', address: '12 Marina Road, Lekki, Lagos' };
  const at = (address: string) => ({ ...ada, address });

  const ODEKU = '15 Adeola Odeku Street, Victoria Island, Lagos';

  it('hides a courier value that shares one word with the address', () => {
    const cases: [string, string][] = [
      ['12 Marina Road, Lekki, Lagos', 'Lagos Courier'],
      ['12 Marina Road, Lekki, Lagos', 'He waits on MARINA'],
      ['15 Palm Grove, Lagos', 'At Palm Grove'],
      ['3, 1st Avenue, Festac', '1st Avenue'],
      ['Suite 4, Second Floor, Adeola Odeku', 'Adeola Odeku'],
      [ODEKU, 'Near ODÈKU'],
      ['7b Ọba Akran Ave', 'Oba express'],
      ['12 Marina Road', '12Marina'],
      ['12 Marina Road', 'https://track.test/m%61rina'],
      ['12 Ola, Yaba', '12 Ola'],
      ['12 Ng, Yaba', '12, ng'],
    ];
    for (const [address, text] of cases) {
      expect(keepCarrier(text, at(address)), `${address}: ${text}`).toBe(HIDDEN_TEXT);
      expect(keepReference(text, at(address)), `${address}: ${text}`).toBe(HIDDEN_TEXT);
    }
    for (const [address, text] of [
      ['12 Marina Road, Lekki, Lagos', 'GIG Logistics'],
      ['12 Marina Road, Lekki, Lagos', 'https://track.test/12'],
      ['12 Ng, Yaba', 'ng 12'],
      ['', 'Any courier'],
    ]) {
      expect(keepCarrier(text, at(address)), `${address}: ${text}`).toBe(text);
      expect(keepReference(text, at(address)), `${address}: ${text}`).toBe(text);
    }
  });

  it('a name may share words with the address, but not the house number and the next word', () => {
    const odeku = at(ODEKU);
    for (const name of ['Adeola Odeku', 'Victoria Lagos']) expect(keepName(name, odeku)).toBe(name);
    for (const name of ['Marina Tee', 'To Marina Road', '12 Tees', 'Lagos Tee']) expect(keepText(name, ada)).toBe(name);
    for (const name of ['Ada, 15 Adeola', 'Ada 15, ADÉOLA', 'Ada 15Adeola', ODEKU]) {
      expect(keepName(name, odeku), name).not.toBe(name);
      expect(keepText(name, odeku), name).toBe(HIDDEN_TEXT);
    }
    expect(keepText('Ask 08099998888', ada)).toBe(HIDDEN_TEXT);
    expect(keepText('Arrives in Lagos', at('Lagos'))).toBe('Arrives in Lagos');
  });

  it('a hidden name on either side takes the id and photo from both', () => {
    const id = 'studio:adm-shirts-chi-example-test-ab12';
    const product = (name: string): ProductSummary => ({
      id, name, places: ['Shirts'], price: 1, discountPct: 0, sizes: ['M'], soldOut: false, hidden: false,
      imageUrl: '/site/chi-example-test-x.webp', crop: { sheet: '/site/chi-example-test-s.webp', index: 1 },
    });
    for (const [was, now, named] of [
      ['chi@example.test', 'Plain Tee', 'Plain Tee'],
      ['Plain Tee', 'chi@example.test', 'Plain Tee'],
      ['Plain Tee', 'Plain Tee', 'chi@example.test'],
    ]) {
      const { places: _places, ...rest } = product(named);
      const diff = { ...rest, linked: false, fingerprint: 'f', before: product(was), after: product(now) };
      const kept = keepDiff(diff);
      expect(JSON.stringify(kept)).not.toMatch(/chi.example/);
      expect([kept.id, kept.before.id, kept.after?.id]).toEqual(['', '', '']);
      expect(keepDiff(kept)).toEqual(kept);
    }
    const plain = { ...product('Tee'), linked: false, fingerprint: 'f', before: product('Tee'), after: null };
    expect(keepDiff(plain)).toEqual(plain);
  });

  it('hides any whole mobile number and contact link in a tracking number or link', () => {
    for (const text of [
      '08099998888',
      '+234 809 999 8888',
      '8031234567',
      'https://wa.me/2348099998888',
      'https://wa.me/message/ABC',
      'https://api.whatsapp.com/send?text=hi',
      'whatsapp://send?phone=1',
      'tel:12345',
      'MAILTO:x',
      'sms:12345',
      'https://t.me/rider',
      'https://track.test/1/08099998888',
      'https://track.test/?to=chi%40example.test',
      'https://track.test/?to=%2B2348099998888',
      'https://track.test/12-marina-road',
      '+44 7911 123456',
      '+1 (555) 010-0199',
      '0809,999,8888',
      '0809, 999, 8888',
      'bob @ x.com',
      'bob @x.com',
    ]) {
      expect(keepReference(text, ada), text).toBe(HIDDEN_TEXT);
    }
    for (const text of [
      'GIG-123',
      '1234567890123',
      'https://track.test/1234567890',
      'https://hotel.test/a:1',
      'https://track.test/?id=100%',
      'GIG+12',
      '1,234,567',
      'The email will say: "₦1,500,000", by 2026-12-29.',
    ]) {
      expect(keepReference(text, ada), text).toBe(text);
    }
  });
});
