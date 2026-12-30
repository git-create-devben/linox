/** What the card shows, step by step. Plain code, so every step can be tested. */
import type { McpViewProps } from '@/components/mcp/McpViewRenderer';
import type { OnAction } from '@/components/mcp/ProposalView';
import { proposalWords } from '@/components/mcp/view-words';
import type { ProposalView, ResultView } from '@/lib/mcp/proposals';
import type { McpView } from '@/lib/mcp/view-data';
import { photoAddress } from '@/mcp-card/card-calls';
import type { ProposalCard } from '@/mcp-card/card-calls';

const WAITING = 'Waiting for the store’s answer…';
const SILENT = 'Nothing arrived from the store. Read the reply in the chat, or ask again.';
const STOPPED = 'This was stopped before an answer arrived. Read the reply in the chat, or ask again.';
const UNREADABLE = 'This card cannot show this answer. Read the reply in the chat.';

export interface CardState {
  view: McpView | null;
  /** Said while there is no view. */
  notice: string;
  /** Counts the tool results, so that each one is checked. */
  turn: number;
  check: { isNeeded: boolean; isBusy: boolean; hasFailed: boolean; problem: string };
  /** The approval page: not opened, opened, or not opened because the app would not do it. */
  review: 'closed' | 'opened' | 'refused';
}

export type CardEvent =
  /** The app handed over a tool's result. Null when it cannot be shown. */
  | { type: 'received'; view: McpView | null }
  | { type: 'silent' }
  | { type: 'stopped' }
  | { type: 'checking'; id: string }
  | { type: 'checked'; view: ProposalCard }
  | { type: 'checkFailed'; id: string; problem: string }
  | { type: 'answered'; result: ResultView }
  | { type: 'opened' }
  | { type: 'refused' };

const NO_CHECK = { isNeeded: false, isBusy: false, hasFailed: false, problem: '' };

export const INITIAL_CARD: CardState = {
  view: null,
  notice: WAITING,
  turn: 0,
  check: NO_CHECK,
  review: 'closed',
};

const isPending = (view: McpView | null): view is ProposalCard =>
  view?.kind === 'proposal' && view.data.status === 'pending';

/** Replies can overtake each other, and a change only ever moves forward. */
const STEP = { pending: 0, applying: 1, applied: 2, failed: 2, cancelled: 2, expired: 2 } as const;
const isOlder = (next: ProposalCard, shown: ProposalCard) => {
  const [from, to] = [STEP[shown.data.status], STEP[next.data.status]];
  return to < from || (from === 2 && shown.result != null && next.result == null);
};

export function reduceCard(state: CardState, event: CardEvent): CardState {
  const { view } = state;
  const shown = view?.kind === 'proposal' ? view : null;
  switch (event.type) {
    case 'received': {
      // It may come from an old chat, so a change that looks open is checked first.
      const isOpen = isPending(event.view);
      return {
        view: event.view,
        notice: event.view ? '' : UNREADABLE,
        turn: state.turn + 1,
        check: { ...NO_CHECK, isNeeded: isOpen, isBusy: isOpen },
        review: 'closed',
      };
    }
    case 'silent':
      return state.notice === WAITING ? { ...state, notice: SILENT } : state;
    case 'stopped':
      return view ? state : { ...state, notice: STOPPED };
    case 'checking':
      return shown?.data.id === event.id
        ? { ...state, check: { ...state.check, isBusy: true, problem: '' } }
        : state;
    case 'checked':
      if (shown?.data.id !== event.view.data.id) return state;
      return { ...state, view: isOlder(event.view, shown) ? shown : event.view, check: NO_CHECK };
    case 'checkFailed':
      if (shown?.data.id !== event.id) return state;
      // Once the outcome is known, a failed check has nothing left to say.
      return STEP[shown.data.status] === 2
        ? { ...state, check: NO_CHECK }
        : { ...state, check: { ...state.check, isBusy: false, hasFailed: true, problem: event.problem } };
    case 'answered': {
      const { result } = event;
      if (shown?.data.id !== result.proposalId) return state;
      const next = { ...shown, data: { ...shown.data, status: result.status }, result };
      return isOlder(next, shown) ? state : { ...state, view: next, check: NO_CHECK };
    }
    case 'opened':
    case 'refused':
      return { ...state, review: event.type };
  }
}

/** Has the approval page been offered, so that the change may be answered there at any moment? */
export const mayBeAnsweredElsewhere = ({ view, review }: CardState) =>
  isPending(view) && review !== 'closed';

export interface CardActions {
  answer: OnAction;
  check: () => void;
  review: () => void;
}

/**
 * How the shared views draw this state, or null while there is only a notice. A sensitive change
 * always gets the way to LINØX, which takes the place of the save button.
 */
export function cardProps(
  state: CardState,
  actions: CardActions,
  site: string
): McpViewProps | null {
  const { view, check, review } = state;
  if (!view) return null;
  const shared = { view, photoAddress: (address: string) => photoAddress(address, site) };
  if (view.kind !== 'proposal') return shared;
  return {
    ...shared,
    onAction: actions.answer,
    recheck: {
      run: actions.check,
      busy: check.isBusy,
      isNeeded: check.isNeeded,
      // It stays while a new try is on its way, so that the button does not jump away.
      isOffered: mayBeAnsweredElsewhere(state) || check.hasFailed,
      problem: check.problem,
    },
    ...(view.data.sensitive
      ? {
          review: {
            open: actions.review,
            isOpened: review === 'opened',
            address: review === 'refused' ? view.approveUrl : undefined,
          },
        }
      : {}),
  };
}

/** One line for the AI. The result's own summary can hold names, so it stays out. */
export function outcomeNote(
  actionLabel: string,
  proposal: Pick<ProposalView, 'status' | 'expiresAt'>,
  result: ResultView | null | undefined
): string {
  return `LINØX card: “${actionLabel}”. Outcome: ${proposalWords(proposal, result ?? null).title}.`;
}
