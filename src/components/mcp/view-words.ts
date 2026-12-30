/** The words and small rules behind the views. Plain code, so it also runs inside AI apps' cards. */
import type { ProductDiff, ProductSummary } from '@/lib/admin-actions/products';
import { isCalendarDay, lagosDateTime } from '@/lib/lagos-time';
import type { OrderPreview, ProposalView, ResultView } from '@/lib/mcp/proposals';
import { formatMoney, getDiscountedPrice } from '@/lib/money';
import { ORDER_STAGES } from '@/types/orders';
import type { OrderStatus } from '@/types/orders';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 2026-12-29 as 29 Dec 2026. Spelled out here so that server and browser always agree. */
export function showDay(day: string): string {
  if (!isCalendarDay(day)) return day;
  const [year, month, date] = day.split('-').map(Number);
  return `${date} ${MONTHS[month - 1]} ${year}`;
}

/** When an order arrives. Old orders may have no date. */
export const deliveryWords = ({ estimatedDelivery: day }: { estimatedDelivery?: string }) =>
  day ? `Delivery by ${showDay(day)}` : 'Delivery date not known';

/** An instant in Lagos, as 29 Dec 2026, 11:15. */
export function showTime(instant: string): string {
  const time = Date.parse(instant);
  if (Number.isNaN(time)) return 'unknown time';
  const [day, clock] = lagosDateTime(new Date(time)).split(' ');
  return `${showDay(day)}, ${clock}`;
}

export const count = (amount: number, one: string, many = `${one}s`) =>
  `${amount} ${amount === 1 ? one : many}`;

/** How much of a list is shown, in one line. */
export function shownWords(
  { total, first = 1 }: { total: number; first?: number },
  shown: number,
  thing: string
): string {
  if (shown === 0) return total > 0 ? `No ${thing}s on this page.` : `No ${thing}s to show.`;
  if (shown >= total) return count(total, thing);
  return first > 1
    ? `Showing ${first} to ${first + shown - 1} of ${total} ${thing}s.`
    : `Showing ${shown} of ${total} ${thing}s.`;
}

export const stageLabel = (status: OrderStatus) =>
  ORDER_STAGES.find(({ key }) => key === status)?.label ?? status;

export type Tone = 'ok' | 'warn' | 'bad' | 'plain';
export interface Words {
  tone: Tone;
  title: string;
  text: string;
}

/** What is known after an answer. The server's own summary is always the text. */
export function resultWords(result: ResultView): Words {
  const words = (tone: Tone, title: string): Words => ({ tone, title, text: result.summary });
  switch (result.status) {
    case 'applied':
      if (result.items.some(({ ok, unsure }) => !ok && !unsure)) {
        return words('warn', 'Not everything was saved');
      }
      if (result.items.some(({ ok }) => !ok)) return words('warn', 'Check before you try again');
      if (result.email === 'failed') return words('warn', 'Saved, but the email was not sent');
      return words('ok', 'Saved');
    case 'applying':
      return result.saving
        ? words('plain', 'Still saving')
        : words('warn', 'Check before you try again');
    case 'failed':
      return words('bad', 'Not saved');
    case 'cancelled':
      return words('plain', 'Cancelled');
    case 'expired':
      return words('plain', 'Expired');
    case 'pending':
      return words('plain', 'Not saved yet');
  }
}

/**
 * `timeIsUp` means that the time ran out while on screen. Only the clock here says so, and the
 * change may have been approved elsewhere, so this never advises asking for it again.
 */
export function proposalWords(
  proposal: Pick<ProposalView, 'status' | 'expiresAt'>,
  result: ResultView | null,
  timeIsUp = false
): Words {
  if (result) return resultWords(result);
  switch (proposal.status) {
    case 'pending':
      return timeIsUp
        ? {
            tone: 'warn',
            title: 'The time is up',
            text: 'This change can no longer be saved here. It may already be saved, so check the history or the order before you ask for it again.',
          }
        : {
            tone: 'plain',
            title: 'Waiting for your answer',
            text: `This change expires at ${showTime(proposal.expiresAt)}, Lagos time.`,
          };
    case 'expired':
      return {
        tone: 'plain',
        title: 'Expired',
        text: 'This change was not saved in time. Nothing was saved. If you still want it, ask for it again in the chat.',
      };
    case 'cancelled':
      return { tone: 'plain', title: 'Cancelled', text: 'Nothing was saved.' };
    case 'failed':
      return { tone: 'bad', title: 'Not saved', text: 'Nothing was saved.' };
    case 'applied':
      return { tone: 'ok', title: 'Saved', text: 'This change was saved.' };
    case 'applying':
      return {
        tone: 'warn',
        title: 'Check before you try again',
        text: 'This change was approved, but it is not known whether it was saved.',
      };
  }
}

/**
 * For a change that may be old, until the server has said how it stands. With `hasReview` the way
 * to the LINØX page works all the same, since that page asks the server itself.
 */
export function uncheckedWords(isChecking: boolean, hasReview = false): Words {
  if (isChecking) {
    return {
      tone: 'plain',
      title: 'Checking this change',
      text: hasReview
        ? 'You can open the LINØX page already. “Don’t save” works as soon as LINØX has answered.'
        : 'The buttons work as soon as LINØX has answered.',
    };
  }
  return {
    tone: 'warn',
    title: 'This change could not be checked',
    text: hasReview
      ? 'It may already be saved or cancelled. The LINØX page shows how it stands. “Don’t save” does not work yet.'
      : 'It may already be saved or cancelled, so the buttons do not work yet.',
  };
}

