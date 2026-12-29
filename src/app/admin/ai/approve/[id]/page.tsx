import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ViewPanel } from '@/components/mcp/ViewPanel';
import type { PanelState } from '@/components/mcp/ViewPanel';
import { isMcpEnabled } from '@/lib/mcp/config';
import { logFailure } from '@/lib/mcp/http';
import { readPageAccess } from '@/lib/mcp/page-access';
import { getProposal } from '@/lib/mcp/proposals';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Check a change — LINØX',
  description: 'See a change prepared for the LINØX store, then save it or not.',
  robots: { index: false, follow: false },
  // Phones turn numbers into links, also in text that someone else wrote.
  formatDetection: { telephone: false, address: false, email: false },
};

async function readState(id: string): Promise<PanelState> {
  const access = await readPageAccess();
  if (access.kind !== 'admin') return access;
  try {
    const found = await getProposal(id, access.session.uid);
    if (!found) {
      return {
        kind: 'missing',
        title: 'This change can’t be found',
        text: 'It may be old, or belong to another admin. Check the history or the order before you try again: it may already be saved.',
      };
    }
    const { view, result, contact, clientName } = found;
    return {
      kind: 'view',
      view: { kind: 'proposal', data: view, result },
      contact,
      clientName,
      notes: [],
    };
  } catch (err) {
    logFailure('Approval page', err);
    return { kind: 'unavailable' };
  }
}

/** Shows a change. Opening the page never approves it: only the button does. */
export default async function ApprovePage({ params }: { params: Promise<{ id: string }> }) {
  if (!isMcpEnabled()) notFound();
  const { id } = await params;
  return <ViewPanel state={await readState(id)} signInTitle="Sign in to check this change" />;
}
