import { randomUUID } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import { getFirebaseAdminDb } from '@/lib/firebase-admin';

/** Server-only collection (the Firestore catch-all rule denies clients). */
const COLLECTION = 'save_receipts';
/** Only for receipts left behind by a crash. The others are deleted straight after the save. */
const RECEIPT_KEPT_MS = 60 * 60 * 1000;
/** The customer email is sent after the clean-up, so a slow one is left to finish by itself. */
const MAX_CLEAN_UP_MS = 2000;

/** Never throws: the save is done, and a receipt left behind expires. */
async function deleteReceipt(id: string): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const deleted = getFirebaseAdminDb()
    .collection(COLLECTION)
    .doc(id)
    .delete()
    .catch(() => console.error('[LINOX] Could not delete a save receipt.'));
  const tooSlow = new Promise((resolve) => {
    timer = setTimeout(resolve, MAX_CLEAN_UP_MS);
  });
  await Promise.race([deleted, tooSlow]);
  clearTimeout(timer);
}

/**
 * Run a transaction that must know its own work.
 *
 * If a commit is saved but its reply is lost, Firestore runs the callback again. The callback would
 * then take its own save for someone else's edit, or save twice. So each save also writes a receipt,
 * a separate document with a random id. A rerun that finds it returns the saved result. One that
 * does not find it goes on, but every later run looks again: a slow commit can still land.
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
    }
    const outcome = await run(tx);
    if (outcome.wrote) {
      tx.set(db.collection(COLLECTION).doc(id), { expiresAt: Date.now() + RECEIPT_KEPT_MS });
      written = { result: outcome.result };
    }
    return outcome.result;
  });
  if (written) await deleteReceipt(id);
  return result;
}
