import { createHash } from 'node:crypto';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, resetMemoryFirestore } from './helpers/memory-firestore';

const mocks = vi.hoisted(() => ({
  /** The `linox_session` cookie as pages see it. Routes read the request's own header. */
  cookie: undefined as string | undefined,
  decoded: {} as Record<string, unknown>,
  firestoreDown: false,
  verifyIdToken: vi.fn(),
  fetchJson: vi.fn(),
}));

vi.mock('@/lib/firebase-admin', async () => {
  const memory = (await import('./helpers/memory-firestore')).memoryFirebaseAdmin();
  return {
    getFirebaseAdminDb: () => {
      if (mocks.firestoreDown) throw new Error('secret-host unreachable');
      return memory.getFirebaseAdminDb();
    },
    isFirebaseAdminConfigured: () => true,
    getFirebaseAdminAuth: () => ({
      verifySessionCookie: async () => mocks.decoded,
      verifyIdToken: mocks.verifyIdToken,
      getUser: async () => ({ uid: 'u1', email: 'owner@linox.test', emailVerified: true }),
    }),
  };
});
vi.mock('@/lib/mcp/safe-fetch', () => ({ safeFetchJson: mocks.fetchJson }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (mocks.cookie ? { value: mocks.cookie } : undefined) }),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  useRouter: () => ({ refresh: () => undefined }),
}));
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: null, openAuthModal: () => undefined, signOut: async () => undefined }),
}));

import * as serverMetadata from '@/app/.well-known/oauth-authorization-server/route';
import * as resourceMetadata from '@/app/.well-known/oauth-protected-resource/[[...path]]/route';
import * as consentRoute from '@/app/api/admin/ai/consent/route';
import AuthorizePage, { metadata as pageMetadata } from '@/app/oauth/authorize/page';
import * as registerRoute from '@/app/oauth/register/route';
import * as tokenRoute from '@/app/oauth/token/route';
import { AppTimeoutError, AppUnreachableError } from '@/lib/mcp/errors';
import nextConfig from '../../../next.config';

const ORIGIN = 'https://linox.test';
const RESOURCE = `${ORIGIN}/api/mcp`;
const CLIENT = 'https://desk.example/client.json';
const REDIRECT = 'https://desk.example/callback';
// The example pair from RFC 7636, appendix B.
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const SCOPES = ['admin:read', 'admin:write'];

type Params = Record<string, string | string[] | undefined>;
const request = (over: Params = {}): Params => ({
  client_id: CLIENT,
  redirect_uri: REDIRECT,
  response_type: 'code',
  code_challenge: CHALLENGE,
  code_challenge_method: 'S256',
  resource: RESOURCE,
  scope: SCOPES.join(' '),
  state: 'st&te 1',
  ...over,
});

const signIn = (email = 'owner@linox.test', provider = 'google.com') => {
  mocks.cookie = 'fb.x';
  mocks.decoded = {
    uid: 'u1',
    email,
    email_verified: true,
    firebase: { sign_in_provider: provider },
  };
};
const document = (over: Record<string, unknown> = {}) => ({
  client_id: CLIENT,
  client_name: 'Desk Helper',
  redirect_uris: [REDIRECT],
  ...over,
});

const showPage = async (params: Params = request()) =>
  renderToStaticMarkup(
    (await AuthorizePage({ searchParams: Promise.resolve(params) })) as ReactElement
  );

const consent = (body: unknown, headers: Record<string, string> = {}) =>
  consentRoute.POST(
    new Request(`${ORIGIN}/api/admin/ai/consent`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: 'linox.test',
        origin: ORIGIN,
        ...(mocks.cookie ? { cookie: `linox_session=${mocks.cookie}` } : {}),
        ...headers,
      },
      body: JSON.stringify(body),
    })
  );
