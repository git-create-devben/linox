/**
 * The form of a change that pictures show and that stays once it is settled, in the proposal and in
 * the history. It never holds contact details, nor the text of any message or note about an order, and
 * still says which values changed. Applying it twice changes nothing more.
 */
import type { ProductDiff, ProductSummary } from '@/lib/admin-actions/products';
import { statusEmailLines } from '@/lib/email/order-email-templates';
import {
  HIDDEN_CHANGE,
  HIDDEN_TEXT,
  holdsContactInPath,
  isHidden,
  keepCarrier,
  keepName,
  keepReference,
  keepText,
  NOBODY,
} from '@/lib/mcp/contact-details';
import type { Contact } from '@/lib/mcp/contact-details';
import type { OrderPreview, ResultView } from '@/lib/mcp/proposals';
import type { PhotoCrop } from '@/lib/photo-crop';
import { ORDER_STAGES } from '@/types/orders';
import type { OrderItem, OrderTimelineEvent } from '@/types/orders';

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

interface Pictured {
  name: string;
  imageUrl?: string;
  crop?: PhotoCrop;
}
function withoutPhoto<T extends Pictured>(from: T): T {
  const { imageUrl: _imageUrl, crop: _crop, ...rest } = from;
  return rest as T;
}
/** The address of a photo is often made from a name. Without the photo, no other takes its place. */
function keepPhoto<T extends Pictured>(from: T, contact = NOBODY): T {
  const address = from.imageUrl || from.crop?.sheet;
  if (!address) return from;
  const isShown = !isHidden(keepText(from.name, contact)) && !holdsContactInPath(address, contact);
  return isShown ? from : withoutPhoto(from);
}

/** Empty if it may not be kept. A kept id is for reading only: nothing is found or saved by it. */
const keepId = (id: string) => (holdsContactInPath(id) ? '' : id);

/** An id and a photo go on holding an old name after the product has a new one. */
function keepSource<T extends Pictured & { id: string }>(from: T, names: string[]): T {
  const isHiding = names.some((name) => isHidden(keepText(name)));
  return isHiding ? { ...withoutPhoto(from), id: '' } : { ...keepPhoto(from), id: keepId(from.id) };
}

/** `names` are all the names of the product, old and new. */
function keepProducts(
  before: ProductSummary,
  after: ProductSummary,
  names = [before.name, after.name]
): [ProductSummary, ProductSummary] {
  const [name, nextName] = keepBoth(before.name, after.name, keepText);
  const [places, nextPlaces] = keepLists(before.places, after.places);
  const [sizes, nextSizes] = keepLists(before.sizes, after.sizes);
  const [off, nextOff] = keepLists(before.offSizes ?? [], after.offSizes ?? []);
  return [
    {
      ...keepSource(before, names),
      name,
      places,
      sizes,
      ...(before.offSizes && { offSizes: off }),
    },
    {
      ...keepSource(after, names),
      name: nextName,
      places: nextPlaces,
      sizes: nextSizes,
      ...(after.offSizes && { offSizes: nextOff }),
    },
  ];
}

export const keepProduct = (product: ProductSummary): ProductSummary =>
  keepProducts(product, product)[0];

export function keepDiff(diff: ProductDiff): ProductDiff {
  const next = diff.after ?? diff.before;
  const names = [diff.name, diff.before.name, next.name];
  const [before, after] = keepProducts(diff.before, next, names);
  return {
    ...keepSource(diff, names),
    name: keepText(diff.name),
    before,
    after: diff.after && after,
  };
}

export const keepItems = (items: OrderItem[], contact: Contact): OrderItem[] =>
  items.map((item) => ({
    ...keepPhoto(item, contact),
    id: '',
    name: keepText(item.name, contact),
    size: item.size && keepText(item.size, contact),
    category: item.category && keepText(item.category, contact),
  }));

/** Stands for a message, before and after it is saved. */
export const KEPT_MESSAGE = {
  title: 'Message',
  body: 'The LINØX page of the order has this text once it is saved.',
};
const OLD_NOTE = 'Note: on the LINØX page of the order.';
const ADDED_NOTE = 'Note: added. The LINØX page of the order has it once it is saved.';
/** The titles the store itself writes, apart from the names of the stages. */
const STORE_TITLES = ['Order Confirmed', 'Delivery Estimate Updated'];

/** People type notes freely, so none is kept. In its place stands where it can be read. */
function keepEvent(event: OrderTimelineEvent, isAdded: boolean): OrderTimelineEvent {
  const stage = ORDER_STAGES.find(({ key }) => key === event.status)?.label ?? 'Order Updated';
  return {
    ...event,
    title: STORE_TITLES.includes(event.title) ? event.title : stage,
    note: event.note && (isAdded ? ADDED_NOTE : OLD_NOTE),
  };
}

/** One side of an order, apart from the courier. `known` holds the events from before the change. */
const keepOrder = (order: OrderPreview, known: Set<string>, contact: Contact): OrderPreview => ({
  ...order,
  customerName: order.customerName && keepName(order.customerName, contact),
  items: keepItems(order.items, contact),
  stockShortage: order.stockShortage?.map((entry) => ({
    ...entry,
    name: keepText(entry.name, contact),
  })),
  timeline: order.timeline.map((event) => keepEvent(event, !known.has(event.id))),
});

export function keepOrders(
  before: OrderPreview,
  after: OrderPreview,
  contact = NOBODY
): [OrderPreview, OrderPreview] {
  const known = new Set(before.timeline.map(({ id }) => id));
  const courier: Hide = (value) => keepCarrier(value, contact);
  const reference: Hide = (value) => keepReference(value, contact);
  const [carrier, nextCarrier] = keepBoth(before.carrier, after.carrier, courier);
  const [number, nextNumber] = keepBoth(before.trackingNumber, after.trackingNumber, reference);
  const [url, nextUrl] = keepBoth(before.trackingUrl, after.trackingUrl, reference);
  return [
    { ...keepOrder(before, known, contact), carrier, trackingNumber: number, trackingUrl: url },
    { ...keepOrder(after, known, contact), carrier: nextCarrier, trackingNumber: nextNumber, trackingUrl: nextUrl },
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

/** The reason for a refusal may name the id of a product. */
const keepReason = (text: string) => (holdsContactInPath(text) ? HIDDEN_TEXT : keepText(text));

export const keepResult = (result: ResultView): ResultView => ({
  ...result,
  summary: keepReason(result.summary),
  items: result.items.map((item) => ({
    ...item,
    name: keepText(item.name),
    ...(item.error ? { error: keepReason(item.error) } : {}),
  })),
});
