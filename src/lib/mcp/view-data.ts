/**
 * The data behind every view, and its two forms: `McpView`, which the views draw, and
 * `structuredContent`, where customer text stands apart. Plain code, so it also runs inside cards.
 */
import * as z from 'zod';
import type { OrderDetail, OrderSummary, ShownItem } from '@/lib/admin-actions/orders';
import type { StoreOverview } from '@/lib/admin-actions/overview';
import type { ProductDiff, ProductSummary } from '@/lib/admin-actions/products';
import type { OrderPreview, ProposalView, ResultView } from '@/lib/mcp/proposals';
import type { PhotoCrop } from '@/lib/photo-crop';
import { ORDER_STAGES } from '@/types/orders';
import type { OrderItem, OrderMessage, OrderTimelineEvent, StockShortage } from '@/types/orders';

/** `leftOut` says in plain words what is missing. Only the `cap` functions make these. */
export type ShownOverview = StoreOverview & { lowStockTotal: number; leftOut: string[] };
export type ShownOrder = OrderDetail & {
  timelineTotal: number;
  messagesTotal: number;
  leftOut: string[];
};

export type McpView =
  | { kind: 'overview'; data: ShownOverview }
  | { kind: 'products'; data: { products: ProductSummary[]; total: number } }
  | { kind: 'orders'; data: { orders: OrderSummary[]; total: number; partial: boolean } }
  | { kind: 'order'; data: ShownOrder }
  /**
   * `approveUrl` is set when a person must approve: the page to do it on. `result` is set once
   * someone has.
   */
  | { kind: 'proposal'; data: ProposalView; approveUrl?: string; result?: ResultView | null }
  | { kind: 'result'; data: ResultView };

/** Where a person approves. The link holds the id only, and opening it still needs their sign-in. */
export const approveLink = (origin: string, id: string) => `${origin}/admin/ai/approve/${id}`;

/**
 * Orders can hold a size and colour just as a customer's browser sent them. The colour is only in
 * the bag id. Same order as the items.
 */
const chosen = (items: OrderItem[]) => items.map(({ id, size }) => ({ bagId: id, size }));
const withoutChoices = (items: OrderItem[]) => items.map(({ id: _id, size: _size, ...item }) => item);

const previewFacts = ({ customerName: _, items, ...order }: OrderPreview) => ({
  ...order,
  items: withoutChoices(items),
});

function splitPreview(preview: ProposalView['preview']): { facts: object; customerText?: unknown } {
  switch (preview.type) {
    case 'products':
      return { facts: preview };
    case 'order':
    case 'message': {
      // A change never touches the customer's name or items, so both sides hold the same ones.
      const { customerName, items } = preview.before;
      return {
        facts: {
          ...preview,
          before: previewFacts(preview.before),
          after: previewFacts(preview.after),
        },
        customerText: { name: customerName, items: chosen(items) },
      };
    }
    case 'offline-order': {
      const { customerName, items, ...facts } = preview;
      return {
        facts: { ...facts, items: withoutChoices(items) },
        customerText: { name: customerName, items: items.map(({ size }) => ({ size })) },
      };
    }
  }
}

/** Separate what customers typed from what the store knows. */
export function splitCustomerText(view: McpView): { facts: object; customerText?: unknown } {
  switch (view.kind) {
    case 'overview':
    case 'products':
      return { facts: view.data };
    case 'orders':
      return {
        facts: {
          ...view.data,
          orders: view.data.orders.map(({ customerName: _, ...order }) => order),
        },
        customerText: view.data.orders.map(({ id, customerName }) => ({ id, name: customerName })),
      };
    case 'order': {
      const { customerName, email, phone, address, items, ...order } = view.data;
      return {
        facts: {
          order: { ...order, items: withoutChoices(items) },
        },
        customerText: {
          name: customerName,
          email,
          phone,
          address,
          items: chosen(items),
        },
      };
    }
    case 'proposal': {
      const { facts, customerText } = splitPreview(view.data.preview);
      const { approveUrl, result } = view;
      return {
        facts: {
          ...view.data,
          preview: facts,
          ...(approveUrl ? { approveUrl } : {}),
          ...(result ? { result } : {}),
        },
        customerText,
      };
    }
    case 'result':
      return { facts: view.data };
  }
}

