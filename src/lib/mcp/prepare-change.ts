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
import { statusEmailLines } from '@/lib/email/order-email-templates';
import { messageEmailDelivery } from '@/lib/email/order-message-email-template';
import { addDays, lagosDay } from '@/lib/lagos-time';
import {
  contactOf,
  hideContact,
  hideName,
  hideOwnContact,
  HIDDEN_TEXT,
  holdsAnyContact,
  isHidden,
  keepName,
  keepReference,
  keepText,
  mentionsContact,
} from '@/lib/mcp/contact-details';
import type { Contact } from '@/lib/mcp/contact-details';
import { keepDiff, keepOrders, keptEmailLines } from '@/lib/mcp/kept-form';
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
  /** The same preview for keeping: no contact details, even in new text. */
  kept: KeptPreview;
}

export type KeptPreview = Pick<ProposalView, 'preview' | 'notes'>;

/** Before and after for the history, taken from the kept preview. */
export function historySides(preview: ProposalView['preview']): { before: unknown; after: unknown } {
  switch (preview.type) {
    case 'products':
      return {
        before: preview.diffs.map((diff) => diff.before),
        after: preview.diffs.flatMap((diff) => diff.after ?? []),
      };
    case 'order':
      return { before: preview.before, after: preview.after };
    case 'message': {
      const { before, after, title, body } = preview;
      return { before, after: { ...after, message: { title, body } } };
    }
    case 'offline-order': {
      const { customerName, items, total } = preview;
      return { before: null, after: { customerName, items, total } };
    }
  }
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

/** Kept notes are made of checked text. This looks at each whole line once more. */
const keepNotes = (notes: string[]) => notes.map((note) => keepReference(note));

function nameSome(diffs: ProductDiff[]): string {
  const names = diffs.slice(0, NAMES_IN_SUMMARY).map((diff) => quote(diff.name));
  const more = diffs.length - names.length;
  return `${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
}

const linkedNote = (linked: ProductDiff[]) =>
  `Linked products share a price, so these change too: ${linked.map((diff) => quote(diff.name)).join(', ')}.`;

/** For the history, from checked names. The whole line is checked again. */
function summarize(label: string, diffs: ProductDiff[]): string {
  const summary = `${label}: ${nameSome(diffs)}.`;
  if (keepReference(summary) !== summary) return `${label}. ${HIDDEN_TEXT}.`;
  const canLook = diffs.slice(0, NAMES_IN_SUMMARY).some(({ name, after }) => after && isHidden(name));
  return canLook ? `${summary} Hidden names are shown in Products.` : summary;
}

async function prepareProducts({ edits }: ChangeOf<'products'>): Promise<PreparedChange> {
  const diffs = await previewProductEdits(edits);
  const keptDiffs = diffs.map(keepDiff);
  const deleted = diffs.filter((diff) => !diff.after);
  const preview: ProposalView['preview'] = { type: 'products', diffs };
  const notesOn = (shown: ProductDiff[]) => {
    const linked = shown.filter((diff) => diff.linked);
    return [
      ...(linked.length > 0 ? [linkedNote(linked)] : []),
      ...(deleted.length > 0 ? ['A deleted product cannot be brought back.'] : []),
    ];
  };
  const actionLabel = productLabel(edits, diffs.length);
  return {
    change: {
      type: 'products',
      edits,
      expected: Object.fromEntries(diffs.map((diff) => [diff.id, diff.fingerprint])),
    },
    emailsCustomer: false,
    preview,
    actionLabel,
    notes: notesOn(diffs),
    summary: summarize(actionLabel, keptDiffs),
    kept: {
      preview: { type: 'products', diffs: keptDiffs },
      notes: keepNotes(notesOn(keptDiffs)),
    },
  };
}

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

/** What the stage email will carry, whether or not this change sets it. */
function emailNotes(after: OrderDetail, lines: string[]): string[] {
  const said = lines.length > 0 ? `The email will say: ${lines.map(quote).join(', ')}.` : '';
  return [
    'The customer will be emailed when this is saved.',
    [said, after.trackingNumber ? '' : 'It has no tracking number.'].filter(Boolean).join(' '),
  ];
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
  const contact = contactOf(was);
  const notesOn = (lines: string[]) => [
    ...(emailsCustomer ? emailNotes(next, lines) : ['The customer will not be emailed.']),
    ...longTimeline(next),
  ];
  const { carrier, link, delivery } = statusEmailLines(after);
  const [keptBefore, keptAfter] = keepOrders(before, after, contact);
  return {
    change: { type: 'order', id, patch, expectedUpdatedAt: was.updatedAt },
    emailsCustomer,
    preview: { type: 'order', before, after },
    notes: notesOn([carrier, link, delivery].filter(Boolean)),
    actionLabel,
    summary: `${actionLabel}: order ${was.orderNumber}.`,
    kept: {
      preview: { type: 'order', before: keptBefore, after: keptAfter },
      notes: keepNotes(notesOn(keptEmailLines(keptAfter))),
    },
  };
}

async function prepareMessage({ id, message }: ChangeOf<'message'>): Promise<PreparedChange> {
  const planned = await previewOrderMessage(id, message);
  const { before: was, after: next, emailsCustomer } = planned;
  const [before, after] = [toPreview(was, was), toPreview(next, was)];
  const { title, body, kind } = planned.message;
  const contact = contactOf(was);
  const [keptBefore, keptAfter] = keepOrders(before, after, contact);
  const actionLabel = emailsCustomer ? 'Send message and email customer' : 'Post message';
  const delivery = emailsCustomer ? messageEmailDelivery(kind, next.estimatedDelivery) : '';
  const emailText = delivery ? { emailDelivery: delivery } : {};
  const notes = [
    `Message type: ${kind}. The customer sees it on their order page.`,
    emailsCustomer
      ? 'The customer will be emailed this message when it is saved.'
      : 'The customer will not be emailed: the order has no email address.',
    ...(delivery ? [`The email will also say: ${quote(delivery)}.`] : []),
    ...longTimeline(next),
  ];
  return {
    change: { type: 'message', id, message, expectedUpdatedAt: was.updatedAt },
    emailsCustomer,
    preview: { type: 'message', before, after, title, body, ...emailText },
    actionLabel,
    notes,
    summary: `${actionLabel}: order ${was.orderNumber}.`,
    kept: {
      preview: {
        type: 'message',
        before: keptBefore,
        after: keptAfter,
        title: keepText(title, contact),
        body: keepText(body, contact),
        ...emailText,
      },
      notes: keepNotes(notes),
    },
  };
}

/** Contact details are left out of what the AI reads back, so they may not hide in other fields. */
function assertContactKeptApart(input: CreateOrderInput, contact: Contact): void {
  const texts = [
    input.initialNote,
    ...input.items.flatMap(({ name, size, category }) => [name, size, category]),
  ].filter((text) => text !== undefined);
  if (
    holdsContactDetails(input.customerName) ||
    mentionsContact(input.customerName, contact) ||
    texts.some((text) => mentionsContact(text, contact) || holdsAnyContact(text))
  ) {
    throw new AdminActionError(
      'INVALID_ORDER',
      'Give the email, phone and address only in their own fields. The name, note, item names, sizes and categories may not hold an email or a phone number.'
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
  const preview = { type: 'offline-order' as const, customerName, items, total };
  const notesOn = (note: string | undefined) => [
    'The order will be recorded as already paid. Stock will not be reduced.',
    'The customer will not be emailed.',
    `${contact.phone ? 'The email, phone and address were given' : 'The email and address were given, but no phone'}. They stay out of the chat, so check them before approving.`,
    `Delivery by ${order.estimatedDelivery}.`,
    `Note the customer sees on the order: ${quote(note)}`,
    ...(input.discountNaira ? [`Discount taken off: ${formatMoney(input.discountNaira)}.`] : []),
  ];
  return {
    change: { type: 'offline-order', input },
    emailsCustomer: false,
    preview,
    actionLabel: 'Log paid order',
    notes: notesOn(input.initialNote),
    summary: `Log paid order: ${formatMoney(total)}.`,
    // The check above refuses whole contact details. Here a part of the address goes too.
    kept: {
      preview: {
        ...preview,
        customerName: keepName(customerName, contact),
        items: items.map((item) => ({
          ...item,
          name: keepText(item.name, contact),
          size: item.size && keepText(item.size, contact),
          category: item.category && keepText(item.category, contact),
        })),
      },
      notes: keepNotes(notesOn(input.initialNote && keepText(input.initialNote, contact))),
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
