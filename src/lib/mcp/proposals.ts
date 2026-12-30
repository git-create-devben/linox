/**
 * Changes an AI app has prepared, and their approval by a person. Preparing saves nothing to the
 * store. Each proposal belongs to one admin and one connection, lasts 15 minutes and is saved once.
 * A sensitive one is approved only on the signed-in page: an app, and an AI that can use its
 * connection, sees everything it is sent, so nothing sent to an app may be enough to approve one.
 */
import { randomUUID } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import { AdminActionError } from '@/lib/admin-actions/errors';
import type { OrderDetail } from '@/lib/admin-actions/orders';
import type { ProductDiff, ProductEdit } from '@/lib/admin-actions/products';
import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import {
  deleteOldActivity,
  historyExpiry,
  isStaleSave,
  MAY_BE_SAVED,
  recordActivity,
} from '@/lib/mcp/activity';
import type { ActivityEntry } from '@/lib/mcp/activity';
import { deleteExpired } from '@/lib/mcp/clean-up';
import type { Contact } from '@/lib/mcp/contact-details';
import { keepResult } from '@/lib/mcp/kept-form';
import { logFailure } from '@/lib/mcp/http';
import { readGrant } from '@/lib/mcp/oauth-store';
import { historySides, prepareChange } from '@/lib/mcp/prepare-change';
import type { KeptPreview } from '@/lib/mcp/prepare-change';
import { saveChange } from '@/lib/mcp/save-change';
import type { McpContext } from '@/lib/mcp/server';
import { approveLink } from '@/lib/mcp/view-data';
import type {
  CreateOrderInput,
  OrderMessageInput,
  UpdateOrderTrackingInput,
} from '@/lib/orders-store';
import { ORDER_STAGE_INDEX } from '@/types/orders';
import type { OrderItem } from '@/types/orders';

const PROPOSAL_LIFETIME_MS = 15 * 60 * 1000;
/** How long an expired proposal is kept, so that a late approval is told what happened. */
const EXPIRED_PROPOSAL_KEPT_MS = 60 * 60 * 1000;
const MAX_ORDINARY_PRODUCTS = 10;

/** `expected` and `expectedUpdatedAt` always come from the server's own preview. */
export type Change =
  | { type: 'products'; edits: ProductEdit[]; expected: Record<string, string> }
  | { type: 'order'; id: string; patch: UpdateOrderTrackingInput; expectedUpdatedAt: string }
  | { type: 'message'; id: string; message: OrderMessageInput; expectedUpdatedAt: string }
  | { type: 'offline-order'; input: CreateOrderInput };

/** `applying` also covers a save that broke off, so nobody knows whether it went through. */
export type ProposalStatus =
  | 'pending'
  | 'applying'
  | 'applied'
  | 'failed'
  | 'cancelled'
  | 'expired';

export type OrderPreview = Omit<OrderDetail, 'email' | 'phone' | 'address' | 'messages'>;

export interface ProposalView {
  id: string;
  status: ProposalStatus;
  sensitive: boolean;
  emailsCustomer: boolean;
  expiresAt: string;
  actionLabel: string;
  notes: string[];
  preview:
    | { type: 'products'; diffs: ProductDiff[] }
    | { type: 'order'; before: OrderPreview; after: OrderPreview }
    | {
        type: 'message';
        before: OrderPreview;
        after: OrderPreview;
        title: string;
        body: string;
        /** The date line that the email adds below the message. */
        emailDelivery?: string;
      }
    | { type: 'offline-order'; customerName: string; items: OrderItem[]; total: number };
}

export interface ResultView {
  proposalId: string;
  status: ProposalStatus;
  summary: string;
  /** `unsure` is set where a save broke off, so that it may still have gone through. */
  items: { name: string; ok: boolean; unsure?: true; error?: string }[];
  email?: 'sent' | 'failed' | 'not_needed';
  /** Another approval is still at work. Not set once a save has broken off. */
  saving?: true;
}

interface ProposalRecord {
  uid: string;
  grantId: string;
  /** The app's own name for itself. Missing on proposals made before it was kept. */
  clientName?: string;
  status: ProposalStatus;
  view: Omit<ProposalView, 'status' | 'expiresAt'>;
  /** Removed when someone approves or the proposal ends: it can hold contact details. */
  change: Change | null;
  /** What replaces the preview at that moment, without contact details. */
  kept: KeptPreview | null;
  expiresAt: number;
  /** In milliseconds, so that old records can be found. Later once approved. */
  deleteAfter: number;
  history: Pick<ActivityEntry, 'type' | 'summary'>;
  result: ResultView | null;
  /** Set together when someone approves. */
  applyingAt?: number;
  attemptId?: string;
}