type Loose = Record<string, unknown>;
/** Anything else becomes an empty record, which the checks below then refuse. */
const record = (value: unknown): Loose =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Loose) : {};

/** Put two lists of the same things together again. Null when they do not belong together. */
function zip(facts: unknown, texts: unknown, join: (fact: Loose, text: Loose) => Loose | null) {
  if (!Array.isArray(facts) || !Array.isArray(texts) || facts.length !== texts.length) return null;
  return facts.map((fact, i) => join(record(fact), record(texts[i])));
}
const joinItems = (items: unknown, choices: unknown) =>
  zip(items, choices, (item, { bagId, size }) => ({ ...item, id: bagId, size }));

function joinPreview(preview: Loose, { name, items }: Loose): Loose {
  const side = (order: unknown) => ({
    ...record(order),
    customerName: name,
    items: joinItems(record(order).items, items),
  });
  switch (preview.type) {
    case 'order':
    case 'message':
      return { ...preview, before: side(preview.before), after: side(preview.after) };
    case 'offline-order':
      return {
        ...preview,
        customerName: name,
        // A new order has no bag ids yet.
        items: zip(preview.items, items, (item, { size }) => ({ ...item, id: '', size })),
      };
    default:
      return preview;
  }
}

/** The opposite of `splitCustomerText`. The result still has to be checked. */
function joinCustomerText({ kind, customerText, ...facts }: Loose): Loose {
  const text = record(customerText);
  switch (kind) {
    case 'orders':
      return {
        kind,
        data: {
          ...facts,
          orders: zip(facts.orders, customerText, (order, { id, name }) =>
            order.id === id ? { ...order, customerName: name } : null
          ),
        },
      };
    case 'order': {
      const { name, email, phone, address, items } = text;
      const order = record(facts.order);
      return {
        kind,
        data: {
          ...order,
          customerName: name,
          email,
          phone,
          address,
          items: joinItems(order.items, items),
        },
      };
    }
    case 'proposal': {
      const { approveUrl, result, ...data } = facts;
      const preview = joinPreview(record(data.preview), text);
      return { kind, data: { ...data, preview }, approveUrl, result };
    }
    default:
      return { kind, data: facts };
  }
}

/** Every field must be named, optional ones too, so that a new one cannot get lost on the way. */
type Shape<T> = { [Key in keyof T]-?: z.ZodType<T[Key]> };

const text = z.string();
const maybeText = text.optional();
const number = z.number();
const flag = z.boolean();

const stage = z.enum(ORDER_STAGES.map(({ key }) => key));
const proposalStatus = z.enum(['pending', 'applying', 'applied', 'failed', 'cancelled', 'expired']);
const crop = z.object({ sheet: text, index: number } satisfies Shape<PhotoCrop>).optional();

const productShape = {
  id: text,
  name: text,
  imageUrl: maybeText,
  crop,
  places: z.array(text),
  price: number,
  discountPct: number,
  pieces: number.optional(),
  sizes: z.array(text),
  offSizes: z.array(text).optional(),
  soldOut: flag,
  hidden: flag,
  processing: z.enum(['queued', 'processing', 'ready', 'failed']).optional(),
} satisfies Shape<ProductSummary>;
const product = z.object(productShape);

const diff = z.object({
  id: text,
  name: text,
  imageUrl: maybeText,
  crop,
  linked: flag,
  before: product,
  after: product.nullable(),
  fingerprint: text,
} satisfies Shape<ProductDiff>);

const item = z.object({
  id: text,
  name: text,
  size: maybeText,
  category: maybeText,
  quantity: number,
  price: number,
  imageUrl: maybeText,
  crop,
} satisfies Shape<ShownItem>);

const summaryShape = {
  id: text,
  orderNumber: text,
  customerName: text,
  status: stage,
  total: number,
  itemCount: number,
  createdAt: text,
  estimatedDelivery: text,
  late: flag,
} satisfies Shape<OrderSummary>;

