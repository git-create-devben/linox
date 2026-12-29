import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { AdminActionError } from '@/lib/admin-actions/errors';
import { findOrders, FULL_ORDER_NUMBER_RE, getOrderDetail } from '@/lib/admin-actions/orders';
import type { OrderSummary } from '@/lib/admin-actions/orders';
import { getStoreOverview } from '@/lib/admin-actions/overview';
import { findProducts } from '@/lib/admin-actions/products';
import type { ProductSummary } from '@/lib/admin-actions/products';
import { LOW_STOCK_PIECES } from '@/lib/admin-products';
import type { ProductStatusFilter } from '@/lib/admin-products';
import { lagosDateTime } from '@/lib/lagos-time';
import type { McpContext } from '@/lib/mcp/server';
import { capOrder, capOverview, guardTool, quote, toolResult } from '@/lib/mcp/views';
import type { ShownOrder, ShownOverview } from '@/lib/mcp/views';
import { formatMoney } from '@/lib/money';
import { isValidOrderId } from '@/lib/orders-store';
import { ORDER_STAGES } from '@/types/orders';
import type { OrderStatus } from '@/types/orders';

const PRODUCT_FILTERS = [
  'all',
  'unpriced',
  'low',
  'soldout',
  'sale',
  'hidden',
] as const satisfies readonly ProductStatusFilter[];

const query = z.string().max(100).optional();
const limit = z.number().int().min(1).max(50).optional();

const overviewInput = z.strictObject({
  days: z.number().int().min(1).max(90).default(7).describe('Days of sales, today included.'),
});
const productsInput = z.strictObject({
  query: query.describe('Part of a product name. Leave out for every product.'),
  status: z
    .enum(PRODUCT_FILTERS)
    .optional()
    .describe(`low means ${LOW_STOCK_PIECES} pieces or fewer; unpriced means no price is set.`),
  limit: limit.describe('How many to return. 50 if left out.'),
});
const ordersInput = z.strictObject({
  query: query.describe('Part of an order number or customer name. Leave out for every order.'),
  status: z.enum(ORDER_STAGES.map((stage) => stage.key)).optional(),
  late: z.boolean().optional().describe('true for late orders only, false for the rest.'),
  limit: limit.describe('How many to return. 20 if left out.'),
});
const orderInput = z.strictObject({
  order: z
    .string()
    .max(40)
    .refine((value) => FULL_ORDER_NUMBER_RE.test(value.toUpperCase()) || isValidOrderId(value), {
      error: 'Give the id from find_orders, or a complete number such as LNX-2612-123456.',
    })
    .describe('The id from find_orders, or a complete order number such as LNX-2612-123456.'),
});

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

const OLDER_NOT_COUNTED =
  'Only the most recent orders were read. Older orders are not counted, so this is partial.';

const count = (amount: number, one: string, many = `${one}s`) =>
  `${amount} ${amount === 1 ? one : many}`;
const stageLabel = (status: OrderStatus) =>
  ORDER_STAGES.find((stage) => stage.key === status)?.label ?? status;
const lagos = (instant: string) => lagosDateTime(new Date(instant));
/** Join the parts that apply. */
const list = (parts: (string | false | undefined)[], joiner = ', ') =>
  parts.filter(Boolean).join(joiner);
const found = (shown: number, total: number, thing: string) =>
  total === 0
    ? `No ${thing}s match.`
    : `Showing ${shown} of ${total} matching ${thing}s.${shown < total ? ' Narrow the search or raise the limit to see more.' : ''}`;

const describeProduct = (product: ProductSummary) =>
  `- ${list([
    `${quote(product.name)} (id ${product.id})`,
    product.price > 0 ? formatMoney(product.price) : 'no price set',
    product.discountPct > 0 && `${product.discountPct}% discount to take off that price`,
    product.pieces === undefined ? 'no piece count' : count(product.pieces, 'piece'),
    product.soldOut && 'sold out',
    product.hidden && 'hidden from shoppers',
    product.sizes.length > 0 && `sizes: ${product.sizes.join(' ')}`,
    product.places.length > 0 ? `shown in: ${product.places.join(' + ')}` : 'not placed in the store',
    product.processing && `image processing: ${product.processing}`,
    product.imageUrl && `image: ${product.imageUrl}`,
  ])}`;

const describeOverview = (overview: ShownOverview) =>
  list(
    [
      `Sales over ${count(overview.days, 'day')}, today included (Lagos time): ${formatMoney(overview.sales)} from ${count(overview.paidOrders, 'paid order')}.`,
      `Orders by stage: ${ORDER_STAGES.map(({ key, label }) => `${label} ${overview.byStage[key]}`).join(', ')}.`,
      `Late orders: ${overview.late}.`,
      `Sold-out products: ${overview.soldOut}.`,
      `Image jobs waiting over 30 minutes: ${overview.stuckJobs}.`,
      `Low stock (${LOW_STOCK_PIECES} pieces or fewer): ${overview.lowStockTotal || 'none'}`,
      ...overview.lowStock.map(describeProduct),
      ...overview.leftOut,
      overview.partial && OLDER_NOT_COUNTED,
    ],
    '\n'
  );

