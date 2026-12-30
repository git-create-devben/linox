/**
 * Tools that change the store. Most only prepare a change; `apply_change` saves an ordinary one.
 * No tool saves a sensitive change: a person approves those on the signed-in page. `cancel_change`
 * and `check_change` are for the card, and can only stop a change or show it.
 */
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { proposalWords } from '@/components/mcp/view-words';
import { AdminActionError } from '@/lib/admin-actions/errors';
import type { ProductDiff, ProductSummary } from '@/lib/admin-actions/products';
import { checkDurableRateLimit } from '@/lib/durable-rate-limit';
import { isCalendarDay, lagosDateTime } from '@/lib/lagos-time';
import { cardMeta } from '@/lib/mcp/card-resource';
import {
  applyProposal,
  cancelledResult,
  cancelProposal,
  createProposal,
  getProposal,
  proposalNotFound,
} from '@/lib/mcp/proposals';
import type { Change, OrderPreview, ProposalView, ResultView } from '@/lib/mcp/proposals';
import type { McpContext } from '@/lib/mcp/server';
import { orderRef, resolveOrderId } from '@/lib/mcp/tools/order-input';
import { approveLink } from '@/lib/mcp/view-data';
import { guardTool, quote } from '@/lib/mcp/views';
import type { Answer } from '@/lib/mcp/views';
import { formatMoney, MAX_PRODUCT_PRICE_NGN } from '@/lib/money';
import { MAX_AVAILABLE_PIECES } from '@/lib/product-availability';
import { ORDER_STAGES } from '@/types/orders';

const PREPARE_LIMIT = 30;
const PREPARE_WINDOW_MS = 10 * 60 * 1000;

const text = (max: number) => z.string().trim().min(1).max(max);
const day = z
  .string()
  .refine(isCalendarDay, { error: 'Give a real day, written YYYY-MM-DD.' })
  .describe('YYYY-MM-DD');
const productId = z.string().min(1).max(200).describe('The id from find_products.');

const productsInput = z.strictObject({
  products: z
    .array(
      z.discriminatedUnion('action', [
        z.strictObject({
          id: productId,
          action: z.literal('update'),
          price: z.number().positive().max(MAX_PRODUCT_PRICE_NGN).optional().describe('Naira.'),
          discountPct: z.number().int().min(0).max(90).optional().describe('0 removes it.'),
          pieces: z
            .number()
            .int()
            .min(0)
            .max(MAX_AVAILABLE_PIECES)
            .nullable()
            .optional()
            .describe('Pieces in stock. null means not counted.'),
          sizes: z.array(text(16)).min(1).max(16).optional().describe('The full new list.'),
          soldOut: z.boolean().optional(),
          hidden: z.boolean().optional().describe('true hides it from shoppers.'),
        }),
        z.strictObject({ id: productId, action: z.literal('delete') }),
      ])
    )
    .min(1)
    .max(50),
});
const orderInput = z.strictObject({
  order: orderRef,
  status: z.enum(ORDER_STAGES.map((stage) => stage.key)).optional(),
  statusNote: text(260)
    .optional()
    .describe('The customer sees it on the site. Needs a new stage or a later delivery date.'),
  estimatedDelivery: day.optional(),
  deliveryExtended: z.boolean().optional().describe('Whether the order is marked as delayed.'),
  trackingMode: z.enum(['manual', 'carrier']).optional(),
  carrier: text(60).nullable().optional(),
  trackingNumber: text(100).nullable().optional(),
  trackingUrl: z
    .url({ protocol: /^https?$/ })
    .max(2048)
    .nullable()
    .optional(),
});
const messageInput = z.strictObject({
  order: orderRef,
  title: text(100).optional(),
  body: text(1000),
  kind: z
    .enum(['update', 'delay', 'note'])
    .optional()
    .describe('update if left out. delay needs newEstimatedDelivery.'),
  newEstimatedDelivery: day.optional().describe('Later than the present date, YYYY-MM-DD.'),
});
const offlineInput = z.strictObject({
  customerName: text(100),
  email: z.email().max(254),
  phone: text(32).optional(),
  address: text(320),
  items: z
    .array(
      z.strictObject({
        name: text(140),
        quantity: z.number().int().min(1).max(20),
        price: z.number().min(0).max(MAX_PRODUCT_PRICE_NGN).describe('Naira for one piece.'),
        size: text(32).optional(),
        category: text(60).optional(),
      })
    )
    .min(1)
    .max(40),
  estimatedDelivery: day.optional().describe('YYYY-MM-DD. Five days ahead if left out.'),
  note: text(240).optional().describe('The customer sees it on the order.'),
});
const proposalId = z.uuid().describe('The id of the prepared change.');
const applyInput = z.strictObject({ id: proposalId });

