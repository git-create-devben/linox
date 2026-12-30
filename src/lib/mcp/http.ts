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

/** A status such as 14 or `auth/user-not-found`. Anything longer or odder could hold a secret. */
function safeCode(err: unknown): string | number | null {
  const code = typeof err === 'object' && err !== null && 'code' in err ? err.code : null;
  if (typeof code === 'number') return code;
  return typeof code === 'string' && /^[\w/-]{1,40}$/.test(code) ? code : null;
}

/** The caller went away before its request was read or answered, so nobody hears the reply. */
class CallerGoneError extends Error {
  constructor() {
    super('The caller hung up.');
    this.name = 'CallerGoneError';
  }
}

/** `ResponseAborted` is what Next.js calls it. */
const isCutOff = (err: unknown) =>
  safeCode(err) === 'ECONNRESET' ||
  (err instanceof Error && (err.name === 'AbortError' || err.name === 'ResponseAborted'));

/**
 * Did this error only happen because the caller left? A cut connection alone does not say so: it
 * may be our own, to the database.
 */
const isCallerGone = ({ signal }: Request, err: unknown) =>
  err instanceof CallerGoneError ||
  (signal.aborted && (err === signal.reason || isCutOff(err)));

/**
 * Log which step failed, the kind of error and its code. Its message could quote a token or an
 * address.
 */
export function logFailure(step: string, err: unknown): void {
  if (err instanceof CallerGoneError) {
    console.info(`[LINOX MCP] ${step}: the caller hung up before it got an answer.`);
    return;
  }
  const kind = err instanceof Error ? err.name : typeof err;
  const code = safeCode(err);
  console.error(`[LINOX MCP] ${step} failed:`, kind, ...(code === null ? [] : [code]));
}

/** The step may still end well or badly later on, so this is not called a failure. */
export const logTimeout = (step: string) => console.error(`[LINOX MCP] ${step} timed out.`);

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
      if (isCallerGone(req, err)) {
        logFailure(step, new CallerGoneError());
        // Nobody reads it. The host's own log then shows no server failure either.
        return publicJson({ error: 'client_closed_request' }, 499);
      }
      logFailure(step, err);
      return publicJson({ error: 'server_error' }, 503);
    }
  };
}

/** Answer a browser asking whether another website may call this route. */
export function preflight(methods: string, headers = 'Content-Type, MCP-Protocol-Version') {
  return async (): Promise<Response> => {
    if (!isMcpEnabled()) return publicJson({ error: 'not_found' }, 404);
    return new Response(null, {
      status: 204,
      headers: {
        ...ANY_ORIGIN,
        'Access-Control-Allow-Methods': `${methods}, OPTIONS`,
        'Access-Control-Allow-Headers': headers,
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

/** Read a body, or null once it passes `maxBytes`, whatever length the caller declared. */
export async function readLimited(req: Request, maxBytes: number): Promise<Buffer | null> {
  const reader = req.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read().catch((err: unknown) => {
      // The body comes from the caller alone, so nothing of ours can have cut it off.
      throw isCutOff(err) || req.signal.aborted ? new CallerGoneError() : err;
    });
    if (done) return Buffer.concat(chunks);
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

/** Read a body of one content type, up to 64 KB. */
export async function readBody(req: Request, contentType: string): Promise<string> {
  const sent = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (sent !== contentType) {
    throw new OAuthError('invalid_request', `The content type must be ${contentType}.`);
  }
  const body = await readLimited(req, MAX_BODY_BYTES);
  if (!body) throw new OAuthError('invalid_request', 'The request is over 64 KB.');
  return body.toString('utf8');
}
