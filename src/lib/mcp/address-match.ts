/** Compares a text with a customer's address, by whole words. Nothing here guesses what a word means. */
import { plainText } from '@/lib/admin-actions/orders';

/** Without case and accents. */
const plain = (text: string) =>
  plainText(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const wordsOf = (text: string) => plain(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Without spaces or marks, for comparing with an id or a file name. */
export const joinWords = (text: string) => wordsOf(text).join('');

/** Does the text share any word of three letters or more with the address? */
export function sharesWord(text: string, address: string): boolean {
  const longWords = (from: string) => plain(from).match(/\p{L}{3,}/gu) ?? [];
  const own = new Set(longWords(address));
  return longWords(text).some((word) => own.has(word));
}

/** Each number with the word after it, such as "12marina". */
const doorsOf = (words: string[]) =>
  words.slice(0, -1).flatMap((word, i) => (/^\p{N}/u.test(word) ? [word + words[i + 1]] : []));

/** Does the text hold a house number of the address, followed by the same next word? */
export function namesDoor(text: string, address: string): boolean {
  const words = wordsOf(text);
  // The words alone too, for "12Marina".
  const said = new Set([...words, ...doorsOf(words)]);
  return doorsOf(wordsOf(address)).some((door) => said.has(door));
}