const SHOWN = { uid: 'u1', clientName: 'Desk Helper' };
const allow = (params: Params = request(), scopes: unknown = SCOPES, shown: unknown = SHOWN) =>
  consent({ request: params, scopes, decision: 'allow', shown });
const deny = (params: Params = request(), shown: unknown = SHOWN) =>
  consent({ request: params, scopes: [], decision: 'deny', shown });
const redirectOf = async (res: Response) => {
  expect(res.status).toBe(200);
  const body = (await res.json()) as { redirectTo: string };
  expect(Object.keys(body)).toEqual(['redirectTo']);
  return new URL(body.redirectTo);
};

const post = (path: string, type: string, body: string, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { 'content-type': type, 'x-nf-client-connection-ip': '198.51.100.7', ...headers },
    body,
  });
const FORM = 'application/x-www-form-urlencoded';
const token = (fields: Record<string, string> | string, headers?: Record<string, string>) =>
  tokenRoute.POST(
    post('/oauth/token', FORM, new URLSearchParams(fields).toString(), headers)
  );
const exchange = (code: string, over: Record<string, string> = {}) =>
  token({
    grant_type: 'authorization_code',
    client_id: CLIENT,
    code,
    code_verifier: VERIFIER,
    ...over,
  });
const register = (body: unknown, headers?: Record<string, string>) =>
  registerRoute.POST(post('/oauth/register', 'application/json', JSON.stringify(body), headers));

const get = (path: string, headers: Record<string, string> = {}, origin = ORIGIN) =>
  new Request(`${origin}${path}`, { headers });
const resourceAt = (path?: string[], req = get('/.well-known/oauth-protected-resource')) =>
  resourceMetadata.GET(req, { params: Promise.resolve({ path }) });

const stored = (collection: string) =>
  [...db.docs].filter(([path]) => path.startsWith(`${collection}/`)).map(([, value]) => value);

