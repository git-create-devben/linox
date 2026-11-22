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
 * Only server-generated or bundled images may seed the shared look cache.
 * Customer uploads (data: URLs) must never be shown to other visitors.
 */
export function isSharedCacheSafeImage(imageUrl: string): boolean {
  return (
    imageUrl.startsWith('/assets/') ||
    imageUrl.startsWith('/api/studio/assets/') ||
    imageUrl.startsWith('/api/studio/cache/')
  );
}
