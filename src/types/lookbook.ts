export type LookbookImageFit = 'cover' | 'contain';

export interface LookbookGarmentTag {
  label: string;
  /**
   * Store product this piece opens (see store-products.ts). Empty means the admin chose not
   * to link it; missing means match it by name.
   */
  productRef?: string;
}

export interface LookbookEntry {
  id: string;
  title: string;
  caption: string;
  collection: string;
  modelLabel?: string;
  imageUrl: string;
  secondaryImageUrl?: string;
  width?: number;
  height?: number;
  fit: LookbookImageFit;
  pieces: LookbookGarmentTag[];
  /** True on seeded dummy entries so the PA can identify, replace, or clear them in one click. */
  isPlaceholder?: boolean;
  published: boolean;
  archived?: boolean;
  createdAt?: string;
}

export interface LookbookConfig {
  title: string;
  subtitle: string;
  entries: LookbookEntry[];
  updatedAt: string;
  updatedBy?: string;
}

export const DEFAULT_LOOKBOOK_ENTRIES: LookbookEntry[] = [
  {
    id: 'lb-street-uniform',
    title: 'Street Uniform, Black',
    collection: 'Street Edit',
    modelLabel: 'Oversized fit',
    imageUrl: '/assets/campaign/street-uniform.webp',
    width: 1024,
    height: 1536,
    fit: 'contain',
    caption: 'Heavyweight washed graphic jersey paired with wide-cut silver-eyelet black jorts.',
    pieces: [
      { label: 'LINØX Black Sunburst Graphic Tee' },
      { label: 'LINØX Black Eyelet Jorts' },
    ],
    isPlaceholder: true,
    published: true,
  },
  {
    id: 'lb-graphic-rib',
    title: 'Graphic Rib & Woodland Cargo',
    collection: 'Street Edit',
    modelLabel: 'Fitted top, relaxed jorts',
    imageUrl: '/assets/campaign/graphic-rib-standing-v3.webp',
    width: 1024,
    height: 1536,
    fit: 'contain',
    caption: 'Contrast-trim illustrated rib tank styled with olive woodland zip-cargo jorts.',
    pieces: [
      { label: 'LINØX Illustrated Rib Tank' },
      { label: 'LINØX Camo Zip Cargo Jorts' },
    ],
    isPlaceholder: true,
    published: true,
  },
  {
    id: 'lb-embellished-denim',
    title: 'Embellished Wide Denim',
    collection: 'Denim & Jorts',
    modelLabel: 'Extra-wide cut',
    imageUrl: '/assets/campaign/embellished-denim.webp',
    width: 871,
    height: 1806,
    fit: 'contain',
    caption: 'Clean white chest-emblem tee balanced over rhinestone and patch-embellished wide denim.',
    pieces: [
      { label: 'LINØX White Sunburst Tee' },
      { label: 'LINØX Embellished Wide Jeans' },
    ],
    isPlaceholder: true,
    published: true,
  },
  {
    id: 'lb-charcoal-utility',
    title: 'Beyond Limits, Charcoal',
    collection: 'Beyond Limits',
    modelLabel: 'Full utility kit',
    imageUrl: '/assets/campaign/charcoal-camo-bag-v2.webp',
    width: 1024,
    height: 1536,
    fit: 'contain',
    caption:
      'Washed charcoal jersey layered with the woodland utility crossbody, bucket hat, and cargo jorts.',
    pieces: [
      { label: 'LINØX Washed Charcoal Bucket Hat' },
      { label: 'LINØX Vintage Washed Tee — Charcoal' },
      { label: 'LINØX Camo Zip Cargo Jorts' },
    ],
    isPlaceholder: true,
    published: true,
  },
  {
    id: 'lb-pink-star',
    title: 'Beyond the Limit, Soft Pink',
    collection: 'Beyond Limits',
    modelLabel: 'Boxy crop tee',
    imageUrl: '/assets/campaign/pink-star-styled-v2.webp',
    width: 1024,
    height: 1536,
    fit: 'contain',
    caption: 'Boxy soft-pink star tee paired with jet-black carpenter jorts and neon-green lettering.',
    pieces: [
      { label: 'LINØX Beyond the Limit Star Tee — Pink' },
      { label: 'LINØX Classic Carpenter Jorts — Black & Neon' },
    ],
    isPlaceholder: true,
    published: true,
  },
  {
    id: 'lb-ash-cartoon',
    title: 'Beyond the Limit, Washed Ash',
    collection: 'Beyond Limits',
    imageUrl: '/assets/campaign/ash-cartoon-standing-v3.webp',
    secondaryImageUrl: '/assets/campaign/ash-cartoon-crouch-v2.webp',
    width: 1024,
    height: 1536,
    fit: 'contain',
    caption: 'Washed ash-grey cartoon graphic tee styled with slash-edition carpenter jorts.',
    pieces: [
      { label: 'LINØX Cartoon Cap Tee — Washed Ash' },
      { label: 'LINØX Slash Carpenter Jorts — Ash Grey' },
    ],
    isPlaceholder: true,
    published: true,
  },
  {
    id: 'lb-studio-knit',
    title: 'Heavy Knit & Relaxed Denim',
    collection: 'Knitwear',
    imageUrl: '/assets/model-1-640.webp',
    width: 640,
    height: 1138,
    fit: 'contain',
    caption: 'Structured heavyweight knit over relaxed mid-wash denim.',
    pieces: [],
    isPlaceholder: true,
    published: true,
  },
  {
    id: 'lb-studio-layer',
    title: 'Layered Street Silhouette',
    collection: 'Knitwear',
    imageUrl: '/assets/model-3-640.webp',
    width: 640,
    height: 1138,
    fit: 'contain',
    caption: 'Relaxed knit over washed grey denim.',
    pieces: [],
    isPlaceholder: true,
    published: true,
  },
];

export const DEFAULT_LOOKBOOK_CONFIG: LookbookConfig = {
  title: 'Lookbook',
  subtitle: 'LINØX, worn head to toe. Open a look to see every piece in it.',
  entries: DEFAULT_LOOKBOOK_ENTRIES,
  updatedAt: new Date(0).toISOString(),
};
