import type { DocumentReference } from 'firebase-admin/firestore';
import { getFirebaseAdminDb } from '@/lib/firebase-admin';

const RESERVED_DOC_ID_RE = /^__.*__$/;

/** Use a caller-provided key as a Firestore document id, rejecting ids Firestore forbids. */
export function assertDocId(key: string): string {
  if (!key || key.includes('/') || key === '.' || key === '..' || RESERVED_DOC_ID_RE.test(key)) {
    throw new Error(`Invalid document key: ${key}`);
  }
  return key;
}

/**
 * Read-modify-write a document atomically. Returns the written value,
 * or `null` when the document does not exist.
 */
export async function updateDocInTransaction<T extends object>(
  ref: DocumentReference,
  updater: (current: T) => T
): Promise<T | null> {
  return getFirebaseAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const next = updater(snap.data() as T);
    tx.set(ref, next);
    return next;
  });
}