const PREPARES = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const SAVES = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };
/** Apps that follow the MCP Apps rules hide it from the AI. Nothing may rely on that. */
const CARD_ONLY = { ui: { visibility: ['app'] } };

const ONLY_PREPARES =
  'This only prepares a change and saves nothing. Show the admin the preview it returns.';

const say = (value: unknown): string => {
  if (value === undefined || value === '') return 'none';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  return typeof value === 'number' ? String(value) : quote(value);
};
const step = (label: string, was: string, now: string) =>
  was === now ? [] : [`  ${label}: ${was} → ${now}`];

const PRODUCT_FIELDS: [string, (product: ProductSummary) => string][] = [
  ['name', (product) => say(product.name)],
  ['price', (product) => (product.price > 0 ? formatMoney(product.price) : 'not set')],
  ['discount', (product) => `${product.discountPct}%`],
  ['pieces', (product) => (product.pieces === undefined ? 'not counted' : String(product.pieces))],
  ['sizes', (product) => product.sizes.map(quote).join(' ') || 'none'],
  ['sold out', (product) => say(product.soldOut)],
  ['hidden from shoppers', (product) => say(product.hidden)],
  ['shown in', (product) => product.places.join(' + ') || 'nowhere'],
];

function describeDiff({ id, name, linked, before, after }: ProductDiff): string[] {
  const title = `- ${quote(name)} (id ${id})${linked ? ', linked: it shares a price' : ''}`;
  if (!after) return [`${title}: DELETED`];
  return [title, ...PRODUCT_FIELDS.flatMap(([label, read]) => step(label, read(before), read(after)))];
}

const stage = (order: OrderPreview) =>
  ORDER_STAGES.find(({ key }) => key === order.status)?.label ?? order.status;

function describeOrders(before: OrderPreview, after: OrderPreview): string[] {
  const known = new Set(before.timeline.map((event) => event.id));
  return [
    `Order ${before.orderNumber} (id ${before.id})`,
    ...step('stage', stage(before), stage(after)),
    ...step('delivery by', before.estimatedDelivery, after.estimatedDelivery),
    ...step('delivery before that', say(before.previousEstimatedDelivery), say(after.previousEstimatedDelivery)),
    ...step('marked as delayed', say(before.deliveryExtended), say(after.deliveryExtended)),
    ...step('late', say(before.late), say(after.late)),
    ...step('tracking', before.trackingMode, after.trackingMode),
    ...step('courier', say(before.carrier), say(after.carrier)),
    ...step('tracking number', say(before.trackingNumber), say(after.trackingNumber)),
    ...step('tracking link', say(before.trackingUrl), say(after.trackingUrl)),
    ...after.timeline
      .filter((event) => !known.has(event.id))
      .map(
        (event) =>
          `  The customer will see on the site: ${quote(event.title)}${event.note ? `, ${quote(event.note)}` : ''}`
      ),
  ];
}

