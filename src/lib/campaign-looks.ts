import { ADMIN_PIECE_TYPE, NEW_ARRIVAL_PRODUCTS } from './new-arrivals';
import { formatMoney } from './money';
import { findMatchingRailItems, parseNairaPrice } from './catalog-price-sync';
import type { RailCategory, RailCategoryKey, RunwayLook, RunwayProduct } from '@/types/catalog';

/** Photo-based campaign portraits; product tags are added separately in the CMS. */
export const CAMPAIGN_LOOKS: RunwayLook[] = [
  {
    key: 'campaign-street-uniform',
    name: 'Street Uniform — Black',
    description: 'The graphic tee. Eyelet detailing. Wide-cut jorts and wheat boots. LINØX on the street.',
    image640: '/assets/campaign/street-uniform.webp',
    image1080: '/assets/campaign/street-uniform.webp',
    imageWidth: 1024,
    imageHeight: 1536,
    outfitPieces: [
      { name: 'LINØX Black Sunburst Graphic Tee', image: '/assets/campaign/pieces/black-graphic-tee.webp' },
      { name: 'LINØX Black Eyelet Jorts', image: '/assets/campaign/pieces/black-eyelet-jorts.webp' },
    ],
    pins: [],
  },
  {
    key: 'campaign-graphic-rib',
    name: 'Graphic Rib — White',
    description: 'Black-trim ribbing, illustrated graphics and woodland camo cargo jorts.',
    image640: '/assets/campaign/graphic-rib-standing-v3.webp',
    image1080: '/assets/campaign/graphic-rib-standing-v3.webp',
    imageWidth: 1024,
    imageHeight: 1536,
    outfitPieces: [
      { name: 'LINØX Illustrated Rib Tank', image: '/assets/campaign/pieces/white-graphic-tank.webp' },
      { name: 'LINØX Camo Zip Cargo Jorts', image: '/assets/drop/linox-camo-zip-cargo-jorts.webp' },
    ],
    pins: [],
  },
  {
    key: 'campaign-embellished-denim',
    name: 'Embellished Denim',
    description: 'A clean white tee above extra-wide denim. Rhinestones, embroidery and patches make every detail count.',
    image640: '/assets/campaign/embellished-denim.webp',
    image1080: '/assets/campaign/embellished-denim.webp',
    imageWidth: 871,
    imageHeight: 1806,
    outfitPieces: [
      { name: 'LINØX White Sunburst Tee', image: '/assets/campaign/pieces/white-lx-tee.webp' },
      { name: 'LINØX Embellished Wide Jeans', image: '/assets/campaign/pieces/embellished-jeans.webp' },
    ],
    pins: [],
  },
  {
    key: 'beyond-limits-01',
    name: 'Beyond Limits — Charcoal',
    description: 'Washed charcoal jersey, camo jorts and the original LINØX look.',
    image640: '/assets/campaign/charcoal-camo-bag-v2.webp',
    image1080: '/assets/campaign/charcoal-camo-bag-v2.webp',
    imageWidth: 1024,
    imageHeight: 1536,
    outfitPieces: [
      { name: 'LINØX Washed Charcoal Bucket Hat', image: '/assets/drop/linox-washed-charcoal-bucket-hat.webp' },
      { name: 'LINØX Vintage Washed Tee — Charcoal', image: '/assets/drop/linox-vintage-washed-tee-charcoal-front.webp' },
      { name: 'LINØX Camo Utility Crossbody', image: '/assets/drop/linox-camo-utility-crossbody.webp' },
      { name: 'LINØX Camo Zip Cargo Jorts', image: '/assets/drop/linox-camo-zip-cargo-jorts.webp' },
    ],
    pins: [],
  },
  {
    key: 'campaign-pink-star',
    name: 'Beyond the Limit — Pink',
    description: 'A boxy pink star tee and black carpenter jorts, finished with neon-green LINØX lettering.',
    image640: '/assets/campaign/pink-star-styled-v2.webp',
    image1080: '/assets/campaign/pink-star-styled-v2.webp',
    imageWidth: 1024,
    imageHeight: 1536,
    outfitPieces: [
      { name: 'LINØX Beyond the Limit Star Tee — Pink', image: '/assets/drop/lookbook/beyond-the-limit-star-tee-soft-pink-front.webp' },
      { name: 'LINØX Classic Carpenter Jorts — Black & Neon', image: '/assets/drop/lookbook/carpenter-jorts-classic-black-neon-front.webp' },
    ],
    pins: [],
  },
  {
    key: 'campaign-ash-cartoon',
    name: 'Beyond the Limit — Ash',
    description: 'Washed ash-grey graphics. A cropped cartoon tee paired with the slash-edition carpenter jorts.',
    image640: '/assets/campaign/ash-cartoon-standing-v3.webp',
    image1080: '/assets/campaign/ash-cartoon-standing-v3.webp',
    imageWidth: 1024,
    imageHeight: 1536,
    outfitPieces: [
      { name: 'LINØX Cartoon Cap Tee — Washed Ash', image: '/assets/drop/lookbook/beyond-the-limit-cartoon-cap-tee-washed-ash-front.webp' },
      { name: 'LINØX Slash Carpenter Jorts — Ash Grey', image: '/assets/drop/lookbook/carpenter-jorts-slash-ash-grey-front.webp' },
    ],
    pins: [],
  },
];

const isUploadedImage = (url: string | undefined) =>
  Boolean(url?.startsWith('/api/studio/assets/'));

