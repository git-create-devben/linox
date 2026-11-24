import type { CSSProperties } from 'react';
import { formatMoney } from '@/lib/money';

export type StudioGender = 'female' | 'male';
export type MaisonCategoryKey = 't' | 'k' | 's' | 'g';
export type MaisonTabFilter = 'all' | MaisonCategoryKey | 'acc';
export type MaisonStoreKey = 'norra' | 'lune' | 'meridian' | 'ode' | 'linox';
export type MaisonFabricType =
  | 'knit'
  | 'denim'
  | 'tweed'
  | 'leather'
  | 'fleece'
  | 'cotton'
  | 'linox-varsity';

export interface MaisonModel3D {
  style: string;
  color: string;
  accentColor?: string;
  fabric: MaisonFabricType;
  swatches: string[];
  /** Drop a real CLO 3D / Blender `.glb` path (e.g. `/assets/3d/garments/red-zip.glb`) here to override the starter mesh. */
  glbUrl?: string;
}

export interface MaisonProduct {
  key: string;
  gender: StudioGender;
  cat: MaisonCategoryKey;
  store: MaisonStoreKey;
  storeLabel: string;
  name: string;
  price: number;
  c: 0 | 1 | 2;
  r: 0 | 1 | 2 | 3;
  imageUrl?: string;
  garmentPhotoType?: 'flat-lay' | 'model' | 'auto';
  tags: string[];
  model3d: MaisonModel3D;
}

export interface MaisonLookState {
  t: string;
  k: string;
  s: string;
  g: string;
}

export interface MaisonStylistPreset {
  name: string;
  look: MaisonLookState;
}

const MAISON_ASSET_BASE = (
  process.env.NEXT_PUBLIC_MAISON_ASSET_BASE_URL ?? '/assets/maison'
).replace(/\/$/, '');

export const maisonAsset = (file: string) => `${MAISON_ASSET_BASE}/${file}`;

export const AVATAR_GLB_URLS: Record<StudioGender, string | undefined> = {
  female: undefined, // Drop `/assets/3d/avatars/female.glb` here when exported
  male: undefined, // Drop `/assets/3d/avatars/male.glb` here when exported
};

export const MAISON_MODEL_IMAGES: Record<string, string> = {
  base: maisonAsset('base.webp'),
  t2: maisonAsset('t2.webp'),
  t3: maisonAsset('t3.webp'),
  k2: maisonAsset('k2.webp'),
  k3: maisonAsset('k3.webp'),
  s2: maisonAsset('s2.webp'),
  s3: maisonAsset('s3.webp'),
  g2: maisonAsset('g2.webp'),
  g3: maisonAsset('g3.webp'),
};

export const MAISON_SHEET_URL = maisonAsset('products.webp');
export const MAISON_AR_ROOM_URL = maisonAsset('ar-room.webp');

export const MAISON_DEFAULT_LOOK: MaisonLookState = {
  t: 't1',
  k: 'k1',
  s: 's1',
  g: 'g1',
};

export const MAISON_DEFAULT_LOOKS: Record<StudioGender, MaisonLookState> = {
  female: MAISON_DEFAULT_LOOK,
  male: {
    t: 'mt1',
    k: 'mk1',
    s: 'ms1',
    g: 'mg1',
  },
};

export const MAISON_CAT_ORDER: MaisonCategoryKey[] = ['t', 'k', 's', 'g'];

export const MAISON_CAT_NAMES: Record<MaisonCategoryKey, string> = {
  t: 'Tops',
  k: 'Bottoms',
  s: 'Shoes',
  g: 'Bags',
};

export const MAISON_SWEEP_RANGES: Record<MaisonCategoryKey, [number, number]> = {
  t: [0.07, 0.53],
  k: [0.32, 0.57],
  s: [0.53, 1.0],
  g: [0.45, 0.75],
};

export const MAISON_STORES: { key: MaisonStoreKey; label: string; display: string }[] = [
  { key: 'norra', label: 'NORRA', display: 'NORRA' },
  { key: 'lune', label: 'Lune&Co', display: 'Lune&Co' },
  { key: 'meridian', label: 'MERIDIAN', display: 'MERIDIAN' },
  { key: 'ode', label: 'ODE STUDIO', display: 'ODE STUDIO' },
  { key: 'linox', label: 'LINØX STUDIO', display: 'LINØX' },
];

