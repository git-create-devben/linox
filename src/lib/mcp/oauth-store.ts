import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import { getFirebaseAdminAuth, getFirebaseAdminDb } from '@/lib/firebase-admin';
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

/** One approved connection between an admin and an AI app. */
export interface McpGrant {
  id: string;
  uid: string;
  email: string;
  /** How the admin signed in when approving; the admin rule depends on it. */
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
/** What is left of a code after its first exchange: enough to notice a second one. */
interface SpentCode {
  usedAt: number;
  expiresAt: number;
  grantId: string | null;
}

interface TokenRecord {
  grantId: string;
  kind: 'access' | 'refresh';
  resource: string;
  expiresAt: number;
  usedAt?: number;
}

// Server-only collections (the Firestore catch-all rule denies clients). Codes and tokens are
// stored under their SHA-256, never as themselves.
const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');
const codeRef = (code: string) => getFirebaseAdminDb().collection('mcp_codes').doc(hash(code));
const tokenRef = (token: string) => getFirebaseAdminDb().collection('mcp_tokens').doc(hash(token));
const grantRef = (id: string) => getFirebaseAdminDb().collection('mcp_grants').doc(id);

const createSecret = () => randomBytes(32).toString('base64url');

/** The same words for every cause, so a refusal does not tell a thief what to fix. */
const refusal = () =>
  new OAuthError('invalid_grant', 'This sign-in is no longer valid. Connect the app again.');

/** Remember what the admin approved, for the app to exchange within 60 seconds. */
export async function createCode(input: CreateCodeInput): Promise<string> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(input.codeChallenge)) {
    throw new OAuthError('invalid_request', 'code_challenge must be a SHA-256 hash (S256).');
  }
  const { uid, email, provider, clientId, clientName, scopes } = input.grant;
  const record: UnusedCode = {
    grant: { uid, email, provider, clientId, clientName, scopes },
    redirectUri: input.redirectUri,
    codeChallenge: input.codeChallenge,
    resource: input.resource,
    expiresAt: Date.now() + CODE_LIFETIME_MS,
  };
  const code = createSecret();
  await codeRef(code).create(record);
  return code;
}

function matchesChallenge(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const expected = Buffer.from(challenge);
  const actual = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Write a new pair for a connection. Call it after every read in the transaction. */
function issueTokens(tx: Transaction, grant: McpGrant, resource: string, now: number): TokenPair {
  const accessToken = createSecret();
  const refreshToken = createSecret();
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
  tx.set(tokenRef(accessToken), access);
  tx.set(tokenRef(refreshToken), refresh);
  return {
    accessToken,
    refreshToken,
    expiresIn: ACCESS_TOKEN_LIFETIME_SECONDS,
    scopes: grant.scopes,
  };
}

async function readGrant(tx: Transaction, id: string): Promise<McpGrant | null> {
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
 * code, right or wrong. Any later attempt means the code leaked, so the connection is ended.
 */
export async function exchangeCode(input: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier: string;
  resource: string;
}): Promise<TokenPair> {
  const ref = codeRef(input.code);
  // A refusal is returned, not thrown: throwing here would undo the writes that go with it.
  const pair = await getFirebaseAdminDb().runTransaction<TokenPair | null>(async (tx) => {
    const now = Date.now();
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const record = snap.data() as UnusedCode | SpentCode;
    if ('usedAt' in record) {
      if (record.grantId) endGrant(tx, await readGrant(tx, record.grantId), now);
      return null;
    }

    const valid =
      now < record.expiresAt &&
      input.clientId === record.grant.clientId &&
      input.redirectUri === record.redirectUri &&
      input.resource === record.resource &&
      matchesChallenge(input.codeVerifier, record.codeChallenge);
    const grantId = valid ? randomUUID() : null;
    const spent: SpentCode = { usedAt: now, expiresAt: record.expiresAt, grantId };
    tx.set(ref, spent);
    if (!grantId) return null;

    const createdAt = new Date(now).toISOString();
    const grant: McpGrant = {
      ...record.grant,
      id: grantId,
      uiSupported: false,
      createdAt,
      lastUsedAt: createdAt,
    };
    tx.set(grantRef(grantId), grant);
    return issueTokens(tx, grant, record.resource, now);
  });
  if (!pair) throw refusal();
  return pair;
}

/**
 * Is the person behind this connection still an admin? Asks Firebase every time.
 * Throws when Firebase cannot answer, so an outage is not mistaken for a refusal.
 */
async function isLiveAdmin(grant: McpGrant): Promise<boolean> {
  try {
    const user = await getFirebaseAdminAuth().getUser(grant.uid);
    if (user.disabled) return false;
    return isAuthorizedAdminAccount({
      email: user.email ?? '',
      emailVerified: user.emailVerified,
      viaClaim: user.customClaims?.admin === true,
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
 * the connection is ended.
 */
export async function refreshTokens(input: {
  refreshToken: string;
  clientId: string;
  resource: string;
}): Promise<TokenPair> {
  const db = getFirebaseAdminDb();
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

  const pair = await db.runTransaction<TokenPair | null>(async (tx) => {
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
    if (record.usedAt !== undefined) {
      endGrant(tx, grant, now);
      return null;
    }
    if (grant.revokedAt || now >= record.expiresAt) return null;

    // Filtered here because Firestore would need a composite index to do it.
    const records = await tx.get(db.collection('mcp_tokens').where('grantId', '==', grant.id));
    for (const old of records.docs) {
      if ((old.data() as TokenRecord).expiresAt <= now) tx.delete(old.ref);
    }
    tx.set(ref, { ...record, usedAt: now });
    return issueTokens(tx, grant, record.resource, now);
  });
  if (!pair) throw refusal();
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
 */
export async function verifyAccessToken(token: string, resource: string): Promise<McpGrant | null> {
  const snap = await tokenRef(token).get();
  if (!snap.exists) return null;
  const record = snap.data() as TokenRecord;
  if (record.kind !== 'access' || record.resource !== resource || Date.now() >= record.expiresAt) {
    return null;
  }
  const grant = await getActiveGrant(record.grantId);
  if (!grant || !(await isLiveAdmin(grant))) return null;
  const idle = Date.now() - Date.parse(grant.lastUsedAt);
  return idle < LAST_USED_INTERVAL_MS ? grant : touchGrant(grant.id);
}

/** A person's working connections, newest first. Ended ones are left out. */
export async function listGrants(uid: string): Promise<McpGrant[]> {
  const found = await getFirebaseAdminDb().collection('mcp_grants').where('uid', '==', uid).get();
  return found.docs
    .map((doc) => doc.data() as McpGrant)
    .filter((grant) => !grant.revokedAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** End one of this person's connections. False when they have no such connection. */
export async function revokeGrant(id: string, uid: string): Promise<boolean> {
  // The id comes from a request; Firestore throws on ids it does not allow.
  if (!/^[0-9a-f-]{36}$/.test(id)) return false;
  return getFirebaseAdminDb().runTransaction(async (tx) => {
    const grant = await readGrant(tx, id);
    if (grant?.uid !== uid) return false;
    endGrant(tx, grant, Date.now());
    return true;
  });
}

/** Remember whether the connected app can show cards. */
export async function setUiSupport(grantId: string, supported: boolean): Promise<void> {
  await getFirebaseAdminDb().runTransaction(async (tx) => {
    const grant = await readGrant(tx, grantId);
    if (!grant || grant.uiSupported === supported) return;
    tx.set(grantRef(grantId), { ...grant, uiSupported: supported });
  });
}
