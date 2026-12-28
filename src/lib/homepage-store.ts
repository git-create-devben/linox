import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import { syncHomePagePrices } from '@/lib/catalog-price-sync';
import { getDefaultHomePageConfig, normalizeHomePageConfig } from '@/lib/homepage-normalize';
import { applySalesSince, HOMEPAGE_DOC_PATH } from '@/lib/stock';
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

/** Validate and persist updated Home Page CMS configuration. */
export async function saveHomePageConfig(
  input: Partial<HomePageConfig>,
  updatedBy?: string
): Promise<HomePageConfig> {
  const ref = homepageDoc();
  // One transaction, so a sale that lands while an admin is saving is never overwritten.
  return getFirebaseAdminDb().runTransaction(async (tx) => {
    const prevSnap = await tx.get(ref);
    const prev = prevSnap.exists
      ? normalizeHomePageConfig(prevSnap.data() as Partial<HomePageConfig>)
      : null;
    const normalized = normalizeHomePageConfig(
      { ...input, updatedAt: new Date().toISOString() },
      updatedBy,
      { skipSync: Boolean(prev) }
    );
    const next = syncHomePagePrices(normalized, prev);
    applySalesSince(next, prev, normalized.stockSold);
    tx.set(ref, next);
    return next;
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
