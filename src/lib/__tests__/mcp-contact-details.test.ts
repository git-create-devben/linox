import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HIDDEN_TEXT,
  holdsAnyContact,
  keepItemName,
  keepName,
  keepReference,
  keepText,
} from '@/lib/mcp/contact-details';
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

  it('hides a part of the address that names a house or a street', () => {
    for (const text of [
      'The rider is coming to 12 Marina Road, Lekki today.',
      'Left at 12, MARINA  road.',
      'He waits on Marina Rd',
      'No. 12 Marina-Road',
      '12 Marina, by the gate',
    ]) {
      expect(keepText(text, ada), text).toBe(HIDDEN_TEXT);
    }
    const cases: [string, string][] = [
      ['12 Marina Road Lekki Lagos', 'Come to 12 Marina Road'],
      ['12 Marina Road Lekki Lagos', 'Come to Marina Road'],
      ['Flat 4,\nRose House,\n7b Ọba Akran Ave', 'At flat 4'],
      ['Flat 4,\nRose House,\n7b Ọba Akran Ave', 'At Rose House'],
      ['Flat 4,\nRose House,\n7b Ọba Akran Ave', 'On Oba Akran Avenue'],
      ['No 5, Admiralty Way, Lekki', 'Near Admiralty Way'],
      ['12 Marina, Lagos', 'He waits on Marina'],
      ['12, Marina, Lagos', 'He waits on Marina'],
      ['Opposite Shoprite, Ikeja', 'He is opposite Shoprite'],
    ];
    for (const [address, text] of cases) expect(keepText(text, at(address)), text).toBe(HIDDEN_TEXT);
  });

  it('one distinctive word of the address is enough', () => {
    const odeku = '15 Adeola Odeku Street, Victoria Island, Lagos';
    const cases: [string, string][] = [
      [odeku, 'The rider waits at Adeola Odeku, Victoria Island.'],
      [odeku, 'Near ODÈKU Street'],
      ['12 Marina Road', 'He waits on Marina'],
      ['12 Marina Road Lekki Lagos', 'He waits on Marina'],
      ['Plot 1415 Adetokunbo Ademola Street, Wuse 2, Abuja', 'On Adetokunbo Ademola'],
      ['Silverbird Galleria, Ahmadu Bello Way', 'At Silverbird Galleria'],
      ['Silverbird Galleria, Ahmadu Bello Way', 'On Ahmadu Bello'],
      ['Room 12, Moremi Hall, Unilag', 'At Moremi Hall'],
      ['Room 12, Moremi Hall, Unilag', 'Room 12 is locked'],
      ['Rose House, Adeola Odeku, Victoria Island, Lagos', 'At Odeku'],
      ['12 Allen Avenue, Ikeja', 'Come to 12 Allen'],
      ['Block 7, Unity Estate, Lagos', 'At block 7'],
      ['Block 7, Unity Estate, Lagos', 'At Unity Estate'],
      ['12 Lagos Street, Yaba', 'On Lagos Street'],
      ['3 Ola Ayo, Yaba', 'By Ola Ayo'],
      ['Flat 3, Adeola Odeku', 'By Adeola Odeku'],
    ];
    for (const [address, text] of cases) {
      expect(keepText(text, at(address)), `${address}: ${text}`).toBe(HIDDEN_TEXT);
      expect(keepReference(text, at(address)), `${address}: ${text}`).toBe(HIDDEN_TEXT);
    }
    const plain: [string, string][] = [
      [odeku, 'Rider near Victoria Island'],
      [odeku, 'Your order is on the street, close to you.'],
      ['12 Allen Avenue, Ikeja, Lagos', 'Rider in Ikeja, Lagos'],
      ['12 Allen Avenue Ikeja Lagos', 'Rider in Ikeja, Lagos'],
      ['12 Allen Avenue, Lekki Phase 1, Lagos State, Nigeria', 'Rider in Lekki Phase 1, Lagos State'],
      ['Block 7, Unity Estate, Lagos', 'Out for delivery today. Please keep your phone on.'],
      ['5 Black Market Road, Aba', 'The black shirt was sent to the market today.'],
    ];
    for (const [address, text] of plain) expect(keepText(text, at(address)), `${address}: ${text}`).toBe(text);
  });

  it('a name that shares a word with the address stays, but not a way to the door', () => {
    const odeku = at('15 Adeola Odeku Street, Victoria Island, Lagos');
    expect(keepName('Adeola Odeku', odeku)).toBe('Adeola Odeku');
    expect(keepItemName('Marina Tee', ada)).toBe('Marina Tee');
    expect(keepName('Ada, 15 Adeola Odeku', odeku)).not.toContain('Odeku');
    expect(keepItemName('To Marina Road', ada)).toBe(HIDDEN_TEXT);
    expect(keepItemName('Ask 08099998888', ada)).toBe(HIDDEN_TEXT);
  });

  it('leaves a town, a state or an ordinary note alone', () => {
    for (const text of [
      'Out for delivery in Lagos.',
      'The rider is in Lekki, Lagos.',
      'It is on the road.',
      '12 pieces, packed in one box.',
      'Arrives 2026-12-29.',
    ]) {
      expect(keepText(text, ada), text).toBe(text);
    }
    expect(keepText('Arrives in Lagos', at('Lagos'))).toBe('Arrives in Lagos');
    expect(keepText('Arrives in Lagos', at('Ikeja, 101241 Lagos'))).toBe('Arrives in Lagos');
    expect(keepText('Any note', at(''))).toBe('Any note');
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
