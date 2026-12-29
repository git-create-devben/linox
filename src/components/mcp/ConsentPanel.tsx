'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import type { AuthorizationParams, ShownOnPage } from '@/lib/mcp/authorization-request';
import { createConsentSender } from '@/lib/mcp/consent-answer';
import type { Access, Decision } from '@/lib/mcp/consent-answer';
import '@/styles/admin-portal.css';

interface AppDetails {
  name: string;
  /** Null when nobody has verified who the app is. */
  host: string | null;
  destination: string;
}

/** What the server worked out. It is for display only: the consent route checks it all again. */
export type ConsentView =
  | { kind: 'signed-out' }
  | { kind: 'not-admin'; email: string; hint: string | null }
  | { kind: 'blocked'; message: string }
  | { kind: 'unavailable'; reason?: string }
  | { kind: 'refused'; app: AppDetails; shown: ShownOnPage; reason: string }
  | {
      kind: 'ready';
      app: AppDetails;
      shown: ShownOnPage;
      email: string;
      canAskToWrite: boolean;
    };

function AppSummary({ app, email }: { app: AppDetails; email?: string }) {
  return (
    <dl className="adm-consent-facts">
      <div>
        <dt>App</dt>
        <dd>
          <bdi>{app.name}</bdi>
          {app.host === null ? (
            <span className="adm-consent-unverified">{"This app's name is not verified"}</span>
          ) : (
            <span>{app.host}</span>
          )}
        </dd>
      </div>
      <div>
        <dt>Access goes to</dt>
        <dd>{app.destination}</dd>
      </div>
      {email && (
        <div>
          <dt>Signed in as</dt>
          <dd>{email}</dd>
        </div>
      )}
    </dl>
  );
}

/** Lets an admin decide what an AI app may do. Nothing reaches the app until a button is pressed. */
export function ConsentPanel({
  view,
  request,
}: {
  view: ConsentView;
  request: AuthorizationParams;
}) {
  const router = useRouter();
  const { user, openAuthModal, signOut } = useAuth();
  const [access, setAccess] = useState<Access>('read');
  const [sending, setSending] = useState<Decision | null>(null);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [submit] = useState(() =>
    createConsentSender(
      (input, init) => fetch(input, init),
      (address) => window.location.assign(address)
    )
  );
  const heading = useRef<HTMLHeadingElement | null>(null);
  const shownKind = useRef(view.kind);

  // "Make changes" was chosen for one account and one app. Never carry it over to another.
  const subject = 'app' in view ? JSON.stringify([view.shown, view.app, request.client_id]) : '';
  const [chosenFor, setChosenFor] = useState(subject);
  if (chosenFor !== subject) {
    setChosenFor(subject);
    setAccess('read');
  }

  // Once the visitor signs in, ask the server for the same request again.
  useEffect(() => {
    if (view.kind === 'signed-out' && user) router.refresh();
  }, [view.kind, user, router]);

  // After signing in or out, the focused button is gone and an old error no longer applies.
  useEffect(() => {
    if (shownKind.current === view.kind) return;
    shownKind.current = view.kind;
    setError('');
    heading.current?.focus();
  }, [view.kind]);

  const answer = async (decision: Decision) => {
    if (view.kind !== 'ready' && view.kind !== 'refused') return;
    const pending = submit({ request, shown: view.shown, access, decision });
    if (!pending) return;
    setSending(decision);
    setError('');
    const outcome = await pending;
    if (outcome.status === 'sent') {
      // The answer works once, so the buttons stay locked. An app link leaves this page open.
      setSent(true);
      return;
    }
    setSending(null);
    setError(outcome.message);
    if (outcome.refresh) router.refresh();
  };

  const leave = async () => {
    await signOut();
    router.refresh();
  };

  const title = (text: React.ReactNode) => (
    <h1 ref={heading} tabIndex={-1}>
      {text}
    </h1>
  );
  const busy = sending !== null;
  let progress = '';
  if (sent) progress = 'Done. If the app did not open, go back to it. You can close this page.';
  else if (busy) progress = 'Sending your answer…';
  // Always on the page, even when empty, so screen readers notice new text.
  const feedback = (
    <div>
      <p role="alert" className="adm-consent-error">
        {error}
      </p>
      <p role="status">{progress}</p>
    </div>
  );

  if (view.kind === 'signed-out') {
    return (
      <div className="adm-gate">
        {title('Sign in to connect an AI app')}
        <p>Use the account that runs LINØX. You will come back to this page.</p>
        <div className="adm-gate-actions">
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            onClick={() => openAuthModal('signin')}
          >
            Sign in
          </button>
        </div>
      </div>
    );
  }

  if (view.kind === 'not-admin') {
    return (
      <div className="adm-gate adm-consent-text">
        {title('This account can’t connect AI apps')}
        <p>
          Signed in as <strong>{view.email}</strong>.{' '}
          {view.hint ?? 'Sign out, then sign in with the account that runs the store.'}
        </p>
        <div className="adm-gate-actions">
          <Link href="/" className="adm-btn adm-btn--primary">
            Back to the store
          </Link>
          <button type="button" className="adm-btn" onClick={() => void leave()}>
            Sign out
          </button>
        </div>
      </div>
    );
  }

  if (view.kind === 'blocked') {
    return (
      <div className="adm-gate">
        {title('This app can’t be connected')}
        <p>{view.message}</p>
        <p>Nothing was sent to the app.</p>
      </div>
    );
  }

  if (view.kind === 'unavailable') {
    return (
      <div className="adm-gate">
        {title('This page didn’t open')}
        <p>{view.reason ?? 'Wait a moment, then try again.'}</p>
        <p>Nothing was sent to the app.</p>
        <div className="adm-gate-actions">
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            onClick={() => router.refresh()}
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (view.kind === 'refused') {
    return (
      <div className="adm-consent">
        {title('The app’s request can’t be used')}
        <p>{view.reason} You can go back and tell the app. It gets no access.</p>
        <AppSummary app={view.app} />
        {feedback}
        <div className="adm-consent-actions">
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            aria-disabled={busy}
            onClick={() => void answer('deny')}
          >
            Go back to the app
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="adm-consent">
      {title(
        <>
          Connect <bdi>{view.app.name}</bdi> to your LINØX store?
        </>
      )}
      <p>Only allow this if you just started it yourself in the app.</p>
      <AppSummary app={view.app} email={view.email} />
      <fieldset className="adm-consent-choices" disabled={busy}>
        <legend>What can it do?</legend>
        <label className="adm-check">
          <input
            type="radio"
            name="access"
            value="read"
            checked={access === 'read'}
            onChange={() => setAccess('read')}
          />
          <span>
            <strong>View only</strong>
            <span>See products, sales and orders, including customer details.</span>
          </span>
        </label>
        {view.canAskToWrite && (
          <label className="adm-check">
            <input
              type="radio"
              name="access"
              value="write"
              checked={access === 'write'}
              onChange={() => setAccess('write')}
            />
            <span>
              <strong>View and make changes</strong>
              <span>Also change the store, such as its products and orders.</span>
            </span>
          </label>
        )}
      </fieldset>
      {feedback}
      <div className="adm-consent-actions">
        <button
          type="button"
          className="adm-btn adm-btn--primary"
          aria-disabled={busy}
          onClick={() => void answer('allow')}
        >
          {sending === 'allow' && !sent ? 'Allowing…' : 'Allow'}
        </button>
        <button
          type="button"
          className="adm-btn"
          aria-disabled={busy}
          onClick={() => void answer('deny')}
        >
          Don’t allow
        </button>
      </div>
    </div>
  );
}