/** One value that changes, or several that belong together. */
export interface Change {
  label: string;
  before: string;
  after: string;
}
type Field<T> = [label: string, read: (from: T) => string];

const changed = <T>(fields: Field<T>[], before: T, after: T): Change[] =>
  fields
    .map(([label, read]) => ({ label, before: read(before), after: read(after) }))
    .filter((change) => change.before !== change.after);

const yesNo = (value: boolean) => (value ? 'Yes' : 'No');
const price = (amount: number) => (amount > 0 ? formatMoney(amount) : 'Not set');

export const shopperPrice = ({ price: full, discountPct }: ProductSummary) =>
  price(getDiscountedPrice(full, discountPct));
export const stockWords = ({ pieces }: ProductSummary) =>
  pieces === undefined ? 'Not counted' : count(pieces, 'piece');

const PRODUCT_FIELDS: Field<ProductSummary>[] = [
  ['Name', (product) => product.name],
  ['Price', (product) => price(product.price)],
  ['Discount', (product) => (product.discountPct > 0 ? `${product.discountPct}%` : 'None')],
  ['Stock', stockWords],
  ['Sizes', (product) => product.sizes.join(', ') || 'None'],
  ['Sizes turned off', (product) => product.offSizes?.join(', ') || 'None'],
  ['Sold out', (product) => yesNo(product.soldOut)],
  ['Hidden from shoppers', (product) => yesNo(product.hidden)],
  ['Shown in', (product) => product.places.join(', ') || 'Nowhere'],
];

export function productChanges(before: ProductSummary, after: ProductSummary): Change[] {
  const changes = changed(PRODUCT_FIELDS, before, after);
  // With a discount, the stored price is not what a shopper pays.
  return before.discountPct > 0 || after.discountPct > 0
    ? [...changes, ...changed([['Shoppers pay', shopperPrice]], before, after)]
    : changes;
}

/** For a change that none of the values above show. */
export const unseenChange = (before: ProductSummary, after: ProductSummary) =>
  before.imageUrl === after.imageUrl
    ? 'This changes details that this page does not show.'
    : 'The photo changes.';

const ORDER_FIELDS: Field<OrderPreview>[] = [
  ['Stage', (order) => stageLabel(order.status)],
  ['Delivery by', ({ estimatedDelivery: day }) => (day ? showDay(day) : 'Not known')],
  [
    'Earlier delivery date',
    ({ previousEstimatedDelivery: day }) => (day ? showDay(day) : 'None'),
  ],
  ['Marked as delayed', (order) => yesNo(order.deliveryExtended)],
  ['Late', (order) => yesNo(order.late)],
  ['Tracking', (order) => (order.trackingMode === 'carrier' ? 'Courier' : 'Manual')],
  ['Courier', (order) => order.carrier || 'None'],
  ['Tracking number', (order) => order.trackingNumber || 'None'],
  ['Tracking link', (order) => order.trackingUrl || 'None'],
];

export const orderChanges = (before: OrderPreview, after: OrderPreview) =>
  changed(ORDER_FIELDS, before, after);

/**
 * The flags of England, Scotland and Wales: a black flag, the region in invisible tag characters,
 * and an end tag. Only these three, since any other text in tags would be hidden text.
 */
const REGION_FLAG_RE = new RegExp(
  `\u{1f3f4}(?:${['gbeng', 'gbsct', 'gbwls']
    .map((region) =>
      [...region].map((char) => String.fromCodePoint(0xe0000 + char.charCodeAt(0))).join('')
    )
    .join('|')})\u{e007f}`,
  'gu'
);

/**
 * Characters that cannot be seen or that turn the direction of text, as `plainText` drops them. The
 * joiner and the variation selectors that ordinary emoji are made with do not count.
 */
export const holdsHiddenCharacters = (text: string) =>
  /(?![\u200d\ufe0e\ufe0f])\p{Default_Ignorable_Code_Point}/u.test(
    text.replace(REGION_FLAG_RE, ' ')
  );

/** An app chooses its own name, so the name may not close the quotes around it. */
export const quotable = (name: string) =>
  name.replace(
    /[\p{Quotation_Mark}\u02ba\u02dd\u02ee\u02f6\u05f4\u2033\u2036\u275d\u275e\u3003\u{1f676}-\u{1f678}]/gu,
    "'"
  );

/** Deletions come first, so that none can hide in a long list. */
export const deletionsFirst = (diffs: ProductDiff[]) => [
  ...diffs.filter((diff) => !diff.after),
  ...diffs.filter((diff) => diff.after),
];

/** How much a product change covers, in one line. */
export function describeReach(diffs: ProductDiff[]): string {
  const deleted = diffs.filter((diff) => !diff.after).length;
  const linked = diffs.filter((diff) => diff.after && diff.linked).length;
  const edited = diffs.length - deleted - linked;
  const parts = [
    deleted > 0 && `deletes ${count(deleted, 'product')}`,
    edited > 0 && `changes ${count(edited, 'product')}`,
    linked > 0 && `changes ${count(linked, 'more product')} through a shared price`,
  ];
  const line = parts.filter(Boolean).join(', ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/**
 * Let one answer through at a time, so a double press sends one request. It opens again only if the
 * answer fails: after one that works there is nothing left to press.
 */
export function createGate(): (run: () => Promise<void>) => Promise<void> | null {
  let locked = false;
  return (run) => {
    if (locked) return null;
    locked = true;
    return run().catch((err: unknown) => {
      locked = false;
      throw err;
    });
  };
}
