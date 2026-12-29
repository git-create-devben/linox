/** Keeps a customer's email, phone and address out of previews and history. */
import { HIDDEN_NAME, holdsContactDetails, plainText } from '@/lib/admin-actions/orders';

export interface Contact {
  email: string;
  phone?: string;
  address: string;
}

const HIDDEN_TEXT = 'Hidden: contact details';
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

/**
 * Dates, order numbers and naira amounts are long numbers, but not phone numbers. Each must be a
 * whole number: a phone number can begin like any of them.
 */
const STORE_NUMBER_RE = new RegExp(
  [
    '(?<!\\d[-./]?)20\\d{2}-[01]\\d-[0-3]\\d',
    'LNX-\\d{4}-\\d{6}',
    '(?:₦|\\bNGN) ?(?:[1-9]\\d{0,2}(?:,\\d{3}){1,3}|[1-9]\\d{0,8})(?:\\.\\d{1,2})?',
  ]
    .map((pattern) => `${pattern}(?![-.,/]?\\d)`)
    .join('|'),
  'gi'
);
const withoutStoreNumbers = (text: string) => plainText(text).replace(STORE_NUMBER_RE, ' ');

/** Anyone's email or phone in a sentence that may also hold dates, order numbers and amounts. */
export const holdsAnyContact = (text: string) => holdsContactDetails(withoutStoreNumbers(text));

export const hideContact = (text: string, contact: Contact) =>
  mentionsContact(text, contact) || holdsAnyContact(text)
    ? HIDDEN_TEXT
    : text;

/** For ids and links, which hold long numbers of their own. */
export const hideOwnContact = (text: string, contact: Contact) =>
  mentionsContact(text, contact) || /\S@\S/.test(plainText(text)) ? HIDDEN_TEXT : text;

export const hideName = (name: string, contact: Contact) =>
  mentionsContact(name, contact) || holdsContactDetails(name) ? HIDDEN_NAME : name;
