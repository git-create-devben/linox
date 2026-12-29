import { resolveAppOrigin } from '@/lib/app-origin';
import { mcpResourceUrl } from '@/lib/mcp/config';
import { OAuthError } from '@/lib/mcp/errors';
import { limitPublicCall, preflight, publicJson, publicRoute, readBody } from '@/lib/mcp/http';
import { resolveClient } from '@/lib/mcp/oauth-clients';
import { exchangeCode, refreshTokens } from '@/lib/mcp/oauth-store';
import type { TokenPair } from '@/lib/mcp/oauth-store';
import { getClientIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FIELDS = [
  'grant_type',
  'client_id',
  'client_secret',
  'client_assertion',
  'code',
  'code_verifier',
  'redirect_uri',
  'refresh_token',
  'resource',
] as const;
type Form = Partial<Record<(typeof FIELDS)[number], string>>;

/** Refuse any repeated field, then read the ones we know. An empty one counts as left out. */
function parseForm(text: string): Form {
  const sent = new URLSearchParams(text);
  const names = [...sent.keys()];
  if (new Set(names).size !== names.length) {
    throw new OAuthError('invalid_request', 'A field was sent more than once.');
  }
  const form: Form = {};
  for (const name of FIELDS) {
    const value = sent.get(name);
    if (value) form[name] = value;
  }
  return form;
}

async function issueTokens(form: Form, clientId: string, origin: string): Promise<TokenPair> {
  const resource = form.resource ?? mcpResourceUrl(origin);
  switch (form.grant_type) {
    // The store refuses an empty value as a missing one.
    case 'authorization_code':
      return exchangeCode({
        code: form.code ?? '',
        clientId,
        redirectUri: form.redirect_uri,
        codeVerifier: form.code_verifier ?? '',
        resource,
      });
    case 'refresh_token':
      return refreshTokens({ refreshToken: form.refresh_token ?? '', clientId, resource });
    case undefined:
      throw new OAuthError('invalid_request', 'grant_type is missing.');
    default:
      throw new OAuthError(
        'unsupported_grant_type',
        'grant_type must be authorization_code or refresh_token.'
      );
  }
}

/** Swap a code or a refresh token for new tokens (OAuth 2.1, section 3.2). */
export const POST = publicRoute('Token request', async (req) => {
  const limited = await limitPublicCall(`mcp:token:ip:${getClientIp(req)}`, 60, 60 * 1000);
  if (limited) return limited;

  const form = parseForm(await readBody(req, 'application/x-www-form-urlencoded'));
  const noSecrets = 'This server gives apps no secret. Send client_id in the form only.';
  if (req.headers.has('authorization')) {
    return publicJson({ error: 'invalid_client', error_description: noSecrets }, 401, {
      'WWW-Authenticate': 'Basic realm="linox"',
    });
  }
  if (form.client_secret || form.client_assertion) throw new OAuthError('invalid_client', noSecrets);

  const clientId = form.client_id;
  if (!clientId) throw new OAuthError('invalid_request', 'client_id is missing.');
  // An https id would mean an outside request that any stranger could trigger. It is not needed:
  // the code or refresh token only works with the id it was issued to.
  if (!clientId.startsWith('https://') && !(await resolveClient(clientId))) {
    throw new OAuthError('invalid_client', 'This app is not registered. Connect it again.');
  }

  const pair = await issueTokens(form, clientId, resolveAppOrigin(req.url));
  return publicJson({
    access_token: pair.accessToken,
    token_type: 'Bearer',
    expires_in: pair.expiresIn,
    refresh_token: pair.refreshToken,
    scope: pair.scopes.join(' '),
  });
});

export const OPTIONS = preflight('POST');
