import { AdminActionError } from '@/lib/admin-actions/errors';
import { resolveAppOrigin } from '@/lib/app-origin';
import { guardAdminRoute, refuse } from '@/lib/mcp/admin-route';
import type { ApprovalDecision } from '@/lib/mcp/approval-answer';
import { OAuthError } from '@/lib/mcp/errors';
import { logFailure, noStoreJson, readBody } from '@/lib/mcp/http';
import { applyProposal, cancelledResult, cancelProposal } from '@/lib/mcp/proposals';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parseAnswer(text: string): { id: string; decision: ApprovalDecision } | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null || Object.keys(body).length !== 2) return null;
  const { id, decision } = body as Record<string, unknown>;
  if (typeof id !== 'string' || (decision !== 'approve' && decision !== 'cancel')) return null;
  return { id, decision };
}

/** Save or withdraw a prepared change for the signed-in admin who owns it. */
export async function POST(req: Request): Promise<Response> {
  const session = await guardAdminRoute(req);
  if (session instanceof Response) return session;
  try {
    const answer = parseAnswer(await readBody(req, 'application/json'));
    if (!answer) return refuse(400, 'INVALID_PAYLOAD', 'The answer could not be read. Try again.');
    const { id, decision } = answer;
    if (decision === 'cancel') {
      await cancelProposal(id, session.uid);
      return noStoreJson({ result: cancelledResult(id) });
    }
    const origin = resolveAppOrigin(req.url);
    return noStoreJson({
      result: await applyProposal({ id, uid: session.uid, via: 'page', origin }),
    });
  } catch (err) {
    if (err instanceof AdminActionError) {
      return refuse(err.code === 'PROPOSAL_NOT_FOUND' ? 404 : 409, err.code, err.message);
    }
    if (err instanceof OAuthError) return refuse(400, 'INVALID_PAYLOAD', err.message);
    logFailure('Approval', err);
    // Another approval may have saved it, so this does not say that nothing was saved.
    return refuse(
      503,
      'UNAVAILABLE',
      'Your answer could not be recorded. Wait a moment, then try again. A change is never saved twice.'
    );
  }
}
