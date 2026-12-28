import type { RunwayProduct } from '@/types/catalog';

/** `type` given to every Runway piece created in the admin editor. */
export const ADMIN_PIECE_TYPE = 'Admin curated piece';

/** One spot in the New Arrivals orbit: a built-in tracksuit or a piece added in the admin. */
export interface ArrivalOption {
  key: string;
  name: string;
  color: string;
  family: string;
  sku?: string;
  swatch?: string;
  /** Set for admin-added pieces only; tracksuits derive theirs from `key`. */
  productId?: string;
  image?: string;
}

/** Original artwork and product facts extracted from the seven-page tracksuit PDF. */
export const NEW_ARRIVALS = [
  { key: 'black-crimson', sku: 'LNX-TRK-S01-BLKRED', name: 'Hooded Short Tracksuit', color: 'Jet Black / Crimson Red', swatch: '#b90d2b', family: 'short' },
  { key: 'black-white', sku: 'LNX-TRK-S01-BLKWHT', name: 'Hooded Short Tracksuit', color: 'Jet Black / Optic White', swatch: '#eff2f3', family: 'short' },
  { key: 'blue-yellow', sku: 'LNX-TRK-S01-BLUYEL', name: 'Hooded Short Tracksuit', color: 'Royal Blue / Solar Yellow', swatch: '#1545a0', family: 'short' },
  { key: 'white-blue', sku: 'LNX-TRK-S01-WHTBLU', name: 'Hooded Short Tracksuit', color: 'Optic White / Royal Blue', swatch: '#dce8f2', family: 'short' },
  { key: 'rust-black', sku: 'LNX-TRK-L01-RSTBLK', name: 'Technical Long Tracksuit', color: 'Burnt Rust Orange / Black', swatch: '#a44c23', family: 'long' },
  { key: 'pine-black', sku: 'LNX-TRK-L01-GRNBLK', name: 'Technical Long Tracksuit', color: 'Forest Pine Green / Black', swatch: '#244936', family: 'long' },
  { key: 'black-reflective', sku: 'LNX-TRK-L02-BLKREF', name: 'Technical Long Tracksuit', color: 'Jet Black / Reflective Piping', swatch: '#202529', family: 'reflective' },
] as const;

export const arrivalHasAlpha = (_key: string) => {
  void _key;
  return true;
};
export const arrivalImage = (key: string, face: 'front' | 'back' = 'front') => `/assets/new-arrivals/${key}-${face}${arrivalHasAlpha(key) ? '-cutout-v2' : ''}.webp`;
export const arrivalProductId = (key: string) => `linox-tracksuit-${key}`;
export const arrivalOptionProductId = (option: ArrivalOption) =>
  option.productId ?? arrivalProductId(option.key);
export const arrivalOptionImage = (option: ArrivalOption) =>
  option.image ?? arrivalImage(option.key);

/** Pieces to show in New Arrivals: admin-added pieces first, then the tracksuits. */
export function resolveArrivals(
  products: Record<string, RunwayProduct>,
  deletedProductIds: readonly string[] = []
): ArrivalOption[] {
  const isLive = (id: string) => !deletedProductIds.includes(id) && !products[id]?.archived;
  const added = Object.values(products)
    .filter(
      (product) =>
        product.type === ADMIN_PIECE_TYPE &&
        isLive(product.id) &&
        (!product.showIn || product.showIn.includes('new-arrivals'))
    )
    .map((product) => ({
      key: product.id,
      name: product.name,
      color: '',
      family: `piece-${product.id}`,
      productId: product.id,
      image: product.image,
    }));
  return [...added, ...NEW_ARRIVALS.filter((option) => isLive(arrivalProductId(option.key)))];
}

export const NEW_ARRIVAL_PRODUCTS: Record<string, RunwayProduct> = Object.fromEntries(NEW_ARRIVALS.map((item, index) => {
  const id = arrivalProductId(item.key);
  return [id, {
    id, name: `${item.name} — ${item.color}`, vendor: 'LINØX', type: 'New Arrivals · Tracksuit Set',
    price: 0, priceStr: '₦0', image: arrivalImage(item.key), w: 355, h: item.family === 'short' ? 530 : item.family === 'long' ? 680 : 950,
    sw: 160, sh: 240, legend: 'Set size', sizes: ['S', 'M', 'L', 'XL'],
    variants: ['S', 'M', 'L', 'XL'].map((size, sizeIndex) => ({ id: 79500000000000 + index * 100 + sizeIndex, a: true, o: [size] })),
    url: '#new-arrivals',
  }];
}));