function describePreview(preview: ProposalView['preview']): string[] {
  switch (preview.type) {
    case 'products':
      return preview.diffs.flatMap(describeDiff);
    case 'order':
      return describeOrders(preview.before, preview.after);
    case 'message':
      return [
        ...describeOrders(preview.before, preview.after),
        `  Message title: ${quote(preview.title)}`,
        `  Message: ${quote(preview.body)}`,
      ];
    case 'offline-order':
      return [
        'New paid order (sizes are under customerText):',
        ...preview.items.map(
          (item) =>
            `- ${quote(item.name)}${item.category ? `, ${quote(item.category)}` : ''}, ${item.quantity} at ${formatMoney(item.price)} each`
        ),
        `Total: ${formatMoney(preview.total)}`,
      ];
  }
}

function describeProposal(ctx: McpContext, view: ProposalView): string {
  const link = approveLink(ctx.origin, view.id);
  return [
    `Prepared, not saved: ${view.actionLabel}`,
    ...describePreview(view.preview),
    ...view.notes,
    view.sensitive
      ? `A person must approve this on the signed-in LINØX page: ${link}. You cannot approve it. Give the admin this link.`
      : 'Show the admin this preview. Only if they then say yes, call apply_change with this id.',
    `Change id: ${view.id}. It expires at ${lagosDateTime(new Date(view.expiresAt))} (Lagos time).`,
  ].join('\n');
}

const describeResult = ({ summary, items }: ResultView) =>
  [
    summary,
    ...items
      .filter((item) => !item.ok)
      .map((item) => `- ${quote(item.name)}: ${item.error ?? 'not saved'}`),
  ].join('\n');

/** Each preparation reads and writes several documents, so one connection may not flood them. */
async function limitPreparing(ctx: McpContext): Promise<void> {
  const allowed = await checkDurableRateLimit({
    key: `mcp:prepare:${ctx.grant.id}`,
    limit: PREPARE_LIMIT,
    windowMs: PREPARE_WINDOW_MS,
  });
  if (allowed.ok) return;
  const minutes = Math.ceil(allowed.retryAfterSec / 60);
  throw new AdminActionError(
    'TOO_MANY_CHANGES',
    `Too many changes were prepared. Nothing was saved. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`
  );
}

async function propose(ctx: McpContext, change: Change): Promise<Answer> {
  await limitPreparing(ctx);
  const { view, kept } = await createProposal(ctx, change);
  // Pictures get passed on, so theirs is the form without contact details.
  return { ...showProposal(ctx, view, null), pictured: { kind: 'proposal', data: kept } };
}

/** A change as it is now. Only one that still waits for a person has an approval link. */
function showProposal(
  ctx: McpContext,
  view: ProposalView,
  result: ResultView | null
): Answer {
  const isPending = view.status === 'pending';
  const { title, text: outcome } = proposalWords(view, result);
  return {
    view: {
      kind: 'proposal',
      data: view,
      result,
      ...(isPending && view.sensitive ? { approveUrl: approveLink(ctx.origin, view.id) } : {}),
    },
    text: isPending ? describeProposal(ctx, view) : `${view.actionLabel}. ${title}: ${outcome}`,
  };
}

const showResult = (data: ResultView): Answer => ({
  view: { kind: 'result', data },
  text: describeResult(data),
});

