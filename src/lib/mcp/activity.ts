/** The history of changes made through AI apps, kept for 12 months. */
import type { Transaction } from 'firebase-admin/firestore';
import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import { deleteExpired } from '@/lib/mcp/clean-up';
import type { Change, ProposalStatus } from '@/lib/mcp/proposals';

const HISTORY_MONTHS = 12;
/** A save that has not reported back for this long may have been cut off. */
const STALE_SAVE_MS = 2 * 60 * 1000;

export const MAY_BE_SAVED = 'may have been saved, check before retrying';

/** One approved change. It holds no contact details, codes or message history. */
export interface ActivityEntry {
  id: string;
  at: string;
  adminEmail: string;
  clientName: string;
  type: Change['type'];
  summary: string;
  before: unknown;
  after: unknown;
  status: ProposalStatus;
  /** Some of its products were surely not saved. */
  unsaved?: true;
  /** It was saved, but the customer's email was not sent. */
  emailFailed?: true;
  expiresAt: string;
}

// Server-only: the Firestore catch-all rule denies clients.
const activity = () => getFirebaseAdminDb().collection('mcp_activity');

export const isStaleSave = (startedAt: number) => Date.now() - startedAt > STALE_SAVE_MS;

/** The day an entry made at `at` is dropped. */
export function historyExpiry(at: Date): string {
  const expiry = new Date(at);
  expiry.setUTCMonth(expiry.getUTCMonth() + HISTORY_MONTHS);
  return expiry.toISOString();
}

/** Write or replace an entry. Given `tx`, it is stored with the rest of that transaction. */
export async function recordActivity(entry: ActivityEntry, tx?: Transaction): Promise<void> {
  const ref = activity().doc(entry.id);
  if (tx) tx.set(ref, entry);
  else await getFirebaseAdminDb().runTransaction(async (own) => void own.set(ref, entry));
}

export const deleteOldActivity = () => deleteExpired('mcp_activity', new Date().toISOString());

/** The latest changes, newest first. */
export async function listActivity(limit: number): Promise<ActivityEntry[]> {
  const found = await activity().orderBy('at', 'desc').limit(limit).get();
  const now = new Date().toISOString();
  return found.docs
    .map((doc) => doc.data() as ActivityEntry)
    .filter((entry) => entry.expiresAt > now)
    .map((entry) =>
      entry.status === 'applying' &&
      isStaleSave(Date.parse(entry.at)) &&
      !entry.summary.includes(MAY_BE_SAVED)
        ? { ...entry, summary: `${entry.summary} This change ${MAY_BE_SAVED}.` }
        : entry
    );
}
