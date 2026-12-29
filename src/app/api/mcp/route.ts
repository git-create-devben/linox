import { resolveAppOrigin } from '@/lib/app-origin';
import { MCP_SCOPES, mcpResourceUrl } from '@/lib/mcp/config';
import {
  limitPublicCall,
  logFailure,
  preflight,
  publicJson,
  publicRoute,
  readLimited,
} from '@/lib/mcp/http';
import { setUiSupport, verifyAccessToken } from '@/lib/mcp/oauth-store';
import type { McpGrant } from '@/lib/mcp/oauth-store';
import { buildMcpHandler, readUiSupport } from '@/lib/mcp/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 1024 * 1024;
const CALLS_PER_MINUTE = 120;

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

function parseJson(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    // The MCP handler answers broken JSON itself.
    return undefined;
  }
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
  const token = /^Bearer +([A-Za-z0-9._~+/-]+=*)$/i.exec(authorization)?.[1];
  const grant = token ? await verifyAccessToken(token, mcpResourceUrl(origin)) : null;
  if (!grant) return challenge(origin, 401, 'invalid_token');
  if (!grant.scopes.includes('admin:read')) return challenge(origin, 403, 'insufficient_scope');

  const limited = await limitPublicCall(`mcp:calls:${grant.id}`, CALLS_PER_MINUTE, 60 * 1000);
  if (limited) return limited;

  // The MCP library reads a body of any size, so it is measured first. Its copy has no token.
  const headers = new Headers(req.headers);
  headers.delete('authorization');
  const init: RequestInit = { method: req.method, headers, signal: req.signal };
  let body: unknown;
  if (req.method === 'POST') {
    const bytes = await readLimited(req, MAX_BODY_BYTES);
    if (!bytes) return rpcError(413, -32000, 'The request is over 1 MB.');
    body = parseJson(bytes);
    init.body = new Uint8Array(bytes);
  }
  // One request counts as one call. MCP dropped batches in 2025-06-18.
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
