import Link from 'next/link';
import { NewArrivalsSection } from '@/components/NewArrivalsSection';
import { AnnouncementTag } from '@/components/announcement/AnnouncementTag';
import { ClothingRailSection } from '@/components/ClothingRailSection';
import { RunwaySection } from '@/components/RunwaySection';
import { SiteHeader } from '@/components/SiteHeader';
import { StylingBagProvider } from '@/context/StylingBagContext';
import { getStoreCatalog } from '@/lib/catalog';
import { getHomePageConfig } from '@/lib/homepage-store';
import { filterPublicHomePageConfig } from '@/lib/product-availability';
import { applyProductPlacements } from '@/lib/product-placement';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [catalog, homeConfig] = await Promise.all([
    getStoreCatalog(),
    getHomePageConfig(),
  ]);
  const publicConfig = applyProductPlacements(filterPublicHomePageConfig(homeConfig));

  return (
    <StylingBagProvider
      products={publicConfig.runwayProducts}
      runwayLooks={publicConfig.looks}
      bundleDiscountPct={publicConfig.hero.bundleDiscountPct}
    >
      <SiteHeader />
      <AnnouncementTag announcement={publicConfig.announcement} />
      <main>
        <RunwaySection
          looks={publicConfig.looks}
          products={publicConfig.runwayProducts}
          heroConfig={publicConfig.hero}
        />
        <NewArrivalsSection
          products={publicConfig.runwayProducts}
          deletedProductIds={homeConfig.deletedProductIds}
          policies={publicConfig.policies}
        />
        {/* Narrow headers have no room for this link; wider screens show it there. */}
        <Link href="/lookbook" className="home-lookbook-link">
          <span className="home-lookbook-link__title">Lookbook</span>
          <span>See the pieces worn</span>
        </Link>
        <ClothingRailSection
          sheetUrl={catalog.railSheetUrl}
          categories={publicConfig.railCategories}
          storefrontConfig={publicConfig.storefront}
          shelfProducts={publicConfig.shelfProducts}
          policies={publicConfig.policies}
        />
      </main>
    </StylingBagProvider>
  );
}
