import { NextResponse } from 'next/server';
import { getSessionFromRequest, isSameOriginRequest, type VerifiedSession } from '@/lib/session';

export type StudioGuardResult =
  | { ok: true; session: VerifiedSession }
  | { ok: false; response: NextResponse };

/**
 * Gate for studio routes that spend money on AI providers (try-on, image-to-3D).
 * Requires a signed-in customer and a same-origin request, so strangers and
 * other sites cannot run up provider costs.
 */
export async function requireStudioUser(req: Request): Promise<StudioGuardResult> {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'UNAUTHORIZED', message: 'Sign in to use the AI studio.' },
        { status: 401 }
      ),
    };
  }
  if (!isSameOriginRequest(req)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'CSRF_ORIGIN_MISMATCH', message: 'Invalid request origin.' },
        { status: 403 }
      ),
    };
  }
  return { ok: true, session };
}

/**
 * Path check for images that may seed the shared look cache. Callers must ALSO
 * require an admin session: customer try-on output lives under /api/studio/cache/ too.
 */
export function isSharedCacheSafeImage(imageUrl: string): boolean {
  // Reject anything that normalizes differently (encoded segments, "..", query tricks).
  let pathname: string;
  try {
    pathname = new URL(imageUrl, 'http://local.invalid').pathname;
  } catch {
    return false;
  }
  if (pathname !== imageUrl || pathname.includes('..')) return false;
  return (
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/api/studio/assets/') ||
    pathname.startsWith('/api/studio/cache/')
  );
}
