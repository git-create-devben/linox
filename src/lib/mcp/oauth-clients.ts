import { randomBytes } from 'node:crypto';
import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import { OAuthError } from '@/lib/mcp/errors';
import { safeFetchJson } from '@/lib/mcp/safe-fetch';

/** Server-only collection (the Firestore catch-all rule denies clients). */
const COLLECTION = 'mcp_clients';
const REGISTERED_ID = /^mcp_[A-Za-z0-9_-]{43}$/;

const MAX_URL_LENGTH = 2048;
const MAX_REDIRECTS = 10;
const MAX_NAME_LENGTH = 80;

export interface OAuthClient {
  clientId: string;
  /** Chosen by the app. For a registered client nobody has verified it. */
  name: string;
  /** The metadata address's host, or the host of a registered client's first redirect. */
  host: string;
  redirectUris: string[];
}

type Metadata = Record<string, unknown>;

/** Links that run code or open local content instead of handing over to an app. */
const REFUSED_SCHEMES = new Set([
  'javascript:',
  'data:',
  'file:',
  'blob:',
  'about:',
  'vbscript:',
  'view-source:',
]);
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function isSafeRedirect(uri: unknown): uri is string {
  if (typeof uri !== 'string' || uri.length > MAX_URL_LENGTH) return false;
  // URL parsers drop tabs and line breaks and turn `\` into `/`, so two readers could disagree.
  if (!/^[\x21-\x7e]+$/.test(uri) || uri.includes('\\') || uri.includes('#')) return false;
  if (!URL.canParse(uri)) return false;
  const { protocol, hostname } = new URL(uri);
  if (REFUSED_SCHEMES.has(protocol)) return false;
  // App links may be `com.example.app:/callback`; web links always name a host.
  const isWeb = protocol === 'https:' || protocol === 'http:';
  if (!(isWeb ? /^https?:\/\/[^/]/i : /^[^:]+:\//).test(uri)) return false;
  if (/^[^:]+:\/\/[^/?]*@/.test(uri)) return false;
  return protocol !== 'http:' || LOOPBACK_HOSTS.has(hostname);
}

/** Control and invisible characters could disguise a name on the consent page. */
function isPlainName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.trim() !== '' &&
    name.length <= MAX_NAME_LENGTH &&
    !/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]/u.test(name)
  );
}

const isObject = (value: unknown): value is Metadata =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Check the fields both kinds of client share. `host` defaults to the first redirect's host. */
function readClient(clientId: string, metadata: Metadata, metadataHost?: string): OAuthClient {
  const { redirect_uris: redirectUris, client_name: clientName } = metadata;
  if (
    !Array.isArray(redirectUris) ||
    redirectUris.length === 0 ||
    redirectUris.length > MAX_REDIRECTS ||
    !redirectUris.every(isSafeRedirect)
  ) {
    throw new OAuthError('invalid_client_metadata', 'A redirect address is missing or not allowed.');
  }
  if (clientName !== undefined && !isPlainName(clientName)) {
    throw new OAuthError(
      'invalid_client_metadata',
      `The app name must be plain text of up to ${MAX_NAME_LENGTH} characters.`
    );
  }
  const first = new URL(redirectUris[0]);
  const host = metadataHost ?? (first.host || first.protocol);
  return { clientId, name: clientName?.trim() ?? host, host, redirectUris: [...redirectUris] };
}

/**
 * The client id draft compares addresses as plain text, so only the exact form a URL parser would
 * produce is accepted. That also rules out dot segments, however they are written.
 */
function parseMetadataUrl(clientId: string): URL | null {
  if (clientId.length > MAX_URL_LENGTH || clientId.includes('#')) return null;
  if (!URL.canParse(clientId)) return null;
  const url = new URL(clientId);
  const valid =
    url.href === clientId &&
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    !url.port &&
    url.pathname !== '/';
  return valid ? url : null;
}

/** A metadata document cannot hold a shared secret, so naming no method means `none`. */
function isPublicDocument(document: Metadata): boolean {
  const method = document.token_endpoint_auth_method;
  const methods = document.token_endpoint_auth_methods_supported;
  return (
    (method === undefined || method === 'none') &&
    (methods === undefined || (Array.isArray(methods) && methods.includes('none')))
  );
}

/** Find a client by its registered id or metadata address. Null when unknown or not acceptable. */
export async function resolveClient(clientId: string): Promise<OAuthClient | null> {
  if (REGISTERED_ID.test(clientId)) {
    const snap = await getFirebaseAdminDb().collection(COLLECTION).doc(clientId).get();
    if (!snap.exists) return null;
    const { name, host, redirectUris } = snap.data() as OAuthClient;
    return { clientId, name, host, redirectUris };
  }

  const url = parseMetadataUrl(clientId);
  if (!url) return null;
  try {
    const document = await safeFetchJson(clientId);
    if (!isObject(document) || document.client_id !== clientId || !isPublicDocument(document)) {
      return null;
    }
    return readClient(clientId, document, url.host);
  } catch {
    // Unreachable, refused or invalid: to the caller they are all "not a client we can use".
    return null;
  }
}

/** Register an app that has no metadata address (RFC 7591). Only public clients are accepted. */
export async function registerClient(body: unknown): Promise<OAuthClient> {
  if (!isObject(body)) {
    throw new OAuthError('invalid_client_metadata', 'The registration must be a JSON object.');
  }
  // Left out, the method means `client_secret_basic`, so it has to be stated.
  if (body.token_endpoint_auth_method !== 'none') {
    throw new OAuthError(
      'invalid_client_metadata',
      'Only public clients are accepted: token_endpoint_auth_method must be "none".'
    );
  }
  const client = readClient(`mcp_${randomBytes(32).toString('base64url')}`, body);
  await getFirebaseAdminDb()
    .collection(COLLECTION)
    .doc(client.clientId)
    .create({ ...client, createdAt: new Date().toISOString() });
  return client;
}

/** Split a loopback redirect around its port. Null for any other address. */
function withoutLoopbackPort(uri: string): string | null {
  const match = /^(http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]))(?::\d+)?((?:[/?].*)?)$/.exec(uri);
  return match && `${match[1]}${match[2]}`;
}

/**
 * Redirects must match exactly. Desktop apps listen on whichever port is free, so on loopback
 * the port may differ (RFC 8252, section 7.3).
 */
export function isRedirectAllowed(client: OAuthClient, uri: string): boolean {
  if (!isSafeRedirect(uri)) return false;
  if (client.redirectUris.includes(uri)) return true;
  const wanted = withoutLoopbackPort(uri);
  return wanted !== null && client.redirectUris.some((own) => withoutLoopbackPort(own) === wanted);
}
