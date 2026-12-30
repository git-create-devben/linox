/**
 * The form of a change that pictures show and that stays once it is settled, in the proposal and in
 * the history. It never holds contact details, and still says which values changed. Applying it twice
 * changes nothing more.
 */
import type { ProductDiff, ProductSummary } from '@/lib/admin-actions/products';
import { statusEmailLines } from '@/lib/email/order-email-templates';
import {
  HIDDEN_CHANGE,
  HIDDEN_TEXT,
  isHidden,
  keepName,
  keepReference,
  keepText,
  NOBODY,
} from '@/lib/mcp/contact-details';
import type { Contact } from '@/lib/mcp/contact-details';
import type { OrderPreview, ResultView } from '@/lib/mcp/proposals';

type Hide = (text: string) => string;

/** Both sides of one value. Whether it changed is decided before anything is hidden. */
function keepBoth<T extends string | null | undefined>(before: T, after: T, hide: Hide): [T, T] {
  const shown = (text: T) => (text ? hide(text) : text) as T;
  const [was, now] = [shown(before), shown(after)];
  return [was, before !== after && was === now ? (HIDDEN_CHANGE as T) : now];
}

/** Checked one by one: a row of shoe sizes together looks like a phone number. */
function keepLists(before: string[], after: string[]): [string[], string[]] {
  const [was, now] = [before, after].map((list) => list.map((text) => keepText(text)));
  const isSame = was.length === now.length && was.every((text, i) => text === now[i]);
  const at = isSame ? before.findIndex((text, i) => text !== after[i]) : -1;
  return [was, at < 0 ? now : now.map((text, i) => (i === at ? HIDDEN_CHANGE : text))];
}

function keepProducts(
  before: ProductSummary,
  after: ProductSummary
): [ProductSummary, ProductSummary] {
  const [name, nextName] = keepBoth(before.name, after.name, keepText);
  const [places, nextPlaces] = keepLists(before.places, after.places);
  const [sizes, nextSizes] = keepLists(before.sizes, after.sizes);
  const [off, nextOff] = keepLists(before.offSizes ?? [], after.offSizes ?? []);
  return [
    { ...before, name, places, sizes, ...(before.offSizes && { offSizes: off }) },
    { ...after, name: nextName, places: nextPlaces, sizes: nextSizes, ...(after.offSizes && { offSizes: nextOff }) },
  ];
}

export const keepProduct = (product: ProductSummary): ProductSummary =>
  keepProducts(product, product)[0];

export function keepDiff(diff: ProductDiff): ProductDiff {
  const [before, after] = keepProducts(diff.before, diff.after ?? diff.before);
  return { ...diff, name: keepText(diff.name), before, after: diff.after && after };
}

/** One side of an order, apart from the courier. */
const keepOrder = (order: OrderPreview, contact: Contact): OrderPreview => ({
  ...order,
  customerName: order.customerName && keepName(order.customerName, contact),
  items: order.items.map((item) => ({
    ...item,
    id: '',
    name: keepText(item.name, contact),
    size: item.size && keepText(item.size, contact),
    category: item.category && keepText(item.category, contact),
  })),
  stockShortage: order.stockShortage?.map((entry) => ({
    ...entry,
    name: keepText(entry.name, contact),
  })),
  timeline: order.timeline.map((event) => ({
    ...event,
    title: keepText(event.title, contact),
    note: event.note && keepText(event.note, contact),
  })),
});

export function keepOrders(
  before: OrderPreview,
  after: OrderPreview,
  contact = NOBODY
): [OrderPreview, OrderPreview] {
  const text: Hide = (value) => keepText(value, contact);
  const reference: Hide = (value) => keepReference(value, contact);
  const [carrier, nextCarrier] = keepBoth(before.carrier, after.carrier, text);
  const [number, nextNumber] = keepBoth(before.trackingNumber, after.trackingNumber, reference);
  const [url, nextUrl] = keepBoth(before.trackingUrl, after.trackingUrl, reference);
  return [
    { ...keepOrder(before, contact), carrier, trackingNumber: number, trackingUrl: url },
    { ...keepOrder(after, contact), carrier: nextCarrier, trackingNumber: nextNumber, trackingUrl: nextUrl },
  ];
}

/** The lines of the stage email, from a kept order. A hidden link is no link, but is still named. */
export function keptEmailLines(order: OrderPreview): string[] {
  const plain = <T extends string | null | undefined>(text: T) =>
    text && isHidden(text) ? HIDDEN_TEXT : text;
  const { carrier, link, delivery } = statusEmailLines({
    ...order,
    carrier: plain(order.carrier),
    trackingNumber: plain(order.trackingNumber),
  });
  const hiddenLink = order.trackingUrl && isHidden(order.trackingUrl);
  return [carrier, hiddenLink ? `Carrier tracking: ${HIDDEN_TEXT}` : link, delivery].filter(Boolean);
}

export const keepResult = (result: ResultView): ResultView => ({
  ...result,
  summary: keepText(result.summary),
  items: result.items.map((item) => ({
    ...item,
    name: keepText(item.name),
    ...(item.error ? { error: keepText(item.error) } : {}),
  })),
});
