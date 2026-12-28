import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import { syncHomePagePrices } from '@/lib/catalog-price-sync';
import { getDefaultHomePageConfig, normalizeHomePageConfig } from '@/lib/homepage-normalize';
import { updateStudioProduct } from '@/lib/studio-catalog-store';
import type { RailCategoryKey } from '@/types/catalog';
import { DEFAULT_HOME_HERO, DEFAULT_HOME_STOREFRONT, type HomePageConfig } from '@/types/homepage';
import type { LinoxOrder } from '@/types/orders';
import { buildCampaignCatalog } from '@/lib/campaign-looks';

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
  const prevSnap = await homepageDoc().get();
  const prev = prevSnap.exists
    ? normalizeHomePageConfig(prevSnap.data() as Partial<HomePageConfig>)
    : null;
  const normalized = normalizeHomePageConfig(
    { ...input, updatedAt: new Date().toISOString() },
    updatedBy,
    { skipSync: Boolean(prev) }
  );
  const next = syncHomePagePrices(normalized, prev);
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

/**
 * Deduct limited `availablePieces` counts after a Paystack order flips to `paid`.
 * Marks items `soldOut: true` automatically when their stock reaches 0.
 */
export async function deductPaidOrderStock(order: LinoxOrder): Promise<void> {
  if (!order.items?.length) return;

  const hasHomepageItems = order.items.some(
    (it) => it.id.startsWith('rw-') || it.id.startsWith('rail-') || it.id.startsWith('shelf-')
  );

  if (hasHomepageItems) {
    const db = getFirebaseAdminDb();
    const ref = homepageDoc();
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return;
      const config = normalizeHomePageConfig(snap.data() as Partial<HomePageConfig>);
      let changed = false;

      const variantToProductId = new Map<string, string>();
      for (const [id, prod] of Object.entries(config.runwayProducts)) {
        for (const variant of prod.variants ?? []) {
          variantToProductId.set(String(variant.id), id);
        }
      }

      for (const item of order.items) {
        const qty = Math.max(0, Math.floor(Number(item.quantity) || 0));
        if (qty <= 0) continue;

        if (item.id.startsWith('rw-')) {
          const prodId = variantToProductId.get(item.id.slice(3));
          const prod = prodId ? config.runwayProducts[prodId] : undefined;
          if (prod && typeof prod.availablePieces === 'number') {
            prod.availablePieces = Math.max(0, prod.availablePieces - qty);
            if (prod.availablePieces === 0) prod.soldOut = true;
            changed = true;
          }
          continue;
        }

        if (item.id.startsWith('rail-')) {
          const match = /^rail-([a-z]+)-(\d+)-/.exec(item.id);
          if (!match) continue;
          const catKey = match[1] as RailCategoryKey;
          const spriteIdx = Number(match[2]);
          const cat = config.railCategories[catKey];
          const railItem =
            cat?.items.find((it) => it.spriteIndex === spriteIdx) ?? cat?.items[spriteIdx];
          if (railItem && typeof railItem.availablePieces === 'number') {
            railItem.availablePieces = Math.max(0, railItem.availablePieces - qty);
            if (railItem.availablePieces === 0) railItem.soldOut = true;
            changed = true;
          }
          continue;
        }

        if (item.id.startsWith('shelf-')) {
          const rest = item.id.slice('shelf-'.length);
          for (const dept of ['caps', 'bags', 'shoes'] as const) {
            const shelfItem = config.shelfProducts[dept].find((p) => rest.startsWith(`${p.id}-`));
            if (shelfItem && typeof shelfItem.availablePieces === 'number') {
              shelfItem.availablePieces = Math.max(0, shelfItem.availablePieces - qty);
              if (shelfItem.availablePieces === 0) shelfItem.soldOut = true;
              changed = true;
              break;
            }
          }
        }
      }

      if (changed) {
        config.updatedAt = new Date().toISOString();
        tx.set(ref, config);
      }
    });
  }

  for (const item of order.items) {
    if (!item.id.startsWith('studio-')) continue;
    const key = item.id.slice('studio-'.length);
    const qty = Math.max(0, Math.floor(Number(item.quantity) || 0));
    if (!key || qty <= 0) continue;
    await updateStudioProduct(key, (p) => {
      if (typeof p.availablePieces !== 'number') return p;
      const nextPieces = Math.max(0, p.availablePieces - qty);
      return {
        ...p,
        availablePieces: nextPieces,
        ...(nextPieces === 0 ? { published: false } : {}),
      };
    }).catch((err) => {
      console.error(`[LINOX Stock] Failed to deduct Studio item ${key}:`, err);
    });
  }
}
