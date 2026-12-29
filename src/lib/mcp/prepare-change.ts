/** Works out what a change would do, in the form a person approves. Writes nothing. */
import { AdminActionError } from '@/lib/admin-actions/errors';
import {
  holdsContactDetails,
  previewOfflineOrder,
  previewOrderChange,
  previewOrderMessage,
} from '@/lib/admin-actions/orders';
import type { OrderDetail } from '@/lib/admin-actions/orders';
import { previewProductEdits } from '@/lib/admin-actions/products';
import type { ProductDiff, ProductEdit } from '@/lib/admin-actions/products';
import { addDays, lagosDay } from '@/lib/lagos-time';
import { hideContact, hideName, hideOwnContact, mentionsContact } from '@/lib/mcp/contact-details';
import type { Contact } from '@/lib/mcp/contact-details';
import type { Change, OrderPreview, ProposalView } from '@/lib/mcp/proposals';
import { quote } from '@/lib/mcp/views';
import { formatMoney } from '@/lib/money';
import type { CreateOrderInput } from '@/lib/orders-store';
import { ORDER_STAGES } from '@/types/orders';

const MAX_TIMELINE = 20;
const DEFAULT_DELIVERY_DAYS = 5;
const NAMES_IN_SUMMARY = 5;

type ChangeOf<Type extends Change['type']> = Extract<Change, { type: Type }>;

export interface PreparedChange {
  change: Change;
  emailsCustomer: boolean;
  preview: ProposalView['preview'];
  actionLabel: string;
  notes: string[];
  /** For the history: what was asked for, with no customer text. */
  summary: string;
  before: unknown;
  after: unknown;
}

const UPDATE_LABELS: Record<string, string> = {
  price: 'Save price',
  discountPct: 'Save discount',
  pieces: 'Save stock',
  sizes: 'Save sizes',
  soldOut: 'Save stock',
  hidden: 'Save visibility',
};

function productLabel(edits: ProductEdit[], total: number): string {
  const deleted = edits.filter((edit) => edit.action === 'delete').length;
  const many = total > 1 ? ` for ${total} products` : '';
  if (deleted === edits.length) return deleted > 1 ? `Delete ${deleted} products` : 'Delete product';
  if (deleted > 0) return `Save changes and delete ${deleted} product${deleted > 1 ? 's' : ''}`;
  const labels = new Set(
    edits.flatMap((edit) =>
      Object.entries(edit)
        .filter(([field, value]) => field in UPDATE_LABELS && value !== undefined)
        .map(([field]) => UPDATE_LABELS[field])
    )
  );
  const [only] = labels;
  return `${labels.size === 1 ? only : 'Save changes'}${many}`;
}

