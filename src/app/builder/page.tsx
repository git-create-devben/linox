import type { Metadata } from 'next';
import { OutfitBuilderSection } from '@/components/OutfitBuilderSection';
import { SiteHeader } from '@/components/SiteHeader';
import { StylingBagProvider } from '@/context/StylingBagContext';
import { getStoreCatalog } from '@/lib/catalog';
import { getStudioProducts } from '@/lib/studio-store';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'LINOX Studio — Build Your Look',
  description:
    'Mix tops, bottoms, shoes and bags live across dynamic catalog looks with 360° turntable and AR preview.',
};

export default async function BuilderPage() {
  const [catalog, studioProducts] = await Promise.all([
    getStoreCatalog(),
    getStudioProducts(),
  ]);

  return (
    <StylingBagProvider products={catalog.products} initialStudioProducts={studioProducts}>
      <SiteHeader variant="studio" />
      <main>
        <OutfitBuilderSection standalone initialStudioProducts={studioProducts} />
      </main>
    </StylingBagProvider>
  );
}
