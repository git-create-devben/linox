import type { Metadata } from 'next';
import { LookbookGallery } from '@/components/lookbook/LookbookGallery';
import { ProductPopupProvider } from '@/components/product/ProductPopup';
import { SiteHeader } from '@/components/SiteHeader';
import { StylingBagProvider } from '@/context/StylingBagContext';
import { getHomePageConfig } from '@/lib/homepage-store';
import { linkLookbookPieces } from '@/lib/lookbook-products';
import { filterPublicLookbookConfig, getLookbookConfig } from '@/lib/lookbook-store';
import { filterPublicHomePageConfig } from '@/lib/product-availability';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'LINØX — Lookbook',
  description: 'See LINØX pieces worn head to toe, and find every piece in each look.',
};

export default async function LookbookPage() {
  const [homeConfig, lookbook] = await Promise.all([getHomePageConfig(), getLookbookConfig()]);
  const store = filterPublicHomePageConfig(homeConfig);
  const { title, subtitle, entries } = filterPublicLookbookConfig(lookbook);
  const linked = linkLookbookPieces(entries, store);

  return (
    <StylingBagProvider
      products={store.runwayProducts}
      runwayLooks={store.looks}
      bundleDiscountPct={store.hero.bundleDiscountPct}
    >
      <SiteHeader variant="lookbook" />
      <main>
        <ProductPopupProvider products={linked.products} policies={store.policies}>
          <LookbookGallery title={title} subtitle={subtitle} entries={linked.entries} />
        </ProductPopupProvider>
      </main>
    </StylingBagProvider>
  );
}
