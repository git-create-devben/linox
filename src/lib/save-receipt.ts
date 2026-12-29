import { randomUUID } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import { getFirebaseAdminDb } from '@/lib/firebase-admin';

/** Server-only collection (the Firestore catch-all rule denies clients). */
const COLLECTION = 'save_receipts';
/** Only for receipts left behind by a crash. The others are deleted straight after the save. */
const RECEIPT_KEPT_MS = 60 * 60 * 1000;

/**
 * Run a transaction that must know its own work.
 *
 * If a commit is saved but its reply is lost, Firestore runs the callback again. The callback would
 * then take its own save for someone else's edit, or save twice. So each save also writes a receipt,
 * a separate document with a random id. A rerun that finds it returns the first result. One that
 * does not find it knows that nothing was saved, since both are written together or not at all.
 * This holds whatever else has touched the document since, even if it is gone.
 *
 * `run` returns its result, and whether it wrote anything.
 */
export async function runRecognisedTransaction<T>(
  run: (tx: Transaction) => Promise<{ wrote: boolean; result: T }>
): Promise<T> {
  const db = getFirebaseAdminDb();
  const id = randomUUID();
  let written: { result: T } | null = null;
  const result = await db.runTransaction<T>(async (tx) => {
    if (written) {
      const receipt = await tx.get(db.collection(COLLECTION).doc(id));
      if (receipt.exists) return written.result;
      written = null;
    }
    const outcome = await run(tx);
    if (outcome.wrote) {
      tx.set(db.collection(COLLECTION).doc(id), { expiresAt: Date.now() + RECEIPT_KEPT_MS });
      written = { result: outcome.result };
    }
    return outcome.result;
  });
  if (written) {
    try {
      await db.collection(COLLECTION).doc(id).delete();
    } catch {
      console.error('[LINOX] Could not delete a save receipt.');
    }
  }
  return result;
}
