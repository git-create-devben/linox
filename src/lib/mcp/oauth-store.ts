import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import { getFirebaseAdminAuth, getFirebaseAdminDb } from '@/lib/firebase-admin';
import { deleteExpired } from '@/lib/mcp/clean-up';
import {
  ACCESS_TOKEN_LIFETIME_SECONDS,
  CODE_LIFETIME_MS,
  REFRESH_TOKEN_LIFETIME_MS,
} from '@/lib/mcp/config';
import type { McpScope } from '@/lib/mcp/config';
import { OAuthError } from '@/lib/mcp/errors';
import { isAuthorizedAdminAccount } from '@/lib/session';
import type { AuthProviderKind } from '@/types/auth';

const LAST_USED_INTERVAL_MS = 5 * 60 * 1000;
/** How long an expired code is kept, so that a late second use is still noticed. */
const EXPIRED_CODE_KEPT_MS = 60 * 60 * 1000;

/** One approved connection between an admin and an AI app. */
export interface McpGrant {
  id: string;
  uid: string;
  /** The address the admin had when approving, in lower case. */
  email: string;
  /** How the admin signed in when approving. It vouches for `email` only. */
  provider: AuthProviderKind;
  clientId: string;
  clientName: string;
  scopes: McpScope[];
  uiSupported: boolean;
  createdAt: string;
  lastUsedAt: string;
  revokedAt?: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: 3600;
  scopes: McpScope[];
}

type ApprovedGrant = Omit<McpGrant, 'id' | 'uiSupported' | 'createdAt' | 'lastUsedAt'>;

interface CreateCodeInput {
  grant: ApprovedGrant;
  redirectUri: string;
  codeChallenge: string;
  resource: string;
}

interface UnusedCode extends CreateCodeInput {
  expiresAt: number;
}
/** What is left of a code after its first exchange: enough to judge a second one. */
interface SpentCode {
  usedAt: number;
  /** The call that spent it. See `exchangeCode`. */
  attemptId: string;
  expiresAt: number;
  clientId: string;
  codeChallenge: string;
  grantId: string | null;
}

interface TokenRecord {
  grantId: string;
  kind: 'access' | 'refresh';
  resource: string;
  expiresAt: number;
  /** Set together when a refresh token is retired. */
  usedAt?: number;
  attemptId?: string;
}

interface TokenSecrets {
  accessToken: string;
  refreshToken: string;
}

// Server-only collections (the Firestore catch-all rule denies clients). Codes and tokens are
// stored under their SHA-256, never as themselves.
const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');
const codeRef = (code: string) => getFirebaseAdminDb().collection('mcp_codes').doc(hash(code));
const tokenRef = (token: string) => getFirebaseAdminDb().collection('mcp_tokens').doc(hash(token));
const grantRef = (id: string) => getFirebaseAdminDb().collection('mcp_grants').doc(id);

const createSecret = () => randomBytes(32).toString('base64url');

/** 32 bytes as base64url. The last character carries 4 bits, so only 16 can end a token. */
export const ACCESS_TOKEN_RE = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

/** The same words for every cause, so a refusal does not tell a thief what to fix. */
const refusal = () =>
  new OAuthError('invalid_grant', 'This sign-in is no longer valid. Connect the app again.');

const normalizeEmail = (email: string) => email.trim().toLowerCase();
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** Inputs come from requests, so their types are only a promise. Call this before any read. */
function requireText(...values: unknown[]): void {
  if (!values.every(isText)) {
    throw new OAuthError('invalid_request', 'A required value is missing or not text.');
  }
}

/** Remember what the admin approved, for the app to exchange within 60 seconds. */
export async function createCode(input: CreateCodeInput): Promise<string> {
  const { uid, email, provider, clientId, clientName, scopes } = input.grant ?? {};
  requireText(uid, provider, clientId, clientName, input.redirectUri, input.resource);
  // An account with the admin claim may have no email.
  if (typeof email !== 'string' || !Array.isArray(scopes)) {
    throw new OAuthError('invalid_request', 'The approval is incomplete.');
  }
  if (!isText(input.codeChallenge) || !/^[A-Za-z0-9_-]{43}$/.test(input.codeChallenge)) {
    throw new OAuthError('invalid_request', 'code_challenge must be a SHA-256 hash (S256).');
  }
  const record: UnusedCode = {
    grant: { uid, email: normalizeEmail(email), provider, clientId, clientName, scopes },
    redirectUri: input.redirectUri,
    codeChallenge: input.codeChallenge,
    resource: input.resource,
    expiresAt: Date.now() + CODE_LIFETIME_MS,
  };
  const code = createSecret();
  await codeRef(code).create(record);
  await deleteExpired('mcp_codes', Date.now() - EXPIRED_CODE_KEPT_MS);
  return code;
}

