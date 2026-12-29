import { OAuthError } from '@/lib/mcp/errors';
import { limitPublicCall, preflight, publicJson, publicRoute, readBody } from '@/lib/mcp/http';
import { registerClient, registrationResponse } from '@/lib/mcp/oauth-clients';
import { getClientIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new OAuthError('invalid_client_metadata', 'The registration must be a JSON object.');
  }
}

/** Register an AI app that has no metadata address (RFC 7591). */
export const POST = publicRoute('Registration', async (req) => {
  const limited = await limitPublicCall(`mcp:register:ip:${getClientIp(req)}`, 10, 60 * 60 * 1000);
  if (limited) return limited;
  const client = await registerClient(parseJson(await readBody(req, 'application/json')));
  return publicJson(registrationResponse(client), 201);
});

export const OPTIONS = preflight('POST');