/** An explicit six-look selection replaces the disabled prototype avatars. */
export function buildCampaignLineup(stored: readonly RunwayLook[]): RunwayLook[] {
  return CAMPAIGN_LOOKS.map((look) => ({
    ...look,
    pins: stored.find((candidate) => candidate.key === look.key)?.pins ?? look.pins,
  }));
}

/** Connect every campaign garment to the original product-card and bag flow.
 * Existing catalog prices/variants win; new garments start at the admin's ₦0 placeholder.
 * Sprite-only prototype clothes stay in the stored config, but are disabled in this drop.
 * Anything added or re-photographed in the admin is kept: the editor saves this result back.
 */
export function buildCampaignCatalog(
  storedLooks: readonly RunwayLook[],
  storedProducts: Record<string, RunwayProduct>,
  storedRails: Record<RailCategoryKey, RailCategory>,
  deletedProductIds?: readonly string[],
) {
  const deletedSet = new Set(deletedProductIds ?? []);
  const rails = Object.fromEntries(Object.entries(storedRails).map(([key, category]) => [key, {
    ...category,
    items: category.items.filter((item) =>
      isUploadedImage(item.imageUrl) || /\/assets\/(drop|campaign)\//.test(item.imageUrl ?? '')
    ),
  }])) as Record<RailCategoryKey, RailCategory>;

  const products: Record<string, RunwayProduct> = Object.fromEntries(
    Object.entries(NEW_ARRIVAL_PRODUCTS)
      .filter(([id]) => !deletedSet.has(id))
      .map(([id, product]) => {
        const existing = storedProducts[id];
        const base = existing ? { ...existing } : { ...product };
        if (base.price <= 0) {
          const railPrice =
            findMatchingRailItems({ id, name: base.name, image: base.image }, rails)
              .map((m) => parseNairaPrice(m.item.price))
              .find((p) => p > 0) ?? 0;
          if (railPrice > 0) {
            base.price = railPrice;
            base.priceStr = formatMoney(railPrice);
          }
        }
        return [id, base];
      }),
  );

  const pieces = [...new Map(CAMPAIGN_LOOKS.flatMap((look) => look.outfitPieces ?? []).map((piece) => [piece.image, piece])).values()];
  const ids = new Map<string, string>();
  pieces.forEach((piece, index) => {
    const campaignId = `campaign-${piece.image.split('/').pop()!.replace(/\.[^.]+$/, '')}`;
    // Fall back to the id so a piece keeps its edits after its photo is replaced.
    const existing =
      Object.values(storedProducts).find((product) => product.image === piece.image) ??
      storedProducts[campaignId];
    const id = existing?.id ?? campaignId;
    if (deletedSet.has(id)) return;
    const matches = findMatchingRailItems({ id, name: piece.name, image: piece.image }, rails);
    const rail = matches[0]?.item;
    const sizes = /hat|crossbody/i.test(piece.name) ? ['OS'] : ['S', 'M', 'L', 'XL'];
    const railPrice =
      matches.map((m) => parseNairaPrice(m.item.price)).find((p) => p > 0) ?? 0;
    const price =
      existing && existing.price > 0
        ? existing.price
        : railPrice > 0
          ? railPrice
          : existing?.price ?? 0;
    products[id] = existing
      ? {
          ...existing,
          price,
          priceStr: formatMoney(price),
        }
      : {
          id, name: piece.name, vendor: 'LINØX', type: 'LINØX Collection',
          price, priceStr: formatMoney(price),
          image: piece.image, w: 400, h: 500, sw: 160, sh: 200,
          legend: 'Size', sizes,
          // Reserved stable IDs for these campaign garments, independent of the old Shopify dummy IDs.
          variants: sizes.map((size, sizeIndex) => ({ id: 79000000000000 + index * 100 + sizeIndex, a: true, o: [size] })),
          url: '#store-clothing',
          ...(rail?.soldOut ? { soldOut: true } : {}),
          ...(rail?.discountPct ? { discountPct: rail.discountPct } : {}),
          ...(rail?.availablePieces !== undefined ? { availablePieces: rail.availablePieces } : {}),
          ...(rail?.archived ? { archived: true } : {}),
        };
    ids.set(piece.image, id);
  });
  for (const product of Object.values(storedProducts)) {
    if (products[product.id] || deletedSet.has(product.id)) continue;
    if (product.type === ADMIN_PIECE_TYPE || isUploadedImage(product.image)) {
      products[product.id] = product;
    }
  }
  const looks = buildCampaignLineup(storedLooks).map((look) => ({
    ...look,
    pins: (look.outfitPieces ?? [])
      .map((piece, index) => {
        const productId = ids.get(piece.image);
        if (!productId) return null;
        const savedPin = storedLooks.find((stored) => stored.key === look.key)?.pins.find((pin) => pin.productId === productId);
        // The replacement portrait's hat crown is above the old face-level hotspot.
        if (look.key === 'beyond-limits-01' && piece.image.endsWith('linox-washed-charcoal-bucket-hat.webp')) {
          return { ...savedPin, productId, x: 50, y: 4 };
        }
        return savedPin ?? { productId, x: index === 0 ? 46 : 52, y: index === 0 ? 35 : 65 };
      })
      .filter((pin): pin is NonNullable<typeof pin> => pin !== null),
  }));
  return { looks, runwayProducts: products, railCategories: rails };
}
