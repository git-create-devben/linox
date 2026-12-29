import { describe, expect, it, vi } from 'vitest';
import { createConsentSender, isSafeToOpen } from '@/lib/mcp/consent-answer';
import type { ConsentAnswer } from '@/lib/mcp/consent-answer';

const REPLY = 'https://desk.example/cb?code=1';
const ANSWER: ConsentAnswer = {
  request: { client_id: 'mcp_x', state: 's' },
  shown: { uid: 'u1', clientName: 'Desk Helper' },
  access: 'read',
  decision: 'allow',
};

const setup = (...replies: (Response | Error)[]) => {
  const send = vi.fn<typeof fetch>(async () => {
    const next = replies.shift();
    if (!next) throw new Error('unexpected call');
    if (next instanceof Error) throw next;
    return next;
  });
  const open = vi.fn();
  return { send, open, submit: createConsentSender(send, open) };
};
const ok = (redirectTo: unknown = REPLY) => Response.json({ redirectTo });
const failed = (status: number) => Response.json({ message: `Problem ${status}` }, { status });

describe('createConsentSender', () => {
  it('sends the request, the choice and what the page showed', async () => {
    const { send, submit } = setup(ok());
    await submit({ ...ANSWER, access: 'write' });
    const [address, init] = send.mock.calls[0];
    expect(address).toBe('/api/admin/ai/consent');
    expect(init).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      request: ANSWER.request,
      shown: ANSWER.shown,
      scopes: ['admin:read', 'admin:write'],
      decision: 'allow',
    });
  });

  it('asks for viewing only when that is the choice', async () => {
    const { send, submit } = setup(ok());
    await submit(ANSWER);
    expect(JSON.parse(String(send.mock.calls[0][1]?.body)).scopes).toEqual(['admin:read']);
  });

  it('opens the reply once, and takes no second answer during or after it', async () => {
    const { send, open, submit } = setup(ok(), ok());
    const first = submit(ANSWER);
    expect(submit({ ...ANSWER, decision: 'deny' })).toBeNull();
    expect(await first).toEqual({ status: 'sent' });
    expect(submit(ANSWER)).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
    expect(open.mock.calls).toEqual([[REPLY]]);
  });

  it('asks for a fresh page after 401 and 409 only, and can then send again', async () => {
    const { open, submit } = setup(failed(401), failed(409), failed(429), ok());
    for (const [status, refresh] of [[401, true], [409, true], [429, false]] as const) {
      expect(await submit(ANSWER)).toEqual({
        status: 'failed',
        message: `Problem ${status}`,
        refresh,
      });
    }
    expect(open).not.toHaveBeenCalled();
    expect(await submit(ANSWER)).toEqual({ status: 'sent' });
  });

  it('asks for a fresh page after a 401 or 409 that is not JSON', async () => {
    const { submit } = setup(
      new Response('<html>', { status: 401 }),
      new Response(null, { status: 409 }),
      new Response('null', { status: 409 })
    );
    for (let i = 0; i < 3; i += 1) {
      const message = expect.stringContaining('nothing was sent to the app');
      expect(await submit(ANSWER)).toEqual({ status: 'failed', message, refresh: true });
    }
  });

  it('gives a general message when there is no usable reply, and never opens code', async () => {
    const { open, submit } = setup(
      new Error('offline'),
      new Response('<html>', { status: 502 }),
      new Response('null'),
      Response.json({ error: 'server_error' }, { status: 503 }),
      ok(null),
      ok(5),
      ok('javascript:alert(1)')
    );
    for (let i = 0; i < 7; i += 1) {
      const message = expect.stringContaining('nothing was sent to the app');
      expect(await submit(ANSWER)).toEqual({ status: 'failed', message, refresh: false });
    }
    expect(open).not.toHaveBeenCalled();
  });
});

describe('isSafeToOpen', () => {
  it('refuses links that run code on this page', () => {
    for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', 'nope']) {
      expect(isSafeToOpen(bad), bad).toBe(false);
    }
    for (const good of [REPLY, 'cursor://cb?code=1', 'http://127.0.0.1:5000/cb']) {
      expect(isSafeToOpen(good), good).toBe(true);
    }
  });
});
