import crypto from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import { STORE_CURRENCY } from '@/lib/money';
import { applyPaystackCharge, type PaystackChargeSummary } from '@/lib/order-payment';
import { runRecognisedTransaction } from '@/lib/save-receipt';
import { assertNotStale, nextUpdatedAt } from '@/lib/stale-save-error';
import {
  ORDER_STAGES,
  type LinoxOrder,
  type OrderItem,
  type OrderMessage,
  type OrderMessageKind,
  type OrderPaymentInfo,
  type OrderStatus,
  type OrderTrackingMode,
} from '@/types/orders';

/** Firestore collection holding every order. Clients have no direct access (see firestore.rules). */
const ORDERS_COLLECTION = 'orders';
const VALID_STATUSES = new Set<OrderStatus>(ORDER_STAGES.map((s) => s.key));
const VALID_MESSAGE_KINDS = new Set<OrderMessageKind>(['update', 'delay', 'note']);
const ORDER_ID_RE = /^ord[-_][a-f0-9]{8,32}$/;
/** The admin list and overview read no further back than this. */
const ORDER_READ_LIMIT = 500;

function ordersCol() {
  return getFirebaseAdminDb().collection(ORDERS_COLLECTION);
}

/** True when `id` has the shape of a LINØX order id (safe to use as a Firestore doc id). */
export function isValidOrderId(id: unknown): id is string {
  return typeof id === 'string' && ORDER_ID_RE.test(id);
}

function sortNewestFirst(orders: LinoxOrder[]): LinoxOrder[] {
  return [...orders].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

type RunOrderTransaction = <R>(
  run: (tx: Transaction) => Promise<{ wrote: boolean; result: R }>
) => Promise<R>;

/** For changes that are safe to run again after a save whose reply was lost. */
const runPlainTransaction: RunOrderTransaction = (run) =>
  getFirebaseAdminDb().runTransaction(async (tx) => (await run(tx)).result);

/**
 * Read-modify-write one order inside a Firestore transaction.
 * `fn` returns the next document (or null to leave it unchanged) and the value to return.
 * Pass `runRecognisedTransaction` when saving twice, or missing an own save, would do harm.
 */
async function mutateOrder<T>(
  id: string,
  fn: (current: LinoxOrder) => { next: LinoxOrder | null; result: T },
  run: RunOrderTransaction = runPlainTransaction
): Promise<T | null> {
  if (!isValidOrderId(id)) return null;
  const ref = ordersCol().doc(id);
  return run<T | null>(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { wrote: false, result: null };
    const { next, result } = fn(snap.data() as LinoxOrder);
    if (next) tx.set(ref, next);
    return { wrote: next !== null, result };
  });
}

function cleanText(val: unknown, fallback: string, maxLen = 280): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function cleanOptionalText(val: unknown, maxLen = 160): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

export function cleanImageUrl(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 2048) return undefined;
  if (
    (trimmed.startsWith('/') && !trimmed.startsWith('//')) ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://')
  ) {
    return trimmed;
  }
  return undefined;
}

export function cleanExternalUrl(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 2048) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function cleanIsoDate(val: unknown, fallbackDaysAhead = 5): string {
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
    return val.trim();
  }
  const d = new Date(Date.now() + fallbackDaysAhead * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

function generateOrderNumber(): string {
  const now = new Date();
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const rand = crypto.randomInt(100000, 999999);
  return `LNX-${yy}${mm}-${rand}`;
}

function stageLabel(status: OrderStatus): string {
  return ORDER_STAGES.find((s) => s.key === status)?.label ?? 'Order Updated';
}

async function generateUniqueOrderNumber(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = generateOrderNumber();
    const clash = await ordersCol().where('orderNumber', '==', candidate).limit(1).get();
    if (clash.empty) return candidate;
  }
  throw new Error('Unable to allocate a unique order number.');
}

/** New order id, for work that must happen before the order is saved (such as holding stock). */
export function newOrderId(): string {
  return `ord-${crypto.randomBytes(10).toString('hex')}`;
}

