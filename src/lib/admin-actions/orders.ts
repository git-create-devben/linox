/**
 * Order actions shared by admin interfaces: find, preview, apply.
 * The `save*` functions take input as the admin routes always have. The `apply*`
 * functions refuse anything the person who approved the preview did not see.
 */
import { AdminActionError } from '@/lib/admin-actions/errors';
import { takePage } from '@/lib/admin-actions/paging';
import { isOrderLate } from '@/lib/admin-products';
import {
  notifyOrderMessage,
  notifyOrderStatusChange,
  shouldEmailStatusChange,
} from '@/lib/email/order-notifications';
import type { SendEmailResult } from '@/lib/email/send-email';
import { LOCAL_CATALOG } from '@/lib/catalog';
import { isCalendarDay, lagosDay } from '@/lib/lagos-time';
import { MAX_PRODUCT_PRICE_NGN } from '@/lib/money';
import {
  addAdminMessageToOrder,
  cleanExternalUrl,
  cleanImageUrl,
  createOrder,
  findPaidOrdersByNumber,
  getOrderById,
  getPaidOrdersByIds,
  planNewOrder,
  planOrderChange,
  planOrderMessage,
  readPaidOrders,
  updateOrderTracking,
  type CreateOrderInput,
  type OrderMessageInput,
  type UpdateOrderTrackingInput,
} from '@/lib/orders-store';
import { railCropOfItem, type PhotoCrop } from '@/lib/photo-crop';
import { StaleSaveError } from '@/lib/stale-save-error';
import {
  ORDER_STAGES,
  type LinoxOrder,
  type OrderItem,
  type OrderMessage,
  type OrderStatus,
  type OrderTimelineEvent,
  type OrderTrackingMode,
  type StockShortage,
} from '@/types/orders';

export interface OrderSummary {
  id: string;
  orderNumber: string;
  customerName: string;
  status: OrderStatus;
  total: number;
  itemCount: number;
  createdAt: string;
  estimatedDelivery: string;
  late: boolean;
}

/** An order line, with where the store finds its photo if it has no image of its own. */
export type ShownItem = OrderItem & { crop?: PhotoCrop };

export interface OrderDetail extends OrderSummary {
  email: string;
  phone?: string;
  address: string;
  items: ShownItem[];
  timeline: OrderTimelineEvent[];
  messages: OrderMessage[];
  deliveryExtended: boolean;
  previousEstimatedDelivery?: string;
  trackingMode: OrderTrackingMode;
  carrier?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  stockShortage?: StockShortage[];
  updatedAt: string;
}

const DEFAULT_LIMIT = 20;
export const FULL_ORDER_NUMBER_RE = /^LNX-\d{4}-\d{6}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** The order store cuts text at these lengths, so longer text is refused. */
const MAX_CARRIER = 60;
const MAX_TRACKING_NUMBER = 100;
const MAX_STATUS_NOTE = 260;
const MAX_MESSAGE_TITLE = 100;
const MAX_MESSAGE_BODY = 1000;
const MAX_ORDER_LINES = 40;
const STALE_MESSAGE = 'This order changed after the preview. Preview the change again.';

/** An old order may lack a name, whatever the type says. */
function toSummary(order: LinoxOrder, today: string): OrderSummary {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    customerName: order.customerName ?? '',
    status: order.status,
    total: order.subtotal,
    itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    createdAt: order.createdAt,
    estimatedDelivery: order.estimatedDelivery,
    late: isOrderLate(order, today),
  };
}

function toShownItem(item: OrderItem): ShownItem {
  const crop = item.imageUrl ? undefined : railCropOfItem(item.id, LOCAL_CATALOG.railSheetUrl);
  return crop ? { ...item, crop } : item;
}

