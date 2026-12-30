import { resolveAppOrigin } from '@/lib/app-origin';
import { guardAdminRoute, refuse } from '@/lib/mcp/admin-route';
import { getAiAccess } from '@/lib/mcp/ai-access';
import { OAuthError } from '@/lib/mcp/errors';
import { logFailure, noStoreJson, readBody } from '@/lib/mcp/http';
import { revokeGrant } from '@/lib/mcp/oauth-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The signed-in admin's own connections, and the latest changes of all admins. */
export async function GET(req: Request): Promise<Response> {
  const session = await guardAdminRoute(req);
  if (session instanceof Response) return session;
  try {
    return noStoreJson(await getAiAccess(session.uid, resolveAppOrigin(req.url)));
  } catch (err) {
    logFailure('Listing connections', err);
    return refuse(503, 'UNAVAILABLE', 'Your connected apps did not load. Try again in a moment.');
  }
}

function parseId(text: string): string | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null || Object.keys(body).length !== 1) return null;
  const { id } = body as Record<string, unknown>;
  return typeof id === 'string' ? id : null;
}

/** Disconnect one of the signed-in admin's own apps, at once. */
export async function DELETE(req: Request): Promise<Response> {
  const session = await guardAdminRoute(req);
  if (session instanceof Response) return session;
  try {
    const id = parseId(await readBody(req, 'application/json'));
    if (id === null) return refuse(400, 'INVALID_PAYLOAD', 'The request could not be read. Try again.');
    // The same answer for another admin's connection, so that it tells nothing about it.
    return (await revokeGrant(id, session.uid))
      ? noStoreJson({ ok: true })
      : refuse(404, 'NOT_CONNECTED', 'This is not one of your connected apps. Load the list again.');
  } catch (err) {
    if (err instanceof OAuthError) return refuse(400, 'INVALID_PAYLOAD', err.message);
    logFailure('Disconnecting an app', err);
    return refuse(
      503,
      'UNAVAILABLE',
      'The app could not be disconnected, so it may still be connected. Try again in a moment.'
    );
  }
}
