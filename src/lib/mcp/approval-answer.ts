/** Sends the admin's answer from the approval page. Used in the browser, and in part by cards. */
import type { ResultView } from '@/lib/mcp/proposals';

export type ApprovalDecision = 'approve' | 'cancel';

export type ApprovalOutcome =
  | { status: 'answered'; result: ResultView }
  /** `refresh` means the page is out of date and must be loaded again. */
  | { status: 'failed'; message: string; refresh: boolean };

/** Without a reply nobody knows, so this never says that nothing was saved. */
export const NO_REPLY =
  'No reply came back, so this may have gone through. Press the same button again to find out. A change is never saved twice.';
/** Longer than any save takes. */
export const GIVE_UP_AFTER_MS = 60_000;
const OUT_OF_DATE = [401, 403, 404, 409];

function readResult(reply: unknown): ResultView | null {
  const result = (reply as { result?: Partial<ResultView> } | null)?.result;
  return typeof result?.status === 'string' &&
    typeof result.summary === 'string' &&
    Array.isArray(result.items)
    ? (result as ResultView)
    : null;
}

export async function sendApproval(
  answer: { id: string; decision: ApprovalDecision },
  send: typeof fetch
): Promise<ApprovalOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GIVE_UP_AFTER_MS);
  try {
    const res = await send('/api/admin/ai/approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
      body: JSON.stringify(answer),
    });
    // A proxy's error page is not JSON, but its status still says whether to refresh.
    const reply: unknown = await res.json().catch(() => null);
    const result = res.ok ? readResult(reply) : null;
    if (result) return { status: 'answered', result };
    const message = res.ok ? undefined : (reply as { message?: unknown } | null)?.message;
    return {
      status: 'failed',
      message: typeof message === 'string' ? message : NO_REPLY,
      refresh: OUT_OF_DATE.includes(res.status),
    };
  } catch {
    return { status: 'failed', message: NO_REPLY, refresh: false };
  } finally {
    clearTimeout(timer);
  }
}
