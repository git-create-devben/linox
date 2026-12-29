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

/** An instant in Lagos, as 29 Dec 2026, 11:15. */
export function showTime(instant: string): string {
  const time = Date.parse(instant);
  if (Number.isNaN(time)) return 'unknown time';
  const [day, clock] = lagosDateTime(new Date(time)).split(' ');
  return `${showDay(day)}, ${clock}`;
}

export const count = (amount: number, one: string, many = `${one}s`) =>
  `${amount} ${amount === 1 ? one : many}`;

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
      if (result.items.some((item) => !item.ok)) return words('warn', 'Not everything was saved');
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

const ASK_AGAIN = 'If you still want it, ask for it again in the chat.';

/** `timeIsUp` means that it expired while on screen, which only the clock here says. */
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
            tone: 'plain',
            title: 'Expired',
            text: `The time to save this change is over. ${ASK_AGAIN}`,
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
        text: `This change was not saved in time. Nothing was saved. ${ASK_AGAIN}`,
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

const ORDER_FIELDS: Field<OrderPreview>[] = [
  ['Stage', (order) => stageLabel(order.status)],
  ['Delivery by', (order) => showDay(order.estimatedDelivery)],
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