const timelineEvent = z.object({
  id: text,
  status: stage,
  title: text,
  note: maybeText,
  at: text,
  actor: z.enum(['system', 'admin', 'carrier']),
} satisfies Shape<OrderTimelineEvent>);

const message = z.object({
  id: text,
  sender: z.enum(['admin', 'system']),
  kind: z.enum(['update', 'delay', 'note']),
  title: text,
  body: text,
  createdAt: text,
  readByCustomer: flag,
} satisfies Shape<OrderMessage>);

const previewShape = {
  ...summaryShape,
  items: z.array(item),
  timeline: z.array(timelineEvent),
  deliveryExtended: flag,
  previousEstimatedDelivery: maybeText,
  trackingMode: z.enum(['manual', 'carrier']),
  carrier: maybeText,
  trackingNumber: maybeText,
  trackingUrl: maybeText,
  stockShortage: z
    .array(z.object({ name: text, pieces: number } satisfies Shape<StockShortage>))
    .optional(),
  updatedAt: text,
} satisfies Shape<OrderPreview>;
const orderPreview = z.object(previewShape);

const overview = z.object({
  days: number,
  sales: number,
  paidOrders: number,
  byStage: z.record(stage, number),
  late: number,
  lowStock: z.array(product),
  soldOut: number,
  stuckJobs: number,
  partial: flag,
  lowStockTotal: number,
  leftOut: z.array(text),
} satisfies Shape<ShownOverview>);

const order = z.object({
  ...previewShape,
  email: text,
  phone: maybeText,
  address: text,
  messages: z.array(message),
  timelineTotal: number,
  messagesTotal: number,
  leftOut: z.array(text),
} satisfies Shape<ShownOrder>);

type PreviewOf<Type extends ProposalView['preview']['type']> = Extract<
  ProposalView['preview'],
  { type: Type }
>;
const preview = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('products'),
    diffs: z.array(diff),
  } satisfies Shape<PreviewOf<'products'>>),
  z.object({
    type: z.literal('order'),
    before: orderPreview,
    after: orderPreview,
  } satisfies Shape<PreviewOf<'order'>>),
  z.object({
    type: z.literal('message'),
    before: orderPreview,
    after: orderPreview,
    title: text,
    body: text,
    emailDelivery: maybeText,
  } satisfies Shape<PreviewOf<'message'>>),
  z.object({
    type: z.literal('offline-order'),
    customerName: text,
    items: z.array(item),
    total: number,
  } satisfies Shape<PreviewOf<'offline-order'>>),
]);

const proposal = z.object({
  id: text,
  status: proposalStatus,
  sensitive: flag,
  emailsCustomer: flag,
  expiresAt: text,
  actionLabel: text,
  notes: z.array(text),
  preview,
} satisfies Shape<ProposalView>);

const result = z.object({
  proposalId: text,
  status: proposalStatus,
  summary: text,
  items: z.array(z.object({ name: text, ok: flag, error: maybeText })),
  email: z.enum(['sent', 'failed', 'not_needed']).optional(),
  saving: z.literal(true).optional(),
} satisfies Shape<ResultView>);

const mcpView = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('overview'), data: overview }),
  z.object({
    kind: z.literal('products'),
    data: z.object({ products: z.array(product), total: number }),
  }),
  z.object({
    kind: z.literal('orders'),
    data: z.object({ orders: z.array(z.object(summaryShape)), total: number, partial: flag }),
  }),
  z.object({ kind: z.literal('order'), data: order }),
  z.object({
    kind: z.literal('proposal'),
    data: proposal,
    approveUrl: maybeText,
    result: result.nullish(),
  }),
  z.object({ kind: z.literal('result'), data: result }),
]);

/** Read a tool's `structuredContent`. Null when it is not in a form that the views can draw. */
export function toMcpView(structured: unknown): McpView | null {
  const parsed = mcpView.safeParse(joinCustomerText(record(structured)));
  return parsed.success ? parsed.data : null;
}
