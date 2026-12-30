/** The card that AI apps show in the chat. `scripts/build-mcp-card.mjs` makes one HTML page of it. */
import '@/mcp-card/no-eval';
import React, { useEffect, useReducer, useRef, useState } from 'react';
import { applyDocumentTheme, useApp } from '@modelcontextprotocol/ext-apps/react';
import type { App, McpUiHostContext } from '@modelcontextprotocol/ext-apps/react';
import { createRoot } from 'react-dom/client';
import { McpViewRenderer } from '@/components/mcp/McpViewRenderer';
import type { OnAction } from '@/components/mcp/ProposalView';
import { GIVE_UP_AFTER_MS } from '@/lib/mcp/approval-answer';
import { checkChange, createCheckQueue, readView, sendAnswer } from '@/mcp-card/card-calls';
import type { CallTool } from '@/mcp-card/card-calls';
import {
  cardProps,
  changeId,
  INITIAL_CARD,
  mayBeAnsweredElsewhere,
  noteToSend,
  reduceCard,
} from '@/mcp-card/card-state';
import './card.css';

const SILENT_AFTER_MS = 20_000;
/** Some apps never answer, even after they opened the page. The button must not wait for them. */
const OPEN_LINK_MS = 5_000;

/** The LINØX address, written into the page by the server. */
const SITE = String(JSON.parse(document.getElementById('linox-site')?.textContent ?? '""'));

/** Tell the AI what became of the change, if the app takes such notes. Nothing depends on it. */
async function tellAi(app: App, text: string): Promise<void> {
  if (!app.getHostCapabilities()?.updateModelContext) return;
  try {
    await app.updateModelContext({ content: [{ type: 'text', text }] });
  } catch {
    // The chat goes on without it.
  }
}

/** False when the app refused or gave no answer. Then the page may be open or not. */
async function openPage(app: App, url: string): Promise<boolean> {
  try {
    return !(await app.openLink({ url }, { timeout: OPEN_LINK_MS })).isError;
  } catch {
    return false;
  }
}

function Card() {
  const [state, dispatch] = useReducer(reduceCard, INITIAL_CARD);
  const [context, setContext] = useState<McpUiHostContext>({});
  const [checks] = useState(createCheckQueue);
  const isOpening = useRef(false);

  const { app, error } = useApp({
    appInfo: { name: 'linox-card', version: '1.0.0' },
    capabilities: {},
    webMcpBridge: false,
    onAppCreated: (created) => {
      created.ontoolresult = ({ structuredContent }) =>
        dispatch({ type: 'received', view: readView(structuredContent, SITE) });
      created.ontoolcancelled = () => dispatch({ type: 'stopped' });
      created.onhostcontextchanged = (changed) => setContext((known) => ({ ...known, ...changed }));
    },
  });

  const change = state.view?.kind === 'proposal' ? state.view : null;
  const isAnsweredElsewhere = mayBeAnsweredElsewhere(state);

  const call: CallTool = async (name, args) => {
    if (!app) throw new Error('Not connected');
    const limits = { timeout: GIVE_UP_AFTER_MS, resetTimeoutOnProgress: false };
    return app.callServerTool({ name, arguments: args }, limits);
  };

  const checkId = changeId(state.view);
  const check = async () => {
    const isLatest = app && checkId ? checks.start(checkId) : null;
    if (!checkId || !isLatest) return;
    dispatch({ type: 'checking', id: checkId });
    const outcome = await checkChange(checkId, call, SITE);
    if (!isLatest()) return;
    dispatch(
      'problem' in outcome
        ? { type: 'checkFailed', id: checkId, problem: outcome.problem }
        : { type: 'checked', view: outcome.view }
    );
  };

  const answer: OnAction = async (decision) => {
    if (!app || !change) return;
    const outcome = await sendAnswer(change.data, decision, call);
    if (outcome.status === 'failed') {
      if (outcome.refresh) void check();
      throw new Error(outcome.message);
    }
    dispatch({ type: 'answered', result: outcome.result });
  };

  const review = async () => {
    if (!app || !change?.approveUrl || isOpening.current) return;
    const { id } = change.data;
    isOpening.current = true;
    checks.away();
    dispatch({ type: 'opening', id });
    dispatch({ type: (await openPage(app, change.approveUrl)) ? 'opened' : 'notOpened', id });
    isOpening.current = false;
  };

  // The effects below run on their own events only, but always with the present functions.
  const latest = useRef({ check });
  useEffect(() => {
    latest.current = { check };
  });

  useEffect(() => {
    const timer = setTimeout(() => dispatch({ type: 'silent' }), SILENT_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (error) dispatch({ type: 'silent' });
  }, [error]);
  useEffect(() => {
    if (app) setContext((known) => ({ ...app.getHostContext(), ...known }));
  }, [app]);

  const { theme, safeAreaInsets } = context;
  useEffect(() => {
    if (theme) applyDocumentTheme(theme);
  }, [theme]);

  const { isNeeded } = state.check;
  useEffect(() => {
    if (app && isNeeded) void latest.current.check();
  }, [app, isNeeded, state.turn]);

  // An app may answer only once the person is back, when the moment to look has passed.
  const isOpened = state.review === 'opened';
  useEffect(() => {
    if (isOpened) void latest.current.check();
  }, [isOpened]);

  const note = noteToSend(state);
  const outcome = note?.outcome;
  const text = note?.text;
  useEffect(() => {
    if (!app || !outcome || !text) return;
    dispatch({ type: 'told', outcome });
    void tellAi(app, text);
  }, [app, outcome, text]);

  // Back from the approval page, the card shows what happened there.
  useEffect(() => {
    if (!isAnsweredElsewhere) return;
    const look = () => {
      if (document.visibilityState !== 'visible') {
        checks.away();
        return;
      }
      checks.back();
      void latest.current.check();
    };
    document.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    window.addEventListener('blur', checks.away);
    return () => {
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('focus', look);
      window.removeEventListener('blur', checks.away);
    };
  }, [isAnsweredElsewhere, checks]);

  const actions = { answer, check: () => void check(), review: () => void review() };
  const props = cardProps(state, actions, SITE);
  const { top = 0, right = 0, bottom = 0, left = 0 } = safeAreaInsets ?? {};
  return (
    <div style={{ padding: `${top}px ${right}px ${bottom}px ${left}px` }}>
      {props ? (
        <McpViewRenderer {...props} theme={theme} />
      ) : (
        <div className="mcpv" data-theme={theme}>
          <p role="status">{state.notice}</p>
        </div>
      )}
    </div>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<Card />);
