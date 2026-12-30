/** The card as MCP apps ask for it: one HTML page, and what the app must let it do. */
import type { McpUiResourceMeta } from '@modelcontextprotocol/ext-apps';
import { registerAppResource, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import type { McpServer } from '@modelcontextprotocol/server';
import { CARD_PAGE } from '@/lib/mcp/card.generated';
import type { McpContext } from '@/lib/mcp/server';

/** Apps may keep a page they know by its address, so a card that works differently needs a new one. */
export const CARD_URI = 'ui://linox/card-v1.html';

/** Written by scripts/build-mcp-card.mjs. */
const SITE_PLACE = '"__LINOX_SITE__"';

/** The page, with the address of the site written so that it cannot end the script around it. */
export const cardHtml = (origin: string): string =>
  CARD_PAGE.replace(SITE_PLACE, () => JSON.stringify(origin).replaceAll('<', '\\u003c'));

/** What a tool says about itself so that the app draws its result with the card. */
export const cardMeta = (ctx: McpContext): { ui?: { resourceUri: string } } =>
  ctx.ui ? { ui: { resourceUri: CARD_URI } } : {};

export function registerCard(server: McpServer, { origin }: McpContext): void {
  const ui: McpUiResourceMeta = {
    // Files from the site only, and no connections, frames or permissions. Apps read
    // `resourceDomains` as images, scripts, styles, fonts and media alike; the card loads photos.
    csp: { resourceDomains: [origin], connectDomains: [], frameDomains: [] },
    prefersBorder: false,
  };
  registerAppResource(
    server,
    'LINØX store card',
    CARD_URI,
    { description: 'Shows store data and prepared changes in the chat.', _meta: { ui } },
    () => ({
      contents: [
        { uri: CARD_URI, mimeType: RESOURCE_MIME_TYPE, text: cardHtml(origin), _meta: { ui } },
      ],
    })
  );
}
