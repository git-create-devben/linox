/** Who is looking at one of the AI pages. Ask before loading anything else. */
import { adminSignInHint, getServerSession } from '@/lib/session';
import type { VerifiedSession } from '@/lib/session';

export type AccessProblem =
  | { kind: 'signed-out' }
  | { kind: 'not-admin'; email: string; hint: string | null };

export async function readPageAccess(): Promise<
  { kind: 'admin'; session: VerifiedSession } | AccessProblem
> {
  const session = await getServerSession();
  if (!session) return { kind: 'signed-out' };
  if (session.isAdmin) return { kind: 'admin', session };
  return { kind: 'not-admin', email: session.email, hint: adminSignInHint(session) };
}
