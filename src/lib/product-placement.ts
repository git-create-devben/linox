import { formatMoney } from '@/lib/money';
import { ADMIN_PIECE_TYPE } from '@/lib/new-arrivals';
import type { ShelfProduct } from '@/components/rail/rail-store-data';
import type { ProductPlacement, RailCategoryKey, RailItem, RunwayProduct } from '@/types/catalog';
import type { HomePageConfig } from '@/types/homepage';

/** Every storefront spot an admin can pick for a piece, grouped the way the picker shows them. */
export const PLACEMENT_GROUPS: readonly {
  label: string;
  hint: string;
  /** A cap sits in one shelf category only, so choosing another replaces it. */
  single?: boolean;
  options: readonly { value: ProductPlacement; label: string }[];
}[] = [
  {
    label: 'New Arrivals',
    hint: 'The rotating showcase on the home page',
    options: [{ value: 'new-arrivals', label: 'New Arrivals' }],
  },
  {
    label: 'Clothing rail',
    hint: 'Pick one or more · cutout photos with no background hang best',
    options: [
      { value: 'clothing:shirts', label: 'Shirts' },
      { value: 'clothing:trousers', label: 'Trousers' },
      { value: 'clothing:jorts', label: 'Jorts' },
      { value: 'clothing:hoodies', label: 'Hoodies' },
      { value: 'clothing:tracksuits', label: 'Tracksuits' },
      { value: 'clothing:outerwear', label: 'Outerwear' },
    ],
  },
  {
    label: 'Caps',
    hint: 'Pick one · cutout photos with no background look best',
    single: true,
    options: [
      { value: 'caps:cadet', label: 'Cadet & Flat' },
      { value: 'caps:buckets', label: 'Buckets' },
      { value: 'caps:beanies', label: 'Beanies' },
      { value: 'caps:technical', label: 'Visors & Tech' },
    ],
  },
];

export const DEFAULT_PLACEMENTS: readonly ProductPlacement[] = ['new-arrivals'];

const ALL_PLACEMENTS = PLACEMENT_GROUPS.flatMap((group) => group.options.map((opt) => opt.value));

/** Keep known placements only, in picker order. Undefined when nothing valid is set. */
export function normalizePlacements(raw: unknown): ProductPlacement[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid = ALL_PLACEMENTS.filter((value) => raw.includes(value));
  return valid.length > 0 ? valid : undefined;
}

/** Add or remove a placement, respecting single-choice groups. */
export function togglePlacement(
  current: readonly ProductPlacement[],
  value: ProductPlacement
): ProductPlacement[] {
  if (current.includes(value)) return current.filter((entry) => entry !== value);
  const group = PLACEMENT_GROUPS.find((g) => g.options.some((opt) => opt.value === value));
  const kept = group?.single
    ? current.filter((entry) => !group.options.some((opt) => opt.value === entry))
    : current;
  return normalizePlacements([...kept, value]) ?? [];
}

export function placementLabel(value: ProductPlacement): string {
  const group = PLACEMENT_GROUPS.find((g) => g.options.some((opt) => opt.value === value));
  const option = group?.options.find((opt) => opt.value === value);
  if (!group || !option) return value;
  return group.options.length === 1 ? option.label : `${group.label} · ${option.label}`;
}

/** Store anchor that matches where the piece is shown. */
export function placementUrl(placements: readonly ProductPlacement[]): string {
  if (placements.some((value) => value.startsWith('clothing:'))) return '#store-clothing';
  if (placements.some((value) => value.startsWith('caps:'))) return '#store-caps';
  return '#new-arrivals';
}

function sharedFields(product: RunwayProduct) {
  return {
    name: product.name,
    sizes: product.sizes,
    // The bag adds these pieces by variant, so price and stock stay on the one saved record.
    variants: product.variants,
    ...(product.images ? { images: product.images } : {}),
    ...(product.isNew ? { isNew: true } : {}),
    ...(product.soldOut ? { soldOut: true } : {}),
    ...(product.discountPct ? { discountPct: product.discountPct } : {}),
    ...(product.availablePieces !== undefined ? { availablePieces: product.availablePieces } : {}),
  };
}

/**
 * Hang admin-added pieces on the rail and cap shelf they were assigned to.
 * Storefront only: never save the result, or the pieces would be stored twice.
 */
export function applyProductPlacements(config: HomePageConfig): HomePageConfig {
  const placed = Object.values(config.runwayProducts).filter(
    (product) => product.type === ADMIN_PIECE_TYPE && product.showIn?.length
  );
  if (placed.length === 0) return config;

  const railCategories = Object.fromEntries(
    Object.entries(config.railCategories).map(([key, category]) => {
      const placement: ProductPlacement = `clothing:${key as RailCategoryKey}`;
      const firstFree = Math.max(-1, ...category.items.map((item) => item.spriteIndex)) + 1;
      const added = placed
        .filter((product) => product.showIn?.includes(placement))
        .map(
          (product, index): RailItem => ({
            ...sharedFields(product),
            price: formatMoney(product.price),
            spriteIndex: firstFree + index,
            imageUrl: product.image,
            ...(product.images?.[1] ? { backImageUrl: product.images[1] } : {}),
            ...(product.photoHasHanger ? { photoHasHanger: true } : {}),
          })
        );
      return [key, { ...category, items: [...added, ...category.items] }];
    })
  ) as HomePageConfig['railCategories'];

  const caps = placed.flatMap((product): ShelfProduct[] => {
    const placement = product.showIn?.find((value) => value.startsWith('caps:'));
    if (!placement) return [];
    return [
      {
        ...sharedFields(product),
        id: product.id,
        dept: 'caps',
        subCat: placement.slice('caps:'.length),
        price: product.price,
        priceStr: formatMoney(product.price),
        imageUrl: product.image,
        story: '',
      },
    ];
  });

  return {
    ...config,
    railCategories,
    shelfProducts: { ...config.shelfProducts, caps: [...caps, ...config.shelfProducts.caps] },
  };
}