function toDetail(order: LinoxOrder): OrderDetail {
  return {
    ...toSummary(order, lagosDay(new Date())),
    email: order.customerEmail,
    phone: order.customerPhone,
    address: order.shippingAddress,
    items: order.items.map(toShownItem),
    timeline: order.timeline,
    messages: order.messages,
    deliveryExtended: order.deliveryExtended,
    previousEstimatedDelivery: order.previousEstimatedDelivery,
    trackingMode: order.trackingMode,
    carrier: order.carrier,
    trackingNumber: order.trackingNumber,
    trackingUrl: order.trackingUrl,
    stockShortage: order.stockShortage,
    updatedAt: order.updatedAt,
  };
}

export const HIDDEN_NAME = 'Name hidden: open the order to see it';

/**
 * NFKC turns look-alike forms such as a full-width @ into plain ones, and characters that cannot be
 * seen are dropped.
 */
export const plainText = (text: string) =>
  text.normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu, '');

/**
 * Is there an email address or a phone number in this text? Any run of 7 digits counts, so take
 * dates, order numbers and amounts out of longer text first.
 */
export function holdsContactDetails(text: string): boolean {
  const plain = plainText(text);
  return (
    plain.includes('@') ||
    /\p{Nd}(?:[\s.\u2212\p{Pd}\p{Ps}\p{Pe}/_,·*|]*\p{Nd}){6}/u.test(plain)
  );
}

/**
 * Search paid orders. Lists never give contact details, so a name that holds them is hidden and
 * cannot be searched. `getOrderDetail` returns it.
 */
export async function findOrders(input: {
  /** Only these orders, in this order. */
  ids?: string[];
  query?: string;
  status?: OrderStatus;
  late?: boolean;
  limit?: number;
  /** From 1. */
  page?: number;
}): Promise<{ orders: OrderSummary[]; total: number; partial: boolean }> {
  const query = input.query?.trim().toLowerCase() ?? '';
  const orderNumber = query.toUpperCase();
  // Ids and a complete number are read directly, so an order is found however old it is.
  let direct: LinoxOrder[] | null = null;
  if (input.ids) direct = await getPaidOrdersByIds(input.ids);
  else if (FULL_ORDER_NUMBER_RE.test(orderNumber)) direct = await findPaidOrdersByNumber(orderNumber);
  const { orders, limitReached } = direct
    ? { orders: direct, limitReached: false }
    : await readPaidOrders();
  const today = lagosDay(new Date());
  const matches = orders
    .map((order) => toSummary(order, today))
    .filter(
      ({ orderNumber: number, customerName }) =>
        number.toLowerCase().includes(query) ||
        (!holdsContactDetails(customerName) && customerName.toLowerCase().includes(query))
    )
    .map((summary) =>
      holdsContactDetails(summary.customerName)
        ? { ...summary, customerName: HIDDEN_NAME }
        : summary
    )
    .filter(
      (summary) =>
        (input.status === undefined || summary.status === input.status) &&
        (input.late === undefined || summary.late === input.late)
    );
  return {
    orders: takePage(matches, input.page, input.limit ?? DEFAULT_LIMIT),
    total: matches.length,
    partial: limitReached,
  };
}

async function getPaidOrder(id: string): Promise<LinoxOrder | null> {
  const order = await getOrderById(id);
  return order?.paymentStatus === 'paid' ? order : null;
}

export async function getOrderDetail(id: string): Promise<OrderDetail | null> {
  const order = await getPaidOrder(id);
  return order ? toDetail(order) : null;
}

const notFound = () =>
  new AdminActionError('ORDER_NOT_FOUND', 'No paid order has that id. Search for the order again.');

const staleChange = () => new AdminActionError('STALE_CHANGE', STALE_MESSAGE);

const invalidChange = (message: string) => new AdminActionError('INVALID_ORDER_CHANGE', message);

function assertDeliveryDate(date: string | undefined): void {
  if (date !== undefined && !isCalendarDay(date.trim())) {
    throw invalidChange('Give the delivery date as a real day, written YYYY-MM-DD.');
  }
}

