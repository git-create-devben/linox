import { NewArrivalsSection } from '@/components/NewArrivalsSection';
import { AnnouncementTag } from '@/components/announcement/AnnouncementTag';
import { ClothingRailSection } from '@/components/ClothingRailSection';
import { RunwaySection } from '@/components/RunwaySection';
import { SiteHeader } from '@/components/SiteHeader';
import { StylingBagProvider } from '@/context/StylingBagContext';
import { getStoreCatalog } from '@/lib/catalog';
import { getHomePageConfig } from '@/lib/homepage-store';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [catalog, homeConfig] = await Promise.all([
    getStoreCatalog(),
    getHomePageConfig(),
  ]);

  return (
    <StylingBagProvider
      products={homeConfig.runwayProducts}
      runwayLooks={homeConfig.looks}
      bundleDiscountPct={homeConfig.hero.bundleDiscountPct}
    >
      <SiteHeader />
      <AnnouncementTag announcement={homeConfig.announcement} />
      <main>
        <RunwaySection
          looks={homeConfig.looks}
          products={homeConfig.runwayProducts}
          heroConfig={homeConfig.hero}
        />
        <NewArrivalsSection products={homeConfig.runwayProducts} />
        <ClothingRailSection
          sheetUrl={catalog.railSheetUrl}
          categories={homeConfig.railCategories}
          storefrontConfig={homeConfig.storefront}
          shelfProducts={homeConfig.shelfProducts}
        />
      </main>
    </StylingBagProvider>
  );
}