/** Call only for a connection with `admin:write`. */
export function registerChangeTools(server: McpServer, ctx: McpContext): void {
  const guard = <Input>(
    name: string,
    work: 'prepare' | 'save' | 'cancel' | 'read',
    run: (input: Input) => Promise<Answer>
  ) => guardTool(ctx, { name, scope: 'admin:write', work }, run);
  const caller = { uid: ctx.grant.uid, grantId: ctx.grant.id, origin: ctx.origin };

  registerAppTool(
    server,
    'change_products',
    {
      title: 'Prepare product changes',
      description: `Price, discount, stock, sizes, sold out, hide or show, or delete, for 1 to 50 products. ${ONLY_PREPARES}`,
      inputSchema: productsInput,
      annotations: { ...PREPARES, destructiveHint: true },
      _meta: cardMeta(ctx),
    },
    guard('change_products', 'prepare', ({ products }: z.infer<typeof productsInput>) =>
      propose(ctx, { type: 'products', edits: products, expected: {} })
    )
  );

  registerAppTool(
    server,
    'change_order',
    {
      title: 'Prepare an order change',
      description: `Stage, delivery date or courier details of one paid order. carrier, trackingNumber and trackingUrl are cleared only by null; leave a field out to keep it. A person must approve a note, new courier details, a stage that emails the customer or a step back. ${ONLY_PREPARES}`,
      inputSchema: orderInput,
      annotations: PREPARES,
      _meta: cardMeta(ctx),
    },
    guard('change_order', 'prepare', async ({ order, ...patch }: z.infer<typeof orderInput>) =>
      propose(ctx, {
        type: 'order',
        id: await resolveOrderId(order),
        patch,
        expectedUpdatedAt: '',
      })
    )
  );

  registerAppTool(
    server,
    'message_customer',
    {
      title: 'Prepare a customer message',
      description: `A message on one paid order, which is also emailed to the customer. A person must approve it. ${ONLY_PREPARES}`,
      inputSchema: messageInput,
      annotations: PREPARES,
      _meta: cardMeta(ctx),
    },
    guard('message_customer', 'prepare', async ({ order, ...message }: z.infer<typeof messageInput>) =>
      propose(ctx, {
        type: 'message',
        id: await resolveOrderId(order),
        message,
        expectedUpdatedAt: '',
      })
    )
  );

  registerAppTool(
    server,
    'log_order',
    {
      title: 'Prepare an offline order',
      description: `Record an order that was already paid outside the website. Stock is not reduced and no email is sent. A person must approve it. ${ONLY_PREPARES}`,
      inputSchema: offlineInput,
      annotations: PREPARES,
      _meta: cardMeta(ctx),
    },
    guard('log_order', 'prepare', (input: z.infer<typeof offlineInput>) =>
      propose(ctx, {
        type: 'offline-order',
        input: {
          userId: null,
          customerName: input.customerName,
          customerEmail: input.email,
          customerPhone: input.phone,
          shippingAddress: input.address,
          // An empty id is replaced with a new one.
          items: input.items.map((item) => ({ ...item, id: '' })),
          estimatedDelivery: input.estimatedDelivery,
          initialNote: input.note,
        },
      })
    )
  );

  registerAppTool(
    server,
    'apply_change',
    {
      title: 'Save a prepared change',
      description:
        'Save a change that was prepared here. Call it only after the admin has seen this preview and said yes. It refuses sensitive changes, which a person must approve on the signed-in LINØX page. Calling it again returns the first result.',
      inputSchema: applyInput,
      annotations: SAVES,
      _meta: cardMeta(ctx),
    },
    guard('apply_change', 'save', async ({ id }: z.infer<typeof applyInput>) =>
      showResult(await applyProposal({ ...caller, id, via: 'assistant' }))
    )
  );

  if (!ctx.ui) return;

  registerAppTool(
    server,
    'cancel_change',
    {
      title: 'Cancel a prepared change',
      description: 'For the button in the app’s own view: withdraw a prepared change. Nothing is saved.',
      inputSchema: applyInput,
      annotations: { ...PREPARES, idempotentHint: true },
      _meta: CARD_ONLY,
    },
    guard('cancel_change', 'cancel', async ({ id }: z.infer<typeof applyInput>) => {
      await cancelProposal(id, caller.uid, caller.grantId);
      return showResult(cancelledResult(id));
    })
  );

  registerAppTool(
    server,
    'check_change',
    {
      title: 'Check a prepared change',
      description: 'For the app’s own view: how a prepared change stands now. Changes nothing.',
      inputSchema: applyInput,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      _meta: CARD_ONLY,
    },
    guard('check_change', 'read', async ({ id }: z.infer<typeof applyInput>) => {
      const found = await getProposal(id, caller.uid, caller.grantId);
      if (!found) throw proposalNotFound();
      // The contact details stay behind: they are for the signed-in page only.
      return showProposal(ctx, found.view, found.result);
    })
  );
}
