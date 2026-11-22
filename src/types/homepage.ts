import type { ShelfProduct } from '@/components/rail/rail-store-data';
import type {
  RailCategory,
  RailCategoryKey,
  RunwayLook,
  RunwayProduct,
} from '@/types/catalog';

export interface HomeHeroConfig {
  title: string;
  subtitle: string;
  panelTitle: string;
  bundleTitle: string;
  bundleDiscountPct: number;
  autoplay: boolean;
  autoplaySpeedMs: number;
}

export interface HomeStorefrontConfig {
  subline: string;
  guideTitle: string;
  guideBody: string;
  studioCtaLabel: string;
}

export type HomeShelfMap = Record<'caps' | 'bags' | 'shoes', ShelfProduct[]>;

export interface HomePageConfig {
  hero: HomeHeroConfig;
  storefront: HomeStorefrontConfig;
  looks: RunwayLook[];
  runwayProducts: Record<string, RunwayProduct>;
  railCategories: Record<RailCategoryKey, RailCategory>;
  shelfProducts: HomeShelfMap;
  updatedAt: string;
  updatedBy?: string;
}

export const DEFAULT_HOME_HERO: HomeHeroConfig = {
  title: 'Try the Look.',
  subtitle: 'Six looks, styled head to toe. Tap a pin to see the piece.',
  panelTitle: 'In this look',
  bundleTitle: 'Complete the look',
  bundleDiscountPct: 10,
  autoplay: true,
  autoplaySpeedMs: 5000,
};

export const DEFAULT_HOME_STOREFRONT: HomeStorefrontConfig = {
  subline: 'VIRTUAL STORE',
  guideTitle: 'LINOX VIRTUAL STORE',
  guideBody:
    'Switch between Clothing, Caps, Bags, and Shoes below. Hover any piece to pick size and add directly to your bag, or tap to inspect in full detail.',
  studioCtaLabel: 'Launch LINOX Outfit Studio ↗',
};
