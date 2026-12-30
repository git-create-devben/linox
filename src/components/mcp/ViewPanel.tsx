'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AccessGate, useAccessChanges } from '@/components/mcp/AccessGate';
import { McpViewRenderer } from '@/components/mcp/McpViewRenderer';
import type { OnAction } from '@/components/mcp/ProposalView';
import { Notes } from '@/components/mcp/ViewParts';
import { sendApproval } from '@/lib/mcp/approval-answer';
import type { Contact } from '@/lib/mcp/contact-details';
import type { AccessProblem } from '@/lib/mcp/page-access';
import type { ResultView } from '@/lib/mcp/proposals';
import type { McpView } from '@/lib/mcp/view-data';

/** What the server worked out for one of the AI pages. */
export type PanelState =
  | AccessProblem
  | { kind: 'missing'; title: string; text: string }
  | { kind: 'unavailable' }
  | {
      kind: 'view';
      view: McpView;
      contact?: Contact | null;
      clientName?: string;
      notes: string[];
    };

/** One signed-in LINØX page around a view. */
export function ViewPanel({ state, signInTitle }: { state: PanelState; signInTitle: string }) {
  const router = useRouter();
  const [isChecking, startChecking] = useTransition();
  // Kept with the state it answers, so that newer facts from the server replace it.
  const [answered, setAnswered] = useState<{ to: PanelState; result: ResultView } | null>(null);
  useAccessChanges(state.kind);
  const reload = () => startChecking(() => router.refresh());

  if (state.kind === 'signed-out' || state.kind === 'not-admin') {
    return (
      <main className="adm-page">
        <AccessGate
          problem={state}
          signInTitle={signInTitle}
          notAdminTitle="This account can’t open store pages"
        />
      </main>
    );
  }

  if (state.kind !== 'view') {
    const isMissing = state.kind === 'missing';
    return (
      <main className="adm-page">
        <div className="adm-gate">
          <h1 tabIndex={-1}>{isMissing ? state.title : 'This page didn’t open'}</h1>
          <p>{isMissing ? state.text : 'Wait a moment, then try again.'}</p>
          <div className="adm-gate-actions">
            {isMissing ? (
              <Link href="/admin" className="adm-btn adm-btn--primary">
                Open the admin panel
              </Link>
            ) : (
              <button type="button" className="adm-btn adm-btn--primary" onClick={reload}>
                Try again
              </button>
            )}
          </div>
        </div>
      </main>
    );
  }

  const result = answered?.to === state ? answered.result : null;
  const view: McpView =
    result && state.view.kind === 'proposal'
      ? { ...state.view, data: { ...state.view.data, status: result.status }, result }
      : state.view;

  const onAction: OnAction = async (decision) => {
    if (state.view.kind !== 'proposal') return;
    const outcome = await sendApproval({ id: state.view.data.id, decision }, (input, init) =>
      fetch(input, init)
    );
    if (outcome.status === 'answered') {
      setAnswered({ to: state, result: outcome.result });
      return;
    }
    if (outcome.refresh) router.refresh();
    throw new Error(outcome.message);
  };

  return (
    <main className="mcpv mcpv-page">
      <p>
        <Link href="/admin">LINØX admin</Link>
      </p>
      <Notes notes={state.notes} />
      <McpViewRenderer
        view={view}
        contact={result ? null : state.contact}
        clientName={state.clientName}
        onAction={onAction}
        recheck={{ run: reload, busy: isChecking }}
      />
    </main>
  );
}
