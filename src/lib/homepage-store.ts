import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import { syncHomePagePrices } from '@/lib/catalog-price-sync';
import { getDefaultHomePageConfig, normalizeHomePageConfig } from '@/lib/homepage-normalize';
import { runRecognisedTransaction } from '@/lib/save-receipt';
import { applySalesSince, HOMEPAGE_DOC_PATH } from '@/lib/stock';
import { assertNotStale, nextUpdatedAt } from '@/lib/stale-save-error';
import { DEFAULT_HOME_HERO, DEFAULT_HOME_STOREFRONT, type HomePageConfig } from '@/types/homepage';
import { buildCampaignCatalog } from '@/lib/campaign-looks';

export { DEFAULT_HOME_HERO, DEFAULT_HOME_STOREFRONT };
export { getDefaultHomePageConfig, normalizeHomePageConfig };

export { HOMEPAGE_DOC_PATH };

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
  const config = raw ? normalizeHomePageConfig(raw) : getDefaultHomePageConfig();
  // Preview local photos without publishing CMS URLs before the asset files ship.
  if (process.env.NODE_ENV === 'development' && process.env.LINOX_CAMPAIGN_PREVIEW === '1') {
    return {
      ...config,
      hero: { ...config.hero, subtitle: 'Six looks. The street edit. Discover the details.' },
      ...buildCampaignCatalog(
        config.looks,
        config.runwayProducts,
        config.railCategories,
        config.deletedProductIds
      ),
    };
  }
  return config;
}

/**
 * Normalize and link prices for one admin edit.
 * `prev` is what the edit started from; `storedUpdatedAt` is the raw time of the last edit.
 */
function buildEdit(
  input: Partial<HomePageConfig>,
  prev: HomePageConfig | null,
  storedUpdatedAt: string | undefined,
  updatedBy?: string
): { config: HomePageConfig; stockKept: boolean } {
  const normalized = normalizeHomePageConfig(
    { ...input, updatedAt: nextUpdatedAt(storedUpdatedAt) },
    updatedBy,
    { skipSync: Boolean(prev) }
  );
  const config = syncHomePagePrices(normalized, prev);
  const stockKept = applySalesSince(config, prev, normalized.stockSold);
  return { config, stockKept };
}

function writeEdit(
  tx: FirebaseFirestore.Transaction,
  ...edit: Parameters<typeof buildEdit>
): { config: HomePageConfig; stockKept: boolean } {
  const result = buildEdit(...edit);
  tx.set(homepageDoc(), result.config);
  return result;
}

/** The callback started from the stored counts, so it has no unseen sales to subtract. */
function changeInput(
  current: HomePageConfig,
  change: (current: HomePageConfig) => HomePageConfig
): HomePageConfig {
  return { ...change(structuredClone(current)), stockSold: current.stockSold };
}

/**
 * What readers would see after `updateHomePageConfig` ran `change`, without writing it.
 * Every read normalizes the stored document again, which can link prices further.
 */
export function previewHomePageUpdate(
  current: HomePageConfig,
  change: (current: HomePageConfig) => HomePageConfig
): HomePageConfig {
  const written = buildEdit(changeInput(current, change), current, current.updatedAt).config;
  return normalizeHomePageConfig(written);
}

/** Read the stored document inside a transaction, keeping its raw edit time. */
async function readForEdit(tx: FirebaseFirestore.Transaction) {
  const snap = await tx.get(homepageDoc());
  const raw = snap.exists ? (snap.data() as Partial<HomePageConfig>) : null;
  return {
    prev: raw ? normalizeHomePageConfig(raw) : null,
    storedUpdatedAt: raw?.updatedAt,
  };
}

/**
 * Validate and persist updated Home Page CMS configuration.
 * With `baseUpdatedAt`, refuses (`StaleSaveError`) if someone else edited since then.
 */
export async function saveHomePageConfig(
  input: Partial<HomePageConfig>,
  updatedBy?: string,
  options?: { baseUpdatedAt?: string }
): Promise<{ config: HomePageConfig; stockKept: boolean }> {
  // One transaction, so a sale that lands while an admin is saving is never overwritten.
  return getFirebaseAdminDb().runTransaction(async (tx) => {
    const { prev, storedUpdatedAt } = await readForEdit(tx);
    assertNotStale(storedUpdatedAt, options?.baseUpdatedAt);
    return writeEdit(tx, input, prev, storedUpdatedAt, updatedBy);
  });
}

/** What `updateHomePageConfig` would hand its callback right now. */
export async function getHomePageForEdit(): Promise<HomePageConfig> {
  const snap = await homepageDoc().get();
  return snap.exists
    ? normalizeHomePageConfig(snap.data() as Partial<HomePageConfig>)
    : getDefaultHomePageConfig();
}

/**
 * Change part of the live configuration. The callback gets a copy of what is stored right now,
 * and may run again if something else is written at the same time, but not after its own save.
 */
export async function updateHomePageConfig(
  change: (current: HomePageConfig) => HomePageConfig,
  updatedBy: string
): Promise<HomePageConfig> {
  return runRecognisedTransaction(async (tx) => {
    const { prev, storedUpdatedAt } = await readForEdit(tx);
    const current = prev ?? getDefaultHomePageConfig();
    const input = changeInput(current, change);
    const { config } = writeEdit(tx, input, current, storedUpdatedAt, updatedBy);
    return { wrote: true, result: config };
  });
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
