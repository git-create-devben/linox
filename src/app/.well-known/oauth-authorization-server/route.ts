import { resolveAppOrigin } from '@/lib/app-origin';
import { MCP_SCOPES } from '@/lib/mcp/config';
import { preflight, publicJson, publicRoute } from '@/lib/mcp/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Where and how an AI app signs in (RFC 8414). */
export const GET = publicRoute('Server metadata', async (req) => {
  const origin = resolveAppOrigin(req.url);
  return publicJson({
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    scopes_supported: MCP_SCOPES,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  });
});

export const OPTIONS = preflight('GET');