function matchesChallenge(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const expected = Buffer.from(challenge);
  const actual = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const createTokens = (): TokenSecrets => ({
  accessToken: createSecret(),
  refreshToken: createSecret(),
});
const toPair = (tokens: TokenSecrets, grant: McpGrant): TokenPair => ({
  ...tokens,
  expiresIn: ACCESS_TOKEN_LIFETIME_SECONDS,
  scopes: grant.scopes,
});

/** Store a new pair for a connection. Call it after every read in the transaction. */
function saveTokens(
  tx: Transaction,
  tokens: TokenSecrets,
  grant: McpGrant,
  resource: string,
  now: number
): TokenPair {
  const shared = { grantId: grant.id, resource };
  const access: TokenRecord = {
    ...shared,
    kind: 'access',
    expiresAt: now + ACCESS_TOKEN_LIFETIME_SECONDS * 1000,
  };
  const refresh: TokenRecord = {
    ...shared,
    kind: 'refresh',
    expiresAt: now + REFRESH_TOKEN_LIFETIME_MS,
  };
  tx.set(tokenRef(tokens.accessToken), access);
  tx.set(tokenRef(tokens.refreshToken), refresh);
  return toPair(tokens, grant);
}

export async function readGrant(tx: Transaction, id: string): Promise<McpGrant | null> {
  const snap = await tx.get(grantRef(id));
  return snap.exists ? (snap.data() as McpGrant) : null;
}

/** End a connection, and with it every token it has. The first end time is kept. */
function endGrant(tx: Transaction, grant: McpGrant | null, now: number): void {
  if (!grant || grant.revokedAt) return;
  tx.set(grantRef(grant.id), { ...grant, revokedAt: new Date(now).toISOString() });
}

/**
 * Swap a code for the first pair of tokens and create the connection. The first attempt spends the
 * code, right or wrong. A later one with the right client and verifier ends the connection; any
 * other is only refused, so a leaked code cannot disconnect the admin (OAuth 2.1, section 7.5.3).
 *
 * If a commit is saved but its reply is lost, Firestore may run the callback again. The attempt id
 * lets it recognise its own work and give the same answer instead of seeing a second use.
 */
export async function exchangeCode(input: {
  code: string;
  clientId: string;
  /** OAuth 2.1 apps leave this out; PKCE then ties the code to the app that asked for it. */
  redirectUri?: string;
  codeVerifier: string;
  resource: string;
}): Promise<TokenPair> {
  requireText(input.code, input.clientId, input.codeVerifier, input.resource);
  if (input.redirectUri !== undefined && typeof input.redirectUri !== 'string') {
    throw new OAuthError('invalid_request', 'redirect_uri must be text.');
  }
  const ref = codeRef(input.code);
  const attemptId = randomUUID();
  const newGrantId = randomUUID();
  const tokens = createTokens();
  // A refusal is returned, not thrown: throwing here would undo the writes that go with it.
  const pair = await getFirebaseAdminDb().runTransaction<TokenPair | null>(async (tx) => {
    const now = Date.now();
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const record = snap.data() as UnusedCode | SpentCode;
    if ('usedAt' in record) {
      const grant = record.grantId ? await readGrant(tx, record.grantId) : null;
      if (record.attemptId === attemptId) return grant && toPair(tokens, grant);
      const isReuse =
        input.clientId === record.clientId &&
        matchesChallenge(input.codeVerifier, record.codeChallenge);
      if (isReuse) endGrant(tx, grant, now);
      return null;
    }

    const valid =
      now < record.expiresAt &&
      input.clientId === record.grant.clientId &&
      (input.redirectUri === undefined || input.redirectUri === record.redirectUri) &&
      input.resource === record.resource &&
      matchesChallenge(input.codeVerifier, record.codeChallenge);
    const spent: SpentCode = {
      usedAt: now,
      attemptId,
      expiresAt: record.expiresAt,
      clientId: record.grant.clientId,
      codeChallenge: record.codeChallenge,
      grantId: valid ? newGrantId : null,
    };
    tx.set(ref, spent);
    if (!valid) return null;

    const createdAt = new Date(now).toISOString();
    const grant: McpGrant = {
      ...record.grant,
      id: newGrantId,
      uiSupported: false,
      createdAt,
      lastUsedAt: createdAt,
    };
    tx.set(grantRef(newGrantId), grant);
    return saveTokens(tx, tokens, grant, record.resource, now);
  });
  if (!pair) throw refusal();
  await deleteExpired('mcp_tokens', Date.now());
  return pair;
}

/**
 * Is the person behind this connection still an admin? Asks Firebase every time.
 *
 * The stored provider proves control of the approved address only. If the account has moved to
 * another address, even another admin's, the connection is refused. The `admin` claim belongs to
 * the account itself, so it holds whatever the address.
 *
 * Throws when Firebase cannot answer, so an outage is not mistaken for a refusal.
 */
async function isLiveAdmin(grant: McpGrant): Promise<boolean> {
  try {
    const user = await getFirebaseAdminAuth().getUser(grant.uid);
    if (user.disabled) return false;
    const email = normalizeEmail(user.email ?? '');
    const viaClaim = user.customClaims?.admin === true;
    if (!viaClaim && email !== grant.email) return false;
    return isAuthorizedAdminAccount({
      email,
      emailVerified: user.emailVerified,
      viaClaim,
      provider: grant.provider,
    });
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code === 'auth/user-not-found') return false;
    throw err;
  }
}

