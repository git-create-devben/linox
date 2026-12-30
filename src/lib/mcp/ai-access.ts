/** What the "AI access" section of the admin panel shows. */
import { resultWords } from '@/components/mcp/view-words';
import type { Tone } from '@/components/mcp/view-words';
import { listActivity, MAY_BE_SAVED } from '@/lib/mcp/activity';
import type { ActivityEntry } from '@/lib/mcp/activity';
import { mcpResourceUrl } from '@/lib/mcp/config';
import { findRegisteredRedirects, redirectPlace } from '@/lib/mcp/oauth-clients';
import { listGrants } from '@/lib/mcp/oauth-store';
import type { McpGrant } from '@/lib/mcp/oauth-store';

const HISTORY_SHOWN = 50;

export interface ShownConnection {
  /** Names the connection for its own admin. It is no token and opens nothing. */
  id: string;
  /** Chosen by the app. */
  name: string;
  canChange: boolean;
  /** Its website is known, because its details were read from there. */
  isVerified: boolean;
  /** That website, or the places an unverified app says it signs in from. */
  places: string[];
  connectedAt: string;
  lastUsedAt: string;
}

export interface ShownActivity {
  id: string;
  at: string;
  admin: string;
  app: string;
  summary: string;
  outcome: { tone: Tone; title: string };
}

export interface AiAccess {
  /** What to paste into an AI app. */
  address: string;
  connections: ShownConnection[];
  /** By any admin, newest first. */
  history: ShownActivity[];
}

async function toConnection(grant: McpGrant): Promise<ShownConnection> {
  const { id, clientId, clientName, scopes, createdAt, lastUsedAt } = grant;
  // Such an id is the address of the app's own details. It was checked when the app connected.
  const website = clientId.startsWith('https://') ? new URL(clientId).host : null;
  const places = website
    ? [website]
    : [...new Set((await findRegisteredRedirects(clientId)).map(redirectPlace))];
  return {
    id,
    name: clientName,
    canChange: scopes.includes('admin:write'),
    isVerified: website !== null,
    places,
    connectedAt: createdAt,
    lastUsedAt,
  };
}

function outcomeOf({ id, status, summary, unsaved, emailFailed }: ActivityEntry) {
  if (summary.includes(MAY_BE_SAVED)) return { tone: 'warn' as const, title: 'May have been saved' };
  const { tone, title } = resultWords({
    proposalId: id,
    status,
    summary,
    items: unsaved ? [{ name: '', ok: false }] : [],
    ...(emailFailed ? { email: 'failed' } : {}),
    // `listActivity` has already marked a save that broke off.
    ...(status === 'applying' ? { saving: true } : {}),
  });
  return { tone, title };
}

/** Leaves out the values before and after each change. */
const toActivity = (entry: ActivityEntry): ShownActivity => ({
  id: entry.id,
  at: entry.at,
  admin: entry.adminEmail,
  app: entry.clientName,
  summary: entry.summary,
  outcome: outcomeOf(entry),
});

export async function getAiAccess(uid: string, origin: string): Promise<AiAccess> {
  const [connections, history] = await Promise.all([
    listGrants(uid).then((grants) => Promise.all(grants.map(toConnection))),
    listActivity(HISTORY_SHOWN),
  ]);
  return { address: mcpResourceUrl(origin), connections, history: history.map(toActivity) };
}
