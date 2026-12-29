import { resolveAppOrigin } from '@/lib/app-origin';
import {
  buildReplyUrl,
  checkAuthorizationRequest,
  expandScopes,
  readAuthorizationParams,
} from '@/lib/mcp/authorization-request';
import type { AuthorizationParams } from '@/lib/mcp/authorization-request';
import { isMcpEnabled, MCP_SCOPES } from '@/lib/mcp/config';
import type { McpScope } from '@/lib/mcp/config';
import { OAuthError } from '@/lib/mcp/errors';
import { logFailure, noStoreJson, readBody } from '@/lib/mcp/http';
import { createCode } from '@/lib/mcp/oauth-store';
import { adminSignInHint, getSessionFromRequest, isSameOriginRequest } from '@/lib/session';
import type { VerifiedSession } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Answer {
  params: AuthorizationParams;
  decision: 'allow' | 'deny';
  /** What the admin chose. Empty when denying. */
  chosen: McpScope[];
}

function parseAnswer(text: string): Answer | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null) return null;
  const { request, scopes, decision } = body as Record<string, unknown>;
  const params = readAuthorizationParams(request);
  if (!params) return null;
  if (decision === 'deny') return { params, decision, chosen: [] };
  const known: readonly unknown[] = MCP_SCOPES;
  if (decision !== 'allow' || !Array.isArray(scopes) || scopes.length === 0) return null;
  if (!scopes.every((scope) => known.includes(scope))) return null;
  return { params, decision, chosen: expandScopes(scopes as McpScope[]) };
}

const refuse = (status: number, error: string, message: string, headers?: Record<string, string>) =>
  noStoreJson({ error, message }, status, headers);

async function answerRequest(req: Request, session: VerifiedSession): Promise<Response> {
  const answer = parseAnswer(await readBody(req, 'application/json'));
  if (!answer) return refuse(400, 'INVALID_PAYLOAD', 'The answer could not be read. Try again.');

  const origin = resolveAppOrigin(req.url);
  const checked = await checkAuthorizationRequest(answer.params, { origin, uid: session.uid });
  if (checked.kind === 'blocked') {
    const { message, retryAfterSec } = checked;
    return retryAfterSec === undefined
      ? refuse(400, 'INVALID_APP_REQUEST', message)
      : refuse(429, 'RATE_LIMITED', message, { 'Retry-After': String(retryAfterSec) });
  }
  const reply = (values: Record<string, string>) =>
    noStoreJson({ redirectTo: buildReplyUrl(checked, values, origin) });

  if (checked.kind === 'refused') {
    return reply({ error: checked.error, error_description: checked.description });
  }
  if (answer.decision === 'deny') {
    return reply({ error: 'access_denied', error_description: 'The admin did not allow access.' });
  }
  const { client, redirectUri, codeChallenge, resource } = checked;
  const code = await createCode({
    grant: {
      uid: session.uid,
      email: session.email,
      provider: session.provider,
      clientId: client.clientId,
      clientName: client.name,
      // Both lists include viewing, so what they share is never empty.
      scopes: checked.scopes.filter((scope) => answer.chosen.includes(scope)),
    },
    redirectUri,
    codeChallenge,
    resource,
  });
  return reply({ code });
}

/**
 * Record the admin's answer to an AI app and say where to go next. Only the cookie session counts:
 * the connection keeps the sign-in provider it was verified with.
 */
export async function POST(req: Request): Promise<Response> {
  if (!isMcpEnabled()) return refuse(404, 'NOT_FOUND', 'Not found.');
  if (!isSameOriginRequest(req)) {
    return refuse(403, 'CSRF_ORIGIN_MISMATCH', 'Cross-site requests to admin endpoints are blocked.');
  }
  const session = req.headers.has('authorization') ? null : await getSessionFromRequest(req);
  if (!session) {
    return refuse(401, 'UNAUTHORIZED', 'Sign in with an administrator account to continue.');
  }
  if (!session.isAdmin) {
    const hint = adminSignInHint(session);
    return refuse(403, 'FORBIDDEN', hint ?? 'This account does not have administrator permissions.');
  }
  try {
    return await answerRequest(req, session);
  } catch (err) {
    if (err instanceof OAuthError) return refuse(400, 'INVALID_PAYLOAD', err.message);
    logFailure('Consent', err);
    return noStoreJson({ error: 'server_error' }, 503);
  }
}
