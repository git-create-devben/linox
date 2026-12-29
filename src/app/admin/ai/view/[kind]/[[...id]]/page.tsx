import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ViewPanel } from '@/components/mcp/ViewPanel';
import type { PanelState } from '@/components/mcp/ViewPanel';
import { isMcpEnabled } from '@/lib/mcp/config';
import { logFailure } from '@/lib/mcp/http';
import { readPageAccess } from '@/lib/mcp/page-access';
import { isViewKind, loadView } from '@/lib/mcp/view-page';
import type { ViewKind } from '@/lib/mcp/view-page';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Store view — LINØX',
  description: 'Products, orders and sales of the LINØX store, for its admins.',
  robots: { index: false, follow: false },
  // Phones turn numbers into links, also in text that someone else wrote.
  formatDetection: { telephone: false, address: false, email: false },
};

async function readState(kind: ViewKind, parts: string[]): Promise<PanelState> {
  const access = await readPageAccess();
  if (access.kind !== 'admin') return access;
  try {
    const loaded = await loadView(kind, parts);
    if (loaded) return { kind: 'view', ...loaded };
    return {
      kind: 'missing',
      title: 'This order can’t be found',
      text: 'No paid order matches this link. It may be incomplete. Look for the order in the admin panel.',
    };
  } catch (err) {
    logFailure('View page', err);
    return { kind: 'unavailable' };
  }
}

export default async function ViewPage({
  params,
}: {
  params: Promise<{ kind: string; id?: string[] }>;
}) {
  const { kind, id = [] } = await params;
  if (!isMcpEnabled() || !isViewKind(kind)) notFound();
  return <ViewPanel state={await readState(kind, id)} signInTitle="Sign in to see this page" />;
}
