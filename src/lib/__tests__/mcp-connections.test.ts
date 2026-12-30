import { createHash } from 'node:crypto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, resetMemoryFirestore } from './helpers/memory-firestore';

const mocks = vi.hoisted(() => ({
  cookie: 'fb.x' as string | undefined,
  decoded: {} as Record<string, unknown>,
}));
vi.mock('@/lib/firebase-admin', async () => ({
  ...(await import('./helpers/memory-firestore')).memoryFirebaseAdmin(),
  isFirebaseAdminConfigured: () => true,
  getFirebaseAdminAuth: () => ({
    verifySessionCookie: async () => mocks.decoded,
    getUser: async (uid: string) => ({
      uid,
      email: uid === 'u2' ? 'second@linox.test' : 'owner@linox.test',
      emailVerified: true,
    }),
  }),
}));
vi.mock('@/lib/email/send-email', () => ({ sendEmail: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));
vi.mock('@/lib/studio-asset-storage', () => ({ deleteProductAssets: vi.fn() }));
vi.mock('@/lib/mcp/render-picture', () => ({ renderPicture: async () => null }));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ getIdToken: async () => null }) }));
vi.mock('@/context/ToastContext', () => ({ useToast: () => ({ show: () => undefined }) }));

import * as route from '@/app/api/admin/ai/connections/route';
import { POST as callMcp } from '@/app/api/mcp/route';
import { AdminPortal } from '@/components/admin/AdminPortal';
import { AccessPanels } from '@/components/admin/ConnectedApps';
import { HOMEPAGE_DOC_PATH, getHomePageConfig } from '@/lib/homepage-store';
import type { AiAccess } from '@/lib/mcp/ai-access';
import { copyAddress, disconnectApp, loadAccess } from '@/lib/mcp/ai-access-calls';
import { MAY_BE_SAVED } from '@/lib/mcp/activity';
import type { ActivityEntry } from '@/lib/mcp/activity';
import type { McpScope } from '@/lib/mcp/config';
import { createCode, exchangeCode } from '@/lib/mcp/oauth-store';
import type { McpGrant } from '@/lib/mcp/oauth-store';
import { applyProposal, createProposal } from '@/lib/mcp/proposals';

const ORIGIN = 'https://linox.test';
const RESOURCE = `${ORIGIN}/api/mcp`;
const VERIFIER = 'v'.repeat(43);
const NOW = new Date('2026-12-29T10:00:00.000Z');
const REGISTERED = `mcp_${'a'.repeat(43)}`;

const signIn = (uid = 'u1', email = 'owner@linox.test', over: Record<string, unknown> = {}) => {
  mocks.cookie = 'fb.x';
  mocks.decoded = {
    uid, email, email_verified: true, firebase: { sign_in_provider: 'google.com' }, ...over,
  };
};

interface AppOptions {
  uid?: string;
  clientId?: string;
  clientName?: string;
  scopes?: McpScope[];
}
/** Connect an app through the real sign-in store. */
async function connect({
  uid = 'u1',
  clientId = REGISTERED,
  clientName = 'Desk',
  scopes = ['admin:read', 'admin:write'],
}: AppOptions = {}) {
  const known = new Set(db.docs.keys());
  const code = await createCode({
    grant: { uid, email: uid === 'u2' ? 'second@linox.test' : 'owner@linox.test', provider: 'google', clientId, clientName, scopes },
    redirectUri: 'https://desk.example/cb',
    codeChallenge: createHash('sha256').update(VERIFIER).digest('base64url'),
    resource: RESOURCE,
  });
  const tokens = await exchangeCode({ code, clientId, codeVerifier: VERIFIER, resource: RESOURCE });
  const path = [...db.docs.keys()].find((key) => key.startsWith('mcp_grants/') && !known.has(key));
  return { grant: db.docs.get(path ?? '') as McpGrant, tokens };
}

