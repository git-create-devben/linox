import { getFirebaseAdminDb } from '@/lib/firebase-admin';

const CLEAN_UP_LIMIT = 20;

/** The field that says when a record may go, and the form its times are stored in. */
const EXPIRY = {
  mcp_codes: 'expiresAt',
  mcp_tokens: 'expiresAt',
  mcp_proposals: 'deleteAfter',
  mcp_activity: 'expiresAt',
  save_receipts: 'expiresAt',
} as const;

/**
 * Delete a few records whose time is at or before `cutoff`, given in the form the collection
 * stores: milliseconds, or an ISO time for `mcp_activity`. A live record cannot be picked, because
 * its time is still ahead. Failing here must not cost the admin work that already succeeded.
 */
export async function deleteExpired(
  collection: keyof typeof EXPIRY,
  cutoff: number | string
): Promise<void> {
  try {
    const db = getFirebaseAdminDb();
    const expired = await db
      .collection(collection)
      .where(EXPIRY[collection], '<=', cutoff)
      .limit(CLEAN_UP_LIMIT)
      .get();
    if (expired.empty) return;
    const batch = db.batch();
    for (const doc of expired.docs) batch.delete(doc.ref);
    await batch.commit();
  } catch {
    console.error(`[LINOX MCP] Could not delete expired records from ${collection}.`);
  }
}
