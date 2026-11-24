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
  pins: RunwayPin[];
}

export type RailCategoryKey = 'shirts' | 'trousers' | 'hoodies' | 'outerwear' | 'archive';

export interface RailItem {
  name: string;
  price: string;
  spriteIndex: number;
  soldOut?: boolean;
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
