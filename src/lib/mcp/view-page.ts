/** Loads what a view link names, fresh, through the same actions and limits as the tools. */
import { findOrders, getOrderDetail } from '@/lib/admin-actions/orders';
import { getStoreOverview } from '@/lib/admin-actions/overview';
import { findProducts } from '@/lib/admin-actions/products';
import { MAX_LINK_IDS } from '@/lib/mcp/view-link';
import { capOrder, capOverview } from '@/lib/mcp/views';
import type { McpView } from '@/lib/mcp/view-data';

const DEFAULT_DAYS = 7;
const MAX_DAYS = 90;

const VIEW_KINDS = ['overview', 'products', 'orders', 'order'] as const;
export type ViewKind = (typeof VIEW_KINDS)[number];

export const isViewKind = (kind: string): kind is ViewKind =>
  (VIEW_KINDS as readonly string[]).includes(kind);

/** `notes` say in words what the link asked for and the page leaves out. */
export type LoadedView = { view: McpView; notes: string[] };

/** Next.js gives a page the parts of its address still encoded. */
function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    // It names nothing in the store, so it is counted as not found.
    return part;
  }
}

function describeGaps(thing: string, asked: string[], found: { id: string }[]): string[] {
  const shown = new Set(found.map(({ id }) => id));
  const missing = asked.slice(0, MAX_LINK_IDS).filter((id) => !shown.has(id)).length;
  return [
    ...(missing > 0
      ? [
          `${missing} ${thing}${missing === 1 ? '' : 's'} in this link can’t be found. The link may be incomplete, or the store has changed since.`,
        ]
      : []),
    ...(asked.length > MAX_LINK_IDS
      ? [`Only the first ${MAX_LINK_IDS} ${thing}s in this link are shown.`]
      : []),
    ...(asked.length === MAX_LINK_IDS
      ? [`A link names at most ${MAX_LINK_IDS} ${thing}s, so the chat may have more.`]
      : []),
  ];
}

async function loadOverview(part: string | undefined): Promise<LoadedView> {
  const asked = part !== undefined && /^\d{1,2}$/.test(part) ? Number(part) : 0;
  const isUsable = asked >= 1 && asked <= MAX_DAYS;
  const days = isUsable ? asked : DEFAULT_DAYS;
  const asOf = new Date().toISOString();
  return {
    view: { kind: 'overview', data: capOverview(await getStoreOverview({ days })), asOf },
    notes:
      isUsable || part === undefined
        ? []
        : [`The link did not give a number of days from 1 to ${MAX_DAYS}, so this shows ${days} days.`],
  };
}

/** Null when the link names one order and there is no such paid order. */
export async function loadView(kind: ViewKind, parts: string[]): Promise<LoadedView | null> {
  const asked = [...new Set(parts.map(decode))];
  const ids = asked.slice(0, MAX_LINK_IDS);
  // Taken before the reading, so that it never claims more than is known.
  const asOf = new Date().toISOString();
  switch (kind) {
    case 'overview':
      return loadOverview(asked[0]);
    case 'products': {
      const data = ids.length ? await findProducts({ ids }) : { products: [], total: 0 };
      return { view: { kind, data, asOf }, notes: describeGaps('product', asked, data.products) };
    }
    case 'orders': {
      const data = ids.length
        ? await findOrders({ ids })
        : { orders: [], total: 0, partial: false };
      return { view: { kind, data, asOf }, notes: describeGaps('order', asked, data.orders) };
    }
    case 'order': {
      const order = asked.length === 1 ? await getOrderDetail(asked[0]) : null;
      return order && { view: { kind, data: capOrder(order), asOf }, notes: [] };
    }
  }
}
