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

/** The hanging announcement tag under the logo on the home page. */
export interface HomeAnnouncementConfig {
  enabled: boolean;
  /** Small uppercase label above the message, e.g. "New drop". */
  eyebrow: string;
  message: string;
  /** Optional call to action; shown only when both label and URL are set. */
  linkLabel: string;
  linkUrl: string;
}

export type HomeShelfMap = Record<'caps' | 'bags' | 'shoes', ShelfProduct[]>;

export interface HomePageConfig {
  hero: HomeHeroConfig;
  storefront: HomeStorefrontConfig;
  announcement: HomeAnnouncementConfig;
  looks: RunwayLook[];
  runwayProducts: Record<string, RunwayProduct>;
  railCategories: Record<RailCategoryKey, RailCategory>;
  shelfProducts: HomeShelfMap;
  /** IDs explicitly deleted by admin so campaign/arrival builders do not re-add them. */
  deletedProductIds?: string[];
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

/** First-visit welcome: shown until the visitor closes it or an admin replaces or turns it off. */
export const DEFAULT_HOME_ANNOUNCEMENT: HomeAnnouncementConfig = {
  enabled: true,
  eyebrow: 'DECEMBER GIFT · FREE DELIVERY',
  message: 'Zero delivery fees all December. Every piece ships on us.',
  linkLabel: '',
  linkUrl: '',
};

export const DEFAULT_HOME_STOREFRONT: HomeStorefrontConfig = {
  subline: 'VIRTUAL STORE',
  guideTitle: 'LINØX VIRTUAL STORE',
  guideBody:
    'Switch between Clothing, Caps, Bags, and Shoes below. Hover any piece to pick size and add directly to your bag, or tap to inspect in full detail.',
  studioCtaLabel: 'Launch LINØX Outfit Studio ↗',
};
