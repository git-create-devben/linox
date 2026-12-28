import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import {
  getDefaultLookbookConfig,
  normalizeLookbookConfig,
} from '@/lib/lookbook-normalize';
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

/** Persist an updated Lookbook config to Firestore. */
export async function saveLookbookConfig(
  input: Partial<LookbookConfig>,
  updatedBy?: string
): Promise<LookbookConfig> {
  const next = normalizeLookbookConfig(
    { ...input, updatedAt: new Date().toISOString() },
    updatedBy
  );
  await lookbookDoc().set(next);
  return next;
}
