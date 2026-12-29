import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, resetMemoryFirestore } from './helpers/memory-firestore';

const { getUser } = vi.hoisted(() => ({ getUser: vi.fn() }));
vi.mock('@/lib/firebase-admin', async () => ({
  ...(await import('./helpers/memory-firestore')).memoryFirebaseAdmin(),
  getFirebaseAdminAuth: () => ({ getUser }),
}));

import { isMcpEnabled, mcpResourceUrl } from '@/lib/mcp/config';
import {
  createCode,
  exchangeCode,
  listGrants,
  refreshTokens,
  revokeGrant,
  setUiSupport,
  verifyAccessToken,
} from '@/lib/mcp/oauth-store';
import type { McpGrant, TokenPair } from '@/lib/mcp/oauth-store';

const START = Date.parse('2026-12-29T09:00:00.000Z');
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const RESOURCE = 'https://linox.test/api/mcp';
const OTHER_RESOURCE = 'https://other.test/api/mcp';
const CLIENT = 'https://desk.example/client.json';
const REDIRECT = 'https://desk.example/callback';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
// The example pair from RFC 7636, appendix B.
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const ADMIN = 'owner@linox.test';

const INVALID_GRANT = { name: 'OAuthError', code: 'invalid_grant' };

const live = (over: Record<string, unknown> = {}) => ({
  uid: 'u1',
  email: ADMIN,
  emailVerified: true,
  disabled: false,
  ...over,
});
const firebaseError = (code: string) => Object.assign(new Error('firebase'), { code });
const after = (ms: number) => vi.setSystemTime(Date.now() + ms);

const approve = (over: Partial<McpGrant> = {}, codeChallenge = CHALLENGE) =>
  createCode({
    grant: {
      uid: 'u1',
      email: ADMIN,
      provider: 'google',
      clientId: CLIENT,
      clientName: 'Desk Helper',
      scopes: ['admin:read', 'admin:write'],
      ...over,
    },
    redirectUri: REDIRECT,
    codeChallenge,
    resource: RESOURCE,
  });
const exchange = (code: string, over: Partial<Parameters<typeof exchangeCode>[0]> = {}) =>
  exchangeCode({
    code,
    clientId: CLIENT,
    redirectUri: REDIRECT,
    codeVerifier: VERIFIER,
    resource: RESOURCE,
    ...over,
  });
const refresh = (refreshToken: string, over: Record<string, string> = {}) =>
  refreshTokens({ refreshToken, clientId: CLIENT, resource: RESOURCE, ...over });
const verify = (pair: TokenPair) => verifyAccessToken(pair.accessToken, RESOURCE);
const connect = async (over: Partial<McpGrant> = {}) => exchange(await approve(over));

const paths = (collection: string) =>
  [...db.docs.keys()].filter((path) => path.startsWith(`${collection}/`));
const grants = () => paths('mcp_grants').map((path) => db.docs.get(path) as McpGrant);
const sha = (token: string) => createHash('sha256').update(token).digest('hex');
const tokenDoc = (token: string) =>
  db.docs.get(`mcp_tokens/${sha(token)}`) as Record<string, unknown> | undefined;