const PROPOSAL_ID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// Server-only: the Firestore catch-all rule denies clients.
const proposalRef = (id: string) => getFirebaseAdminDb().collection('mcp_proposals').doc(id);

export const proposalNotFound = () =>
  new AdminActionError(
    'PROPOSAL_NOT_FOUND',
    'This prepared change was not found. Check the history or the order to see whether it was saved.'
  );

/** Text the customer reads on the site, or a step they would notice, needs a person's eyes. */
function isNoticeable(patch: UpdateOrderTrackingInput, before: OrderPreview | undefined): boolean {
  if (patch.statusNote || patch.carrier || patch.trackingNumber || patch.trackingUrl) return true;
  // Without the order as it was, the rest cannot be judged.
  if (!before) return true;
  const movesBack =
    patch.status !== undefined &&
    ORDER_STAGE_INDEX[patch.status] < ORDER_STAGE_INDEX[before.status];
  const movesLater = (patch.estimatedDelivery ?? '') > before.estimatedDelivery;
  return movesBack || (patch.deliveryExtended !== undefined && !movesLater);
}

/**
 * Must a person approve this themselves? Judged by the server when the change is prepared.
 * `before` is the order as it was; an order change without it is sensitive.
 */
export function isSensitive(
  change: Change,
  emailsCustomer: boolean,
  before?: OrderPreview
): boolean {
  if (emailsCustomer) return true;
  switch (change.type) {
    case 'products':
      // `expected` has an entry for every product that changes, the linked ones included.
      return (
        change.edits.some((edit) => edit.action === 'delete') ||
        Math.max(change.edits.length, Object.keys(change.expected).length) > MAX_ORDINARY_PRODUCTS
      );
    case 'order':
      return isNoticeable(change.patch, before);
    case 'message':
    case 'offline-order':
      return true;
  }
}

/** A pending proposal past its time has expired, whether or not that was written down. */
const statusOf = (record: ProposalRecord): ProposalStatus =>
  record.status === 'pending' && Date.now() >= record.expiresAt ? 'expired' : record.status;

function toView(record: ProposalRecord): ProposalView {
  const status = statusOf(record);
  return {
    ...record.view,
    // Nobody can approve it now, so it is shown as it would be kept, without contact details.
    ...(status === 'expired' ? record.kept : null),
    status,
    expiresAt: new Date(record.expiresAt).toISOString(),
  };
}

/** What is known about an approval that was already given, or null if there was none. */
function resultOf(id: string, record: ProposalRecord): ResultView | null {
  if (record.result) return record.result;
  if (record.status !== 'applying') return null;
  const unfinished = { proposalId: id, status: record.status, items: [] };
  return isStaleSave(record.applyingAt ?? 0)
    ? { ...unfinished, summary: `This change ${MAY_BE_SAVED}.` }
    : {
        ...unfinished,
        summary: 'This change is still being saved. Nothing more was saved. Ask again in a moment.',
        saving: true,
      };
}

/** A proposal that can no longer be approved, without its change and contact details. */
const closed = (record: ProposalRecord, status: ProposalStatus): ProposalRecord => ({
  ...record,
  status,
  view: { ...record.view, ...record.kept },
  change: null,
  kept: null,
});

/** Store a change for approval. `kept` is the same without contact details, for passing on. */
export async function createProposal(
  ctx: McpContext,
  asked: Change
): Promise<{ view: ProposalView; kept: ProposalView }> {
  const prepared = await prepareChange(asked);
  const { change, emailsCustomer, preview, actionLabel, notes, summary, kept } = prepared;
  const sensitive = isSensitive(
    change,
    emailsCustomer,
    preview.type === 'order' ? preview.before : undefined
  );
  const id = randomUUID();
  const expiresAt = Date.now() + PROPOSAL_LIFETIME_MS;
  const record: ProposalRecord = {
    uid: ctx.grant.uid,
    grantId: ctx.grant.id,
    clientName: ctx.grant.clientName,
    status: 'pending',
    view: { id, sensitive, emailsCustomer, actionLabel, notes, preview },
    change,
    kept,
    expiresAt,
    deleteAfter: expiresAt + EXPIRED_PROPOSAL_KEPT_MS,
    history: { type: change.type, summary },
    result: null,
  };
  await proposalRef(id).create(record);
  await deleteExpired('mcp_proposals', Date.now());
  await deleteExpired('save_receipts', Date.now());
  const view = toView(record);
  return { view, kept: { ...view, ...kept } };
}