export const MAISON_PRODUCTS: MaisonProduct[] = [
  // ---------- FEMALE COLLECTION ----------
  {
    key: 't1',
    gender: 'female',
    cat: 't',
    store: 'norra',
    storeLabel: 'NORRA',
    name: 'Off-shoulder top',
    price: 45000,
    c: 0,
    r: 0,
    tags: ['minimal', 'soft'],
    model3d: {
      style: 'bardot',
      color: '#F3EFE6',
      fabric: 'knit',
      swatches: ['#F3EFE6', '#1B1E22', '#C6A897', '#7E8F9B'],
    },
  },
  {
    key: 't2',
    gender: 'female',
    cat: 't',
    store: 'meridian',
    storeLabel: 'MERIDIAN',
    name: 'Ribbed turtleneck',
    price: 52500,
    c: 1,
    r: 0,
    tags: ['minimal', 'sharp'],
    model3d: {
      style: 'turtleneck',
      color: '#191C20',
      fabric: 'knit',
      swatches: ['#191C20', '#E8E3DA', '#4D555E', '#6E1E2B'],
    },
  },
  {
    key: 't3',
    gender: 'female',
    cat: 't',
    store: 'lune',
    storeLabel: 'Lune&Co',
    name: 'Cropped knit cardigan',
    price: 67500,
    c: 2,
    r: 0,
    tags: ['romantic', 'wine'],
    model3d: {
      style: 'cardigan',
      color: '#6A1D2C',
      accentColor: '#D6C8B8',
      fabric: 'knit',
      swatches: ['#6A1D2C', '#1F2227', '#D9CFC4', '#394E41'],
    },
  },
  {
    key: 'k1',
    gender: 'female',
    cat: 'k',
    store: 'meridian',
    storeLabel: 'MERIDIAN',
    name: 'Pleated mini skirt',
    price: 75000,
    c: 0,
    r: 1,
    tags: ['minimal', 'sharp'],
    model3d: {
      style: 'pleated-skirt',
      color: '#464B51',
      accentColor: '#191C1F',
      fabric: 'tweed',
      swatches: ['#464B51', '#181A1D', '#8C7E70', '#313F54'],
    },
  },
  {
    key: 'k2',
    gender: 'female',
    cat: 'k',
    store: 'norra',
    storeLabel: 'NORRA',
    name: 'Denim mini skirt',
    price: 60000,
    c: 1,
    r: 1,
    tags: ['casual'],
    model3d: {
      style: 'denim-skirt',
      color: '#6483A4',
      accentColor: '#C99E67',
      fabric: 'denim',
      swatches: ['#6483A4', '#2F445C', '#1D2126', '#DFDFDC'],
    },
  },
  {
    key: 'k3',
    gender: 'female',
    cat: 'k',
    store: 'ode',
    storeLabel: 'ODE STUDIO',
    name: 'Bouclé tweed skirt',
    price: 88500,
    c: 2,
    r: 1,
    tags: ['romantic', 'soft'],
    model3d: {
      style: 'tweed-skirt',
      color: '#E6DFD2',
      accentColor: '#B89B64',
      fabric: 'tweed',
      swatches: ['#E6DFD2', '#26282C', '#C29FA0', '#879B97'],
    },
  },
  {
    key: 's1',
    gender: 'female',
    cat: 's',
    store: 'norra',
    storeLabel: 'NORRA',
    name: 'Leather knee boots',
    price: 193500,
    c: 0,
    r: 2,
    tags: ['minimal', 'sharp'],
    model3d: {
      style: 'knee-boots',
      color: '#191C1F',
      accentColor: '#101214',
      fabric: 'leather',
      swatches: ['#191C1F', '#5A1B27', '#5E4232', '#EAE6DE'],
    },
  },
  {
    key: 's2',
    gender: 'female',
    cat: 's',
    store: 'ode',
    storeLabel: 'ODE STUDIO',
    name: 'Leather sneakers',
    price: 133500,
    c: 1,
    r: 2,
    tags: ['casual'],
    model3d: {
      style: 'low-sneakers',
      color: '#F4F3EF',
      accentColor: '#C9BBAE',
      fabric: 'leather',
      swatches: ['#F4F3EF', '#1D2024', '#8FA2B2', '#B9928E'],
    },
  },
  {
    key: 's3',
    gender: 'female',
    cat: 's',
    store: 'lune',
    storeLabel: 'Lune&Co',
    name: 'Wine knee boots',
    price: 208500,
    c: 2,
    r: 2,
    tags: ['romantic', 'wine'],
    model3d: {
      style: 'knee-boots',
      color: '#5C1B28',
      accentColor: '#1B1114',
      fabric: 'leather',
      swatches: ['#5C1B28', '#191C1F', '#6B4834', '#2C3745'],
    },
  },
  {
    key: 'g1',
    gender: 'female',
    cat: 'g',
    store: 'ode',
    storeLabel: 'ODE STUDIO',
    name: 'Buckle shoulder bag',
    price: 283500,
    c: 0,
    r: 3,
    tags: ['minimal', 'sharp'],
    model3d: {
      style: 'hobo-bag',
      color: '#181A1D',
      accentColor: '#D4B774',
      fabric: 'leather',
      swatches: ['#181A1D', '#5D1E29', '#EAE4D8', '#4F4239'],
    },
  },
  {
    key: 'g2',
    gender: 'female',
    cat: 'g',
    store: 'lune',
    storeLabel: 'Lune&Co',
    name: 'Quilted mini bag',
    price: 238500,
    c: 1,
    r: 3,
    tags: ['romantic', 'soft'],
    model3d: {
      style: 'quilted-bag',
      color: '#EFEBE1',
      accentColor: '#C8AE74',
      fabric: 'leather',
      swatches: ['#EFEBE1', '#1A1C20', '#7B2534', '#AFC2C9'],
    },
  },
  {
    key: 'g3',
    gender: 'female',
    cat: 'g',
    store: 'meridian',
    storeLabel: 'MERIDIAN',
    name: 'Wine top-handle bag',
    price: 262500,
    c: 2,
    r: 3,
    tags: ['romantic', 'wine'],
    model3d: {
      style: 'tote-bag',
      color: '#5B1A26',
      accentColor: '#D4B774',
      fabric: 'leather',
      swatches: ['#5B1A26', '#1A1C20', '#EAE4D8', '#3F4B42'],
    },
  },

  // ---------- MALE COLLECTION ----------
  {
    key: 'mt1',
    gender: 'male',
    cat: 't',
    store: 'linox',
    storeLabel: 'LINØX | DROP 01',
    name: 'LINØX Red Varsity Zip',
    price: 298500,
    c: 0,
    r: 0,
    imageUrl: '/assets/source-linox-red-zip.png',
    garmentPhotoType: 'model',
    tags: ['statement', 'varsity'],
    model3d: {
      style: 'varsity-zip',
      color: '#C81B22',
      accentColor: '#F5F6F8',
      fabric: 'linox-varsity',
      swatches: ['#C81B22', '#1B1E23', '#233A52', '#284539'],
    },
  },
  {
    key: 'mt2',
    gender: 'male',
    cat: 't',
    store: 'linox',
    storeLabel: 'LINØX STUDIO',
    name: 'Washed Studio Hoodie',
    price: 172500,
    c: 1,
    r: 0,
    imageUrl: '/assets/source-hoodie-black.webp',
    tags: ['minimal', 'street'],
    model3d: {
      style: 'hoodie',
      color: '#22252A',
      accentColor: '#D8DDE2',
      fabric: 'fleece',
      swatches: ['#22252A', '#565D66', '#E5E1D8', '#5E242E'],
    },
  },
  {
    key: 'mt3',
    gender: 'male',
    cat: 't',
    store: 'norra',
    storeLabel: 'LINØX',
    name: 'Bone Heavyweight Crew',
    price: 142500,
    c: 2,
    r: 0,
    imageUrl: '/assets/source-sweatshirt.webp',
    tags: ['minimal', 'soft'],
    model3d: {
      style: 'crewneck',
      color: '#E5DEC9',
      accentColor: '#1E2226',
      fabric: 'fleece',
      swatches: ['#E5DEC9', '#1D2024', '#5B7083', '#3D4D45'],
    },
  },
  {
    key: 'mk1',
    gender: 'male',
    cat: 'k',
    store: 'linox',
    storeLabel: 'LINØX | DROP 01',
    name: 'LINØX White Tailored Pant',
    price: 187500,
    c: 0,
    r: 1,
    imageUrl: '/assets/store/trouser-white-linox.svg',
    tags: ['minimal', 'sharp'],
    model3d: {
      style: 'wide-trouser',
      color: '#F3F5F7',
      accentColor: '#1F2428',
      fabric: 'cotton',
      swatches: ['#F3F5F7', '#1C1F23', '#4E5B69', '#8B7D6E'],
    },
  },
  {
    key: 'mk2',
    gender: 'male',
    cat: 'k',
    store: 'norra',
    storeLabel: 'LINØX',
    name: 'Washed Carpenter Denim',
    price: 165000,
    c: 1,
    r: 1,
    imageUrl: '/assets/store/trouser-denim-wide.svg',
    tags: ['casual', 'denim'],
    model3d: {
      style: 'wide-denim',
      color: '#4B6480',
      accentColor: '#C2B8AA',
      fabric: 'denim',
      swatches: ['#4B6480', '#233040', '#202226', '#B3B8BE'],
    },
  },
  {
    key: 'mk3',
    gender: 'male',
    cat: 'k',
    store: 'meridian',
    storeLabel: 'LINØX ARCHIVE',
    name: 'Asphalt Wide Cargo',
    price: 195000,
    c: 2,
    r: 1,
    imageUrl: '/assets/store/trouser-cargo-asphalt.svg',
    tags: ['technical', 'street'],
    model3d: {
      style: 'wide-cargo',
      color: '#25292E',
      accentColor: '#16191C',
      fabric: 'cotton',
      swatches: ['#25292E', '#3D483F', '#6B6257', '#EAECEE'],
    },
  },
  {
    key: 'ms1',
    gender: 'male',
    cat: 's',
    store: 'linox',
    storeLabel: 'LINØX | DROP 01',
    name: 'Tatum 5 Orbit',
    price: 223500,
    c: 0,
    r: 2,
    imageUrl: '/assets/source-tatum-5-orbit.webp',
    tags: ['court', 'statement'],
    model3d: {
      style: 'court-high',
      color: '#F1EFEA',
      accentColor: '#C82228',
      fabric: 'leather',
      swatches: ['#F1EFEA', '#1B1E22', '#495D70', '#8E252D'],
    },
  },
  {
    key: 'ms2',
    gender: 'male',
    cat: 's',
    store: 'ode',
    storeLabel: 'LINØX STUDIO',
    name: 'Alpine Slate Boot',
    price: 277500,
    c: 1,
    r: 2,
    imageUrl: '/assets/store/shoe-slate-boot.svg',
    tags: ['technical', 'outdoor'],
    model3d: {
      style: 'alpine-boot',
      color: '#5F7B94',
      accentColor: '#1E2226',
      fabric: 'leather',
      swatches: ['#5F7B94', '#22262A', '#3B4E44', '#A65C2E'],
    },
  },
  {
    key: 'ms3',
    gender: 'male',
    cat: 's',
    store: 'meridian',
    storeLabel: 'LINØX ARCHIVE',
    name: 'Stealth Low Court',
    price: 208500,
    c: 2,
    r: 2,
    imageUrl: '/assets/store/shoe-jordan-stealth.png',
    tags: ['minimal', 'court'],
    model3d: {
      style: 'low-sneakers',
      color: '#1C1F23',
      accentColor: '#EAECEE',
      fabric: 'leather',
      swatches: ['#1C1F23', '#EAECEE', '#4A5B6B', '#5E242E'],
    },
  },
  {
    key: 'mg1',
    gender: 'male',
    cat: 'g',
    store: 'linox',
    storeLabel: 'LINØX STUDIO',
    name: 'Charcoal Weekender Duffel',
    price: 247500,
    c: 0,
    r: 3,
    imageUrl: '/assets/store/bag-archive-duffle.svg',
    tags: ['minimal', 'travel'],
    model3d: {
      style: 'duffel-bag',
      color: '#22262B',
      accentColor: '#D6DCE2',
      fabric: 'cotton',
      swatches: ['#22262B', '#A85B2A', '#384E43', '#496179'],
    },
  },
  {
    key: 'mg2',
    gender: 'male',
    cat: 'g',
    store: 'ode',
    storeLabel: 'LINØX TECH',
    name: 'Slate Expedition Pack',
    price: 217500,
    c: 1,
    r: 3,
    imageUrl: '/assets/store/bag-obsidian-tote.svg',
    tags: ['technical', 'outdoor'],
    model3d: {
      style: 'backpack',
      color: '#51708A',
      accentColor: '#21272C',
      fabric: 'cotton',
      swatches: ['#51708A', '#22262A', '#365042', '#B55B28'],
    },
  },
  {
    key: 'mg3',
    gender: 'male',
    cat: 'g',
    store: 'norra',
    storeLabel: 'LINØX',
    name: 'Bonded Canvas Tote',
    price: 165000,
    c: 2,
    r: 3,
    imageUrl: '/assets/store/bag-asphalt-tote.svg',
    tags: ['minimal', 'casual'],
    model3d: {
      style: 'tote-bag',
      color: '#1E2329',
      accentColor: '#EDEAE2',
      fabric: 'cotton',
      swatches: ['#1E2329', '#EDEAE2', '#475D73', '#3D4F45'],
    },
  },
];

