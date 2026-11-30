import type { RunwayProduct } from '@/types/catalog';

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

export const arrivalHasAlpha = (key: string) => key === 'white-blue' || key === 'black-white';
export const arrivalImage = (key: string, face: 'front' | 'back' = 'front') => `/assets/new-arrivals/${key}-${face}${arrivalHasAlpha(key) ? '-cutout-v2' : ''}.webp`;
export const arrivalProductId = (key: string) => `linox-tracksuit-${key}`;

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
