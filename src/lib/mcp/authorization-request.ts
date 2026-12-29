import { checkDurableRateLimit } from '@/lib/durable-rate-limit';
import { MCP_SCOPES, mcpResourceUrl } from '@/lib/mcp/config';
import type { McpScope } from '@/lib/mcp/config';
import { isRedirectAllowed, resolveClient } from '@/lib/mcp/oauth-clients';
import type { OAuthClient } from '@/lib/mcp/oauth-clients';

const PARAMS = [
  'client_id',
  'redirect_uri',
  'response_type',
  'code_challenge',
  'code_challenge_method',
  'resource',
  'scope',
  'state',
] as const;
type ParamName = (typeof PARAMS)[number];

/** The app's own parameters, untouched. A repeated one is an array. */
export type AuthorizationParams = Partial<Record<ParamName, string | string[]>>;

/** What the consent page showed. The answer counts only while both are still true. */
export interface ShownOnPage {
  uid: string;
  clientName: string;
}

type RedirectErrorCode =
  | 'invalid_request'
  | 'unsupported_response_type'
  | 'invalid_scope'
  | 'invalid_target';

/** The app and redirect are known to belong together, so a reply may be sent there. */
interface KnownApp {
  client: OAuthClient;
  redirectUri: string;
  state?: string;
}

export type CheckedRequest =
  /** Nothing may be sent to the app. */
  | { kind: 'blocked'; message: string; retryAfterSec?: number }
  /** The app asked for something impossible, and may be told so. */
  | (KnownApp & { kind: 'refused'; error: RedirectErrorCode; description: string })
  | (KnownApp & {
      kind: 'ready';
      scopes: McpScope[];
      resource: string;
      codeChallenge: string;
    });

/** Keep the parameters we know. OAuth says to ignore the rest. Null when one is not text. */
export function readAuthorizationParams(source: unknown): AuthorizationParams | null {
  if (typeof source !== 'object' || source === null || Array.isArray(source)) return null;
  const values = source as Record<string, unknown>;
  const params: AuthorizationParams = {};
  for (const name of PARAMS) {
    const value = values[name];
    if (value === undefined) continue;
    const isList = Array.isArray(value) && value.every((item) => typeof item === 'string');
    if (typeof value !== 'string' && !isList) return null;
    params[name] = value as string | string[];
  }
  return params;
}

/** `admin:write` always includes `admin:read`. Unknown scopes are ignored. */
export function expandScopes(names: readonly string[]): McpScope[] {
  const canWrite = names.includes('admin:write');
  return MCP_SCOPES.filter((scope) => names.includes(scope) || (canWrite && scope === 'admin:read'));
}

/**
 * Check an app's sign-in request. The consent page and the consent route both call this, so they
 * cannot disagree. Call it only for a signed-in admin: it may fetch the app's metadata address.
 * Throws when Firebase cannot be reached.
 */
export async function checkAuthorizationRequest(
  params: AuthorizationParams,
  { origin, uid }: { origin: string; uid: string }
): Promise<CheckedRequest> {
  // OAuth treats an empty parameter as left out.
  const one = (name: ParamName) => {
    const value = params[name];
    return typeof value === 'string' && value !== '' ? value : undefined;
  };

  const clientId = one('client_id');
  const redirectUri = one('redirect_uri');
  if (!clientId || !redirectUri) {
    return {
      kind: 'blocked',
      message: 'The link from the app is incomplete. Go back to the app and connect again.',
    };
  }
  // Only an https id leads to an outside request; `resolveClient` looks the others up here.
  if (clientId.startsWith('https://')) {
    const limit = await checkDurableRateLimit({
      key: `mcp:client-metadata:uid:${uid}`,
      limit: 30,
      windowMs: 60 * 60 * 1000,
    });
    if (!limit.ok) {
      const minutes = Math.ceil(limit.retryAfterSec / 60);
      return {
        kind: 'blocked',
        message: `Too many tries. Wait ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}, then connect again from the app.`,
        retryAfterSec: limit.retryAfterSec,
      };
    }
  }
  const client = await resolveClient(clientId);
  if (!client) {
    return {
      kind: 'blocked',
      message: 'We could not confirm which app this is. Go back to the app and connect again.',
    };
  }
  if (!isRedirectAllowed(client, redirectUri)) {
    return {
      kind: 'blocked',
      message: 'The app asked to send access to an address it has not registered.',
    };
  }

  const app: KnownApp = { client, redirectUri, state: one('state') };
  const refuse = (error: RedirectErrorCode, description: string): CheckedRequest => ({
    ...app,
    kind: 'refused',
    error,
    description,
  });

  const repeated = PARAMS.find((name) => Array.isArray(params[name]));
  if (repeated) return refuse('invalid_request', `${repeated} was sent more than once.`);

  const responseType = one('response_type');
  if (!responseType) return refuse('invalid_request', 'response_type is missing.');
  if (responseType !== 'code') {
    return refuse('unsupported_response_type', 'response_type must be code.');
  }
  const codeChallenge = one('code_challenge');
  if (
    one('code_challenge_method') !== 'S256' ||
    !codeChallenge ||
    !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)
  ) {
    return refuse('invalid_request', 'PKCE with code_challenge_method S256 is required.');
  }
  const resource = mcpResourceUrl(origin);
  if ((one('resource') ?? resource) !== resource) {
    return refuse('invalid_target', `resource must be ${resource}.`);
  }
  const scopes = expandScopes(one('scope')?.split(' ') ?? MCP_SCOPES);
  if (scopes.length === 0) {
    return refuse('invalid_scope', `scope must be ${MCP_SCOPES.join(' or ')}.`);
  }
  return { ...app, kind: 'ready', scopes, resource, codeChallenge };
}

/**
 * The address that carries a reply to the app. Built as text, because a URL parser would rewrite
 * the parameters the redirect already has.
 */
export function buildReplyUrl(
  { redirectUri, state }: KnownApp,
  reply: Record<string, string>,
  issuer: string
): string {
  const added = new URLSearchParams({
    ...reply,
    ...(state === undefined ? {} : { state }),
    iss: issuer,
  });
  const joiner = !redirectUri.includes('?') ? '?' : /[?&]$/.test(redirectUri) ? '' : '&';
  return `${redirectUri}${joiner}${added}`;
}
