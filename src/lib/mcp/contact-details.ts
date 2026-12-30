/** Keeps a customer's email, phone and address out of previews and history. */
import { HIDDEN_NAME, holdsContactDetails, plainText } from '@/lib/admin-actions/orders';

export interface Contact {
  email: string;
  phone?: string;
  address: string;
}

/** An old order may lack an email or address, whatever the types say. */
export const contactOf = ({ email, phone, address }: Contact): Contact => ({
  email: email ?? '',
  phone,
  address: address ?? '',
});

export const HIDDEN_TEXT = 'Hidden: contact details';
/** Shorter addresses, such as a city alone, also appear in ordinary notes. */
const MIN_ADDRESS = 6;
const MIN_PHONE_DIGITS = 7;

const words = (text: string) => plainText(text).toLowerCase().replace(/\s+/g, ' ').trim();
const digits = (text: string) => plainText(text).replace(/\P{Nd}/gu, '');

/** Does the text repeat this customer's own email, phone or address? */
export function mentionsContact(text: string, contact: Contact): boolean {
  const said = words(text);
  const email = words(contact.email);
  const address = words(contact.address);
  const phone = digits(contact.phone ?? '');
  return (
    (email !== '' && said.includes(email)) ||
    (address.length >= MIN_ADDRESS && said.includes(address)) ||
    (phone.length >= MIN_PHONE_DIGITS && digits(text).includes(phone))
  );
}

/** Marks people put between the digits of a phone number. */
const MARKS = '[\\s.\\u2212\\p{Pd}\\p{Ps}\\p{Pe}/_·*|]*';
/**
 * A whole Nigerian mobile number, looked for first because it can be written to look like a date:
 * 08-03-2012 345. A comma ends a date, so it does not count as a mark here. Marks and digits never
 * overlap, and no two runs of marks touch, so a long text cannot make this slow.
 */
const MOBILE_RE = new RegExp(
  `(?<!\\p{Nd}[-./]?)(?:(?:0${MARKS}0${MARKS})?2${MARKS}3${MARKS}4${MARKS}(?:0${MARKS})?|0${MARKS})` +
    `[789](?:${MARKS}\\p{Nd}){9}(?![-./]?\\p{Nd})`,
  'u'
);

/** Ends each pattern below, so that it only matches a whole number. */
const ENDS = '(?![-.,/]?\\d)';
/** Year first, or day and month in either order before the year. */
const DATE =
  '(?<!\\d[-./]?)(?:20\\d{2}-[01]\\d-[0-3]\\d|[0-3]?\\d(?<mark>[-./])[0-3]?\\d\\k<mark>20\\d{2})';
const DATE_OR_ORDER_RE = new RegExp(`(?:${DATE}|LNX-\\d{4}-\\d{6})${ENDS}`, 'gi');
const AMOUNT_RE = new RegExp(
  `(?:₦|\\bNGN) ?(?:[1-9]\\d{0,2}(?:,\\d{3}){1,3}|[1-9]\\d{0,8})(?:\\.\\d{1,2})?${ENDS}`,
  'gi'
);
/** Digits that go on after an amount, across the marks people put inside phone numbers. */
const MORE_DIGITS_RE = /^(?:[\s.\u2212\p{Pd}\p{Ps}\p{Pe}/_,·*|]*\p{Nd})+/u;
/** Fewer digits than this after a naira sign are an amount and a count, such as "₦1500000 - 2". */
const MIN_MOBILE_DIGITS = 10;

/**
 * Dates, order numbers and naira amounts are long numbers, but not phone numbers. Each must be a
 * whole number: a phone number can begin like any of them.
 */
function withoutStoreNumbers(text: string): string {
  const plain = plainText(text);
  return plain.replace(DATE_OR_ORDER_RE, ' ').replace(AMOUNT_RE, (amount, at: number, whole) => {
    const more = MORE_DIGITS_RE.exec(String(whole).slice(at + amount.length))?.[0] ?? '';
    return digits(amount + more).length >= MIN_MOBILE_DIGITS && more ? amount : ' ';
  });
}

/** Anyone's email or phone in a sentence that may also hold dates, order numbers and amounts. */
export const holdsAnyContact = (text: string) =>
  MOBILE_RE.test(plainText(text)) || holdsContactDetails(withoutStoreNumbers(text));

export const hideContact = (text: string, contact: Contact) =>
  mentionsContact(text, contact) || holdsAnyContact(text)
    ? HIDDEN_TEXT
    : text;

/** For ids and links, which hold long numbers of their own. */
export const hideOwnContact = (text: string, contact: Contact) =>
  mentionsContact(text, contact) || /\S@\S/.test(plainText(text)) ? HIDDEN_TEXT : text;

export const hideName = (name: string, contact: Contact) =>
  mentionsContact(name, contact) || holdsContactDetails(name) ? HIDDEN_NAME : name;
