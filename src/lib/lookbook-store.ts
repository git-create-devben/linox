import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import {
  getDefaultLookbookConfig,
  normalizeLookbookConfig,
} from '@/lib/lookbook-normalize';
import { assertNotStale, nextUpdatedAt } from '@/lib/stale-save-error';
import type { LookbookConfig } from '@/types/lookbook';

export {
  deriveLookTitleFromFilename,
  filterPublicLookbookConfig,
  getDefaultLookbookConfig,
  normalizeLookbookConfig,
} from '@/lib/lookbook-normalize';

/** Firestore location of the standalone Lookbook CMS document. */
export const LOOKBOOK_DOC_PATH = 'site/lookbook';

function lookbookDoc() {
  return getFirebaseAdminDb().doc(LOOKBOOK_DOC_PATH);
}

/** Load the live Lookbook config from Firestore, falling back cleanly to seeded dummy portraits. */
export async function getLookbookConfig(): Promise<LookbookConfig> {
  const snap = await lookbookDoc().get();
  if (!snap.exists) return getDefaultLookbookConfig();
  return normalizeLookbookConfig(snap.data() as Partial<LookbookConfig>);
}

/**
 * Persist an updated Lookbook config to Firestore.
 * With `baseUpdatedAt`, refuses (`StaleSaveError`) if someone else edited since then.
 */
export async function saveLookbookConfig(
  input: Partial<LookbookConfig>,
  updatedBy?: string,
  options?: { baseUpdatedAt?: string }
): Promise<LookbookConfig> {
  return getFirebaseAdminDb().runTransaction(async (tx) => {
    const ref = lookbookDoc();
    const snap = await tx.get(ref);
    const storedUpdatedAt = snap.exists
      ? (snap.data() as Partial<LookbookConfig>).updatedAt
      : undefined;
    assertNotStale(storedUpdatedAt, options?.baseUpdatedAt);
    const next = normalizeLookbookConfig(
      { ...input, updatedAt: nextUpdatedAt(storedUpdatedAt) },
      updatedBy
    );
    tx.set(ref, next);
    return next;
  });
}
