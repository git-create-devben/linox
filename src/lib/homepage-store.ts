import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import { getDefaultHomePageConfig, normalizeHomePageConfig } from '@/lib/homepage-normalize';
import { DEFAULT_HOME_HERO, DEFAULT_HOME_STOREFRONT, type HomePageConfig } from '@/types/homepage';

export { DEFAULT_HOME_HERO, DEFAULT_HOME_STOREFRONT };
export { getDefaultHomePageConfig, normalizeHomePageConfig };

/** Firestore location of the single Home Page CMS document. */
export const HOMEPAGE_DOC_PATH = 'site/homepage';

function homepageDoc() {
  return getFirebaseAdminDb().doc(HOMEPAGE_DOC_PATH);
}

async function writeHomepage(config: HomePageConfig): Promise<void> {
  await homepageDoc().set(config);
}

/** Load the live Home Page CMS configuration, falling back cleanly to seeded defaults. */
export async function getHomePageConfig(): Promise<HomePageConfig> {
  const snap = await homepageDoc().get();
  const raw = snap.exists ? (snap.data() as Partial<HomePageConfig>) : null;
  return raw ? normalizeHomePageConfig(raw) : getDefaultHomePageConfig();
}

/** Validate and persist updated Home Page CMS configuration. */
export async function saveHomePageConfig(
  input: Partial<HomePageConfig>,
  updatedBy?: string
): Promise<HomePageConfig> {
  const next = normalizeHomePageConfig(
    { ...input, updatedAt: new Date().toISOString() },
    updatedBy
  );
  await writeHomepage(next);
  return next;
}

/** Reset Home Page CMS configuration back to seeded defaults. */
export async function resetHomePageConfig(updatedBy?: string): Promise<HomePageConfig> {
  const next: HomePageConfig = {
    ...getDefaultHomePageConfig(),
    updatedAt: new Date().toISOString(),
    ...(updatedBy ? { updatedBy } : {}),
  };
  await writeHomepage(next);
  return next;
}
