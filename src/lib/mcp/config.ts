export type McpScope = 'admin:read' | 'admin:write';

export const MCP_SCOPES: readonly McpScope[] = ['admin:read', 'admin:write'];

export const CODE_LIFETIME_MS = 60 * 1000;
export const ACCESS_TOKEN_LIFETIME_SECONDS = 3600;
export const REFRESH_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

/** The AI connection is off unless the environment says exactly `MCP_ENABLED=true`. */
export function isMcpEnabled(): boolean {
  return (process.env.MCP_ENABLED ?? '').trim() === 'true';
}

/** The address tokens are issued for. A token for any other resource is refused. */
export function mcpResourceUrl(origin: string): string {
  return `${origin}/api/mcp`;
}
