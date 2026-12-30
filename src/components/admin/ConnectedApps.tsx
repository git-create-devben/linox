'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { quotable, showTime } from '@/components/mcp/view-words';
import type { Tone } from '@/components/mcp/view-words';
import type { AiAccess, ShownActivity, ShownConnection } from '@/lib/mcp/ai-access';
import { copyAddress, disconnectApp, loadAccess } from '@/lib/mcp/ai-access-calls';

const BADGES: Record<Tone, string> = {
  ok: ' adm-badge--ready',
  warn: ' adm-badge--archived',
  bad: ' adm-badge--failed',
  plain: '',
};

/** An app chooses its own name, so it always stands in quotes that it cannot close. */
const AppName = ({ name }: { name: string }) => (
  <>
    “<bdi>{quotable(name)}</bdi>”
  </>
);

function ConnectSteps({ address }: { address: string }) {
  const [copied, setCopied] = useState<{ ok: boolean; message: string } | null>(null);
  const field = useRef<HTMLInputElement | null>(null);
  const copy = async () => {
    setCopied(null);
    const outcome = await copyAddress(address, navigator.clipboard);
    if (!outcome.ok) field.current?.select();
    setCopied(outcome);
  };
  return (
    <section className="adm-panel">
      <h2>Connect an AI app</h2>
      <label className="adm-field-label" htmlFor="ai-address">
        Address of your store
      </label>
      <div className="adm-ai-address">
        <input
          ref={field}
          id="ai-address"
          className="adm-input"
          value={address}
          readOnly
          onFocus={(event) => event.target.select()}
        />
        <button type="button" className="adm-btn adm-btn--primary" onClick={() => void copy()}>
          Copy
        </button>
      </div>
      <p role="status" className={copied && !copied.ok ? 'adm-late' : 'adm-meta-line'}>
        {copied?.message}
      </p>
      <ol className="adm-ai-steps">
        <li>Copy the address.</li>
        <li>In your AI app’s settings, add a connector. Some apps call it an MCP server.</li>
        <li>Paste the address. Leave any client ID or secret empty.</li>
        <li>Sign in to LINØX and choose what the app may do.</li>
      </ol>
    </section>
  );
}

/** Rejects nothing: gives the words to say once the app is disconnected, or what went wrong. */
type OnDisconnect = (id: string, name: string) => Promise<{ said: string } | { problem: string }>;

function ConnectionRow({
  connection,
  onDisconnect,
}: {
  connection: ShownConnection;
  onDisconnect: OnDisconnect;
}) {
  const { id, name, canChange, isVerified, places, connectedAt, lastUsedAt } = connection;
  const quoted = `“${quotable(name)}”`;
  const [isAsking, setIsAsking] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const question = useRef<HTMLDivElement | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const wasAsking = useRef(false);

  // The pressed button is gone, so take the reader to what replaced it.
  useEffect(() => {
    if (isAsking) question.current?.focus();
    else if (wasAsking.current) opener.current?.focus();
    wasAsking.current = isAsking;
  }, [isAsking]);

  const disconnect = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setProblem('');
    const outcome = await onDisconnect(id, quoted);
    // After success this row is gone.
    if ('problem' in outcome) setProblem(outcome.problem);
    setIsBusy(false);
  };

  return (
    <li>
      <div className="adm-ai-app">
        <strong>
          <AppName name={name} />
        </strong>
        <p>
          <span className="adm-badge">{canChange ? 'View and make changes' : 'View only'}</span>
        </p>
        <p className="adm-meta-line">
          {places.length > 0 ? `From ${places.join(', ')}` : 'Where it is from is not known'}
        </p>
        {!isVerified && (
          <p className="adm-meta-line">The app gave these details itself. They are not verified.</p>
        )}
        <p className="adm-meta-line">
          Connected {showTime(connectedAt)}. Last used {showTime(lastUsedAt)}.
        </p>
        {isAsking && (
          <div
            ref={question}
            tabIndex={-1}
            role="group"
            aria-label={`Disconnect ${quoted}?`}
            className="adm-ai-question"
          >
            <p>
              Disconnect this app? It loses access at once, and changes it has prepared can no longer
              be saved. Changes already saved stay. You can connect it again later.
            </p>
            <div className="adm-ai-actions">
              <button
                type="button"
                className="adm-btn adm-btn--danger"
                aria-disabled={isBusy}
                onClick={() => void disconnect()}
              >
                {isBusy ? 'Disconnecting…' : 'Disconnect app'}
              </button>
              <button
                type="button"
                className="adm-btn"
                aria-disabled={isBusy}
                onClick={() => {
                  if (isBusy) return;
                  setProblem('');
                  setIsAsking(false);
                }}
              >
                Keep it
              </button>
            </div>
          </div>
        )}
        <p role="alert" className="adm-late">
          {problem}
        </p>
      </div>
      {!isAsking && (
        <button
          ref={opener}
          type="button"
          className="adm-btn adm-btn--danger"
          aria-label={`Disconnect ${quoted}`}
          onClick={() => setIsAsking(true)}
        >
          Disconnect
        </button>
      )}
    </li>
  );
}