/** Leaves the name out: `toolResult` adds customer text under its own label. */
const describeOrder = (order: Omit<OrderSummary, 'customerName'>) =>
  list([
    `${order.orderNumber} (id ${order.id})`,
    stageLabel(order.status),
    formatMoney(order.total),
    count(order.itemCount, 'piece'),
    `ordered ${lagos(order.createdAt)}`,
    `delivery by ${order.estimatedDelivery}`,
    order.late && 'LATE',
  ]);

type OrderFacts = Omit<ShownOrder, 'customerName' | 'email' | 'phone' | 'address' | 'items'> & {
  items: Omit<ShownOrder['items'][number], 'id' | 'size'>[];
};

const describeOrderDetail = (order: OrderFacts) =>
  list(
    [
      describeOrder(order),
      order.previousEstimatedDelivery && `Delivery date before: ${order.previousEstimatedDelivery}`,
      order.deliveryExtended && 'Marked as delayed.',
      `Tracking: ${list([
        order.trackingMode,
        order.carrier && `courier ${quote(order.carrier)}`,
        order.trackingNumber && `number ${quote(order.trackingNumber)}`,
        order.trackingUrl,
      ])}`,
      'Items (sizes and bag ids, which name the colour, are under customerText in this order):',
      ...order.items.map(
        (item, i) =>
          `${i + 1}. ${list([
            quote(item.name),
            item.category && quote(item.category),
            `${item.quantity} at ${formatMoney(item.price)} each`,
            item.imageUrl && `image: ${item.imageUrl}`,
          ])}`
      ),
      ...(order.stockShortage ?? []).map(
        ({ name, pieces }) =>
          `Paid for but out of stock: ${count(pieces, 'piece')} of ${quote(name)}. Restock or refund.`
      ),
      `History (Lagos time):${order.timeline.length ? '' : ' none'}`,
      ...order.timeline.map(
        (event) =>
          `- ${list([lagos(event.at), stageLabel(event.status), quote(event.title), event.note && quote(event.note), `by ${event.actor}`])}`
      ),
      `Messages to the customer:${order.messages.length ? '' : ' none'}`,
      ...order.messages.map(
        (sent) =>
          `- ${list([lagos(sent.createdAt), `${sent.kind} from ${sent.sender}`, quote(sent.title), quote(sent.body), sent.readByCustomer ? 'read' : 'not read'])}`
      ),
      ...order.leftOut,
      `Last changed: ${lagos(order.updatedAt)}`,
    ],
    '\n'
  );

async function loadOrder(wanted: string): Promise<ShownOrder> {
  let id = wanted;
  if (!isValidOrderId(wanted)) {
    const { orders } = await findOrders({ query: wanted });
    if (orders.length > 1) {
      throw new AdminActionError(
        'AMBIGUOUS_ORDER',
        'More than one order has that number. Ask which one, then use its id from find_orders.'
      );
    }
    id = orders[0]?.id ?? '';
  }
  const order = await getOrderDetail(id);
  if (!order) {
    throw new AdminActionError('ORDER_NOT_FOUND', 'No paid order matches. Search with find_orders.');
  }
  return capOrder(order);
}

export function registerReadTools(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    'store_overview',
    {
      title: 'Store overview',
      description:
        'Sales, orders by stage, late orders, low stock and stuck image jobs. Sales cover the days asked for; everything else is as of now.',
      inputSchema: overviewInput,
      annotations: READ_ONLY,
    },
    guardTool(ctx, 'admin:read', 'store_overview', async (input: z.infer<typeof overviewInput>) => {
      const data = capOverview(await getStoreOverview(input));
      return toolResult(ctx, { kind: 'overview', data }, describeOverview(data));
    })
  );

  server.registerTool(
    'find_products',
    {
      title: 'Find products',
      description: 'Search every product by name or state, with price, discount, stock and sizes.',
      inputSchema: productsInput,
      annotations: READ_ONLY,
    },
    guardTool(ctx, 'admin:read', 'find_products', async (input: z.infer<typeof productsInput>) => {
      const data = await findProducts(input);
      const text = [
        found(data.products.length, data.total, 'product'),
        ...data.products.map(describeProduct),
      ].join('\n');
      return toolResult(ctx, { kind: 'products', data }, text);
    })
  );

  server.registerTool(
    'find_orders',
    {
      title: 'Find orders',
      description: 'Search paid orders by number, customer name, stage or lateness. Newest first.',
      inputSchema: ordersInput,
      annotations: READ_ONLY,
    },
    guardTool(ctx, 'admin:read', 'find_orders', async (input: z.infer<typeof ordersInput>) => {
      const data = await findOrders(input);
      const text = list(
        [
          found(data.orders.length, data.total, 'order'),
          ...data.orders.map((order) => `- ${describeOrder(order)}`),
          data.partial && OLDER_NOT_COUNTED,
        ],
        '\n'
      );
      return toolResult(ctx, { kind: 'orders', data }, text);
    })
  );

  server.registerTool(
    'show_order',
    {
      title: 'Show an order',
      description:
        'One paid order in full. It includes the customer’s email, phone and address, so use it only for an order the admin asks about.',
      inputSchema: orderInput,
      annotations: READ_ONLY,
    },
    guardTool(ctx, 'admin:read', 'show_order', async (input: z.infer<typeof orderInput>) => {
      const data = await loadOrder(input.order);
      return toolResult(ctx, { kind: 'order', data }, describeOrderDetail(data));
    })
  );
}
