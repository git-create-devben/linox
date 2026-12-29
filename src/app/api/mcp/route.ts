import { resolveAppOrigin } from '@/lib/app-origin';
import { MCP_SCOPES, mcpResourceUrl } from '@/lib/mcp/config';
import {
  limitPublicCall,
  logFailure,
  preflight,
  publicJson,
  publicRoute,
  readLimited,
  tooManyRequests,
} from '@/lib/mcp/http';
import { ACCESS_TOKEN_RE, setUiSupport, verifyAccessToken } from '@/lib/mcp/oauth-store';
import type { McpGrant } from '@/lib/mcp/oauth-store';
import { buildMcpHandler, readUiSupport } from '@/lib/mcp/server';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 1024 * 1024;
const CALLS_PER_MINUTE = 120;
const GUESSES_PER_MINUTE = 30;

/** Headers for every reply: apps in a browser may read it, and nothing may keep it. */
function finish(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Expose-Headers', 'WWW-Authenticate, Retry-After');
  headers.set('Cache-Control', 'no-store');
  return new Response(res.body, { status: res.status, headers });
}

/** Tell the app how to get access (RFC 6750, section 3, and RFC 9728, section 5.1). */
function challenge(origin: string, status: 401 | 403, error?: string): Response {
  const parts = [
    ...(error ? [`error="${error}"`] : []),
    `resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp"`,
    `scope="${MCP_SCOPES.join(' ')}"`,
  ];
  return publicJson({ error: error ?? 'unauthorized' }, status, {
    'WWW-Authenticate': `Bearer ${parts.join(', ')}`,
  });
}

const rpcError = (status: number, code: number, message: string) =>
  publicJson({ jsonrpc: '2.0', id: null, error: { code, message } }, status);

/**
 * Parse a body, and write it out again for the MCP library, so that both work from one reading.
 * Null when it is not JSON, or is nested too deep to write out.
 */
function parseBody(bytes: Buffer): { value: unknown; json: string } | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return { value, json: JSON.stringify(value) };
  } catch {
    return null;
  }
}

/**
 * Refuse a well-formed token that opens nothing, counting guesses per address. This runs after the
 * lookup, which is the only way to tell a guess from a valid token, so it never blocks a valid one.
 */
function refuseToken(req: Request, origin: string): Response {
  const address = getClientIp(req);
  // Callers without a known address would all share one counter, so they are not counted.
  if (address !== 'unknown') {
    const guesses = checkRateLimit({
      key: `mcp:guess:ip:${address}`,
      limit: GUESSES_PER_MINUTE,
      windowMs: 60 * 1000,
    });
    if (!guesses.ok) return tooManyRequests(guesses.retryAfterSec);
  }
  return challenge(origin, 401, 'invalid_token');
}

async function saveUiSupport(grant: McpGrant, supported: boolean): Promise<void> {
  try {
    await setUiSupport(grant.id, supported);
  } catch (err) {
    logFailure('Saving card support', err);
  }
}

const handle = publicRoute('MCP request', async (req) => {
  const origin = resolveAppOrigin(req.url);
  const authorization = req.headers.get('authorization');
  if (!authorization) return challenge(origin, 401);
  const token = /^Bearer +(\S+)$/i.exec(authorization)?.[1] ?? '';
  if (!ACCESS_TOKEN_RE.test(token)) return challenge(origin, 401, 'invalid_token');
  const grant = await verifyAccessToken(token, mcpResourceUrl(origin));
  if (!grant) return refuseToken(req, origin);
  if (!grant.scopes.includes('admin:read')) return challenge(origin, 403, 'insufficient_scope');

  const limited = await limitPublicCall(`mcp:calls:${grant.id}`, CALLS_PER_MINUTE, 60 * 1000);
  if (limited) return limited;

  // Only this route reads the body. The MCP library gets a copy without the token.
  const headers = new Headers(req.headers);
  headers.delete('authorization');
  headers.delete('content-length');
  const init: RequestInit = { method: req.method, headers, signal: req.signal };
  let body: unknown;
  if (req.method === 'POST') {
    const bytes = await readLimited(req, MAX_BODY_BYTES);
    if (!bytes) return rpcError(413, -32000, 'The request is over 1 MB.');
    const parsed = parseBody(bytes);
    if (!parsed) return rpcError(400, -32700, 'The request is not valid JSON.');
    body = parsed.value;
    init.body = parsed.json;
  }
  // 2025-03-26 allowed batches; we refuse them in every version so that one request is one
  // counted call.
  if (Array.isArray(body)) return rpcError(400, -32600, 'Send one message per request.');

  const { supported, store } = readUiSupport(body, grant);
  if (store) await saveUiSupport(grant, supported);
  return buildMcpHandler({ grant, origin, ui: supported })(new Request(req.url, init));
});

const answer = async (req: Request): Promise<Response> => finish(await handle(req));

/** GET and DELETE are answered 405 by the MCP handler: there are no sessions or streams. */
export { answer as DELETE, answer as GET, answer as POST };

const allowed = preflight(
  'GET, POST, DELETE',
  'Authorization, Content-Type, MCP-Protocol-Version, Mcp-Method, Mcp-Name'
);
export const OPTIONS = async (): Promise<Response> => finish(await allowed());