function assertPatch(patch: UpdateOrderTrackingInput): void {
  const { status, estimatedDelivery, trackingMode, trackingUrl } = patch;
  if (status !== undefined && !ORDER_STAGES.some((stage) => stage.key === status)) {
    throw invalidChange(`Choose a stage: ${ORDER_STAGES.map((stage) => stage.key).join(', ')}.`);
  }
  assertDeliveryDate(estimatedDelivery);
  if (trackingMode !== undefined && trackingMode !== 'manual' && trackingMode !== 'carrier') {
    throw invalidChange('Tracking mode is either manual or carrier.');
  }
  if (trackingUrl !== undefined && trackingUrl !== null && !cleanExternalUrl(trackingUrl)) {
    throw invalidChange('The tracking link must start with http:// or https://.');
  }
  const limits = [
    ['courier name', patch.carrier, MAX_CARRIER],
    ['tracking number', patch.trackingNumber, MAX_TRACKING_NUMBER],
    ['note', patch.statusNote, MAX_STATUS_NOTE],
  ] as const;
  for (const [label, value, max] of limits) {
    if (value && value.trim().length > max) {
      throw invalidChange(`Keep the ${label} to ${max} characters.`);
    }
  }
}

/** What the preview shows, apart from the time of the save. */
const shownState = (order: LinoxOrder) => JSON.stringify({ ...toDetail(order), updatedAt: '' });

/** Refuse input the save would drop, so nothing approved is silently ignored. */
function assertNothingDropped(
  current: LinoxOrder,
  next: LinoxOrder,
  patch: UpdateOrderTrackingInput
): void {
  const movedLater = next.estimatedDelivery > current.estimatedDelivery;
  if (
    patch.statusNote?.trim() &&
    next.timeline.length === current.timeline.length &&
    next.messages.length === current.messages.length
  ) {
    throw invalidChange(
      'A note is only saved with a stage change or a later delivery date. Send a customer message instead.'
    );
  }
  if (patch.notifyCustomerOnExtend === true && !movedLater) {
    throw invalidChange(
      'The delay notice is only added when the date moves later. Give a later date, or leave out notifyCustomerOnExtend.'
    );
  }
  if (patch.deliveryExtended === true && next.status === 'delivered') {
    throw invalidChange('A delivered order cannot be marked delayed. Leave out deliveryExtended.');
  }
}

function planApprovedChange(current: LinoxOrder, patch: UpdateOrderTrackingInput): LinoxOrder {
  assertPatch(patch);
  const next = planOrderChange(current, patch);
  assertNothingDropped(current, next, patch);
  if (shownState(next) === shownState(current)) {
    throw invalidChange('This would not change the order.');
  }
  return next;
}

export async function previewOrderChange(
  id: string,
  patch: UpdateOrderTrackingInput
): Promise<{ before: OrderDetail; after: OrderDetail; emailsCustomer: boolean }> {
  const current = await getPaidOrder(id);
  if (!current) throw notFound();
  const next = planApprovedChange(current, patch);
  return {
    before: toDetail(current),
    after: toDetail(next),
    emailsCustomer: shouldEmailStatusChange(current.status, next),
  };
}

/** Save a stage, date or courier change, then email the customer if the stage calls for it. */
export async function saveOrderChange(
  id: string,
  patch: UpdateOrderTrackingInput,
  origin: string,
  expectedUpdatedAt?: string
): Promise<{ order: LinoxOrder; email: SendEmailResult } | null> {
  const saved = await updateOrderTracking(id, patch, expectedUpdatedAt);
  if (!saved) return null;
  // After the commit: the transaction can run more than once.
  const email = await notifyOrderStatusChange(saved.previousStatus, saved.order, origin);
  return { order: saved.order, email };
}

