import { resolveAppOrigin } from '@/lib/app-origin';
import { guardAdminRoute, refuse } from '@/lib/mcp/admin-route';
import {
  buildReplyUrl,
  checkAuthorizationRequest,
  expandScopes,
  readAuthorizationParams,
} from '@/lib/mcp/authorization-request';
import type { AuthorizationParams, ShownOnPage } from '@/lib/mcp/authorization-request';
import { MCP_SCOPES } from '@/lib/mcp/config';
import type { McpScope } from '@/lib/mcp/config';
import { AppUnreachableError, OAuthError } from '@/lib/mcp/errors';
import { logFailure, noStoreJson, readBody } from '@/lib/mcp/http';
import { createCode } from '@/lib/mcp/oauth-store';
import type { VerifiedSession } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Answer {
  params: AuthorizationParams;
  shown: ShownOnPage;
  decision: 'allow' | 'deny';
  /** What the admin chose. Empty when denying. */
  chosen: McpScope[];
}

function readShown(value: unknown): ShownOnPage | null {
  if (typeof value !== 'object' || value === null) return null;
  const { uid, clientName } = value as Record<string, unknown>;
  return typeof uid === 'string' && typeof clientName === 'string' ? { uid, clientName } : null;
}

function parseAnswer(text: string): Answer | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null) return null;
  const { request, shown: sentShown, scopes, decision } = body as Record<string, unknown>;
  const params = readAuthorizationParams(request);
  const shown = readShown(sentShown);
  if (!params || !shown) return null;
  if (decision === 'deny') return { params, shown, decision, chosen: [] };
  const known: readonly unknown[] = MCP_SCOPES;
  if (decision !== 'allow' || !Array.isArray(scopes) || scopes.length === 0) return null;
  if (!scopes.every((scope) => known.includes(scope))) return null;
  return { params, shown, decision, chosen: expandScopes(scopes as McpScope[]) };
}

const outOfDate = () =>
  refuse(
    409,
    'OUT_OF_DATE',
    'The account or the app changed after this page opened. Check the page again, then answer.'
  );

async function answerRequest(req: Request, session: VerifiedSession): Promise<Response> {
  const answer = parseAnswer(await readBody(req, 'application/json'));
  if (!answer) return refuse(400, 'INVALID_PAYLOAD', 'The answer could not be read. Try again.');

  if (answer.shown.uid !== session.uid) return outOfDate();

  const origin = resolveAppOrigin(req.url);
  const checked = await checkAuthorizationRequest(answer.params, { origin, uid: session.uid });
  if (checked.kind === 'blocked') {
    const { message, retryAfterSec } = checked;
    return retryAfterSec === undefined
      ? refuse(400, 'INVALID_APP_REQUEST', message)
      : refuse(429, 'RATE_LIMITED', message, { 'Retry-After': String(retryAfterSec) });
  }
  if (answer.shown.clientName !== checked.client.name) return outOfDate();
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
  const session = await guardAdminRoute(req);
  if (session instanceof Response) return session;
  try {
    return await answerRequest(req, session);
  } catch (err) {
    if (err instanceof OAuthError) return refuse(400, 'INVALID_PAYLOAD', err.message);
    logFailure('Consent', err);
    if (err instanceof AppUnreachableError) return refuse(503, 'APP_UNREACHABLE', err.message);
    return noStoreJson({ error: 'server_error' }, 503);
  }
}
