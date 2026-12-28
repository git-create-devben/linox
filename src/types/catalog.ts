import type { DetailedHTMLProps, HTMLAttributes } from 'react';

export interface RunwayVariant {
  id: number;
  a: boolean;
  o: string[];
}

export interface RunwayProduct {
  id: string;
  name: string;
  vendor: string;
  type: string;
  price: number;
  priceStr: string;
  image: string;
  w: number;
  h: number;
  sw: number;
  sh: number;
  legend: string;
  sizes: string[];
  variants: RunwayVariant[];
  url: string;
  /** Admin switch: the whole piece is sold out, whatever the per-size flags say. */
  soldOut?: boolean;
  /** Optional per-product discount percentage (0..90). */
  discountPct?: number;
  /** Optional exact remaining piece count; undefined means unlimited stock. */
  availablePieces?: number;
  /** When true, hidden from the live storefront and blocked from checkout. */
  archived?: boolean;
}

export interface RunwayPin {
  productId: string;
  x: number;
  y: number;
  isNew?: boolean;
}

export interface RunwayLook {
  key: string;
  name: string;
  description: string;
  image640: string;
  image1080: string;
  /** Intrinsic cutout dimensions keep campaign photos from being squeezed into the old sprite ratio. */
  imageWidth?: number;
  imageHeight?: number;
  framing?: 'portrait';
  pose?: 'crouching';
  /** Matching garment imagery for looks whose catalog product links have not been set yet. */
  outfitPieces?: Array<{ name: string; image: string }>;
  pins: RunwayPin[];
}

export type RailCategoryKey = 'shirts' | 'trousers' | 'jorts' | 'hoodies' | 'tracksuits' | 'outerwear' | 'archive';

export interface RailColorVariant {
  key: string;
  label: string;
  swatch: string;
  imageUrl: string;
  backImageUrl?: string;
}

export interface RailItem {
  name: string;
  price: string;
  spriteIndex: number;
  imageUrl?: string;
  backImageUrl?: string;
  colorways?: RailColorVariant[];
  soldOut?: boolean;
  discountPct?: number;
  availablePieces?: number;
  availableSizes?: string[];
  archived?: boolean;
}

export interface RailCategory {
  key: RailCategoryKey;
  label: string;
  title: string;
  items: RailItem[];
}

export interface StoreCatalog {
  source: string;
  looks: RunwayLook[];
  products: Record<string, RunwayProduct>;
  railSheetUrl: string;
  railCategories: Record<RailCategoryKey, RailCategory>;
}

declare global {
  namespace React {
    namespace JSX {
      interface IntrinsicElements {
        'runway-section': DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & Record<string, unknown>;
      }
    }
  }
}
