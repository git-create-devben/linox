import { createHash } from 'node:crypto';
import { getFirebaseAdminDb } from '@/lib/firebase-admin';

/** Server-only collection (the Firestore catch-all rule denies clients). */
const COLLECTION = 'rate_limits';

export interface DurableRateLimitInput {
  key: string;
  limit: number;
  windowMs: number;
  now?: number;
}

export type DurableRateLimitResult = { ok: true } | { ok: false; retryAfterSec: number };

/**
 * Fixed-window limiter shared by every server instance (counted in Firestore).
 * Serverless hosts run many instances, each with its own memory, so `checkRateLimit` alone
 * can be outrun. Costs one small transaction; a blocked call only reads.
 */
export async function checkDurableRateLimit(
  input: DurableRateLimitInput
): Promise<DurableRateLimitResult> {
  const now = input.now ?? Date.now();
  const db = getFirebaseAdminDb();
  const ref = db.collection(COLLECTION).doc(createHash('sha256').update(input.key).digest('hex'));
  return db.runTransaction<DurableRateLimitResult>(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? (snap.data() as { count?: unknown; resetAt?: unknown }) : {};
    const active =
      typeof data.count === 'number' && typeof data.resetAt === 'number' && data.resetAt > now
        ? { count: data.count, resetAt: data.resetAt }
        : { count: 0, resetAt: now + input.windowMs };
    if (active.count >= input.limit) {
      return { ok: false, retryAfterSec: Math.max(1, Math.ceil((active.resetAt - now) / 1000)) };
    }
    tx.set(ref, { count: active.count + 1, resetAt: active.resetAt });
    return { ok: true };
  });
}