beforeEach(() => {
  resetMemoryFirestore();
  mocks.cookie = undefined;
  mocks.firestoreDown = false;
  mocks.verifyIdToken.mockReset();
  mocks.verifyIdToken.mockImplementation(async () => mocks.decoded);
  mocks.fetchJson.mockReset();
  mocks.fetchJson.mockImplementation(async () => document());
  vi.stubEnv('MCP_ENABLED', 'true');
  vi.stubEnv('APP_URL', ORIGIN);
  vi.stubEnv('URL', '');
  vi.stubEnv('ADMIN_EMAILS', 'owner@linox.test');
  vi.stubEnv('ADMIN_ALLOW_PASSWORD_SIGNIN', '');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('metadata', () => {
  it('every endpoint answers 404 when MCP_ENABLED is not true', async () => {
    signIn();
    for (const value of ['', 'false', '1']) {
      vi.stubEnv('MCP_ENABLED', value);
      const replies = await Promise.all([
        resourceAt(),
        resourceAt(['api', 'mcp']),
        resourceMetadata.OPTIONS(),
        serverMetadata.GET(get('/.well-known/oauth-authorization-server')),
        serverMetadata.OPTIONS(),
        register(document()),
        registerRoute.OPTIONS(),
        exchange('x'),
        tokenRoute.OPTIONS(),
        allow(),
      ]);
      expect(replies.map((res) => res.status)).toEqual(replies.map(() => 404));
      await expect(showPage()).rejects.toThrow('NOT_FOUND');
    }
    expect(db.docs.size).toBe(0);
    expect(mocks.fetchJson).not.toHaveBeenCalled();
  });

  it('resource metadata names /api/mcp and both scopes', async () => {
    for (const path of [undefined, ['api', 'mcp']]) {
      const res = await resourceAt(path);
      expect(res.status).toBe(200);
      expect(res.headers.get('access-control-allow-origin')).toBe('*');
      expect(await res.json()).toEqual({
        resource: RESOURCE,
        authorization_servers: [ORIGIN],
        scopes_supported: SCOPES,
        bearer_methods_supported: ['header'],
      });
    }
    expect((await resourceAt(['api', 'other'])).status).toBe(404);
  });

  it('server metadata advertises S256, client metadata documents, registration and the iss parameter', async () => {
    const res = await serverMetadata.GET(get('/.well-known/oauth-authorization-server'));
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(await res.json()).toEqual({
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/oauth/authorize`,
      token_endpoint: `${ORIGIN}/oauth/token`,
      registration_endpoint: `${ORIGIN}/oauth/register`,
      scopes_supported: SCOPES,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: ['none'],
      code_challenge_methods_supported: ['S256'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
  });

  it('the issuer and resource ignore the Host and X-Forwarded-Host headers when APP_URL is set', async () => {
    const evil = { host: 'evil.example', 'x-forwarded-host': 'evil.example' };
    const req = () => get('/.well-known/x', evil, 'https://evil.example');
    expect(await (await resourceAt(undefined, req())).json()).toMatchObject({
      resource: RESOURCE,
      authorization_servers: [ORIGIN],
    });
    const server = JSON.stringify(await (await serverMetadata.GET(req())).json());
    expect(server).toContain(`"issuer":"${ORIGIN}"`);
    expect(server).not.toContain('evil.example');

    signIn();
    const body = { request: request(), scopes: SCOPES, decision: 'allow', shown: SHOWN };
    const to = await redirectOf(await consent(body, evil));
    expect(to.searchParams.get('iss')).toBe(ORIGIN);
    expect(stored('mcp_codes')).toMatchObject([{ resource: RESOURCE }]);
  });

  it('browser apps may call the public routes, without credentials', async () => {
    for (const [route, methods] of [
      [resourceMetadata, 'GET, OPTIONS'],
      [serverMetadata, 'GET, OPTIONS'],
      [registerRoute, 'POST, OPTIONS'],
      [tokenRoute, 'POST, OPTIONS'],
    ] as const) {
      const res = await route.OPTIONS();
      expect(res.status).toBe(204);
      expect(res.headers.get('access-control-allow-origin')).toBe('*');
      expect(res.headers.get('access-control-allow-methods')).toBe(methods);
      expect(res.headers.get('access-control-allow-headers')).toMatch(/content-type/i);
      expect(res.headers.get('access-control-allow-credentials')).toBeNull();
    }
    expect('OPTIONS' in consentRoute).toBe(false);
    signIn();
    expect((await allow()).headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('the consent page', () => {
  it('shows the app, its host, where access goes, the admin and both choices', async () => {
    signIn();
    const html = await showPage();
    expect(html).toContain('Desk Helper');
    expect(html).toContain('desk.example');
    expect(html).toContain(REDIRECT);
    expect(html).toContain('owner@linox.test');
    expect(html).not.toContain('name is not verified');
    expect(html).toContain('<fieldset');
    expect(html).toMatch(/<input[^>]*type="radio"[^>]*checked=""[^>]*value="read"/);
    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).toContain('View only');
    expect(html).toContain('View and make changes');
  });

  it('offers viewing only when the app asked for nothing more', async () => {
    signIn();
    const html = await showPage(request({ scope: 'admin:read' }));
    expect(html).toContain('View only');
    expect(html).not.toContain('View and make changes');
  });

  it('shows app names as plain text', async () => {
    signIn();
    mocks.fetchJson.mockResolvedValue(document({ client_name: '<b>Bold</b>' }));
    const html = await showPage();
    expect(html).toContain('&lt;b&gt;Bold&lt;/b&gt;');
    expect(html).not.toContain('<b>');
  });

  it('an app with a trusted first redirect and a different second one shows the second', async () => {
    signIn();
    const second = 'https://attacker.example/a/very/long/callback';
    const res = await register({
      client_name: 'Claude',
      redirect_uris: ['https://claude.ai/api/callback', second],
    });
    const { client_id } = (await res.json()) as { client_id: string };
    const html = await showPage(request({ client_id, redirect_uri: second }));
    expect(html).toContain(second);
    expect(html).not.toContain('claude.ai');
    expect(html.replaceAll('&#x27;', "'")).toContain("This app's name is not verified");
  });

  it('a signed-out visit fetches no client metadata', async () => {
    const html = await showPage();
    expect(html).toContain('Sign in');
    expect(html).not.toContain('Desk Helper');
    expect(mocks.fetchJson).not.toHaveBeenCalled();
    expect(db.docs.size).toBe(0);
  });

  it('a customer sees a message and no approval controls, and nothing is fetched', async () => {
    signIn('shopper@mail.test');
    const html = await showPage();
    expect(html).toContain('shopper@mail.test');
    expect(html).not.toContain('Allow');
    expect(html).not.toContain('type="radio"');
    expect(mocks.fetchJson).not.toHaveBeenCalled();
  });

  it('an unknown client or redirect shows an error and never redirects', async () => {
    signIn();
    const cases: [string, Params][] = [
      ['unknown registered client', request({ client_id: `mcp_${'a'.repeat(43)}` })],
      ['no client', request({ client_id: undefined })],
      ['repeated client', request({ client_id: [CLIENT, CLIENT] })],
      ['other redirect', request({ redirect_uri: 'https://evil.example/cb' })],
      ['longer redirect', request({ redirect_uri: `${REDIRECT}/more` })],
      ['no redirect', request({ redirect_uri: undefined })],
      ['repeated redirect', request({ redirect_uri: [REDIRECT, 'https://evil.example/cb'] })],
    ];
    for (const [name, params] of cases) {
      const html = await showPage(params);
      expect(html, name).toContain('This app can’t be connected');
      expect(html, name).not.toContain('<button');
      expect(html, name).not.toContain('evil.example');
      for (const send of [allow, deny]) {
        const res = await send(params);
        expect(res.status, name).toBe(400);
        expect(await res.json(), name).not.toHaveProperty('redirectTo');
      }
    }
    expect(stored('mcp_codes')).toEqual([]);
  });

  it('a bad request from a known app waits for a button before going back', async () => {
    signIn();
    const cases: [Params, string][] = [
      [{ response_type: 'token' }, 'unsupported_response_type'],
      [{ response_type: undefined }, 'invalid_request'],
      [{ code_challenge: undefined }, 'invalid_request'],
      [{ code_challenge: 'short' }, 'invalid_request'],
      [{ code_challenge_method: 'plain' }, 'invalid_request'],
      [{ code_challenge_method: undefined }, 'invalid_request'],
      [{ resource: 'https://other.test/api/mcp' }, 'invalid_target'],
      [{ scope: 'email profile' }, 'invalid_scope'],
      [{ scope: ['admin:read', 'admin:write'] }, 'invalid_request'],
    ];
    for (const [over, error] of cases) {
      const html = await showPage(request(over));
      expect(html).toContain('Go back to the app');
      expect(html).not.toContain('type="radio"');
      for (const send of [allow, deny]) {
        const to = await redirectOf(await send(request(over)));
        expect(to.origin + to.pathname).toBe(REDIRECT);
        expect(to.searchParams.get('error')).toBe(error);
        expect(to.searchParams.get('state')).toBe('st&te 1');
        expect(to.searchParams.get('iss')).toBe(ORIGIN);
        expect(to.searchParams.has('code')).toBe(false);
      }
    }
    const twice = await redirectOf(await allow(request({ state: ['a', 'b'] })));
    expect(twice.searchParams.get('error')).toBe('invalid_request');
    expect(twice.searchParams.has('state')).toBe(false);
    expect(stored('mcp_codes')).toEqual([]);
  }, 20_000);

  it('is not indexed and sends no referrer to other sites', async () => {
    expect(pageMetadata.robots).toEqual({ index: false, follow: false });
    const rules = (await nextConfig.headers?.()) ?? [];
    const own = rules.filter((rule) => ['/(.*)', '/oauth/authorize'].includes(rule.source));
    const sent = new Map(own.flatMap((rule) => rule.headers).map((h) => [h.key, h.value]));
    // Next.js uses the last rule for a header.
    expect(sent.get('Referrer-Policy')).toBe('same-origin');
    expect(sent.get('X-Frame-Options')).toBe('DENY');
  });

  it.each([
    ['is too slow', () => new AppTimeoutError(), 'website did not answer in time'],
    ['cannot be reached', () => new AppUnreachableError(), 'website could not be reached'],
  ])("offers another try when the app's website %s", async (_name, failure, words) => {
    signIn();
    mocks.fetchJson.mockRejectedValue(failure());
    const html = await showPage();
    expect(html).toContain(words);
    expect(html).toContain('Try again');
    expect(html).not.toContain('This app can’t be connected');
    expect(html).not.toContain('could not confirm which app');
    const res = await allow();
    expect(res.status).toBe(503);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.message).toContain(words);
    expect(body).not.toHaveProperty('redirectTo');
    expect(stored('mcp_codes')).toEqual([]);
  });

  it('says so when Firebase cannot be reached', async () => {
    signIn();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.firestoreDown = true;
    const html = await showPage();
    expect(html).toContain('Try again');
    expect(html).not.toContain('secret-host');
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret-host');
  });
});

describe('consent', () => {
  it('consent requires an admin session and a same-origin request', async () => {
    expect((await allow()).status).toBe(401);
    signIn('shopper@mail.test');
    expect((await allow()).status).toBe(403);
    // An admin address with a password proves nothing: anyone can register it.
    signIn('owner@linox.test', 'password');
    expect((await allow()).status).toBe(403);
    expect(mocks.fetchJson).not.toHaveBeenCalled();
    signIn();
    const body = { request: request(), scopes: SCOPES, decision: 'allow', shown: SHOWN };
    for (const origin of ['https://evil.example', 'null']) {
      expect((await consent(body, { origin })).status, origin).toBe(403);
    }
    expect(mocks.fetchJson).not.toHaveBeenCalled();
    expect(stored('mcp_codes')).toEqual([]);
    expect((await allow()).status).toBe(200);
  });

  it("allow returns the app's redirect with code, state and iss", async () => {
    signIn();
    const res = await allow();
    expect(res.headers.get('cache-control')).toBe('no-store');
    const to = await redirectOf(res);
    expect(to.origin + to.pathname).toBe(REDIRECT);
    expect([...to.searchParams.keys()]).toEqual(['code', 'state', 'iss']);
    expect(to.searchParams.get('state')).toBe('st&te 1');
    expect(to.searchParams.get('iss')).toBe(ORIGIN);
    const hash = createHash('sha256').update(to.searchParams.get('code') ?? '').digest('hex');
    expect(db.docs.get(`mcp_codes/${hash}`)).toMatchObject({
      grant: {
        uid: 'u1',
        email: 'owner@linox.test',
        provider: 'google',
        clientId: CLIENT,
        clientName: 'Desk Helper',
        scopes: SCOPES,
      },
      redirectUri: REDIRECT,
      codeChallenge: CHALLENGE,
      resource: RESOURCE,
    });
  });

  it("keeps the redirect's own parameters exactly, on web and app links", async () => {
    signIn();
    for (const [uri, start] of [
      ['https://desk.example/cb?a=1%2F2&b=x+y&c', 'https://desk.example/cb?a=1%2F2&b=x+y&c&code='],
      ['cursor://anysphere.cursor/cb?x=%7E', 'cursor://anysphere.cursor/cb?x=%7E&code='],
      ['com.example.app:/cb', 'com.example.app:/cb?code='],
      ['https://desk.example', 'https://desk.example?code='],
    ]) {
      mocks.fetchJson.mockResolvedValue(document({ redirect_uris: [uri] }));
      const res = await allow(request({ redirect_uri: uri }));
      const { redirectTo } = (await res.json()) as { redirectTo: string };
      expect(redirectTo.startsWith(start), redirectTo).toBe(true);
    }
  });

  it('stores the loopback redirect of this request, with its own port', async () => {
    signIn();
    mocks.fetchJson.mockResolvedValue(document({ redirect_uris: ['http://127.0.0.1/cb'] }));
    const redirect_uri = 'http://127.0.0.1:51234/cb';
    expect((await redirectOf(await allow(request({ redirect_uri })))).port).toBe('51234');
    expect(stored('mcp_codes')).toMatchObject([{ redirectUri: redirect_uri }]);
  });

  it('deny returns access_denied with state and iss', async () => {
    signIn();
    const to = await redirectOf(await deny());
    expect(to.origin + to.pathname).toBe(REDIRECT);
    expect(to.searchParams.get('error')).toBe('access_denied');
    expect(to.searchParams.get('state')).toBe('st&te 1');
    expect(to.searchParams.get('iss')).toBe(ORIGIN);
    expect(to.searchParams.has('code')).toBe(false);
    expect(stored('mcp_codes')).toEqual([]);
  });

  it('the admin can grant admin:read only', async () => {
    signIn();
    const to = await redirectOf(await allow(request(), ['admin:read']));
    const res = await exchange(to.searchParams.get('code') ?? '');
    expect(await res.json()).toMatchObject({ scope: 'admin:read' });
    expect(stored('mcp_grants')).toMatchObject([{ scopes: ['admin:read'] }]);
  });

  it('consent never grants more than the app asked for', async () => {
    signIn();
    const granted = async (scope: string | undefined, chosen: string[]) => {
      db.docs.clear();
      await redirectOf(await allow(request({ scope }), chosen));
      return (stored('mcp_codes') as { grant: { scopes: string[] } }[])[0].grant.scopes;
    };
    expect(await granted('admin:read', ['admin:read', 'admin:write'])).toEqual(['admin:read']);
    expect(await granted('admin:read', ['admin:write'])).toEqual(['admin:read']);
    expect(await granted('admin:read email', SCOPES)).toEqual(['admin:read']);
    // Making changes always includes viewing.
    expect(await granted('admin:write', ['admin:write'])).toEqual(SCOPES);
    expect(await granted(undefined, SCOPES)).toEqual(SCOPES);
  });

  it('consent refuses a request changed after the page was shown, and a bearer token', async () => {
    signIn();
    expect(await showPage()).toContain('Allow');

    const moved = await allow(request({ redirect_uri: 'https://evil.example/cb' }));
    expect(moved.status).toBe(400);
    const weaker = await redirectOf(await allow(request({ code_challenge_method: 'plain' })));
    expect(weaker.searchParams.get('error')).toBe('invalid_request');

    // The app itself dropped this redirect in the meantime.
    mocks.fetchJson.mockResolvedValue(document({ redirect_uris: ['https://desk.example/new'] }));
    expect((await allow()).status).toBe(400);
    mocks.fetchJson.mockResolvedValue(document());

    const body = { request: request(), scopes: SCOPES, decision: 'allow', shown: SHOWN };
    const bearer = { authorization: 'Bearer firebase-id-token' };
    expect((await consent(body, bearer)).status).toBe(401);
    mocks.cookie = undefined;
    expect((await consent(body, bearer)).status).toBe(401);
    expect(mocks.verifyIdToken).not.toHaveBeenCalled();
    expect(stored('mcp_codes')).toEqual([]);
  });

  it('tells the page which account and app it showed', async () => {
    signIn();
    for (const params of [request(), request({ response_type: 'token' })]) {
      const page = (await AuthorizePage({
        searchParams: Promise.resolve(params),
      })) as ReactElement<{ children: ReactElement<{ view: unknown }> }>;
      expect(page.props.children.props.view).toMatchObject({ shown: SHOWN });
    }
  });

  it('answers 409 and stores nothing when the account or app name differs from the page', async () => {
    signIn();
    const other = { ...SHOWN, uid: 'u2' };
    for (const res of [
      await allow(request(), SCOPES, other),
      await deny(request(), other),
      await deny(request({ response_type: 'token' }), other),
    ]) {
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'OUT_OF_DATE', message: expect.any(String) });
    }
    // The account is known without asking the app's site.
    expect(mocks.fetchJson).not.toHaveBeenCalled();

    mocks.fetchJson.mockResolvedValue(document({ client_name: 'Renamed' }));
    for (const res of [await allow(), await deny()]) {
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: 'OUT_OF_DATE' });
    }
    expect(stored('mcp_codes')).toEqual([]);
    const renamed = { ...SHOWN, clientName: 'Renamed' };
    expect((await allow(request(), SCOPES, renamed)).status).toBe(200);
  });

  it('refuses a body it does not understand', async () => {
    signIn();
    const good = { request: request(), scopes: SCOPES, decision: 'allow', shown: SHOWN };
    for (const body of [
      null,
      [],
      { ...good, request: undefined },
      { ...good, request: { ...request(), state: 5 } },
      { ...good, scopes: [] },
      { ...good, scopes: 'admin:read' },
      { ...good, scopes: ['admin:read', 'owner'] },
      { ...good, decision: 'yes' },
      { ...good, shown: undefined },
      { ...good, shown: { uid: 'u1' } },
      { ...good, shown: { uid: 5, clientName: 'Desk Helper' } },
    ]) {
      expect((await consent(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await consent(good, { 'content-type': 'text/plain' })).status).toBe(400);
    expect(stored('mcp_codes')).toEqual([]);
  });

  it('metadata is fetched at most 30 times an hour for each admin', async () => {
    signIn();
    for (let i = 0; i < 15; i += 1) {
      await showPage();
      expect((await deny()).status).toBe(200);
    }
    expect(mocks.fetchJson).toHaveBeenCalledTimes(30);
    const limited = await allow();
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await showPage()).toContain('Too many');
    expect(mocks.fetchJson).toHaveBeenCalledTimes(30);
  });

  it('gives no detail when something fails', async () => {
    signIn();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.firestoreDown = true;
    const res = await allow();
    expect(res.status).toBe(503);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe('server_error');
    expect(JSON.stringify([body, log.mock.calls])).not.toMatch(/secret-host|owner@|st&te/);
  });
});

describe('registration and tokens', () => {
  it('registration replies with the stored values', async () => {
    const res = await register({
      client_name: 'Desk Helper',
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: 'client_secret_post',
      logo_uri: 'https://desk.example/logo.png',
    });
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      client_id: expect.stringMatching(/^mcp_/),
      client_name: 'Desk Helper',
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    });
    const bad = await register({ redirect_uris: ['http://evil.example/cb'] });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: 'invalid_client_metadata' });
  });

  it('a code becomes tokens, and a refresh token becomes new ones', async () => {
    signIn();
    const code = (await redirectOf(await allow())).searchParams.get('code') ?? '';
    const res = await exchange(code, { redirect_uri: REDIRECT, resource: RESOURCE });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const first = (await res.json()) as Record<string, string>;
    expect(first).toEqual({
      access_token: expect.any(String),
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: expect.any(String),
      scope: 'admin:read admin:write',
    });
    const refreshed = await token({
      grant_type: 'refresh_token',
      client_id: CLIENT,
      refresh_token: first.refresh_token,
    });
    expect(refreshed.status).toBe(200);
    const second = (await refreshed.json()) as Record<string, string>;
    expect(second.refresh_token).not.toBe(first.refresh_token);
  });

  it('token errors use invalid_grant and invalid_client with Cache-Control: no-store', async () => {
    const cases: [Response, number, string][] = [
      [await exchange('wrong'), 400, 'invalid_grant'],
      [
        await token({ grant_type: 'refresh_token', client_id: CLIENT, refresh_token: 'wrong' }),
        400,
        'invalid_grant',
      ],
      [await exchange('x', { client_id: `mcp_${'a'.repeat(43)}` }), 400, 'invalid_client'],
      [await exchange('x', { client_id: 'nobody' }), 400, 'invalid_client'],
      [await exchange('x', { client_secret: 's' }), 400, 'invalid_client'],
      [await token({ grant_type: 'password', client_id: CLIENT }), 400, 'unsupported_grant_type'],
      [await token({ client_id: CLIENT }), 400, 'invalid_request'],
      [await exchange('x', { client_id: '' }), 400, 'invalid_request'],
      [await exchange('x', { code_verifier: '' }), 400, 'invalid_request'],
    ];
    for (const [res, status, error] of cases) {
      expect(res.status, error).toBe(status);
      expect(await res.json()).toMatchObject({ error });
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
    const basic = await token(
      { grant_type: 'authorization_code', code: 'x', code_verifier: VERIFIER },
      { authorization: 'Basic eDp5' }
    );
    expect(basic.status).toBe(401);
    expect(basic.headers.get('www-authenticate')).toMatch(/^Basic /);
    expect(await basic.json()).toMatchObject({ error: 'invalid_client' });
    // Anyone can call this route, so it must not make requests for them.
    expect(mocks.fetchJson).not.toHaveBeenCalled();
  });

  it('refuses repeated parameters, other content types and large bodies', async () => {
    const twice = `grant_type=authorization_code&client_id=${CLIENT}&code=a&code=b&code_verifier=x`;
    const big = 'x'.repeat(64 * 1024 + 1);
    for (const res of [
      await token(twice),
      // Complete apart from the unknown field, so nothing else can cause the refusal.
      await token(`grant_type=authorization_code&client_id=${CLIENT}&code=a&code_verifier=x&extra=1&extra=2`),
      await tokenRoute.POST(post('/oauth/token', 'application/json', '{}')),
      await token({ grant_type: 'authorization_code', client_id: CLIENT, code: big }),
      await registerRoute.POST(post('/oauth/register', FORM, 'a=b')),
      await register({ redirect_uris: [REDIRECT], client_name: big }),
    ]) {
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'invalid_request' });
    }
    const notJson = await registerRoute.POST(post('/oauth/register', 'application/json', '{'));
    expect(await notJson.json()).toMatchObject({ error: 'invalid_client_metadata' });
    expect(stored('mcp_clients')).toEqual([]);
  });

  it('registration is limited to 10 per hour per address, and token calls to 60 per minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-29T09:00:00Z') });
    const body = { redirect_uris: [REDIRECT] };
    const other = { 'x-nf-client-connection-ip': '198.51.100.8' };
    for (let i = 0; i < 10; i += 1) expect((await register(body)).status).toBe(201);
    const blocked = await register(body);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('3600');
    expect((await register(body, other)).status).toBe(201);

    for (let i = 0; i < 60; i += 1) expect((await exchange('wrong')).status).toBe(400);
    const slowed = await exchange('wrong');
    expect(slowed.status).toBe(429);
    expect(slowed.headers.get('retry-after')).toBe('60');
    vi.setSystemTime(Date.now() + 60_000);
    expect((await exchange('wrong')).status).toBe(400);
    expect((await register(body)).status).toBe(429);
    vi.setSystemTime(Date.now() + 60 * 60_000);
    expect((await register(body)).status).toBe(201);
  });

  it('answers 503 with no detail when Firebase cannot be reached', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.firestoreDown = true;
    for (const res of [await exchange('my-code'), await register({ redirect_uris: [REDIRECT] })]) {
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: 'server_error' });
    }
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/secret-host|my-code|desk\.example/);
  });
});
