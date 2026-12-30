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

/** For ids, which hold long numbers of their own. */
export const hideOwnContact = (text: string, contact: Contact) =>
  mentionsContact(text, contact) || /\S@\S/.test(plainText(text)) ? HIDDEN_TEXT : text;

export const hideName = (name: string, contact: Contact) =>
  mentionsContact(name, contact) || holdsContactDetails(name) ? HIDDEN_NAME : name;

/*
 * What follows is stricter. It is for pictures, the kept form and the history, which are passed on or
 * stay for months, so they would rather hide too much.
 */

/** For text that belongs to no customer in particular. */
export const NOBODY: Contact = { email: '', address: '' };
/** Stands after the change where both sides are hidden, so that the change itself is still seen. */
export const HIDDEN_CHANGE = 'Changed, hidden: contact details';
export const isHidden = (text: string) => text.includes(HIDDEN_TEXT) || text.includes(HIDDEN_CHANGE);

/** One spelling for each word that people shorten. */
const SHORT_FORMS: Record<string, string> = {
  rd: 'road', st: 'street', str: 'street', ave: 'avenue', av: 'avenue', cres: 'crescent',
  cl: 'close', dr: 'drive', ln: 'lane', blvd: 'boulevard', expy: 'expressway', est: 'estate',
};
const STREET_WORDS = new Set([
  'road', 'street', 'avenue', 'crescent', 'close', 'drive', 'lane', 'boulevard', 'expressway',
  'estate', 'way', 'court', 'house', 'plaza', 'mall', 'tower', 'towers', 'building', 'complex',
  'gardens', 'terrace', 'highway', 'junction', 'roundabout', 'layout', 'quarters', 'hostel',
]);
/** An address may describe the place instead of numbering it. */
const PLACE_WORDS = new Set(['opposite', 'opp', 'behind', 'beside', 'near', 'off', 'after', 'before']);
/** Less than this, such as "1 a", also stands in ordinary text. */
const MIN_PLACE = 5;

/** Words without case, accents or punctuation. "No. 12" is the same as "12". */
const plainWords = (text: string): string[] =>
  plainText(text)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => SHORT_FORMS[word] ?? word)
    .filter((word, i, all) => !(/^(?:no|number)$/.test(word) && /^\p{N}/u.test(all[i + 1] ?? '')));

const isNumber = (word: string) => /^\p{N}/u.test(word);
/** Longer numbers are postal codes, which stand beside a town. */
const HOUSE_NUMBER_RE = /^\p{N}{1,4}\p{L}?$/u;

/** The parts of an address, by comma or line. A number on its own belongs to the part after it. */
function partsOf(address: string): string[][] {
  const parts: string[][] = [];
  let numbers: string[] = [];
  for (const part of address.split(/[,;\r\n]+/).map(plainWords)) {
    if (part.every(isNumber)) numbers.push(...part);
    else {
      parts.push([...numbers, ...part]);
      numbers = [];
    }
  }
  return parts;
}

/** The pieces of an address that lead to a door or a street. A town or state alone does not. */
function placesIn(address: string): string[] {
  const places = partsOf(address).flatMap((found) => {
    const whole = found.some(
      (word, i) => isNumber(word) || STREET_WORDS.has(word) || (i === 0 && PLACE_WORDS.has(word))
    );
    // In an address without commas the street stands among other words.
    let start = 0;
    const within = found.flatMap((word, i) => {
      if (isNumber(word)) {
        start = i + 1;
        const next = found[i + 1];
        return next && !isNumber(next) ? [[word, next]] : [];
      }
      if (!STREET_WORDS.has(word)) return [];
      const street = found.slice(start, i + 1);
      start = i + 1;
      return street.length > 1 ? [street] : [];
    });
    // "12 Marina" names a street without saying so.
    const street = HOUSE_NUMBER_RE.test(found[0]) ? found.filter((word) => !isNumber(word)) : [];
    return [...(whole ? [found] : []), street, ...within];
  });
  return places
    .filter((place) => place.some((word) => /^\p{L}/u.test(word)))
    .map((place) => place.join(''))
    .filter((place) => place.length >= MIN_PLACE);
}

/** Links that open a chat, a call or an email with someone. */
const CONTACT_LINK_RE =
  /\b(?:tel|mailto|sms|smsto|callto|facetime|whatsapp|viber|tg|sgnl):|\b(?:wa\.me|whatsapp\.com|wa\.link|t\.me|telegram\.me|signal\.me|m\.me|viber\.com)(?![\w-])/i;

/** A link can write any character as a code, such as %40 for @. */
function decoded(text: string): string {
  return plainText(text).replace(/(?:%[0-9a-f]{2})+/gi, (codes) => {
    try {
      return decodeURIComponent(codes);
    } catch {
      return codes;
    }
  });
}

/** Any email, whole mobile number or contact link, and this customer's details, even in part. */
function holdsReachable(text: string, contact: Contact): boolean {
  const plain = decoded(text);
  // Without its first zero, as it stands after a country code.
  const phone = digits(contact.phone ?? '').slice(-MIN_MOBILE_DIGITS);
  const joined = plainWords(plain).join('');
  return (
    /\S@\S/.test(plain) ||
    CONTACT_LINK_RE.test(plain) ||
    MOBILE_RE.test(plain) ||
    // In a link, a number before the slash does not belong to the one after it.
    plain.split(/[/?&=#]/).some((piece) => MOBILE_RE.test(piece)) ||
    mentionsContact(plain, contact) ||
    (phone.length === MIN_MOBILE_DIGITS && digits(plain).includes(phone)) ||
    placesIn(contact.address).some((place) => joined.includes(place))
  );
}

/** Any text that people type. */
export const keepText = (text: string, contact = NOBODY) =>
  holdsReachable(text, contact) || holdsAnyContact(text) ? HIDDEN_TEXT : text;

/** Tracking numbers and links, and our own sentences around checked text: they hold long numbers. */
export const keepReference = (text: string, contact = NOBODY) =>
  holdsReachable(text, contact) ? HIDDEN_TEXT : text;

export const keepName = (name: string, contact = NOBODY) =>
  holdsReachable(name, contact) || holdsContactDetails(name) ? HIDDEN_NAME : name;
