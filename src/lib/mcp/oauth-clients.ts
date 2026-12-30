import { randomBytes } from 'node:crypto';
import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import { AppUnreachableError, OAuthError } from '@/lib/mcp/errors';
import { safeFetchJson } from '@/lib/mcp/safe-fetch';

/** Server-only collection (the Firestore catch-all rule denies clients). */
const COLLECTION = 'mcp_clients';
const REGISTERED_ID = /^mcp_[A-Za-z0-9_-]{43}$/;

const MAX_URL_LENGTH = 2048;
const MAX_REDIRECTS = 10;
const MAX_NAME_LENGTH = 80;

export interface OAuthClient {
  clientId: string;
  /** Chosen by the app. */
  name: string;
  /** The metadata address's host, or null for a registered client: nobody verified who it is. */
  host: string | null;
  redirectUris: string[];
}

type Metadata = Record<string, unknown>;

/** AI and coding apps whose link scheme has no dot. Add one only with its own documentation. */
const KNOWN_APP_SCHEMES = new Set([
  'cursor:',
  'vscode:',
  'vscode-insiders:',
  'claude:',
  'windsurf:',
]);

/**
 * Any scheme can look like an app and still open a website (`googlechrome:`) or a system panel, so
 * only known apps and reverse-domain schemes such as `com.example.app:` (RFC 8252, section 7.1)
 * are accepted. `x-` and `ms-` schemes belong to systems even when they contain a dot.
 */