/** Save a message on an order, then email it. A failed email leaves the message saved. */
export async function saveOrderMessage(
  id: string,
  message: OrderMessageInput,
  origin: string,
  expectedUpdatedAt?: string
): Promise<{ order: LinoxOrder; message: OrderMessage; email: SendEmailResult } | null> {
  const saved = await addAdminMessageToOrder(id, message, expectedUpdatedAt);
  if (!saved) return null;
  // Awaited so a serverless function does not stop before the email is handed over.
  const email = await notifyOrderMessage(saved.order, saved.message, origin);
  return { ...saved, email };
}

/** Save an order paid outside the website. No email is sent and stock is not reduced. */
export function saveOfflineOrder(input: CreateOrderInput): Promise<LinoxOrder> {
  return createOrder(asOfflineOrder(input));
}

/** The order an approval was given for. The save checks the version again as it writes. */
async function loadApproved(id: string, expectedUpdatedAt: string): Promise<LinoxOrder> {
  const current = await getPaidOrder(id);
  if (!current) throw notFound();
  if (!expectedUpdatedAt || current.updatedAt !== expectedUpdatedAt) throw staleChange();
  return current;
}

async function refuseStale<T>(save: Promise<T | null>): Promise<T> {
  try {
    const saved = await save;
    if (!saved) throw notFound();
    return saved;
  } catch (err) {
    throw err instanceof StaleSaveError ? staleChange() : err;
  }
}

type EmailOutcome = 'sent' | 'failed' | 'not_needed';

const emailOutcome = (email: SendEmailResult): EmailOutcome =>
  email.sent ? 'sent' : email.reason === 'not_notifiable' ? 'not_needed' : 'failed';

export async function applyOrderChange(
  id: string,
  patch: UpdateOrderTrackingInput,
  expectedUpdatedAt: string,
  origin: string
): Promise<{ order: OrderDetail; email: EmailOutcome }> {
  planApprovedChange(await loadApproved(id, expectedUpdatedAt), patch);
  const { order, email } = await refuseStale(
    saveOrderChange(id, patch, origin, expectedUpdatedAt)
  );
  return { order: toDetail(order), email: emailOutcome(email) };
}

function assertMessage(current: LinoxOrder, input: OrderMessageInput): void {
  const { title, body, kind, newEstimatedDelivery } = input;
  const invalid = (message: string) => new AdminActionError('INVALID_MESSAGE', message);
  const length = body.trim().length;
  if (length === 0 || length > MAX_MESSAGE_BODY) {
    throw invalid(`Write a message of up to ${MAX_MESSAGE_BODY} characters.`);
  }
  if (title && title.trim().length > MAX_MESSAGE_TITLE) {
    throw invalid(`Keep the title to ${MAX_MESSAGE_TITLE} characters.`);
  }
  if (kind !== undefined && !['update', 'delay', 'note'].includes(kind)) {
    throw invalid('The message kind is update, delay or note.');
  }
  assertDeliveryDate(newEstimatedDelivery);
  const date = newEstimatedDelivery?.trim();
  if (date !== undefined && date <= current.estimatedDelivery) {
    throw invalid(
      `A new delivery date must be later than ${current.estimatedDelivery}. Leave the date out, or change the order to bring it forward.`
    );
  }
  if (kind === 'delay' && date === undefined) {
    throw invalid('A delay message needs the new, later delivery date. Otherwise send an update.');
  }
}

function planApprovedMessage(current: LinoxOrder, input: OrderMessageInput) {
  assertMessage(current, input);
  return planOrderMessage(current, input);
}

export async function previewOrderMessage(
  id: string,
  message: OrderMessageInput
): Promise<{
  before: OrderDetail;
  after: OrderDetail;
  message: Pick<OrderMessage, 'title' | 'body' | 'kind'>;
  emailsCustomer: boolean;
}> {
  const current = await getPaidOrder(id);
  if (!current) throw notFound();
  const { order, message: planned } = planApprovedMessage(current, message);
  const { title, body, kind } = planned;
  return {
    before: toDetail(current),
    after: toDetail(order),
    message: { title, body, kind },
    emailsCustomer: Boolean(order.customerEmail),
  };
}