beforeEach(() => {
  resetMemoryFirestore();
  // Only the clock is faked: the in-memory Firestore needs real timers.
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  vi.stubEnv('ADMIN_EMAILS', ADMIN);
  vi.stubEnv('ADMIN_ALLOW_PASSWORD_SIGNIN', '');
  getUser.mockReset();
  getUser.mockImplementation(async () => live());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('config', () => {
  it('is off unless MCP_ENABLED is true', () => {
    for (const value of ['', 'false', '1', 'yes']) {
      vi.stubEnv('MCP_ENABLED', value);
      expect(isMcpEnabled(), value).toBe(false);
    }
    vi.stubEnv('MCP_ENABLED', 'true');
    expect(isMcpEnabled()).toBe(true);
    expect(mcpResourceUrl('https://linox.test')).toBe(RESOURCE);
  });
});

describe('codes', () => {
  it('a code works once, for 60 seconds, with the right PKCE verifier, redirect, client and resource', async () => {
    const code = await approve();
    expect(grants()).toEqual([]);
    after(60 * SECOND - 1);
    const pair = await exchange(code);
    expect(pair).toEqual({
      accessToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      refreshToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      expiresIn: 3600,
      scopes: ['admin:read', 'admin:write'],
    });
    const now = new Date(START + 60 * SECOND - 1).toISOString();
    expect(await verify(pair)).toEqual({
      id: expect.any(String),
      uid: 'u1',
      email: ADMIN,
      provider: 'google',
      clientId: CLIENT,
      clientName: 'Desk Helper',
      scopes: ['admin:read', 'admin:write'],
      uiSupported: false,
      createdAt: now,
      lastUsedAt: now,
    });

    const late = await approve();
    after(60 * SECOND);
    await expect(exchange(late)).rejects.toMatchObject(INVALID_GRANT);
    await expect(exchange('unknown')).rejects.toMatchObject(INVALID_GRANT);
    expect(grants()).toHaveLength(1);
  });

  it.each([
    ['verifier', { codeVerifier: 'a'.repeat(43) }],
    ['short verifier', { codeVerifier: 'a'.repeat(42) }],
    ['redirect', { redirectUri: 'https://desk.example/other' }],
    ['client', { clientId: 'https://evil.example/client.json' }],
    ['resource', { resource: OTHER_RESOURCE }],
  ])('a wrong %s is refused and spends the code', async (_name, over) => {
    const code = await approve();
    await expect(exchange(code, over)).rejects.toMatchObject(INVALID_GRANT);
    await expect(exchange(code)).rejects.toMatchObject(INVALID_GRANT);
    expect(grants()).toEqual([]);
    expect(paths('mcp_tokens')).toEqual([]);
  });

  it('checks the length and characters of the verifier', async () => {
    const challenge = (verifier: string) =>
      createHash('sha256').update(verifier).digest('base64url');
    // The hash matches in every case, so only the format rule can refuse.
    for (const bad of ['a'.repeat(42), 'a'.repeat(129), `${'a'.repeat(42)}!`, `${'a'.repeat(43)}\n`]) {
      const code = await approve({}, challenge(bad));
      await expect(exchange(code, { codeVerifier: bad })).rejects.toMatchObject(INVALID_GRANT);
    }
    for (const good of ['a'.repeat(128), `${'a'.repeat(39)}-._~`]) {
      const code = await approve({}, challenge(good));
      await expect(exchange(code, { codeVerifier: good })).resolves.toBeTruthy();
    }
  });

  it('only S256 challenges are accepted', async () => {
    const bad = ['', 'a'.repeat(42), 'a'.repeat(44), `${'a'.repeat(42)}=`, `${'a'.repeat(42)}~`];
    for (const challenge of bad) {
      await expect(approve({}, challenge), challenge).rejects.toMatchObject({
        name: 'OAuthError',
        code: 'invalid_request',
      });
    }
    // A "plain" challenge is the verifier itself.
    const code = await approve({}, VERIFIER);
    await expect(exchange(code)).rejects.toMatchObject(INVALID_GRANT);
  });

  it('using a code twice ends the connection it created', async () => {
    const code = await approve();
    const pair = await exchange(code);
    const other = await connect();
    await expect(exchange(code)).rejects.toMatchObject(INVALID_GRANT);
    expect(await verify(pair)).toBeNull();
    await expect(refresh(pair.refreshToken)).rejects.toMatchObject(INVALID_GRANT);
    expect(await verify(other)).not.toBeNull();
  });

  it.each([
    ['verifier', { codeVerifier: 'a'.repeat(43) }],
    ['client', { clientId: 'https://evil.example/client.json' }],
  ])('a second use with the wrong %s is refused and leaves the connection alone', async (_name, over) => {
    const code = await approve();
    const pair = await exchange(code);
    await expect(exchange(code, over)).rejects.toMatchObject(INVALID_GRANT);
    expect(await verify(pair)).not.toBeNull();
    // The right client and verifier still count as reuse afterwards.
    await expect(exchange(code)).rejects.toMatchObject(INVALID_GRANT);
    expect(await verify(pair)).toBeNull();
  });

  it('notices reuse until 1 hour after the code expired', async () => {
    const code = await approve();
    const pair = await exchange(code);
    after(MINUTE + HOUR - 1);
    await approve();
    await expect(exchange(code)).rejects.toMatchObject(INVALID_GRANT);
    expect(grants()[0].revokedAt).toBeTruthy();
    await expect(refresh(pair.refreshToken)).rejects.toMatchObject(INVALID_GRANT);
  });

  it('the redirect may be left out, but must match exactly when given', async () => {
    await expect(exchange(await approve(), { redirectUri: undefined })).resolves.toBeTruthy();
    for (const redirectUri of ['', `${REDIRECT}/`]) {
      const code = await approve();
      await expect(exchange(code, { redirectUri })).rejects.toMatchObject(INVALID_GRANT);
    }
    // PKCE still decides when the redirect is missing.
    const code = await approve();
    await expect(
      exchange(code, { redirectUri: undefined, codeVerifier: 'a'.repeat(43) })
    ).rejects.toMatchObject(INVALID_GRANT);
  });

  it('gives the same result when the reply to a saved exchange is lost', async () => {
    const code = await approve();
    db.loseNextCommitReply = true;
    const pair = await exchange(code);
    expect(db.loseNextCommitReply).toBe(false);
    expect(grants()).toHaveLength(1);
    expect(paths('mcp_tokens')).toHaveLength(2);
    expect(pair.scopes).toEqual(['admin:read', 'admin:write']);
    expect(await verify(pair)).not.toBeNull();

    // A wrong attempt stays wrong, and a separate call is still reuse.
    const wrong = await approve();
    db.loseNextCommitReply = true;
    await expect(exchange(wrong, { clientId: 'other' })).rejects.toMatchObject(INVALID_GRANT);
    await expect(exchange(code)).rejects.toMatchObject(INVALID_GRANT);
    expect(await verify(pair)).toBeNull();
  });

  it('two exchanges of one code at the same moment give at most one working connection', async () => {
    const code = await approve();
    const results = await Promise.allSettled([exchange(code), exchange(code), exchange(code)]);
    const pairs = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    expect(pairs).toHaveLength(1);
    expect(grants()).toHaveLength(1);
    expect(grants()[0].revokedAt).toBeTruthy();
    expect(await verify(pairs[0])).toBeNull();
  });

  it('returns the tokens of the attempt that was saved', async () => {
    const code = await approve();
    const [codePath] = paths('mcp_codes');
    // Another write lands mid-transaction, so the first attempt is thrown away.
    db.beforeCommit = () => db.versions.set(codePath, 99);
    const pair = await exchange(code);
    expect(grants()).toHaveLength(1);
    expect(paths('mcp_tokens')).toHaveLength(2);
    expect(await verify(pair)).not.toBeNull();

    db.beforeCommit = () => db.versions.set(`mcp_tokens/${sha(pair.refreshToken)}`, 99);
    const next = await refresh(pair.refreshToken);
    expect(paths('mcp_tokens')).toHaveLength(4);
    expect(await verify(next)).not.toBeNull();
    await expect(refresh(next.refreshToken)).resolves.toBeTruthy();
  });

  it('saves nothing when the save fails, so the app can try again', async () => {
    const code = await approve();
    db.failNextCommit = true;
    await expect(exchange(code)).rejects.toThrow('commit failed');
    await expect(exchange(code)).resolves.toBeTruthy();
  });

  it('keeps the email out of a code that has been used', async () => {
    const code = await approve();
    await exchange(code);
    expect(JSON.stringify(db.docs.get(`mcp_codes/${sha(code)}`))).not.toContain(ADMIN);
  });
});

describe('access tokens', () => {
  it('an access token stops after 1 hour and only works for its own resource', async () => {
    const pair = await connect();
    expect(await verifyAccessToken(pair.accessToken, OTHER_RESOURCE)).toBeNull();
    after(HOUR - 1);
    expect(await verify(pair)).not.toBeNull();
    after(1);
    expect(await verify(pair)).toBeNull();
  });

  it('refuses a refresh token, an unknown token and an empty one', async () => {
    const pair = await connect();
    for (const token of [pair.refreshToken, 'unknown', '']) {
      expect(await verifyAccessToken(token, RESOURCE)).toBeNull();
    }
    expect(getUser).not.toHaveBeenCalled();
    await expect(refresh(pair.accessToken)).rejects.toMatchObject(INVALID_GRANT);
    expect(await verify(pair)).not.toBeNull();
  });

  it('verifyAccessToken returns null for a disabled account, a removed admin email and a revoked connection', async () => {
    const pair = await connect();
    const refused: Record<string, unknown>[] = [
      { disabled: true },
      { email: 'someone@else.test' },
      { email: undefined },
      { emailVerified: false },
      { customClaims: { admin: 'true' }, email: 'someone@else.test' },
    ];
    for (const over of refused) {
      getUser.mockResolvedValueOnce(live(over));
      expect(await verify(pair), JSON.stringify(over)).toBeNull();
    }
    getUser.mockRejectedValueOnce(firebaseError('auth/user-not-found'));
    expect(await verify(pair)).toBeNull();
    vi.stubEnv('ADMIN_EMAILS', 'new@linox.test');
    expect(await verify(pair)).toBeNull();
    getUser.mockResolvedValueOnce(live({ customClaims: { admin: true } }));
    expect(await verify(pair)).not.toBeNull();
    vi.stubEnv('ADMIN_EMAILS', ADMIN);
    expect(await verify(pair)).not.toBeNull();

    expect(await revokeGrant(grants()[0].id, 'u1')).toBe(true);
    expect(await verify(pair)).toBeNull();
  });

  it('applies the Google sign-in rule to the stored provider', async () => {
    const pair = await connect({ provider: 'password' });
    expect(await verify(pair)).toBeNull();
    vi.stubEnv('ADMIN_ALLOW_PASSWORD_SIGNIN', 'true');
    expect(await verify(pair)).not.toBeNull();
  });

  it('ends with the approved email, even if the account moves to another admin address', async () => {
    const other = 'second@linox.test';
    vi.stubEnv('ADMIN_EMAILS', `${ADMIN},${other}`);
    const pair = await connect();
    getUser.mockImplementation(async () => live({ email: other }));
    expect(await verify(pair)).toBeNull();
    await expect(refresh(pair.refreshToken)).rejects.toMatchObject(INVALID_GRANT);

    // The admin claim belongs to the account, whatever its address.
    getUser.mockImplementation(async () => live({ email: other, customClaims: { admin: true } }));
    expect(await verify(pair)).not.toBeNull();
    await expect(refresh(pair.refreshToken)).resolves.toBeTruthy();
  });

  it('ignores letter case and spaces when comparing the approved email', async () => {
    const pair = await connect({ email: ` ${ADMIN.toUpperCase()} ` });
    expect(grants()[0].email).toBe(ADMIN);
    getUser.mockImplementation(async () => live({ email: 'Owner@Linox.test' }));
    expect(await verify(pair)).not.toBeNull();
    await expect(refresh(pair.refreshToken)).resolves.toBeTruthy();
  });

  it('refuses a connection that is ended during the account check', async () => {
    const pair = await connect();
    getUser.mockImplementation(async () => {
      await revokeGrant(grants()[0].id, 'u1');
      return live();
    });
    expect(await verify(pair)).toBeNull();
  });

  it('verifyAccessToken throws when Firebase cannot be reached', async () => {
    const pair = await connect();
    getUser.mockRejectedValue(firebaseError('app/network-error'));
    await expect(verify(pair)).rejects.toThrow('firebase');
  });

  it('writes lastUsedAt at most once every 5 minutes', async () => {
    const pair = await connect();
    const [path] = paths('mcp_grants');
    const version = () => db.versions.get(path);
    after(5 * MINUTE - 1);
    await verify(pair);
    expect(version()).toBe(1);
    after(1);
    const used = new Date().toISOString();
    const results = await Promise.all([verify(pair), verify(pair), verify(pair)]);
    expect(version()).toBe(2);
    expect(grants()[0].lastUsedAt).toBe(used);
    expect(results.map((grant) => grant?.lastUsedAt)).toEqual([used, used, used]);
  });

  it('recording use never undoes a revocation made at the same moment', async () => {
    const pair = await connect();
    const [path] = paths('mcp_grants');
    after(5 * MINUTE);
    db.beforeCommit = () => {
      db.docs.set(path, { ...grants()[0], revokedAt: new Date().toISOString() });
      db.versions.set(path, 99);
    };
    expect(await verify(pair)).toBeNull();
    expect(grants()[0].revokedAt).toBeTruthy();
  });
});

describe('refresh tokens', () => {
  it('refreshing returns a new pair and retires the old refresh token', async () => {
    const first = await connect({ scopes: ['admin:read'] });
    after(HOUR);
    const second = await refresh(first.refreshToken);
    expect(second).toMatchObject({ expiresIn: 3600, scopes: ['admin:read'] });
    expect(second.accessToken).not.toBe(first.accessToken);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(tokenDoc(first.refreshToken)?.usedAt).toBeTruthy();
    expect(tokenDoc(second.refreshToken)?.usedAt).toBeUndefined();
    expect(await verify(second)).toMatchObject({ scopes: ['admin:read'] });
    expect(grants()).toHaveLength(1);
    await expect(refresh(second.refreshToken)).resolves.toBeTruthy();
  });

  it('reusing an old refresh token ends the connection', async () => {
    const first = await connect();
    const second = await refresh(first.refreshToken);
    await expect(refresh(first.refreshToken)).rejects.toMatchObject(INVALID_GRANT);
    expect(await verify(second)).toBeNull();
    await expect(refresh(second.refreshToken)).rejects.toMatchObject(INVALID_GRANT);
  });

  it('the connection stays ended after a reuse is refused', async () => {
    const code = await approve();
    const first = await exchange(code);
    await expect(exchange(code)).rejects.toMatchObject(INVALID_GRANT);
    expect(grants()[0].revokedAt).toBe(new Date(START).toISOString());
    expect(await verify(first)).toBeNull();

    resetMemoryFirestore();
    const second = await connect();
    await refresh(second.refreshToken);
    await expect(refresh(second.refreshToken)).rejects.toMatchObject(INVALID_GRANT);
    expect(grants()[0].revokedAt).toBe(new Date(START).toISOString());
  });

  it('ends the connection on reuse even while Firebase cannot be reached', async () => {
    const pair = await connect();
    await refresh(pair.refreshToken);
    getUser.mockRejectedValue(firebaseError('app/network-error'));
    await expect(refresh(pair.refreshToken)).rejects.toMatchObject(INVALID_GRANT);
    expect(grants()[0].revokedAt).toBeTruthy();
  });

  it('two refreshes of one token at the same moment never leave two working token families', async () => {
    const pair = await connect();
    const results = await Promise.allSettled([1, 2, 3].map(() => refresh(pair.refreshToken)));
    const pairs = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    expect(pairs).toHaveLength(1);
    expect(await verify(pairs[0])).toBeNull();
    await expect(refresh(pairs[0].refreshToken)).rejects.toMatchObject(INVALID_GRANT);
  });

  it('a wrong client cannot retire a refresh token', async () => {
    const pair = await connect();
    const wrong: Record<string, string>[] = [{ clientId: 'https://evil.example/client.json' }, { resource: OTHER_RESOURCE }];
    for (const over of wrong) {
      await expect(refresh(pair.refreshToken, over)).rejects.toMatchObject(INVALID_GRANT);
    }
    expect(tokenDoc(pair.refreshToken)?.usedAt).toBeUndefined();
    await expect(refresh(pair.refreshToken)).resolves.toBeTruthy();
  });

  it('a connection ended during a refresh gives no new tokens', async () => {
    const pair = await connect();
    const [path] = paths('mcp_grants');
    db.beforeCommit = () => {
      db.docs.set(path, { ...grants()[0], revokedAt: new Date().toISOString() });
      db.versions.set(path, 99);
    };
    await expect(refresh(pair.refreshToken)).rejects.toMatchObject(INVALID_GRANT);
    expect(paths('mcp_tokens')).toHaveLength(2);
  });

  it('lasts 30 days from issue', async () => {
    const pair = await connect();
    after(30 * DAY - 1);
    const next = await refresh(pair.refreshToken);
    after(30 * DAY);
    await expect(refresh(next.refreshToken)).rejects.toMatchObject(INVALID_GRANT);
  });

  it('checks the live account, and an outage or refusal does not retire the token', async () => {
    const pair = await connect();
    getUser.mockResolvedValueOnce(live({ disabled: true }));
    await expect(refresh(pair.refreshToken)).rejects.toMatchObject(INVALID_GRANT);
    vi.stubEnv('ADMIN_EMAILS', '');
    await expect(refresh(pair.refreshToken)).rejects.toMatchObject(INVALID_GRANT);
    vi.stubEnv('ADMIN_EMAILS', ADMIN);
    getUser.mockRejectedValueOnce(firebaseError('app/network-error'));
    await expect(refresh(pair.refreshToken)).rejects.toThrow('firebase');
    await expect(refresh(pair.refreshToken)).resolves.toBeTruthy();
  });

  it('gives the same result when the reply to a saved refresh is lost', async () => {
    const first = await connect();
    db.loseNextCommitReply = true;
    const second = await refresh(first.refreshToken);
    expect(db.loseNextCommitReply).toBe(false);
    expect(paths('mcp_tokens')).toHaveLength(4);
    expect(await verify(second)).not.toBeNull();
    await expect(refresh(second.refreshToken)).resolves.toBeTruthy();
    // A separate call with the old token is still reuse.
    await expect(refresh(first.refreshToken)).rejects.toMatchObject(INVALID_GRANT);
    expect(await verify(second)).toBeNull();
  });

  it('notices reuse right up to the old token\'s own expiry, whatever clean-up runs', async () => {
    const first = await connect();
    await refresh(first.refreshToken);
    after(30 * DAY - 1);
    await connect({ uid: 'u2' });
    await expect(refresh(first.refreshToken)).rejects.toMatchObject(INVALID_GRANT);
    expect(grants()[0].revokedAt).toBeTruthy();
  });
});

describe('missing or malformed input', () => {
  const INVALID_REQUEST = { name: 'OAuthError', code: 'invalid_request' };
  const without = <T extends object>(input: T, key: string, value: unknown) =>
    ({ ...input, [key]: value }) as T;

  it('is an invalid request, and spends nothing', async () => {
    const code = await approve();
    const exchangeInput = {
      code,
      clientId: CLIENT,
      redirectUri: REDIRECT,
      codeVerifier: VERIFIER,
      resource: RESOURCE,
    };
    const before = JSON.stringify([...db.docs]);
    for (const value of [undefined, null, '', 7, ['x']]) {
      for (const key of ['code', 'clientId', 'codeVerifier', 'resource']) {
        await expect(
          exchangeCode(without(exchangeInput, key, value)),
          `${key} ${value}`
        ).rejects.toMatchObject(INVALID_REQUEST);
      }
    }
    for (const value of [null, 7, ['x']]) {
      await expect(
        exchangeCode(without(exchangeInput, 'redirectUri', value))
      ).rejects.toMatchObject(INVALID_REQUEST);
    }
    expect(JSON.stringify([...db.docs])).toBe(before);

    const { refreshToken } = await exchangeCode(exchangeInput);
    const refreshInput = { refreshToken, clientId: CLIENT, resource: RESOURCE };
    for (const value of [undefined, null, '', 7, ['x']]) {
      for (const key of ['refreshToken', 'clientId', 'resource']) {
        await expect(
          refreshTokens(without(refreshInput, key, value)),
          `${key} ${value}`
        ).rejects.toMatchObject(INVALID_REQUEST);
      }
      expect(await verifyAccessToken(value as string, RESOURCE)).toBeNull();
      expect(await verifyAccessToken(refreshToken, value as string)).toBeNull();
    }
    await expect(refreshTokens(refreshInput)).resolves.toBeTruthy();
  });

  it('createCode stores nothing when a value is missing', async () => {
    const grant = {
      uid: 'u1',
      email: ADMIN,
      provider: 'google' as const,
      clientId: CLIENT,
      clientName: 'Desk Helper',
      scopes: ['admin:read' as const],
    };
    const input = { grant, redirectUri: REDIRECT, codeChallenge: CHALLENGE, resource: RESOURCE };
    for (const value of [undefined, null, 7]) {
      for (const key of ['grant', 'redirectUri', 'codeChallenge', 'resource']) {
        await expect(createCode(without(input, key, value)), key).rejects.toMatchObject(INVALID_REQUEST);
      }
      for (const key of ['uid', 'email', 'provider', 'clientId', 'clientName', 'scopes']) {
        await expect(
          createCode({ ...input, grant: without(grant, key, value) }),
          key
        ).rejects.toMatchObject(INVALID_REQUEST);
      }
    }
    expect(db.docs.size).toBe(0);
    await expect(createCode(input)).resolves.toBeTruthy();
  });
});

describe('clean-up', () => {
  /** Put `count` records in a collection that expire at the given moment. */
  const seed = (collection: string, name: string, count: number, expiresAt: number) => {
    for (let i = 0; i < count; i += 1) {
      db.docs.set(`${collection}/${name}-${i}`, { grantId: 'someone', expiresAt });
    }
  };
  const left = (collection: string, name: string) =>
    paths(collection).filter((path) => path.startsWith(`${collection}/${name}-`)).length;

  it('creating a token pair deletes up to 20 expired token records and no live one', async () => {
    seed('mcp_tokens', 'expired', 45, START);
    seed('mcp_tokens', 'live', 3, START + 1);
    const pair = await connect();
    expect(left('mcp_tokens', 'expired')).toBe(25);
    await refresh(pair.refreshToken);
    expect(left('mcp_tokens', 'expired')).toBe(5);
    expect(left('mcp_tokens', 'live')).toBe(3);
    expect(paths('mcp_tokens')).toHaveLength(5 + 3 + 4);
  });

  it('creating a code deletes up to 20 codes that expired over an hour ago', async () => {
    seed('mcp_codes', 'old', 25, START - HOUR);
    seed('mcp_codes', 'recent', 3, START - HOUR + 1);
    await approve();
    expect(left('mcp_codes', 'old')).toBe(5);
    expect(left('mcp_codes', 'recent')).toBe(3);
  });

  it('a failed clean-up does not fail the sign-in', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    db.failNextQuery = true;
    const code = await approve();
    db.failNextQuery = true;
    const pair = await exchange(code);
    db.failNextQuery = true;
    const next = await refresh(pair.refreshToken);
    expect(await verify(next)).not.toBeNull();
    expect(log).toHaveBeenCalledTimes(3);
    log.mockRestore();
  });
});

describe('connections', () => {
  it("lists a person's working connections, newest first", async () => {
    await connect({ clientName: 'Old' });
    after(MINUTE);
    await connect({ clientName: 'New' });
    await connect({ clientName: 'Theirs', uid: 'u2' });
    await connect({ clientName: 'Ended' });
    const ended = grants().find((grant) => grant.clientName === 'Ended');
    await revokeGrant(ended?.id ?? '', 'u1');
    expect((await listGrants('u1')).map((grant) => grant.clientName)).toEqual(['New', 'Old']);
  });

  it('leaves out a connection once every refresh token must have expired', async () => {
    const pair = await connect();
    after(HOUR);
    await refresh(pair.refreshToken);
    // Refreshing counts as use, so 30 days run from here.
    expect(grants()[0].lastUsedAt).toBe(new Date(START + HOUR).toISOString());
    after(30 * DAY + 5 * MINUTE - 1);
    expect(await listGrants('u1')).toHaveLength(1);
    after(1);
    expect(await listGrants('u1')).toEqual([]);
  });

  it('only the owner can end a connection, and the first end time is kept', async () => {
    const pair = await connect();
    const { id } = grants()[0];
    for (const [grantId, uid] of [[id, 'u2'], ['missing', 'u1'], ['a/b', 'u1'], ['', 'u1']]) {
      expect(await revokeGrant(grantId, uid), grantId).toBe(false);
    }
    expect(await verify(pair)).not.toBeNull();
    expect(await revokeGrant(id, 'u1')).toBe(true);
    after(MINUTE);
    expect(await revokeGrant(id, 'u1')).toBe(true);
    expect(grants()[0].revokedAt).toBe(new Date(START).toISOString());
  });

  it('remembers card support without changing anything else', async () => {
    const pair = await connect();
    const [before] = grants();
    await setUiSupport(before.id, true);
    expect(grants()).toEqual([{ ...before, uiSupported: true }]);
    expect(await verify(pair)).toMatchObject({ uiSupported: true });
    await setUiSupport(before.id, false);
    expect(grants()).toEqual([before]);
    await setUiSupport('missing', true);
    expect(grants()).toHaveLength(1);
  });
});

it('no stored document contains a raw token or code', async () => {
  const secrets: string[] = [VERIFIER];
  const stored = () => JSON.stringify([...db.docs]);
  const code = await approve();
  secrets.push(code);
  expect(stored()).not.toContain(code);
  const first = await exchange(code);
  const second = await refresh(first.refreshToken);
  await verify(second);
  for (const pair of [first, second]) secrets.push(pair.accessToken, pair.refreshToken);
  for (const secret of secrets) expect(stored()).not.toContain(secret);
  expect(Object.keys(tokenDoc(first.refreshToken) ?? {}).sort()).toEqual([
    'attemptId',
    'expiresAt',
    'grantId',
    'kind',
    'resource',
    'usedAt',
  ]);
});

it('refusals and logs never repeat a secret or an email', async () => {
  const logs = (['log', 'info', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m));
  const code = await approve();
  const pair = await exchange(code);
  const errors = [
    await exchange(code).catch((err: Error) => err),
    await refresh(pair.refreshToken).catch((err: Error) => err),
    await approve({}, 'bad-challenge').catch((err: Error) => err),
  ];
  for (const err of errors) {
    expect(err).toBeInstanceOf(Error);
    for (const secret of [code, pair.refreshToken, VERIFIER, ADMIN, 'bad-challenge']) {
      expect(String(err)).not.toContain(secret);
    }
  }
  for (const log of logs) expect(log).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});