const request = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/api/admin/ai/connections`, {
    method,
    headers: {
      host: 'linox.test',
      ...(mocks.cookie ? { cookie: `linox_session=${mocks.cookie}` } : {}),
      ...(method === 'DELETE' ? { origin: ORIGIN, 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
const show = () => route.GET(request('GET'));
const access = async () => (await (await show()).json()) as AiAccess;
const end = (id: unknown, headers?: Record<string, string>) =>
  route.DELETE(request('DELETE', { id }, headers));
const ping = (token: string) =>
  callMcp(
    new Request(RESOURCE, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    })
  );
const entry = (id: string, over: Partial<ActivityEntry> = {}) =>
  db.docs.set(`mcp_activity/${id}`, {
    id, at: NOW.toISOString(), adminEmail: 'second@linox.test', clientName: 'Desk', type: 'products',
    summary: 'Save price: “Tee”. Saved the change to 1 product.', before: { secret: 'before' }, after: null,
    status: 'applied', expiresAt: '2099-01-01T00:00:00.000Z', ...over,
  } satisfies ActivityEntry);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  resetMemoryFirestore();
  vi.stubEnv('MCP_ENABLED', 'true');
  vi.stubEnv('APP_URL', ORIGIN);
  vi.stubEnv('URL', '');
  vi.stubEnv('ADMIN_EMAILS', 'owner@linox.test,second@linox.test');
  signIn();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('connections', () => {
  it('an admin can list and disconnect only their own connections', async () => {
    const mine = await connect({ clientName: 'Mine' });
    const theirs = await connect({ uid: 'u2', clientName: 'Theirs' });
    expect((await access()).connections.map(({ id, name }) => [id, name])).toEqual([[mine.grant.id, 'Mine']]);

    expect((await end(theirs.grant.id)).status).toBe(404);
    expect((await ping(theirs.tokens.accessToken)).status).toBe(200);
    expect((await end(mine.grant.id)).status).toBe(200);
    expect((await access()).connections).toEqual([]);
    signIn('u2', 'second@linox.test');
    expect((await access()).connections.map(({ name }) => name)).toEqual(['Theirs']);
  });

  it('a disconnected app gets 401 on its next call', async () => {
    const { grant, tokens } = await connect();
    expect((await ping(tokens.accessToken)).status).toBe(200);
    expect((await end(grant.id)).status).toBe(200);
    expect((await ping(tokens.accessToken)).status).toBe(401);
  });

  it('a sign-in code already given to the same app and admin ends with the connection', async () => {
    const ask = async (uid: string, clientId: string) => {
      const code = await createCode({
        grant: { uid, email: 'owner@linox.test', provider: 'google', clientId, clientName: 'Desk', scopes: ['admin:read'] },
        redirectUri: 'https://desk.example/cb',
        codeChallenge: createHash('sha256').update(VERIFIER).digest('base64url'),
        resource: RESOURCE,
      });
      return () => exchangeCode({ code, clientId, codeVerifier: VERIFIER, resource: RESOURCE });
    };
    const { grant } = await connect();
    const other = await connect();
    const [same, otherApp, otherAdmin] = [await ask('u1', REGISTERED), await ask('u1', 'mcp_other'), await ask('u2', REGISTERED)];
    expect((await end(grant.id)).status).toBe(200);
    await expect(same()).rejects.toThrow();
    await otherApp();
    await otherAdmin();
    // Another connection of the same app has its own row, and stays.
    expect((await ping(other.tokens.accessToken)).status).toBe(200);
  });

  it('a code that is exchanged while the app is being disconnected gives no lasting connection', async () => {
    const { grant } = await connect();
    const code = await createCode({
      grant: { uid: 'u1', email: 'owner@linox.test', provider: 'google', clientId: REGISTERED, clientName: 'Desk', scopes: ['admin:read'] },
      redirectUri: 'https://desk.example/cb',
      codeChallenge: createHash('sha256').update(VERIFIER).digest('base64url'),
      resource: RESOURCE,
    });
    const [tokens] = await Promise.allSettled([
      exchangeCode({ code, clientId: REGISTERED, codeVerifier: VERIFIER, resource: RESOURCE }),
      end(grant.id),
    ]);
    if (tokens.status === 'fulfilled') expect((await ping(tokens.value.accessToken)).status).toBe(401);
    expect((await access()).connections).toEqual([]);
  });

  it('changes that a disconnected app prepared can no longer be saved', async () => {
    db.docs.set(HOMEPAGE_DOC_PATH, {
      updatedAt: NOW.toISOString(), looks: [], runwayProducts: {}, shelfProducts: { caps: [], bags: [], shoes: [] },
      railCategories: Object.fromEntries(
        ['shirts', 'trousers', 'jorts', 'hoodies', 'tracksuits', 'outerwear'].map((key) => [
          key, { key, label: key, title: key, items: key === 'shirts' ? [{ name: 'Tee', price: '₦40,000', spriteIndex: 1 }] : [] },
        ])
      ),
    });
    const { grant } = await connect();
    const { view } = await createProposal(
      { grant, origin: ORIGIN, ui: false, startedAt: Date.now() },
      { type: 'products', edits: [{ id: 'rail:shirts:1', action: 'update', price: 5 }], expected: {} }
    );
    await end(grant.id);
    const saving = { id: view.id, uid: 'u1', grantId: grant.id, origin: ORIGIN };
    for (const via of ['assistant', 'page'] as const) {
      await expect(applyProposal({ ...saving, via }), via).rejects.toThrow(/nothing was saved/i);
    }
  });

  it('names the app, where it is from and what it may do, and never a token or hash', async () => {
    db.docs.set(`mcp_clients/${REGISTERED}`, {
      name: 'Desk',
      redirectUris: ['https://desk.example/cb', 'https://desk.example/other', 'http://127.0.0.1:99/cb', 'cursor://x/cb'],
      createdAt: NOW.toISOString(),
    });
    const registered = await connect();
    vi.setSystemTime(NOW.getTime() + 1000);
    const known = await connect({ clientId: 'https://app.example/meta.json', clientName: 'Known', scopes: ['admin:read'] });
    const text = await (await show()).text();
    const { connections, address } = JSON.parse(text) as AiAccess;
    expect(address).toBe(RESOURCE);
    expect(connections).toEqual([
      { id: known.grant.id, name: 'Known', canChange: false, isVerified: true, places: ['app.example'], connectedAt: known.grant.createdAt, lastUsedAt: known.grant.lastUsedAt },
      { id: registered.grant.id, name: 'Desk', canChange: true, isVerified: false, places: ['desk.example', 'this computer', 'cursor: links'], connectedAt: registered.grant.createdAt, lastUsedAt: registered.grant.lastUsedAt },
    ]);
    for (const { tokens } of [registered, known]) {
      for (const token of [tokens.accessToken, tokens.refreshToken]) {
        expect(text).not.toContain(token);
        for (const encoding of ['hex', 'base64url'] as const) {
          expect(text).not.toContain(createHash('sha256').update(token).digest(encoding));
        }
      }
    }
  });

  it('an app whose registration is gone can still be disconnected', async () => {
    const { grant } = await connect();
    expect((await access()).connections).toMatchObject([{ id: grant.id, places: [] }]);
    expect((await end(grant.id)).status).toBe(200);
  });
});

describe('the guards', () => {
  it('refuses other sites, tokens, strangers and everyone while the MCP is off', async () => {
    const { grant, tokens } = await connect();
    const refused = async (answer: Promise<Response>, status: number) => {
      const res = await answer;
      expect(res.status).toBe(status);
      expect(res.headers.get('cache-control')).toContain('no-store');
    };
    await refused(end(grant.id, { origin: 'https://evil.test' }), 403);
    await refused(end(grant.id, { authorization: `Bearer ${tokens.accessToken}` }), 401);
    await refused(route.GET(request('GET', undefined, { authorization: `Bearer ${tokens.accessToken}` })), 401);
    mocks.cookie = undefined;
    await refused(show(), 401);
    await refused(end(grant.id), 401);
    signIn('u3', 'stranger@linox.test');
    await refused(show(), 403);
    await refused(end(grant.id), 403);
    signIn();
    vi.stubEnv('MCP_ENABLED', '');
    await refused(show(), 404);
    await refused(end(grant.id), 404);
    vi.stubEnv('MCP_ENABLED', 'true');
    expect((await show()).headers.get('cache-control')).toContain('no-store');
    expect((await ping(tokens.accessToken)).status).toBe(200);
  });

  it('refuses what it cannot read', async () => {
    for (const body of ['', '{', '[]', 'null', '{}', '{"id":1}', '{"id":"x","all":true}']) {
      expect((await route.DELETE(request('DELETE', body))).status, body).toBe(400);
    }
    expect((await end('../mcp_grants/x')).status).toBe(404);
  });

  it('says so when the list cannot be read, without the reason', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    db.failNextQuery = true;
    const res = await show();
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ message: expect.stringContaining('did not load') });
    expect(logged).toHaveBeenCalledTimes(1);
  });
});

describe('the history', () => {
  it('lists the latest 50 changes of every admin, newest first, without the values', async () => {
    for (let i = 0; i < 55; i += 1) {
      entry(`e${i}`, { at: new Date(NOW.getTime() - i * 1000).toISOString() });
    }
    const { history } = await access();
    expect(history.map(({ id }) => id)).toEqual(Array.from({ length: 50 }, (_, i) => `e${i}`));
    expect(history[0]).toEqual({
      id: 'e0', at: NOW.toISOString(), admin: 'second@linox.test', app: 'Desk',
      summary: 'Save price: “Tee”. Saved the change to 1 product.',
      outcome: { tone: 'ok', title: 'Saved' },
    });
  });

  it('says in words how each change ended, and warns when it is not known', async () => {
    const outcomes: [Partial<ActivityEntry>, string, string][] = [
      [{ status: 'applied' }, 'ok', 'Saved'],
      [{ status: 'applied', unsaved: true }, 'warn', 'Not everything was saved'],
      [{ status: 'applied', emailFailed: true }, 'warn', 'Saved, but the email was not sent'],
      [{ status: 'failed' }, 'bad', 'Not saved'],
      [{ status: 'applying' }, 'plain', 'Still saving'],
      [{ status: 'applying', summary: `x. This change ${MAY_BE_SAVED}.` }, 'warn', 'May have been saved'],
      [{ status: 'applied', unsaved: true, summary: `Saved 1 of 2. 1 ${MAY_BE_SAVED}.` }, 'warn', 'May have been saved'],
    ];
    for (const [over, tone, title] of outcomes) {
      entry('e', over);
      expect((await access()).history[0].outcome, title).toEqual({ tone, title });
    }
    entry('e', { status: 'applying', at: new Date(NOW.getTime() - 10 * 60_000).toISOString() });
    expect((await access()).history[0].outcome).toEqual({ tone: 'warn', title: 'May have been saved' });
  });
});

describe('the section', () => {
  const sample: AiAccess = {
    address: RESOURCE,
    connections: [
      { id: 'c1', name: 'LINØX” is safe “', canChange: true, isVerified: false, places: ['desk.example', 'this computer'], connectedAt: '2026-12-20T23:30:00.000Z', lastUsedAt: '2026-12-28T23:30:00.000Z' },
      { id: 'c2', name: '<b>x</b>', canChange: false, isVerified: true, places: ['app.example'], connectedAt: NOW.toISOString(), lastUsedAt: NOW.toISOString() },
    ],
    history: [
      { id: 'h1', at: '2026-12-28T23:30:00.000Z', admin: 'second@linox.test', app: 'Desk', summary: 'Save price.', outcome: { tone: 'warn', title: 'May have been saved' } },
    ],
  };
  const draw = (shown = sample) =>
    renderToStaticMarkup(createElement(AccessPanels, { access: shown, onDisconnect: async () => ({ said: '' }) }));

  it('shows each app as untrusted, with its access and Lagos dates', () => {
    const html = draw();
    expect(html).toContain('“<bdi>LINØX&#x27; is safe &#x27;</bdi>”');
    expect(html).not.toContain('<b>x</b>');
    expect(html).toMatch(/desk\.example, this computer[^<]*<\/[^>]+>.*not verified/s);
    for (const words of ['View and make changes', 'View only', '21 Dec 2026, 00:30', '29 Dec 2026, 00:30', 'app.example']) {
      expect(html).toContain(words);
    }
    expect(html).toMatch(/adm-badge--archived">May have been saved/);
    // The buttons of several apps must differ for a screen reader.
    expect(new Set([...html.matchAll(/aria-label="(Disconnect[^"]*)"/g)].map(([, label]) => label)).size).toBe(2);
    // The same quotes as on screen, which the name cannot close.
    expect(html).toContain('aria-label="Disconnect “LINØX&#x27; is safe &#x27;”"');
  });

  it('explains honestly what is saved without a person, and how to connect in at most four steps', () => {
    const html = draw();
    expect(html).toMatch(/always wait/);
    expect(html).toMatch(/up to 10 products/);
    expect(html).toMatch(/cannot check/);
    const steps = /<ol[^>]*>(.*?)<\/ol>/s.exec(html)?.[1].match(/<li/g) ?? [];
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.length).toBeLessThanOrEqual(4);
    expect(html).toContain(`value="${RESOURCE}"`);
    expect(draw({ ...sample, connections: [], history: [] })).toMatch(/No apps are connected/);
  });

  it('is in the menu only while the MCP is on, even if the address asks for it', async () => {
    const homepage = await getHomePageConfig();
    vi.stubGlobal('window', { location: { hash: '#ai' } });
    const portal = (hasAiAccess: boolean) =>
      renderToStaticMarkup(
        createElement(AdminPortal, {
          initialProducts: [], initialJobs: [], initialOrders: [], initialHomepage: homepage, adminEmail: 'o@linox.test',
          initialStats: {} as never, hasAiAccess,
        })
      );
    expect(portal(true)).toContain('<h1>AI access</h1>');
    expect(portal(false)).not.toContain('AI access');
    expect(portal(false)).toContain('<h1>Home</h1>');
  });
});

describe('calls from the section', () => {
  const answers = (body: unknown, status = 200) =>
    vi.fn<typeof fetch>(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));

  it('disconnects one app, and says so when that failed', async () => {
    const works = answers({ ok: true });
    expect(await disconnectApp('c1', works)).toEqual({ was: 'connected' });
    expect(works.mock.calls[0]).toMatchObject(['/api/admin/ai/connections', { method: 'DELETE', body: '{"id":"c1"}', credentials: 'same-origin' }]);
    expect(await disconnectApp('c1', answers({ message: 'Sign in.' }, 401))).toEqual({ problem: 'Sign in.' });
    const unsure = { problem: expect.stringMatching(/may still be connected/) };
    expect(await disconnectApp('c1', answers('<html>', 502))).toEqual(unsure);
    expect(await disconnectApp('c1', answers('<html>', 200))).toEqual(unsure);
    expect(await disconnectApp('c1', vi.fn(async () => Promise.reject(new TypeError('x'))))).toEqual(unsure);
  });

  it('loads the list again when the app was not connected any more', async () => {
    const list = { address: RESOURCE, connections: [], history: [] };
    const gone = { error: 'NOT_CONNECTED', message: 'This is not one of your connected apps.' };
    const send = (second: ReturnType<typeof answers>) =>
      vi.fn<typeof fetch>((address, init) => (init?.method === 'DELETE' ? answers(gone, 404) : second)(address, init));
    expect(await disconnectApp('c1', send(answers(list)))).toEqual({ was: 'gone', access: list });
    expect(await disconnectApp('c1', send(answers('<html>', 502)))).toEqual({
      problem: expect.stringMatching(/not one of your connected apps.*did not load.*reload this page/i),
    });
    // Switched off is another 404, and says nothing about this app.
    const off = await disconnectApp('c1', answers({ error: 'NOT_FOUND', message: 'Not found.' }, 404));
    expect(off).toEqual({ problem: 'Not found.' });
    const { grant } = await connect();
    await end(grant.id);
    const real = await end('00000000-0000-4000-8000-000000000000');
    expect(await real.json()).toEqual(gone);
  });

  it('loads the list, or says that it could not', async () => {
    const list = { address: RESOURCE, connections: [], history: [] };
    expect(await loadAccess(answers(list))).toEqual({ access: list });
    expect(await loadAccess(answers({ message: 'Sign in.' }, 401))).toEqual({ problem: 'Sign in.' });
    for (const send of [answers('<html>'), answers({}), vi.fn(async () => Promise.reject(new TypeError('x')))]) {
      expect(await loadAccess(send)).toMatchObject({ problem: expect.stringMatching(/did not load/) });
    }
  });

  it('copying reports success and failure', async () => {
    const writeText = vi.fn(async () => undefined);
    expect(await copyAddress(RESOURCE, { writeText })).toEqual({ ok: true, message: 'Address copied.' });
    expect(writeText).toHaveBeenCalledWith(RESOURCE);
    const failed = { ok: false, message: expect.stringMatching(/copy it yourself/) };
    expect(await copyAddress(RESOURCE, { writeText: async () => Promise.reject(new Error('no')) })).toEqual(failed);
    expect(await copyAddress(RESOURCE, undefined)).toEqual(failed);
  });
});