function nameSome(diffs: ProductDiff[]): string {
  const names = diffs.slice(0, NAMES_IN_SUMMARY).map((diff) => quote(diff.name));
  const more = diffs.length - names.length;
  return `${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
}

async function prepareProducts({ edits }: ChangeOf<'products'>): Promise<PreparedChange> {
  const diffs = await previewProductEdits(edits);
  const linked = diffs.filter((diff) => diff.linked);
  const deleted = diffs.filter((diff) => !diff.after);
  return {
    change: {
      type: 'products',
      edits,
      expected: Object.fromEntries(diffs.map((diff) => [diff.id, diff.fingerprint])),
    },
    emailsCustomer: false,
    preview: { type: 'products', diffs },
    actionLabel: productLabel(edits, diffs.length),
    notes: [
      ...(linked.length > 0
        ? [`Linked products share a price, so these change too: ${linked.map((diff) => quote(diff.name)).join(', ')}.`]
        : []),
      ...(deleted.length > 0 ? ['A deleted product cannot be brought back.'] : []),
    ],
    summary: `${productLabel(edits, diffs.length)}: ${nameSome(diffs)}.`,
    before: diffs.map((diff) => diff.before),
    after: diffs.flatMap((diff) => diff.after ?? []),
  };
}

const contactOf = ({ email, phone, address }: Contact): Contact => ({ email, phone, address });

/**
 * One side of an order preview. Text already on the order may repeat the customer's contact
 * details, so it is checked. What this change adds is shown as it will be saved.
 */
function toPreview(order: OrderDetail, existing: OrderDetail): OrderPreview {
  const contact = contactOf(existing);
  const { email: _email, phone: _phone, address: _address, messages: _messages, ...rest } = order;
  const known = new Set(existing.timeline.map((event) => event.id));
  return {
    ...rest,
    customerName: hideName(order.customerName, contact),
    items: order.items.map((item) => ({
      ...item,
      id: hideOwnContact(item.id, contact),
      size: item.size && hideContact(item.size, contact),
    })),
    timeline: order.timeline.slice(-MAX_TIMELINE).map((event) =>
      known.has(event.id)
        ? { ...event, title: hideContact(event.title, contact), note: event.note && hideContact(event.note, contact) }
        : event
    ),
  };
}

/** The same preview for the history, where nothing may hold contact details, new text included. */
function toHistory(preview: OrderPreview, contact: Contact) {
  const { carrier, trackingNumber, trackingUrl } = preview;
  return {
    ...preview,
    items: preview.items.map(({ id: _id, ...item }) => item),
    carrier: carrier && hideContact(carrier, contact),
    trackingNumber: trackingNumber && hideOwnContact(trackingNumber, contact),
    trackingUrl: trackingUrl && hideOwnContact(trackingUrl, contact),
    timeline: preview.timeline.map((event) => ({
      ...event,
      note: event.note && hideContact(event.note, contact),
    })),
  };
}

const longTimeline = (order: OrderDetail) =>
  order.timeline.length > MAX_TIMELINE
    ? [`Showing the newest ${MAX_TIMELINE} of ${order.timeline.length} history entries.`]
    : [];

async function prepareOrder({ id, patch }: ChangeOf<'order'>): Promise<PreparedChange> {
  if (patch.notifyCustomerOnExtend !== undefined) {
    // It would add a message that this preview does not show.
    throw new AdminActionError('UNSUPPORTED_EDIT', 'Send the customer a message instead.');
  }
  const { before: was, after: next, emailsCustomer } = await previewOrderChange(id, patch);
  const [before, after] = [toPreview(was, was), toPreview(next, was)];
  const stage = ORDER_STAGES.find(({ key }) => key === next.status)?.shortLabel.toLowerCase();
  const actionLabel =
    was.status === next.status
      ? 'Save order'
      : `Mark as ${stage}${emailsCustomer ? ' and email customer' : ''}`;
  return {
    change: { type: 'order', id, patch, expectedUpdatedAt: was.updatedAt },
    emailsCustomer,
    preview: { type: 'order', before, after },
    actionLabel,
    notes: [
      emailsCustomer
        ? 'The customer will be emailed when this is saved.'
        : 'The customer will not be emailed.',
      ...longTimeline(next),
    ],
    summary: `${actionLabel}: order ${was.orderNumber}.`,
    before: toHistory(before, contactOf(was)),
    after: toHistory(after, contactOf(was)),
  };
}

async function prepareMessage({ id, message }: ChangeOf<'message'>): Promise<PreparedChange> {
  const planned = await previewOrderMessage(id, message);
  const { before: was, after: next, emailsCustomer } = planned;
  const [before, after] = [toPreview(was, was), toPreview(next, was)];
  const { title, body, kind } = planned.message;
  const contact = contactOf(was);
  const actionLabel = emailsCustomer ? 'Send message and email customer' : 'Post message';
  return {
    change: { type: 'message', id, message, expectedUpdatedAt: was.updatedAt },
    emailsCustomer,
    preview: { type: 'message', before, after, title, body },
    actionLabel,
    notes: [
      `Message type: ${kind}. The customer sees it on their order page.`,
      emailsCustomer
        ? 'The customer will be emailed this message when it is saved.'
        : 'The customer will not be emailed: the order has no email address.',
      ...longTimeline(next),
    ],
    summary: `${actionLabel}: order ${was.orderNumber}.`,
    before: toHistory(before, contact),
    after: {
      ...toHistory(after, contact),
      message: { title: hideContact(title, contact), body: hideContact(body, contact), kind },
    },
  };
}

/** Contact details are left out of what the AI reads back, so they may not hide in other fields. */
function assertContactKeptApart(input: CreateOrderInput, contact: Contact): void {
  const shown = [
    input.initialNote,
    ...input.items.flatMap(({ name, size, category }) => [name, size, category]),
  ];
  if (
    holdsContactDetails(input.customerName) ||
    [input.customerName, ...shown].some((text) => text && mentionsContact(text, contact))
  ) {
    throw new AdminActionError(
      'INVALID_ORDER',
      'Give the email, phone and address only in their own fields, not in the name, note or items.'
    );
  }
}

function prepareOfflineOrder({ input: asked }: ChangeOf<'offline-order'>): PreparedChange {
  // Only fields the preview accounts for. The date is fixed now, so a late approval keeps it.
  const wanted: CreateOrderInput = {
    userId: null,
    customerName: asked.customerName,
    customerEmail: asked.customerEmail,
    customerPhone: asked.customerPhone,
    shippingAddress: asked.shippingAddress,
    items: asked.items,
    estimatedDelivery:
      asked.estimatedDelivery ?? addDays(lagosDay(new Date()), DEFAULT_DELIVERY_DAYS),
    initialNote: asked.initialNote,
    discountNaira: asked.discountNaira,
  };
  const order = previewOfflineOrder(wanted);
  const input: CreateOrderInput = {
    ...wanted,
    customerName: order.customerName,
    customerEmail: order.email,
    customerPhone: order.phone,
    shippingAddress: order.address,
    items: order.items,
    initialNote: order.timeline[0]?.note,
  };
  const contact = contactOf(order);
  assertContactKeptApart(input, contact);
  const { customerName, items, total } = order;
  return {
    change: { type: 'offline-order', input },
    emailsCustomer: false,
    preview: { type: 'offline-order', customerName, items, total },
    actionLabel: 'Log paid order',
    notes: [
      'The order will be recorded as already paid. Stock will not be reduced.',
      'The customer will not be emailed.',
      `Given but not shown here: ${contact.phone ? 'email, phone and address' : 'email and address. No phone was given'}. Check them before approving.`,
      `Delivery by ${order.estimatedDelivery}.`,
      `Note the customer sees on the order: ${quote(input.initialNote)}`,
      ...(input.discountNaira ? [`Discount taken off: ${formatMoney(input.discountNaira)}.`] : []),
    ],
    summary: `Log paid order: ${formatMoney(total)}.`,
    before: null,
    after: {
      customerName,
      total,
      items: items.map(({ id: _id, ...item }) => ({
        ...item,
        name: hideContact(item.name, contact),
        size: item.size && hideContact(item.size, contact),
        category: item.category && hideContact(item.category, contact),
      })),
    },
  };
}

export async function prepareChange(change: Change): Promise<PreparedChange> {
  switch (change.type) {
    case 'products':
      return prepareProducts(change);
    case 'order':
      return prepareOrder(change);
    case 'message':
      return prepareMessage(change);
    case 'offline-order':
      return prepareOfflineOrder(change);
  }
}
