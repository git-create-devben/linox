/** What the card reads from the app around it, and what it asks the store for through that app. */
import { NO_REPLY } from '@/lib/mcp/approval-answer';
import type { ApprovalDecision, ApprovalOutcome } from '@/lib/mcp/approval-answer';
import type { ProposalView } from '@/lib/mcp/proposals';
import { approveLink, toMcpView } from '@/lib/mcp/view-data';
import type { McpView } from '@/lib/mcp/view-data';

/** Calls one of the store's tools. Rejects when no reply comes back. */
export type CallTool = (name: string, args: { id: string }) => Promise<unknown>;

export type ProposalCard = Extract<McpView, { kind: 'proposal' }>;

const NO_CHECK =
  'LINØX did not answer, so it is not known how this change stands. Check again in a moment.';

/**
 * A photo's full address, or nothing if it is not on the LINØX site. The whole address is compared,
 * so one with a user name or another scheme in front does not pass.
 */
export function photoAddress(address: string, site: string): string | undefined {
  try {
    const { href } = new URL(address, site);
    return href.startsWith(`${site}/`) ? href : undefined;
  } catch {
    return undefined;
  }
}

/** Read a tool's data. Null when the card cannot show it, or it names another approval page. */
export function readView(structured: unknown, site: string): McpView | null {
  const view = toMcpView(structured);
  if (view?.kind !== 'proposal') return view;
  const { id, sensitive, status } = view.data;
  const isExpected =
    view.approveUrl === undefined
      ? !(sensitive && status === 'pending')
      : view.approveUrl === approveLink(site, id);
  return isExpected ? view : null;
}

interface ToolReply {
  isError?: unknown;
  content?: unknown;
  structuredContent?: unknown;
}
const asReply = (value: unknown): ToolReply =>
  typeof value === 'object' && value !== null ? value : {};

/**
 * The store's own words for a refusal, which end in a code. Any other error may have come from
 * the app or from half-way through, so it says nothing sure.
 */
function readRefusal({ isError, content }: ToolReply): string | null {
  if (isError !== true || !Array.isArray(content)) return null;
  const { text } = (content[0] ?? {}) as { text?: unknown };
  return typeof text === 'string' ? (/^(.+) \([A-Z]+(?:_[A-Z]+)+\)$/s.exec(text)?.[1] ?? null) : null;
}

/** Save or cancel. A sensitive change is never sent: only the LINØX page can approve it. */
export async function sendAnswer(
  { id, sensitive }: Pick<ProposalView, 'id' | 'sensitive'>,
  decision: ApprovalDecision,
  call: CallTool
): Promise<ApprovalOutcome> {
  if (decision === 'approve' && sensitive) {
    return { status: 'failed', message: 'Approve this change on the LINØX page.', refresh: false };
  }
  try {
    const reply = asReply(await call(decision === 'approve' ? 'apply_change' : 'cancel_change', { id }));
    const refusal = readRefusal(reply);
    if (refusal) return { status: 'failed', message: refusal, refresh: true };
    const view = reply.isError ? null : toMcpView(reply.structuredContent);
    if (view?.kind === 'result' && view.data.proposalId === id) {
      return { status: 'answered', result: view.data };
    }
  } catch {
    // The same as a reply that cannot be read.
  }
  return { status: 'failed', message: NO_REPLY, refresh: false };
}

/** Ask how a change stands now. */
export async function checkChange(
  id: string,
  call: CallTool,
  site: string
): Promise<{ view: ProposalCard } | { problem: string }> {
  try {
    const reply = asReply(await call('check_change', { id }));
    const refusal = readRefusal(reply);
    if (refusal) return { problem: refusal };
    const view = reply.isError ? null : readView(reply.structuredContent, site);
    if (view?.kind === 'proposal' && view.data.id === id) return { view };
  } catch {
    // The same as a reply that cannot be read.
  }
  return { problem: NO_CHECK };
}
