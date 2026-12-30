/** What the "AI access" section asks of the server and the browser. Plain code, for the browser. */
import type { AiAccess } from '@/lib/mcp/ai-access';

const ROUTE = '/api/admin/ai/connections';
const GIVE_UP_AFTER_MS = 30_000;
const NOT_LOADED = 'Your connected apps did not load. Check your connection and try again.';
/** Without a clear reply nobody knows, so this does not say that nothing happened. */
const NOT_SURE = 'No clear answer came back, so this app may still be connected. Try again.';

async function ask(send: typeof fetch, init: RequestInit): Promise<{ ok: boolean; reply: unknown }> {
  const res = await send(ROUTE, {
    ...init,
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(GIVE_UP_AFTER_MS),
  });
  return { ok: res.ok, reply: await res.json().catch(() => null) };
}

function messageOf(reply: unknown): string | undefined {
  const message = (reply as { message?: unknown } | null)?.message;
  return typeof message === 'string' ? message : undefined;
}

const isAccess = (reply: unknown): reply is AiAccess => {
  const { address, connections, history } = (reply ?? {}) as Partial<AiAccess>;
  return typeof address === 'string' && Array.isArray(connections) && Array.isArray(history);
};

export async function loadAccess(
  send: typeof fetch
): Promise<{ access: AiAccess } | { problem: string }> {
  try {
    const { ok, reply } = await ask(send, {});
    if (ok && isAccess(reply)) return { access: reply };
    return { problem: (!ok && messageOf(reply)) || NOT_LOADED };
  } catch {
    return { problem: NOT_LOADED };
  }
}

/** `gone` means that the app was not connected any more. The list is then loaded again. */
export type Disconnected =
  | { was: 'connected' }
  | { was: 'gone'; access: AiAccess }
  | { problem: string };

export async function disconnectApp(id: string, send: typeof fetch): Promise<Disconnected> {
  try {
    const { ok, reply } = await ask(send, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    if (ok && (reply as { ok?: unknown } | null)?.ok === true) return { was: 'connected' };
    const problem = (!ok && messageOf(reply)) || NOT_SURE;
    if ((reply as { error?: unknown } | null)?.error !== 'NOT_CONNECTED') return { problem };
    const loaded = await loadAccess(send);
    return 'access' in loaded
      ? { was: 'gone', access: loaded.access }
      : { problem: `${problem} The list did not load again, so reload this page.` };
  } catch {
    return { problem: NOT_SURE };
  }
}

/** Browsers offer no clipboard on pages without https, and may refuse it on others. */
export async function copyAddress(
  address: string,
  clipboard: Pick<Clipboard, 'writeText'> | undefined
): Promise<{ ok: boolean; message: string }> {
  try {
    if (!clipboard) throw new Error('This browser has no clipboard.');
    await clipboard.writeText(address);
    return { ok: true, message: 'Address copied.' };
  } catch {
    return {
      ok: false,
      message: 'The address was not copied. Select it in the box and copy it yourself.',
    };
  }
}