export const MAISON_PRODUCT_MAP: Record<string, MaisonProduct> = Object.fromEntries(
  MAISON_PRODUCTS.map((p) => [p.key, p])
);

export const AI_STYLIST_LOOKS: MaisonStylistPreset[] = [
  { name: 'Monochrome minimal', look: { t: 't2', k: 'k1', s: 's1', g: 'g1' } },
  { name: 'Wine romance', look: { t: 't3', k: 'k3', s: 's3', g: 'g3' } },
  { name: 'Weekend denim', look: { t: 't1', k: 'k2', s: 's2', g: 'g2' } },
  { name: 'Soft contrast', look: { t: 't2', k: 'k3', s: 's3', g: 'g2' } },
  { name: 'Campus cool', look: { t: 't3', k: 'k2', s: 's2', g: 'g3' } },
];

export const AI_STYLIST_LOOKS_BY_GENDER: Record<StudioGender, MaisonStylistPreset[]> = {
  female: AI_STYLIST_LOOKS,
  male: [
    { name: 'LINØX Drop 01', look: { t: 'mt1', k: 'mk1', s: 'ms1', g: 'mg1' } },
    { name: 'Tech Utility', look: { t: 'mt2', k: 'mk3', s: 'ms2', g: 'mg2' } },
    { name: 'Studio Denim', look: { t: 'mt3', k: 'mk2', s: 'ms3', g: 'mg3' } },
    { name: 'Night Varsity', look: { t: 'mt1', k: 'mk3', s: 'ms3', g: 'mg2' } },
    { name: 'Alabaster Edit', look: { t: 'mt3', k: 'mk1', s: 'ms1', g: 'mg3' } },
  ],
};