/** The connection a token belongs to, or null if the connection has ended. */
async function getActiveGrant(id: string): Promise<McpGrant | null> {
  const snap = await grantRef(id).get();
  const grant = snap.exists ? (snap.data() as McpGrant) : null;
  return grant && !grant.revokedAt ? grant : null;
}

/**
 * Swap a refresh token for a new pair. Each one works once: a second use means it was copied, so
 * the connection is ended. The attempt id works as in `exchangeCode`.
 */
export async function refreshTokens(input: {
  refreshToken: string;
  clientId: string;
  resource: string;
}): Promise<TokenPair> {
  requireText(input.refreshToken, input.clientId, input.resource);
  const ref = tokenRef(input.refreshToken);

  // The account check is a network call, so it is made before the transaction. A token already
  // used skips it: reuse has to end the connection even while Firebase Auth is down.
  const before = await ref.get();
  if (!before.exists) throw refusal();
  const { grantId, usedAt } = before.data() as TokenRecord;
  if (usedAt === undefined) {
    const grant = await getActiveGrant(grantId);
    if (!grant || !(await isLiveAdmin(grant))) throw refusal();
  }

  const attemptId = randomUUID();
  const tokens = createTokens();
  const pair = await getFirebaseAdminDb().runTransaction<TokenPair | null>(async (tx) => {
    const now = Date.now();
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const record = snap.data() as TokenRecord;
    const grant = await readGrant(tx, record.grantId);
    if (
      record.kind !== 'refresh' ||
      record.resource !== input.resource ||
      !grant ||
      grant.clientId !== input.clientId
    ) {
      return null;
    }
    if (record.attemptId === attemptId) return toPair(tokens, grant);
    if (record.usedAt !== undefined) {
      endGrant(tx, grant, now);
      return null;
    }
    if (grant.revokedAt || now >= record.expiresAt) return null;

    tx.set(ref, { ...record, usedAt: now, attemptId });
    // Refreshing is use. `listGrants` counts the refresh token's 30 days from here.
    tx.set(grantRef(grant.id), { ...grant, lastUsedAt: new Date(now).toISOString() });
    return saveTokens(tx, tokens, grant, record.resource, now);
  });
  if (!pair) throw refusal();
  await deleteExpired('mcp_tokens', Date.now());
  return pair;
}