export async function applyOrderMessage(
  id: string,
  message: OrderMessageInput,
  expectedUpdatedAt: string,
  origin: string
): Promise<{ order: OrderDetail; email: EmailOutcome }> {
  planApprovedMessage(await loadApproved(id, expectedUpdatedAt), message);
  const { order, email } = await refuseStale(
    saveOrderMessage(id, message, origin, expectedUpdatedAt)
  );
  return { order: toDetail(order), email: emailOutcome(email) };
}

/** True when the text is present, if required, and short enough to be stored whole. */
const fits = (value: string | undefined, max: number, required = false) => {
  const length = value?.trim().length ?? 0;
  return length <= max && (!required || length > 0);
};

/** At most 2 decimals, allowing for binary floating point such as 0.1 + 0.2. */
const isKoboAmount = (amount: number) => Math.abs(amount - Number(amount.toFixed(2))) < 1e-7;

function isStorableItem(item: OrderItem): boolean {
  return (
    fits(item.name, 140, true) &&
    fits(item.id, 200) &&
    fits(item.size, 32) &&
    fits(item.category, 60) &&
    (!item.imageUrl || cleanImageUrl(item.imageUrl) !== undefined) &&
    Number.isInteger(item.quantity) &&
    item.quantity >= 1 &&
    item.quantity <= 20 &&
    item.price >= 0 &&
    item.price <= MAX_PRODUCT_PRICE_NGN &&
    isKoboAmount(item.price)
  );
}

function assertOfflineOrder(input: CreateOrderInput): void {
  const invalid = (message: string) => new AdminActionError('INVALID_ORDER', message);
  if (!fits(input.customerName, 100, true)) {
    throw invalid('Give the customer name, up to 100 characters.');
  }
  if (!fits(input.customerEmail, 254) || !EMAIL_RE.test(input.customerEmail.trim())) {
    throw invalid('Give a valid customer email address.');
  }
  if (!fits(input.customerPhone, 32)) throw invalid('Keep the phone number to 32 characters.');
  if (!fits(input.shippingAddress, 320, true)) {
    throw invalid('Give the delivery address, up to 320 characters.');
  }
  const { items } = input;
  if (items.length === 0 || items.length > MAX_ORDER_LINES || !items.every(isStorableItem)) {
    throw invalid(
      `Give 1 to ${MAX_ORDER_LINES} items, each with a name, a whole quantity from 1 to 20 and a price from 0 to ${MAX_PRODUCT_PRICE_NGN} naira with at most 2 decimals.`
    );
  }
  if (input.estimatedDelivery !== undefined && !isCalendarDay(input.estimatedDelivery.trim())) {
    throw invalid('Give the delivery date as a real day, written YYYY-MM-DD.');
  }
  if (!fits(input.initialNote, 240)) throw invalid('Keep the note to 240 characters.');
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const discount = input.discountNaira ?? 0;
  if (!(discount >= 0 && isKoboAmount(discount) && discount <= Number(subtotal.toFixed(2)))) {
    throw invalid('Give a discount with at most 2 decimals, no more than the items cost.');
  }
}

const asOfflineOrder = (input: CreateOrderInput): CreateOrderInput => ({
  ...input,
  heldOrderId: undefined,
  paymentStatus: 'paid',
});

/** The order `applyOfflineOrder` would save, after the same checks. Its id is made at the save. */
export function previewOfflineOrder(
  input: CreateOrderInput
): Omit<OrderDetail, 'id' | 'orderNumber'> {
  assertOfflineOrder(input);
  const { id: _id, orderNumber: _number, ...order } = toDetail({
    ...planNewOrder(asOfflineOrder(input)),
    orderNumber: '',
  });
  return order;
}

export async function applyOfflineOrder(input: CreateOrderInput): Promise<OrderDetail> {
  assertOfflineOrder(input);
  return toDetail(await saveOfflineOrder(input));
}
