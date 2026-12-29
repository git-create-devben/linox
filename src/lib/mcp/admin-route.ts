/** The guards of the routes behind LINØX's own AI pages. */
import { isMcpEnabled } from '@/lib/mcp/config';
import { noStoreJson } from '@/lib/mcp/http';
import { adminSignInHint, getSessionFromRequest, isSameOriginRequest } from '@/lib/session';
import type { VerifiedSession } from '@/lib/session';

export const refuse = (
  status: number,
  error: string,
  message: string,
  headers?: Record<string, string>
) => noStoreJson({ error, message }, status, headers);

/**
 * The admin behind a request from one of our own pages, or the reply that refuses it. Only the
 * cookie session counts, so a request that carries a token is refused.
 */
export async function guardAdminRoute(req: Request): Promise<VerifiedSession | Response> {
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
  return session;
}