function History({ history }: { history: ShownActivity[] }) {
  return (
    <section>
      <h2 className="adm-block-title">Changes made through AI apps</h2>
      {history.length === 0 ? (
        <p className="adm-empty-state">No changes yet.</p>
      ) : (
        <>
          <p className="adm-meta-line">The latest {history.length}, by any admin. Lagos time.</p>
          <ul className="adm-tasks adm-ai-history">
            {history.map(({ id, at, admin, app, summary, outcome }) => (
              <li key={id}>
                <div className="adm-ai-app">
                  <p>
                    <span className={`adm-badge${BADGES[outcome.tone]}`}>{outcome.title}</span>
                  </p>
                  <p>
                    <bdi>{summary}</bdi>
                  </p>
                  <p className="adm-meta-line">
                    {showTime(at)}, by {admin}, through <AppName name={app} />
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Everything in the section once it has loaded. */
export function AccessPanels({
  access: { address, connections, history },
  onDisconnect,
}: {
  access: AiAccess;
  onDisconnect: OnDisconnect;
}) {
  const heading = useRef<HTMLHeadingElement | null>(null);
  const [done, setDone] = useState('');
  const disconnect: OnDisconnect = async (id, name) => {
    setDone('');
    const outcome = await onDisconnect(id, name);
    if ('said' in outcome) {
      setDone(outcome.said);
      heading.current?.focus();
    }
    return outcome;
  };
  return (
    <div className="adm-section-stack">
      <section>
        <h2 ref={heading} tabIndex={-1} className="adm-block-title">
          Your connected apps
        </h2>
        <p role="status">{done}</p>
        {connections.length === 0 ? (
          <p className="adm-empty-state">No apps are connected to your account.</p>
        ) : (
          <ul className="adm-tasks">
            {connections.map((connection) => (
              <ConnectionRow
                key={connection.id}
                connection={connection}
                onDisconnect={disconnect}
              />
            ))}
          </ul>
        )}
      </section>
      <section className="adm-panel">
        <h2>What an app may do</h2>
        <div className="adm-ai-terms">
          <p>
            <strong>View only:</strong> it sees products, sales and orders, customers’ contact
            details included. It cannot change anything.
          </p>
          <p>
            <strong>View and make changes:</strong> sensitive changes, such as deleting a product or
            emailing a customer, always wait for a person to approve them on LINØX. Ordinary changes,
            such as a price or stock on up to 10 products, are saved when the app says that you
            agreed. LINØX cannot check that you did, so connect only apps you trust.
          </p>
        </div>
      </section>
      <ConnectSteps address={address} />
      <History history={history} />
    </div>
  );
}

/** The "AI access" section: which apps an admin connected, and what was changed through any. */
export function ConnectedApps() {
  const [access, setAccess] = useState<AiAccess | null>(null);
  const [problem, setProblem] = useState('');

  const load = useCallback(async () => {
    setProblem('');
    const loaded = await loadAccess(fetch);
    if ('access' in loaded) setAccess(loaded.access);
    else setProblem(loaded.problem);
  }, []);
  useEffect(() => void load(), [load]);

  const disconnect: OnDisconnect = async (id, name) => {
    const outcome = await disconnectApp(id, fetch);
    if ('problem' in outcome) return outcome;
    if (outcome.was === 'gone') {
      setAccess(outcome.access);
      return { said: `${name} was not connected any more. This is the list as it is now.` };
    }
    setAccess(
      (now) => now && { ...now, connections: now.connections.filter((entry) => entry.id !== id) }
    );
    return { said: `${name} is disconnected.` };
  };

  if (access) return <AccessPanels access={access} onDisconnect={disconnect} />;
  if (!problem) return <p role="status">Loading your connected apps…</p>;
  return (
    <div className="adm-empty-state">
      <p role="alert">{problem}</p>
      <button type="button" className="adm-btn" onClick={() => void load()}>
        Try again
      </button>
    </div>
  );
}