export const TILE_X = [44, 610, 1177] as const;
export const TILE_Y = [42, 611, 1180, 1749] as const;
export const TILE_W = 523;
export const TILE_H = 537;

/**
 * Computes the pure-CSS sprite crop styles (.pt) for a tile in the 1744x2336 product sheet.
 */
export function getThumbnailStyle(
  c: 0 | 1 | 2,
  r: 0 | 1 | 2 | 3,
  ch: 400 | 450 | 537
): CSSProperties {
  const tx = TILE_X[c];
  const ty = TILE_Y[r];
  const sizeY = (2336 / ch) * 100;
  const posX = (tx / (1744 - 523)) * 100;
  const posY = ((ty + (537 - ch) / 2) / (2336 - ch)) * 100;

  return {
    backgroundImage: `url("${MAISON_SHEET_URL}")`,
    backgroundSize: `333.46% ${sizeY.toFixed(2)}%`,
    backgroundPosition: `${posX.toFixed(2)}% ${posY.toFixed(2)}%`,
    backgroundRepeat: 'no-repeat',
  };
}

/**
 * Unified thumbnail background helper supporting dynamic Studio assets (`assets.thumbUrl`,
 * `assets.cutoutUrl`, `assets.originalUrl`), sprite sheet items, and `imageUrl` fallbacks.
 */
export function getProductThumbStyle(
  product: MaisonProduct & {
    assets?: { thumbUrl?: string; cutoutUrl?: string; originalUrl?: string };
  },
  ch: 400 | 450 | 537
): CSSProperties {
  const dynamicUrl =
    product.assets?.thumbUrl ??
    product.assets?.cutoutUrl ??
    product.assets?.originalUrl ??
    product.imageUrl;

  if (dynamicUrl) {
    return {
      backgroundImage: `url("${dynamicUrl}")`,
      backgroundSize: 'contain',
      backgroundPosition: 'center center',
      backgroundRepeat: 'no-repeat',
    };
  }
  return getThumbnailStyle(product.c, product.r, ch);
}

export function formatMaisonPrice(price: number): string {
  return formatMoney(price);
}