export interface CreateOrderInput {
  /** Id from `newOrderId()` whose pieces are already held. Omit for orders without a hold. */
  heldOrderId?: string;
  userId: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  shippingAddress: string;
  items: OrderItem[];
  estimatedDelivery?: string;
  /** 'paid' is only for admin-entered offline orders; checkout orders start 'pending'. */
  paymentStatus?: 'paid' | 'pending';
  initialNote?: string;
  /** For Paystack orders: the kobo amount Paystack must collect. */
  expectedAmountKobo?: number;
  /** Optional server-verified bundle discount (naira) deducted from items subtotal. */
  discountNaira?: number;
}

/** The order `input` would create, without its number. Writes nothing. */
export function planNewOrder(input: CreateOrderInput): Omit<LinoxOrder, 'orderNumber'> {
  const now = new Date().toISOString();

  const sanitizedItems: OrderItem[] = [];
  for (const raw of input.items.slice(0, 40)) {
    const name = cleanText(raw?.name, '', 140);
    if (!name) continue;
    const qty = Math.max(1, Math.min(20, Math.round(Number(raw.quantity) || 1)));
    const price = Number(Math.max(0, Number(raw.price) || 0).toFixed(2));
    sanitizedItems.push({
      id: cleanText(raw.id, crypto.randomUUID(), 200),
      name,
      size: cleanOptionalText(raw.size, 32),
      category: cleanOptionalText(raw.category, 60),
      quantity: qty,
      price,
      imageUrl: cleanImageUrl(raw.imageUrl),
    });
  }

  if (sanitizedItems.length === 0) {
    throw new Error('Order must contain at least one item.');
  }

  const rawSubtotal = sanitizedItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const safeDiscount =
    typeof input.discountNaira === 'number' && Number.isFinite(input.discountNaira) && input.discountNaira > 0
      ? Math.min(input.discountNaira, rawSubtotal)
      : 0;
  const subtotal = Number(Math.max(0, rawSubtotal - safeDiscount).toFixed(2));

  const isPaid = input.paymentStatus === 'paid';
  const id = input.heldOrderId ?? newOrderId();
  const payment: OrderPaymentInfo = {
    provider: isPaid ? 'manual' : 'paystack',
    reference: id,
    amountKobo:
      typeof input.expectedAmountKobo === 'number'
        ? input.expectedAmountKobo
        : Math.round(subtotal * 100),
  };

  return {
    id,
    userId: input.userId,
    customerName: cleanText(input.customerName, 'LINØX Client', 100),
    customerEmail: cleanText(input.customerEmail, '', 254).toLowerCase(),
    customerPhone: cleanOptionalText(input.customerPhone, 32),
    shippingAddress: cleanText(input.shippingAddress, 'To be confirmed', 320),
    items: sanitizedItems,
    subtotal,
    currency: STORE_CURRENCY,
    paymentStatus: isPaid ? 'paid' : 'pending',
    paidAt: isPaid ? now : null,
    payment,
    ...(input.heldOrderId ? { stockState: 'held' as const } : {}),
    status: 'confirmed',
    estimatedDelivery: cleanIsoDate(input.estimatedDelivery, 5),
    deliveryExtended: false,
    trackingMode: 'manual',
    timeline: isPaid
      ? [
          {
            id: `evt_${crypto.randomBytes(4).toString('hex')}`,
            status: 'confirmed',
            title: 'Order Confirmed',
            note:
              cleanOptionalText(input.initialNote, 240) ??
              'Payment received. Your LINØX pieces are queued for studio preparation.',
            at: now,
            actor: 'system',
          },
        ]
      : [],
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

/** Create and persist a new LINØX order. Paystack orders start pending until payment is confirmed. */
export async function createOrder(input: CreateOrderInput): Promise<LinoxOrder> {
  const planned = planNewOrder(input);
  const order: LinoxOrder = { ...planned, orderNumber: await generateUniqueOrderNumber() };

  // `create` fails if the id already exists, so an order is never overwritten.
  await ordersCol().doc(order.id).create(order);
  return order;
}

export type ConfirmPaymentResult =
  | { status: 'paid'; order: LinoxOrder }
  | { status: 'already_paid'; order: LinoxOrder }
  | { status: 'rejected'; reason: string }
  | { status: 'not_found' };

/**
 * Mark an order paid from a Paystack charge that was fetched from Paystack's verify API.
 * Idempotent: webhook retries and the callback page can both call this safely.
 */
export async function confirmOrderPayment(
  charge: PaystackChargeSummary,
  via: 'webhook' | 'verify'
): Promise<ConfirmPaymentResult> {
  const result = await mutateOrder<ConfirmPaymentResult>(charge.reference, (current) => {
    const outcome = applyPaystackCharge(current, charge, via, new Date().toISOString());
    switch (outcome.kind) {
      case 'already_paid':
        return { next: null, result: { status: 'already_paid', order: current } };
      case 'rejected':
        return { next: outcome.order, result: { status: 'rejected', reason: outcome.reason } };
      case 'paid':
        return { next: outcome.order, result: { status: 'paid', order: outcome.order } };
    }
  });
  return result ?? { status: 'not_found' };
}

/** The newest paid orders, and whether older ones were left unread. */
export async function readPaidOrders(): Promise<{ orders: LinoxOrder[]; limitReached: boolean }> {
  const snap = await ordersCol().orderBy('createdAt', 'desc').limit(ORDER_READ_LIMIT).get();
  return {
    orders: snap.docs.map((d) => d.data() as LinoxOrder).filter((o) => o.paymentStatus === 'paid'),
    limitReached: snap.docs.length >= ORDER_READ_LIMIT,
  };
}

/** List paid orders (newest first) for the Admin Portal. Unpaid checkout attempts are hidden. */
export async function listAllOrders(): Promise<LinoxOrder[]> {
  return (await readPaidOrders()).orders;
}

/** Paid orders with this exact order number, however old. */
export async function findPaidOrdersByNumber(orderNumber: string): Promise<LinoxOrder[]> {
  const snap = await ordersCol().where('orderNumber', '==', orderNumber).limit(5).get();
  return snap.docs.map((d) => d.data() as LinoxOrder).filter((o) => o.paymentStatus === 'paid');
}

/** List paid orders owned by a specific authenticated user (matches UID or verified email). */
export async function listOrdersForUser(uid: string, email: string): Promise<LinoxOrder[]> {
  const normEmail = email.trim().toLowerCase();
  const [byUid, byEmail] = await Promise.all([
    ordersCol().where('userId', '==', uid).limit(200).get(),
    normEmail
      ? ordersCol().where('customerEmail', '==', normEmail).limit(200).get()
      : Promise.resolve(null),
  ]);
  const byId = new Map<string, LinoxOrder>();
  for (const doc of [...byUid.docs, ...(byEmail?.docs ?? [])]) {
    const order = doc.data() as LinoxOrder;
    if (order.paymentStatus === 'paid') byId.set(order.id, order);
  }
  return sortNewestFirst(Array.from(byId.values()));
}

/** Securely look up a single paid order by both Order Number AND customer email. */
export async function lookupOrderByNumberAndEmail(
  orderNumber: string,
  email: string
): Promise<LinoxOrder | null> {
  const cleanCode = orderNumber.trim().toUpperCase();
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanCode || !cleanEmail) return null;

  const snap = await ordersCol().where('orderNumber', '==', cleanCode).limit(5).get();
  return (
    snap.docs
      .map((d) => d.data() as LinoxOrder)
      .find((o) => o.customerEmail.toLowerCase() === cleanEmail && o.paymentStatus === 'paid') ??
    null
  );
}

/** Fetch a single order by internal ID. */
export async function getOrderById(id: string): Promise<LinoxOrder | null> {
  if (!isValidOrderId(id)) return null;
  const snap = await ordersCol().doc(id).get();
  return snap.exists ? (snap.data() as LinoxOrder) : null;
}

/** The paid orders among these ids, in the same order. One call, however many ids there are. */
export async function getPaidOrdersByIds(ids: string[]): Promise<LinoxOrder[]> {
  const refs = ids.filter(isValidOrderId).map((id) => ordersCol().doc(id));
  if (refs.length === 0) return [];
  const snaps = await getFirebaseAdminDb().getAll(...refs);
  return snaps
    .flatMap((snap) => (snap.exists ? [snap.data() as LinoxOrder] : []))
    .filter((order) => order.paymentStatus === 'paid');
}

export interface UpdateOrderTrackingInput {
  status?: OrderStatus;
  statusNote?: string;
  estimatedDelivery?: string;
  deliveryExtended?: boolean;
  trackingMode?: OrderTrackingMode;
  carrier?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  notifyCustomerOnExtend?: boolean;
}

/** The order as `patch` would leave it. Writes nothing, so a preview and a save cannot differ. */
export function planOrderChange(current: LinoxOrder, patch: UpdateOrderTrackingInput): LinoxOrder {
  const now = new Date().toISOString();

  const nextStatus: OrderStatus =
    patch.status && VALID_STATUSES.has(patch.status) ? patch.status : current.status;
  const statusChanged = nextStatus !== current.status;

  const nextEta =
    typeof patch.estimatedDelivery === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(patch.estimatedDelivery.trim())
      ? patch.estimatedDelivery.trim()
      : current.estimatedDelivery;
  const etaPushedBack = nextEta > current.estimatedDelivery;
  const nextDeliveryExtended =
    typeof patch.deliveryExtended === 'boolean'
      ? patch.deliveryExtended
      : current.deliveryExtended || etaPushedBack;

  const nextCarrier =
    patch.carrier === null
      ? undefined
      : patch.carrier !== undefined
        ? cleanOptionalText(patch.carrier, 60)
        : current.carrier;
  const nextTrackingNumber =
    patch.trackingNumber === null
      ? undefined
      : patch.trackingNumber !== undefined
        ? cleanOptionalText(patch.trackingNumber, 100)
        : current.trackingNumber;
  const nextTrackingUrl =
    patch.trackingUrl === null
      ? undefined
      : patch.trackingUrl !== undefined
        ? cleanExternalUrl(patch.trackingUrl)
        : current.trackingUrl;

  const nextTrackingMode: OrderTrackingMode =
    patch.trackingMode === 'carrier' || patch.trackingMode === 'manual'
      ? patch.trackingMode
      : nextTrackingNumber
        ? 'carrier'
        : current.trackingMode;

  const nextTimeline = [...current.timeline];
  const cleanNote = cleanOptionalText(patch.statusNote, 260);
  if (statusChanged) {
    nextTimeline.push({
      id: `evt_${crypto.randomBytes(4).toString('hex')}`,
      status: nextStatus,
      title: stageLabel(nextStatus),
      note: cleanNote,
      at: now,
      actor: 'admin',
    });
  } else if (etaPushedBack) {
    nextTimeline.push({
      id: `evt_${crypto.randomBytes(4).toString('hex')}`,
      status: nextStatus,
      title: 'Delivery Estimate Updated',
      note: cleanNote ?? `Estimated delivery updated from ${current.estimatedDelivery} to ${nextEta}.`,
      at: now,
      actor: 'admin',
    });
  }

  const nextMessages = [...current.messages];
  if (etaPushedBack && patch.notifyCustomerOnExtend) {
    nextMessages.unshift({
      id: `msg_${crypto.randomBytes(4).toString('hex')}`,
      sender: 'admin',
      kind: 'delay',
      title: 'Delivery Date Extended',
      body:
        cleanNote ??
        `Your estimated delivery date has been updated to ${nextEta}. Thank you for your patience.`,
      createdAt: now,
      readByCustomer: false,
    });
  }

  return {
    ...current,
    status: nextStatus,
    estimatedDelivery: nextEta,
    previousEstimatedDelivery: etaPushedBack
      ? current.previousEstimatedDelivery ?? current.estimatedDelivery
      : current.previousEstimatedDelivery,
    deliveryExtended: nextStatus === 'delivered' ? false : nextDeliveryExtended,
    trackingMode: nextTrackingMode,
    carrier: nextCarrier,
    trackingNumber: nextTrackingNumber,
    trackingUrl: nextTrackingUrl,
    timeline: nextTimeline,
    messages: nextMessages,
    updatedAt: nextUpdatedAt(current.updatedAt),
  };
}

/**
 * Update order status, estimated delivery date, or carrier tracking info (Admin).
 * `previousStatus` is the stage this save replaced. Given `expectedUpdatedAt`,
 * an order that has changed since throws `StaleSaveError`.
 */
export async function updateOrderTracking(
  id: string,
  patch: UpdateOrderTrackingInput,
  expectedUpdatedAt?: string
): Promise<{ order: LinoxOrder; previousStatus: OrderStatus } | null> {
  return mutateOrder(
    id,
    (current) => {
      assertNotStale(current.updatedAt, expectedUpdatedAt);
      const order = planOrderChange(current, patch);
      return { next: order, result: { order, previousStatus: current.status } };
    },
    runRecognisedTransaction
  );
}

export interface OrderMessageInput {
  title?: string;
  body: string;
  kind?: OrderMessageKind;
  newEstimatedDelivery?: string;
}

/** The order as `params` would leave it, and the message it would gain. Writes nothing. */
export function planOrderMessage(
  current: LinoxOrder,
  params: OrderMessageInput
): { order: LinoxOrder; message: OrderMessage } {
  const now = new Date().toISOString();

  const kind: OrderMessageKind =
    params.kind && VALID_MESSAGE_KINDS.has(params.kind) ? params.kind : 'update';
  const title = cleanText(
    params.title,
    kind === 'delay' ? 'Delivery Update' : 'Message from LINØX',
    100
  );
  const body = cleanText(params.body, '', 1000);
  if (!body) {
    throw new Error('Message body is required.');
  }

  const message: OrderMessage = {
    id: `msg_${crypto.randomBytes(4).toString('hex')}`,
    sender: 'admin',
    kind,
    title,
    body,
    createdAt: now,
    readByCustomer: false,
  };

  const nextEta =
    typeof params.newEstimatedDelivery === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(params.newEstimatedDelivery.trim())
      ? params.newEstimatedDelivery.trim()
      : current.estimatedDelivery;
  const etaExtended = nextEta > current.estimatedDelivery || kind === 'delay';

  const nextTimeline = [...current.timeline];
  if (nextEta !== current.estimatedDelivery) {
    nextTimeline.push({
      id: `evt_${crypto.randomBytes(4).toString('hex')}`,
      status: current.status,
      title: 'Delivery Estimate Updated',
      note: `New estimated delivery: ${nextEta}.`,
      at: now,
      actor: 'admin',
    });
  }

  const order: LinoxOrder = {
    ...current,
    estimatedDelivery: nextEta,
    previousEstimatedDelivery:
      nextEta !== current.estimatedDelivery
        ? current.previousEstimatedDelivery ?? current.estimatedDelivery
        : current.previousEstimatedDelivery,
    deliveryExtended: current.status === 'delivered' ? false : current.deliveryExtended || etaExtended,
    timeline: nextTimeline,
    messages: [message, ...current.messages],
    updatedAt: nextUpdatedAt(current.updatedAt),
  };

  return { order, message };
}

/**
 * Append an admin message to an order so the customer sees it on their tracking page.
 * Given `expectedUpdatedAt`, an order that has changed since throws `StaleSaveError`.
 */
export async function addAdminMessageToOrder(
  id: string,
  params: OrderMessageInput,
  expectedUpdatedAt?: string
): Promise<{ order: LinoxOrder; message: OrderMessage } | null> {
  return mutateOrder(
    id,
    (current) => {
      assertNotStale(current.updatedAt, expectedUpdatedAt);
      const planned = planOrderMessage(current, params);
      return { next: planned.order, result: planned };
    },
    runRecognisedTransaction
  );
}

/** Mark all admin messages on an order as read by the customer owner. */
export async function markOrderMessagesRead(
  id: string,
  owner: { uid: string; email: string }
): Promise<LinoxOrder | null> {
  return mutateOrder(id, (current) => {
    const normEmail = owner.email.trim().toLowerCase();
    const ownsOrder =
      (current.userId && current.userId === owner.uid) ||
      (normEmail && current.customerEmail.toLowerCase() === normEmail);
    if (!ownsOrder) return { next: null, result: null };

    const hasUnread = current.messages.some((m) => !m.readByCustomer);
    if (!hasUnread) return { next: null, result: current };

    const updated: LinoxOrder = {
      ...current,
      messages: current.messages.map((m) => ({ ...m, readByCustomer: true })),
    };
    return { next: updated, result: updated };
  });
}
