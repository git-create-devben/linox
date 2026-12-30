import { approveLink } from '@/lib/mcp/view-data';
import type { McpView } from '@/lib/mcp/view-data';

/** The most products or orders one link names. */
export const MAX_LINK_IDS = 20;

/** The signed-in LINØX page that shows a view. It holds ids only: links end up in chats and logs. */
export function viewLink(origin: string, view: McpView): string {
  const page = (...parts: (string | number)[]) =>
    [`${origin}/admin/ai/view/${view.kind}`, ...parts.map(encodeURIComponent)].join('/');
  const listed = (entries: { id: string }[]) =>
    page(...entries.slice(0, MAX_LINK_IDS).map(({ id }) => id));
  switch (view.kind) {
    case 'overview':
      return page(view.data.days);
    case 'products':
      return listed(view.data.products);
    case 'orders':
      return listed(view.data.orders);
    case 'order':
      return page(view.data.id);
    case 'proposal':
      return approveLink(origin, view.data.id);
    case 'result':
      return approveLink(origin, view.data.proposalId);
  }
}
