import { resolveAppOrigin } from '@/lib/app-origin';
import { MCP_SCOPES, mcpResourceUrl } from '@/lib/mcp/config';
import { preflight, publicJson, publicRoute } from '@/lib/mcp/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ path?: string[] }>;
}

/**
 * Which server signs people in for `/api/mcp` (RFC 9728). Apps look for it with the resource's
 * path added, or at the root.
 */
export const GET = publicRoute('Resource metadata', async (req, { params }: RouteContext) => {
  const path = (await params).path?.join('/');
  if (path !== undefined && path !== 'api/mcp') return publicJson({ error: 'not_found' }, 404);
  const origin = resolveAppOrigin(req.url);
  return publicJson({
    resource: mcpResourceUrl(origin),
    authorization_servers: [origin],
    scopes_supported: MCP_SCOPES,
    bearer_methods_supported: ['header'],
  });
});

export const OPTIONS = preflight('GET');
