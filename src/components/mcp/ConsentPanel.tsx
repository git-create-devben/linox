'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import type { AuthorizationParams } from '@/lib/mcp/authorization-request';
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
  | { kind: 'unavailable' }
  | { kind: 'refused'; app: AppDetails; reason: string }
  | { kind: 'ready'; app: AppDetails; email: string; canAskToWrite: boolean };

type Access = 'read' | 'write';
type Decision = 'allow' | 'deny';

const TRY_AGAIN = 'Something went wrong and nothing was sent to the app. Try again.';

/** False for links that would run code on this page instead of leaving it. */
export function isSafeToOpen(address: string): boolean {
  return URL.canParse(address) && !['javascript:', 'data:'].includes(new URL(address).protocol);
}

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
  const locked = useRef(false);
  const heading = useRef<HTMLHeadingElement | null>(null);
  const shownKind = useRef(view.kind);

  // Once the visitor signs in, ask the server for the same request again.
  useEffect(() => {
    if (view.kind === 'signed-out' && user) router.refresh();
  }, [view.kind, user, router]);

  // The button that had focus is gone after signing in or out.
  useEffect(() => {
    if (shownKind.current === view.kind) return;
    shownKind.current = view.kind;
    heading.current?.focus();
  }, [view.kind]);

  const answer = async (decision: Decision) => {
    // State updates arrive too late to stop a fast second press.
    if (locked.current) return;
    locked.current = true;
    setSending(decision);
    setError('');
    try {
      const res = await fetch('/api/admin/ai/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        // The page sends no referrer, and some browsers then hide the origin the route checks.
        referrerPolicy: 'same-origin',
        body: JSON.stringify({
          request,
          scopes: access === 'write' ? ['admin:read', 'admin:write'] : ['admin:read'],
          decision,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        redirectTo?: string;
        message?: string;
      };
      if (res.ok && data.redirectTo && isSafeToOpen(data.redirectTo)) {
        // The answer works once, so the buttons stay locked. An app link leaves this page open.
        setSent(true);
        window.location.assign(data.redirectTo);
        return;
      }
      setError(data.message ?? TRY_AGAIN);
      if (res.status === 401) router.refresh();
    } catch {
      setError(TRY_AGAIN);
    }
    locked.current = false;
    setSending(null);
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
        <p>Nothing was sent to the app. Wait a moment, then try again.</p>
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