/** The proposal, if this admin and, where one is named, this connection made it. */
async function readOwn(
  tx: Transaction,
  id: string,
  uid: string,
  grantId: string | undefined
): Promise<ProposalRecord | null> {
  const snap = await tx.get(proposalRef(id));
  const record = snap.exists ? (snap.data() as ProposalRecord) : null;
  if (!record || record.uid !== uid) return null;
  return grantId === undefined || record.grantId === grantId ? record : null;
}

interface ApplyInput {
  id: string;
  uid: string;
  via: 'assistant' | 'page';
  /** The calling connection. Required unless the admin approves on the page. */
  grantId?: string;
  origin: string;
}

/** Why this approval may not go ahead, or null if it may. */
function refusal(input: ApplyInput, record: ProposalRecord): AdminActionError | null {
  switch (input.via) {
    case 'page':
      return null;
    case 'assistant':
      return record.view.sensitive
        ? new AdminActionError(
            'NEEDS_PERSON',
            `A person must approve this change on the signed-in LINØX page: ${approveLink(input.origin, input.id)}. Nothing was saved.`
          )
        : null;
    default:
      return new AdminActionError('NOT_ALLOWED', 'This approval is not valid. Nothing was saved.');
  }
}

type Claim =
  | {
      kind: 'won';
      record: ProposalRecord;
      change: Change;
      /** As it was approved, for the names in the answer. It is not stored again. */
      preview: ProposalView['preview'];
      entry: ActivityEntry;
      actor: string;
    }
  | { kind: 'done'; result: ResultView }
  | { kind: 'refused'; error: AdminActionError };

const refuse = (error: AdminActionError): Claim => ({ kind: 'refused', error });

/** Move a proposal from pending to applying. Only one approval can win this. */
async function claim(input: ApplyInput): Promise<Claim> {
  const { id, uid, via, grantId } = input;
  // If the reply to a commit is lost, the callback runs again and must know its own work.
  const attemptId = randomUUID();
  let won: Claim | undefined;
  return getFirebaseAdminDb().runTransaction<Claim>(async (tx) => {
    const record = await readOwn(tx, id, uid, via === 'page' ? undefined : grantId);
    if (!record) return refuse(proposalNotFound());
    if (won && record.attemptId === attemptId) return won;

    const result = resultOf(id, record);
    if (result) return { kind: 'done', result };
    if (record.status === 'cancelled') {
      return refuse(
        new AdminActionError('PROPOSAL_CANCELLED', 'This change was cancelled. Nothing was saved.')
      );
    }
    const { change } = record;
    if (statusOf(record) === 'expired' || !change) {
      if (change) tx.set(proposalRef(id), closed(record, 'expired'));
      return refuse(
        new AdminActionError(
          'PROPOSAL_EXPIRED',
          'This change expired after 15 minutes. Nothing was saved. Prepare it again.'
        )
      );
    }
    const refused = refusal(input, record);
    if (refused) return refuse(refused);
    const grant = await readGrant(tx, record.grantId);
    if (!grant || grant.revokedAt) {
      return refuse(
        new AdminActionError(
          'APP_DISCONNECTED',
          'The app that prepared this change was disconnected. Nothing was saved.'
        )
      );
    }

    // Only this call holds the change from here on. It is never run again, so a crash leaves
    // neither the change nor its contact details behind.
    const now = new Date();
    const claimed: ProposalRecord = {
      ...closed(record, 'applying'),
      applyingAt: now.getTime(),
      deleteAfter: Date.parse(historyExpiry(now)),
      attemptId,
    };
    const entry: ActivityEntry = {
      id,
      at: now.toISOString(),
      adminEmail: grant.email,
      clientName: grant.clientName,
      ...record.history,
      ...historySides(claimed.view.preview),
      status: 'applying',
      expiresAt: historyExpiry(now),
    };
    tx.set(proposalRef(id), claimed);
    // In the same transaction, so nothing can be saved without a trace.
    await recordActivity(entry, tx);
    won = {
      kind: 'won',
      record: claimed,
      change,
      preview: record.view.preview,
      entry,
      actor: grant.email || grant.uid,
    };
    return won;
  });
}