function isAppScheme(protocol: string): boolean {
  if (KNOWN_APP_SCHEMES.has(protocol)) return true;
  return /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+:$/.test(protocol) && !/^(x|ms)-/.test(protocol);
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** What a reply adds to the redirect. An app reading the first value must not find another one. */
const REPLY_NAMES = ['code', 'state', 'iss', 'error', 'error_description', 'error_uri'];

function isSafeRedirect(uri: unknown): uri is string {
  if (typeof uri !== 'string' || uri.length > MAX_URL_LENGTH) return false;
  // URL parsers drop tabs and line breaks and turn `\` into `/`, so two readers could disagree.
  if (!/^[\x21-\x7e]+$/.test(uri) || uri.includes('\\') || uri.includes('#')) return false;
  if (!URL.canParse(uri)) return false;
  const { protocol, hostname, searchParams } = new URL(uri);
  if (REPLY_NAMES.some((name) => searchParams.has(name))) return false;
  const isWeb = protocol === 'https:' || protocol === 'http:';
  if (!isWeb && !isAppScheme(protocol)) return false;
  // App links may be `com.example.app:/callback`; web links always name a host.
  if (!(isWeb ? /^https?:\/\/[^/]/i : /^[^:]+:\//).test(uri)) return false;
  if (/^[^:]+:\/\/[^/?]*@/.test(uri)) return false;
  return protocol !== 'http:' || LOOPBACK_HOSTS.has(hostname);
}

/**
 * Control, invisible and blank characters (U+2800 is an empty braille cell) could disguise a name
 * on the consent page. A letter or number is needed so there is something to read.
 */
function isPlainName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    /[\p{L}\p{N}]/u.test(name) &&
    name.length <= MAX_NAME_LENGTH &&
    !/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/u.test(name)
  );
}

const isObject = (value: unknown): value is Metadata =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Check the fields both kinds of client share. */
function readClient(clientId: string, metadata: Metadata, host: string | null): OAuthClient {
  const { redirect_uris: redirectUris, client_name: clientName } = metadata;
  if (
    !Array.isArray(redirectUris) ||
    redirectUris.length === 0 ||
    redirectUris.length > MAX_REDIRECTS ||
    !redirectUris.every(isSafeRedirect)
  ) {
    throw new OAuthError(
      'invalid_client_metadata',
      'A redirect address is missing or not allowed. Use https, a reverse-domain app link such as ' +
        'com.example.app:/callback, or a loopback address such as http://127.0.0.1/callback. ' +
        `Its query must not contain ${REPLY_NAMES.join(', ')}.`
    );
  }
  if (clientName !== undefined && !isPlainName(clientName)) {
    throw new OAuthError(
      'invalid_client_metadata',
      `The app name must be plain text of up to ${MAX_NAME_LENGTH} characters.`
    );
  }
  // Never fall back to a redirect's host: an app may list a trusted site it does not own.
  const name = clientName?.trim() ?? host ?? 'Unnamed app';
  return { clientId, name, host, redirectUris: [...redirectUris] };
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

async function readRegistered(
  clientId: string
): Promise<Pick<OAuthClient, 'name' | 'redirectUris'> | null> {
  const snap = await getFirebaseAdminDb().collection(COLLECTION).doc(clientId).get();
  if (!snap.exists) return null;
  const { name, redirectUris } = snap.data() as Pick<OAuthClient, 'name' | 'redirectUris'>;
  return { name, redirectUris };
}

/** Where a registered app said it takes sign-ins. Empty when its registration is not known. */
export const findRegisteredRedirects = async (clientId: string): Promise<string[]> =>
  (REGISTERED_ID.test(clientId) && (await readRegistered(clientId))?.redirectUris) || [];

/**
 * Find a client by its registered id or metadata address. Null when unknown or not acceptable.
 * Throws `AppUnreachableError` when its website is too slow or cannot be reached, which says
 * nothing about the app.
 */
export async function resolveClient(clientId: string): Promise<OAuthClient | null> {
  if (REGISTERED_ID.test(clientId)) {
    const registered = await readRegistered(clientId);
    return registered && { clientId, host: null, ...registered };
  }

  const url = parseMetadataUrl(clientId);
  if (!url) return null;
  try {
    const document = await safeFetchJson(clientId);
    if (!isObject(document) || document.client_id !== clientId || !isPublicDocument(document)) {
      return null;
    }
    return readClient(clientId, document, url.host);
  } catch (err) {
    if (err instanceof AppUnreachableError) throw err;
    // Refused or invalid: to the caller they are all "not a client we can use".
    return null;
  }
}

/** What an app may ask for and still be registered as `none`. Left out, it means a secret too. */
const REPLACED_METHODS = new Set<unknown>([
  undefined,
  'none',
  'client_secret_basic',
  'client_secret_post',
  'client_secret_jwt',
]);

/**
 * Register an app that has no metadata address (RFC 7591). Every app becomes a public client, even
 * one that asked for a secret; `registrationResponse` tells it so.
 */
export async function registerClient(body: unknown): Promise<OAuthClient> {
  if (!isObject(body)) {
    throw new OAuthError('invalid_client_metadata', 'The registration must be a JSON object.');
  }
  if (!REPLACED_METHODS.has(body.token_endpoint_auth_method)) {
    throw new OAuthError('invalid_client_metadata', 'token_endpoint_auth_method must be "none".');
  }
  const client = readClient(`mcp_${randomBytes(32).toString('base64url')}`, body, null);
  const { clientId, name, redirectUris } = client;
  await getFirebaseAdminDb()
    .collection(COLLECTION)
    .doc(clientId)
    .create({ name, redirectUris, createdAt: new Date().toISOString() });
  return client;
}

/** The registered values, as RFC 7591 wants them returned to the app. */
export function registrationResponse(client: OAuthClient) {
  return {
    client_id: client.clientId,
    client_name: client.name,
    redirect_uris: client.redirectUris,
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  };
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

/** The website or app behind a redirect, in a few words. */
export function redirectPlace(uri: string): string {
  const { protocol, host, hostname } = new URL(uri);
  if (protocol === 'https:') return host;
  return protocol === 'http:' && LOOPBACK_HOSTS.has(hostname) ? 'this computer' : `${protocol} links`;
}

/**
 * Where a redirect hands over access, in words for the consent page. Pass the redirect of the
 * current request, once `isRedirectAllowed` has accepted it.
 */
export function redirectDestination(uri: string): string {
  const { protocol, hostname, href } = new URL(uri);
  // `httpss://claude.ai/cb` is an app link, however much it looks like a website.
  if (protocol !== 'https:' && protocol !== 'http:') return `an app on this device (${uri})`;
  // On a shared host the path or the query may decide who receives the code, so show it all.
  return protocol === 'http:' && LOOPBACK_HOSTS.has(hostname) ? `this computer (${href})` : href;
}
