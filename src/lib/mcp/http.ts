import { checkDurableRateLimit } from '@/lib/durable-rate-limit';
import { isMcpEnabled } from '@/lib/mcp/config';
import { OAuthError } from '@/lib/mcp/errors';

const MAX_BODY_BYTES = 64 * 1024;

const NO_STORE = { 'Cache-Control': 'no-store' };
/** Any website may call the public routes. They use no cookies, so none are allowed. */
const ANY_ORIGIN = { 'Access-Control-Allow-Origin': '*' };

export function noStoreJson(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

export function publicJson(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return noStoreJson(body, status, { ...ANY_ORIGIN, ...headers });
}

/** Log which step failed and the kind of error. Its message could quote a token or an address. */
export function logFailure(step: string, err: unknown): void {
  console.error(`[LINOX MCP] ${step} failed:`, err instanceof Error ? err.name : typeof err);
}

/** Wrap a route any app may call: 404 while switched off, and OAuth's own words for errors. */
export function publicRoute<Rest extends unknown[]>(
  step: string,
  handler: (req: Request, ...rest: Rest) => Promise<Response>
) {
  return async (req: Request, ...rest: Rest): Promise<Response> => {
    if (!isMcpEnabled()) return publicJson({ error: 'not_found' }, 404);
    try {
      return await handler(req, ...rest);
    } catch (err) {
      if (err instanceof OAuthError) {
        return publicJson({ error: err.code, error_description: err.message }, 400);
      }
      logFailure(step, err);
      return publicJson({ error: 'server_error' }, 503);
    }
  };
}

/** Answer a browser asking whether another website may call this route. */
export function preflight(method: 'GET' | 'POST') {
  return async (): Promise<Response> => {
    if (!isMcpEnabled()) return publicJson({ error: 'not_found' }, 404);
    return new Response(null, {
      status: 204,
      headers: {
        ...ANY_ORIGIN,
        'Access-Control-Allow-Methods': `${method}, OPTIONS`,
        'Access-Control-Allow-Headers': 'Content-Type, MCP-Protocol-Version',
      },
    });
  };
}

/** Count one call. Returns the 429 reply once the limit is reached, otherwise null. */
export async function limitPublicCall(
  key: string,
  limit: number,
  windowMs: number
): Promise<Response | null> {
  const result = await checkDurableRateLimit({ key, limit, windowMs });
  if (result.ok) return null;
  return publicJson(
    { error: 'rate_limited', error_description: 'Too many requests. Try again later.' },
    429,
    { 'Retry-After': String(result.retryAfterSec) }
  );
}

/** Read a body of one content type, stopping at 64 KB whatever length the caller declared. */
export async function readBody(req: Request, contentType: string): Promise<string> {
  const sent = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (sent !== contentType) {
    throw new OAuthError('invalid_request', `The content type must be ${contentType}.`);
  }
  const reader = req.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString('utf8');
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new OAuthError('invalid_request', 'The request is over 64 KB.');
    }
    chunks.push(value);
  }
}