type Preview = ProposalView['preview'];
/**
 * Drop products that were surely not saved, so the history shows only what may have changed. The kept
 * ones may have lost their ids, but stand in the same order as those that were approved.
 */
function withoutUnsaved(kept: Preview, approved: Preview, unsavedIds: string[]): Preview {
  if (kept.type !== 'products' || approved.type !== 'products') return kept;
  const { diffs } = approved;
  return { ...kept, diffs: kept.diffs.filter((_, i) => !unsavedIds.includes(diffs[i].id)) };
}

/**
 * Save a proposal that a person has approved. `assistant` is the admin saying yes in the chat, and
 * is never enough for a sensitive change. Throws `AdminActionError` when the approval is refused;
 * once saving has begun it always returns what is known.
 */
export async function applyProposal(input: ApplyInput): Promise<ResultView> {
  const { id, origin } = input;
  if (!PROPOSAL_ID_RE.test(id) || (input.via !== 'page' && !input.grantId)) throw proposalNotFound();
  const claimed = await claim(input);
  if (claimed.kind === 'refused') throw claimed.error;
  if (claimed.kind === 'done') return claimed.result;

  const { record, change, preview, entry, actor } = claimed;
  const { unsavedIds = [], ...outcome } = await saveChange(
    change,
    preview,
    actor,
    origin
  );
  const result: ResultView = { proposalId: id, ...outcome };
  const kept = keepResult(result);
  const isPartial = result.status === 'applied' && unsavedIds.length > 0;
  try {
    await getFirebaseAdminDb().runTransaction(async (tx) => {
      tx.set(proposalRef(id), { ...record, status: result.status, result: kept });
      await recordActivity(
        {
          ...entry,
          status: result.status,
          ...(result.items.some(({ ok, unsure }) => !ok && !unsure) ? { unsaved: true as const } : {}),
          ...(result.email === 'failed' ? { emailFailed: true as const } : {}),
          summary: `${entry.summary} ${kept.summary}`,
          ...(isPartial
            ? historySides(withoutUnsaved(record.view.preview, preview, unsavedIds))
            : {}),
        },
        tx
      );
    });
  } catch (err) {
    // The save itself is done. The stored entry goes on to read "may have been saved".
    logFailure('Storing the result of a change', err);
  }
  await deleteOldActivity();
  return result;
}

/** Withdraw a prepared change. Leave `grantId` out only for the admin's own signed-in page. */
export async function cancelProposal(id: string, uid: string, grantId?: string): Promise<void> {
  if (!PROPOSAL_ID_RE.test(id)) throw proposalNotFound();
  const error = await getFirebaseAdminDb().runTransaction<AdminActionError | null>(async (tx) => {
    const record = await readOwn(tx, id, uid, grantId);
    if (!record) return proposalNotFound();
    if (record.status === 'cancelled' || record.status === 'expired') return null;
    if (record.status !== 'pending') {
      return new AdminActionError(
        'PROPOSAL_SETTLED',
        'This change was already approved, so it can no longer be cancelled.'
      );
    }
    tx.set(proposalRef(id), closed(record, 'cancelled'));
    return null;
  });
  if (error) throw error;
}

/** What to show after `cancelProposal`. */
export const cancelledResult = (id: string): ResultView => ({
  proposalId: id,
  status: 'cancelled',
  summary: 'Cancelled. Nothing was saved.',
  items: [],
});

/** What is known about a proposal. `contact` is for the approval page only, never for an app. */
interface OwnProposal {
  view: ProposalView;
  result: ResultView | null;
  contact: Contact | null;
  clientName?: string;
}

/** A proposal for the admin who owns it. Leave `grantId` out only for their own signed-in page. */
export async function getProposal(
  id: string,
  uid: string,
  grantId?: string
): Promise<OwnProposal | null> {
  if (!PROPOSAL_ID_RE.test(id)) return null;
  const snap = await proposalRef(id).get();
  const record = snap.exists ? (snap.data() as ProposalRecord) : null;
  if (!record || record.uid !== uid) return null;
  if (grantId !== undefined && record.grantId !== grantId) return null;
  const view = toView(record);
  const input =
    view.status === 'pending' && record.change?.type === 'offline-order'
      ? record.change.input
      : null;
  return {
    view,
    result: resultOf(id, record),
    clientName: record.clientName,
    contact: input && {
      email: input.customerEmail,
      ...(input.customerPhone ? { phone: input.customerPhone } : {}),
      address: input.shippingAddress,
    },
  };
}
