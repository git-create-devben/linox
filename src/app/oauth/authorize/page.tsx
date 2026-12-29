import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ConsentPanel } from '@/components/mcp/ConsentPanel';
import type { ConsentView } from '@/components/mcp/ConsentPanel';
import { resolveAppOrigin } from '@/lib/app-origin';
import { checkAuthorizationRequest, readAuthorizationParams } from '@/lib/mcp/authorization-request';
import type { AuthorizationParams } from '@/lib/mcp/authorization-request';
import { isMcpEnabled } from '@/lib/mcp/config';
import { AppUnreachableError } from '@/lib/mcp/errors';
import { logFailure } from '@/lib/mcp/http';
import { redirectDestination } from '@/lib/mcp/oauth-clients';
import { readPageAccess } from '@/lib/mcp/page-access';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Connect an AI app — LINØX',
  description: 'Choose what an AI app can do in the LINØX store.',
  robots: { index: false, follow: false },
};

/** A page has no request address. Without APP_URL or URL set, this is a server on this computer. */
const pageOrigin = () => resolveAppOrigin(`http://localhost:${process.env.PORT ?? '3000'}`);

async function readView(params: AuthorizationParams): Promise<ConsentView> {
  // The account comes first: checking the request may fetch an address the visitor chose.
  const access = await readPageAccess();
  if (access.kind !== 'admin') return access;
  const { session } = access;
  try {
    const checked = await checkAuthorizationRequest(params, {
      origin: pageOrigin(),
      uid: session.uid,
    });
    if (checked.kind === 'blocked') return { kind: 'blocked', message: checked.message };
    const app = {
      name: checked.client.name,
      host: checked.client.host,
      destination: redirectDestination(checked.redirectUri),
    };
    const shown = { uid: session.uid, clientName: app.name };
    return checked.kind === 'refused'
      ? { kind: 'refused', app, shown, reason: checked.description }
      : {
          kind: 'ready',
          app,
          shown,
          email: session.email,
          canAskToWrite: checked.scopes.includes('admin:write'),
        };
  } catch (err) {
    logFailure('Consent page', err);
    if (err instanceof AppUnreachableError) return { kind: 'unavailable', reason: err.message };
    return { kind: 'unavailable' };
  }
}

export default async function AuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!isMcpEnabled()) notFound();
  const params = readAuthorizationParams(await searchParams) ?? {};
  return (
    <main className="adm-page">
      <ConsentPanel view={await readView(params)} request={params} />
    </main>
  );
}
