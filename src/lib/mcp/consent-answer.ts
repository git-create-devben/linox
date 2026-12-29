import type { AuthorizationParams, ShownOnPage } from '@/lib/mcp/authorization-request';

export type Access = 'read' | 'write';
export type Decision = 'allow' | 'deny';

export interface ConsentAnswer {
  request: AuthorizationParams;
  shown: ShownOnPage;
  access: Access;
  decision: Decision;
}

export type ConsentOutcome =
  | { status: 'sent' }
  /** `refresh` means the page is out of date and must be loaded again. */
  | { status: 'failed'; message: string; refresh: boolean };

const TRY_AGAIN = 'Something went wrong and nothing was sent to the app. Try again.';

/** False for links that would run code on this page instead of leaving it. */
export function isSafeToOpen(address: string): boolean {
  return URL.canParse(address) && !['javascript:', 'data:'].includes(new URL(address).protocol);
}

async function sendAnswer(
  answer: ConsentAnswer,
  send: typeof fetch,
  open: (address: string) => void
): Promise<ConsentOutcome> {
  const { request, shown, access, decision } = answer;
  try {
    const res = await send('/api/admin/ai/consent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify({
        request,
        shown,
        scopes: access === 'write' ? ['admin:read', 'admin:write'] : ['admin:read'],
        decision,
      }),
    });
    // A proxy's error page is not JSON, but its status still says whether to refresh.
    const reply = (await res.json().catch(() => null)) as {
      redirectTo?: unknown;
      message?: string;
    } | null;
    const { redirectTo, message } = reply ?? {};
    if (res.ok && typeof redirectTo === 'string' && isSafeToOpen(redirectTo)) {
      open(redirectTo);
      return { status: 'sent' };
    }
    const refresh = res.status === 401 || res.status === 409;
    return { status: 'failed', message: message ?? TRY_AGAIN, refresh };
  } catch {
    return { status: 'failed', message: TRY_AGAIN, refresh: false };
  }
}

/**
 * Make the function that sends the admin's answer and then opens the app. It returns null while an
 * answer is on its way and after one has worked, so a double press sends only one.
 */
export function createConsentSender(send: typeof fetch, open: (address: string) => void) {
  let locked = false;
  return (answer: ConsentAnswer): Promise<ConsentOutcome> | null => {
    if (locked) return null;
    locked = true;
    return sendAnswer(answer, send, open).then((outcome) => {
      locked = outcome.status === 'sent';
      return outcome;
    });
  };
}
