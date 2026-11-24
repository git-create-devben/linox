import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import { assertDocId } from '@/lib/firestore-transact';

/** Minimum gap between two verification emails to one account. */
export const VERIFY_COOLDOWN_MS = 60_000;
/** Most verification emails one account can request per window. */
export const VERIFY_MAX_PER_WINDOW = 5;
export const VERIFY_WINDOW_MS = 60 * 60_000;

/** Server-only collection (the Firestore catch-all rule denies clients). */
const COLLECTION = 'email_verification_sends';

export type QuotaDecision =
  | { allowed: true; history: number[] }
  | { allowed: false; retryAfterSec: number };

/**
 * Decide whether another send fits the limits, given earlier send times (ms).
 * When allowed, `history` is the pruned list including this send, ready to store.
 */
export function decideVerificationQuota(previous: readonly number[], now: number): QuotaDecision {
  const recent = previous.filter((t) => Number.isFinite(t) && t > now - VERIFY_WINDOW_MS && t <= now);
  const last = recent.length ? Math.max(...recent) : null;
  if (last !== null && now - last < VERIFY_COOLDOWN_MS) {
    return { allowed: false, retryAfterSec: Math.ceil((last + VERIFY_COOLDOWN_MS - now) / 1000) };
  }
  if (recent.length >= VERIFY_MAX_PER_WINDOW) {
    const oldest = Math.min(...recent);
    return { allowed: false, retryAfterSec: Math.ceil((oldest + VERIFY_WINDOW_MS - now) / 1000) };
  }
  return { allowed: true, history: [...recent, now] };
}

/** Atomically record a send for `uid` if it is within the limits. */
export async function reserveVerificationSend(
  uid: string,
  now: number = Date.now()
): Promise<QuotaDecision> {
  const db = getFirebaseAdminDb();
  const ref = db.collection(COLLECTION).doc(assertDocId(uid));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const stored = snap.exists ? (snap.data()?.sentAt as unknown) : [];
    const previous = Array.isArray(stored) ? stored.filter((t): t is number => typeof t === 'number') : [];
    const decision = decideVerificationQuota(previous, now);
    if (decision.allowed) tx.set(ref, { sentAt: decision.history, updatedAt: now });
    return decision;
  });
}