/** Note that a connection was used, unless it was ended in the meantime. */
async function touchGrant(id: string): Promise<McpGrant | null> {
  return getFirebaseAdminDb().runTransaction(async (tx) => {
    const grant = await readGrant(tx, id);
    if (!grant || grant.revokedAt) return null;
    const now = Date.now();
    if (now - Date.parse(grant.lastUsedAt) < LAST_USED_INTERVAL_MS) return grant;
    const used = { ...grant, lastUsedAt: new Date(now).toISOString() };
    tx.set(grantRef(id), used);
    return used;
  });
}

/**
 * The connection behind an access token, or null if the token must be refused.
 * Throws when Firebase cannot be reached.
 *
 * `alongside` runs together with the check of the account, to save a round trip. The last look at
 * the connection comes after both.
 */
export async function verifyAccessToken(
  token: string,
  resource: string,
  alongside?: (grant: McpGrant) => Promise<void>
): Promise<McpGrant | null> {
  if (!isText(token) || !isText(resource)) return null;
  const snap = await tokenRef(token).get();
  if (!snap.exists) return null;
  const record = snap.data() as TokenRecord;
  if (record.kind !== 'access' || record.resource !== resource || Date.now() >= record.expiresAt) {
    return null;
  }
  const grant = await getActiveGrant(record.grantId);
  if (!grant) return null;
  const [isAdmin] = await Promise.all([isLiveAdmin(grant), alongside?.(grant)]);
  if (!isAdmin) return null;
  // Read again: the connection may have been ended while Firebase was answering.
  const idle = Date.now() - Date.parse(grant.lastUsedAt);
  return idle < LAST_USED_INTERVAL_MS ? getActiveGrant(grant.id) : touchGrant(grant.id);
}

/**
 * A person's working connections, newest first. Ended ones are left out, and so are those unused
 * for longer than a refresh token lasts. `lastUsedAt` may be 5 minutes behind.
 */
export async function listGrants(uid: string): Promise<McpGrant[]> {
  const oldest = Date.now() - REFRESH_TOKEN_LIFETIME_MS - LAST_USED_INTERVAL_MS;
  const found = await getFirebaseAdminDb().collection('mcp_grants').where('uid', '==', uid).get();
  return found.docs
    .map((doc) => doc.data() as McpGrant)
    .filter((grant) => !grant.revokedAt && Date.parse(grant.lastUsedAt) > oldest)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** The codes with which this person's apps could still sign in. A used code no longer names them. */
const findUnusedCodes = async (uid: string) =>
  (await getFirebaseAdminDb().collection('mcp_codes').where('grant.uid', '==', uid).get()).docs;

/**
 * Remove the codes of one app. If one was exchanged since it was found, the connection it made ends
 * too.
 */
async function removeCodes(
  found: Awaited<ReturnType<typeof findUnusedCodes>>,
  clientId: string
): Promise<void> {
  const codes = found.filter((doc) => (doc.data() as UnusedCode).grant.clientId === clientId);
  await Promise.all(
    codes.map(({ ref }) =>
      getFirebaseAdminDb().runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return;
        const record = snap.data() as UnusedCode | SpentCode;
        if (!('usedAt' in record)) tx.delete(ref);
        else if (record.grantId) endGrant(tx, await readGrant(tx, record.grantId), Date.now());
      })
    )
  );
}

/**
 * End one of this person's connections, and the codes with which the same app could sign in again at
 * once. False when they have no such connection. Another connection that the app already had stays.
 * If the codes cannot be removed this throws, though the connection has ended. It may be called again.
 */
export async function revokeGrant(id: string, uid: string): Promise<boolean> {
  // The id comes from a request; Firestore throws on ids it does not allow.
  if (!/^[0-9a-f-]{36}$/.test(id)) return false;
  const [ended, codes] = await Promise.all([
    getFirebaseAdminDb().runTransaction(async (tx) => {
      const grant = await readGrant(tx, id);
      if (grant?.uid !== uid) return null;
      endGrant(tx, grant, Date.now());
      return grant;
    }),
    findUnusedCodes(uid),
  ]);
  if (ended) await removeCodes(codes, ended.clientId);
  return ended !== null;
}

/** Remember whether the connected app can show cards. */
export async function setUiSupport(grantId: string, supported: boolean): Promise<void> {
  await getFirebaseAdminDb().runTransaction(async (tx) => {
    const grant = await readGrant(tx, grantId);
    if (!grant || grant.uiSupported === supported) return;
    tx.set(grantRef(grantId), { ...grant, uiSupported: supported });
  });
}
