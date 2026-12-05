import type { RailCategoryKey } from '@/types/catalog';
import { parseRailPrice, RAIL_TAB_KEYS } from './rail-constants';

export type StoreDepartmentKey = 'clothing' | 'caps' | 'bags' | 'shoes';

export interface SubTabOption {
  key: string;
  label: string;
  watermark: string;
  railCat?: RailCategoryKey;
  description: string;
}

export interface StoreDepartmentMeta {
  key: StoreDepartmentKey;
  label: string;
  viewMode: 'rail' | 'shelf';
  sizes: readonly string[];
  subTabs: readonly SubTabOption[];
}

export interface ShelfProduct {
  id: string;
  dept: 'caps' | 'bags' | 'shoes';
  subCat: string;
  name: string;
  priceStr: string;
  price: number;
  imageUrl: string;
  blendMultiply?: boolean;
  story: string;
  soldOut?: boolean;
}

export const STORE_DEPARTMENTS: readonly StoreDepartmentMeta[] = [
  {
    key: 'clothing',
    label: 'Clothing',
    viewMode: 'rail',
    sizes: ['S', 'M', 'L', 'XL'],
    subTabs: RAIL_TAB_KEYS.map((k) => ({
      key: k,
      label: k.charAt(0).toUpperCase() + k.slice(1),
      watermark: k.toUpperCase(),
      railCat: k,
      description:
        k === 'shirts'
          ? 'Heavyweight washed jersey and studio tees cut with dropped shoulders.'
          : k === 'trousers'
            ? 'Wide-cut pleated wool trousers, camo cargos, and washed carpenter denim.'
            : k === 'jorts'
              ? 'Below-the-knee carpenter jorts, zip cargos, and heavyweight sweat shorts.'
              : k === 'hoodies'
                ? 'Dense 520gsm loop-back cotton fleece with tonal crest embroidery.'
                : k === 'tracksuits'
                  ? 'Water-resistant shell sets and curved contrast-panel tracksuits with starburst LX crest and arched varsity back typography.'
                  : k === 'outerwear'
                    ? 'Architectural cropped bombers, varsity wool shells, and storm parkas.'
                    : 'Vaulted LINØX studio editions held back from the mainline drop.',
    })),
  },
  {
    key: 'caps',
    label: 'Caps',
    viewMode: 'shelf',
    sizes: ['S/M', 'M/L', 'OS'],
    subTabs: [
      { key: 'all', label: 'All Caps', watermark: 'CAPS', description: 'Twelve structured headwear silhouettes—6-panel twills, technical ripstop, and knit beanies.' },
      { key: '6-panel', label: '6-Panel', watermark: '6-PANEL', description: 'Unstructured brushed cotton twill crowns with tonal X embroidery.' },
      { key: 'technical', label: 'Technical', watermark: 'TECH CAP', description: 'Water-repellent Japanese nylon and taped-seam trail headwear.' },
      { key: 'beanies', label: 'Beanies', watermark: 'BEANIES', description: 'Heavy-gauge merino watch caps with deep ribbed turn-up cuffs.' },
      { key: 'archive', label: 'Archive', watermark: 'ARCHIVE', description: 'Small-run seasonal sample caps and monochrome studio exclusives.' },
    ],
  },
  {
    key: 'bags',
    label: 'Bags',
    viewMode: 'shelf',
    sizes: ['24L', '32L', 'OS'],
    subTabs: [
      { key: 'all', label: 'All Bags', watermark: 'BAGS', description: 'Recessed birch cubbies stocked with technical expedition packs, duffles, and hanging canvas totes.' },
      { key: 'totes', label: 'Packs', watermark: 'PACKS', description: 'Storm-flap technical daypacks and alpine rucksacks.' },
      { key: 'crossbody', label: 'Totes', watermark: 'TOTES', description: 'Heavyweight bonded canvas market and studio totes.' },
      { key: 'duffles', label: 'Duffels', watermark: 'DUFFELS', description: 'Wide-barrel expedition duffels with storm zips.' },
      { key: 'archive', label: 'Archive', watermark: 'ARCHIVE', description: 'Limited seasonal showroom colorways.' },
    ],
  },
  {
    key: 'shoes',
    label: 'Shoes',
    viewMode: 'shelf',
    sizes: ['40', '41', '42', '43', '44'],
    subTabs: [
      { key: 'all', label: 'All Shoes', watermark: 'SHOES', description: 'Engineered footwear shelf—Vibram-lugged alpine mids, technical trail runners, and court silhouettes.' },
      { key: 'boots', label: 'Boots', watermark: 'BOOTS', description: 'Weather-sealed alpine mid-cuts with reinforced protective toe caps.' },
      { key: 'runners', label: 'Runners', watermark: 'RUNNERS', description: 'Sculpted cushioning midsoles paired with breathable knit-mesh quarters.' },
      { key: 'trail', label: 'Trail', watermark: 'TRAIL', description: 'High-traction grip treads tuned for concrete and wet stone surfaces.' },
      { key: 'archive', label: 'Archive', watermark: 'ARCHIVE', description: 'Studio archive footwear collaborations and early prototype runs.' },
    ],
  },
];

export const SHELF_PRODUCTS: Record<'caps' | 'bags' | 'shoes', readonly ShelfProduct[]> = {
  shoes: [
    {
      id: 'shoe-slate-boot',
      dept: 'shoes',
      subCat: 'boots',
      name: 'Orbit Alpine Mid Boot',
      priceStr: '₦367,500',
      price: parseRailPrice('₦367,500'),
      imageUrl: '/assets/store/shoe-slate-boot.svg',
      story: 'Slate ice nubuck mid-cut hiker with Vibram-style lugged outsole.',
    },
    {
      id: 'shoe-tatum-orbit',
      dept: 'shoes',
      subCat: 'archive',
      name: 'Court Oxide High',
      priceStr: '₦292,500',
      price: parseRailPrice('₦292,500'),
      imageUrl: '/assets/store/shoe-tatum-orbit.png',
      story: 'Tumbled chalk leather hi-top with earth elephant panelling and red tread.',
    },
    {
      id: 'shoe-moss-boot',
      dept: 'shoes',
      subCat: 'boots',
      name: 'Talus Ridge Mid Boot',
      priceStr: '₦375,000',
      price: parseRailPrice('₦375,000'),
      imageUrl: '/assets/store/shoe-moss-boot.svg',
      story: 'Cypress green weather-sealed collar and reinforced mudguard construction.',
    },
    {
      id: 'shoe-jordan-stealth',
      dept: 'shoes',
      subCat: 'archive',
      name: 'Stealth Low Court',
      priceStr: '₦277,500',
      price: parseRailPrice('₦277,500'),
      imageUrl: '/assets/store/shoe-jordan-stealth.png',
      story: 'Matte pebbled onyx leather low-top atop a sculpted sail Air sole unit.',
    },
    {
      id: 'shoe-chalk-hiker',
      dept: 'shoes',
      subCat: 'boots',
      name: 'Summit Trail Hiker',
      priceStr: '₦345,000',
      price: parseRailPrice('₦345,000'),
      imageUrl: '/assets/store/shoe-chalk-hiker.svg',
      story: 'Bone technical ripstop upper with asphalt speed-lace hardware.',
    },
    {
      id: 'shoe-cobalt-runner',
      dept: 'shoes',
      subCat: 'runners',
      name: 'Aero Ice Runner',
      priceStr: '₦262,500',
      price: parseRailPrice('₦262,500'),
      imageUrl: '/assets/store/shoe-cobalt-runner.svg',
      story: 'Ice-cobalt breathable mesh quarter built on a carved trail midsole.',
    },
    {
      id: 'shoe-tatum-cement',
      dept: 'shoes',
      subCat: 'runners',
      name: 'Cement Studio Runner',
      priceStr: '₦247,500',
      price: parseRailPrice('₦247,500'),
      imageUrl: '/assets/store/shoe-tatum-cement.png',
      story: 'Stone grey suede overlays with engineered mesh venting and heel pull.',
    },
    {
      id: 'shoe-ochre-trail',
      dept: 'shoes',
      subCat: 'trail',
      name: 'Canyon Low Trail',
      priceStr: '₦285,000',
      price: parseRailPrice('₦285,000'),
      imageUrl: '/assets/store/shoe-ochre-trail.svg',
      story: 'Burnt ochre suede mudguard paired with multi-directional rubber lugs.',
    },
    {
      id: 'shoe-onyx-derby',
      dept: 'shoes',
      subCat: 'trail',
      name: 'Asphalt Studio Trail',
      priceStr: '₦315,000',
      price: parseRailPrice('₦315,000'),
      imageUrl: '/assets/store/shoe-onyx-derby.svg',
      story: 'Monochrome charcoal low runner designed for wet urban pavement.',
    },
    {
      id: 'shoe-summit-pro',
      dept: 'shoes',
      subCat: 'boots',
      name: 'Alpine Ridge Edition II',
      priceStr: '₦360,000',
      price: parseRailPrice('₦360,000'),
      imageUrl: '/assets/store/shoe-chalk-hiker.svg',
      story: 'Reinforced chalk alpine hiker with sealed welt and lugs.',
    },
    {
      id: 'shoe-glacier-trail',
      dept: 'shoes',
      subCat: 'runners',
      name: 'Glacier Low Runner',
      priceStr: '₦270,000',
      price: parseRailPrice('₦270,000'),
      imageUrl: '/assets/store/shoe-cobalt-runner.svg',
      story: 'Ice blue technical mesh trainer built on a sculpted midsole.',
    },
    {
      id: 'shoe-carbon-apex',
      dept: 'shoes',
      subCat: 'trail',
      name: 'Carbon Tech Low',
      priceStr: '₦322,500',
      price: parseRailPrice('₦322,500'),
      imageUrl: '/assets/store/shoe-ochre-trail.svg',
      story: 'High-abrasion trail outsole in warm ochre and charcoal nubuck.',
    },
  ],
  caps: [
    {
      id: 'cap-obsidian-6p',
      dept: 'caps',
      subCat: '6-panel',
      name: 'Slate Blue 6-Panel Cap',
      priceStr: '₦93,000',
      price: parseRailPrice('₦93,000'),
      imageUrl: '/assets/store/cap-obsidian-6p.svg',
      story: 'Brushed cotton twill 6-panel crown in slate blue with tonal X mark.',
    },
    {
      id: 'cap-ice-technical',
      dept: 'caps',
      subCat: 'technical',
      name: 'Ochre Trail 6-Panel Cap',
      priceStr: '₦102,000',
      price: parseRailPrice('₦102,000'),
      imageUrl: '/assets/store/cap-ice-technical.svg',
      story: 'Water-resistant burnt ochre micro-ripstop peg cap.',
    },
    {
      id: 'cap-chalk-twill',
      dept: 'caps',
      subCat: '6-panel',
      name: 'Cypress 6-Panel Cap',
      priceStr: '₦96,000',
      price: parseRailPrice('₦96,000'),
      imageUrl: '/assets/store/cap-chalk-twill.svg',
      story: 'Forest green technical canvas cap with curved visor.',
    },
    {
      id: 'cap-asphalt-beanie',
      dept: 'caps',
      subCat: 'technical',
      name: 'Charcoal Stealth Cap',
      priceStr: '₦99,000',
      price: parseRailPrice('₦99,000'),
      imageUrl: '/assets/store/cap-asphalt-beanie.svg',
      story: 'Matte asphalt weather-sealed cap with raised silver X crest.',
    },
    {
      id: 'cap-cypress-6p',
      dept: 'caps',
      subCat: 'beanies',
      name: 'Slate Ribbed Beanie',
      priceStr: '₦81,000',
      price: parseRailPrice('₦81,000'),
      imageUrl: '/assets/store/cap-cypress-6p.svg',
      story: 'Heavy-gauge slate blue waffle knit beanie with folded cuff.',
    },
    {
      id: 'cap-stone-bucket',
      dept: 'caps',
      subCat: 'beanies',
      name: 'Ochre Ribbed Watch Beanie',
      priceStr: '₦84,000',
      price: parseRailPrice('₦84,000'),
      imageUrl: '/assets/store/cap-stone-bucket.svg',
      story: 'Merino wool fisherman cuff beanie in burnt ochre.',
    },
    {
      id: 'cap-rust-5panel',
      dept: 'caps',
      subCat: 'archive',
      name: 'Chalk Lambswool Beanie',
      priceStr: '₦87,000',
      price: parseRailPrice('₦87,000'),
      imageUrl: '/assets/store/cap-rust-5panel.svg',
      story: 'Soft ecru waffle knit beanie finished with LINØX cuff label.',
    },
    {
      id: 'cap-ecru-beanie',
      dept: 'caps',
      subCat: 'beanies',
      name: 'Midnight Knit Beanie',
      priceStr: '₦81,000',
      price: parseRailPrice('₦81,000'),
      imageUrl: '/assets/store/cap-ecru-beanie.svg',
      story: 'Deep navy-charcoal ribbed cuff beanie engineered for winter.',
    },
    {
      id: 'cap-nylon-stealth',
      dept: 'caps',
      subCat: 'archive',
      name: 'Cypress Storm Cap',
      priceStr: '₦108,000',
      price: parseRailPrice('₦108,000'),
      imageUrl: '/assets/store/cap-nylon-stealth.svg',
      story: 'Taped-seam 3L forest nylon cap from the Showroom Archive.',
    },
    {
      id: 'cap-slate-shell-2',
      dept: 'caps',
      subCat: 'technical',
      name: 'Slate Technical Cap II',
      priceStr: '₦96,000',
      price: parseRailPrice('₦96,000'),
      imageUrl: '/assets/store/cap-obsidian-6p.svg',
      story: 'Water-shedding slate cotton-nylon peg cap with curved brim.',
    },
    {
      id: 'cap-moss-crest',
      dept: 'caps',
      subCat: '6-panel',
      name: 'Moss Crest 6-Panel',
      priceStr: '₦99,000',
      price: parseRailPrice('₦99,000'),
      imageUrl: '/assets/store/cap-chalk-twill.svg',
      story: 'Heavy brushed canvas cap in forest moss with tonal embroidery.',
    },
    {
      id: 'cap-charcoal-rib',
      dept: 'caps',
      subCat: 'beanies',
      name: 'Obsidian Knit Beanie',
      priceStr: '₦84,000',
      price: parseRailPrice('₦84,000'),
      imageUrl: '/assets/store/cap-ecru-beanie.svg',
      story: 'Ribbed midnight merino watch beanie with double fold cuff.',
    },
  ],
  bags: [
    {
      id: 'bag-obsidian-tote',
      dept: 'bags',
      subCat: 'totes',
      name: 'Slate Expedition Pack',
      priceStr: '₦322,500',
      price: parseRailPrice('₦322,500'),
      imageUrl: '/assets/store/bag-obsidian-tote.svg',
      story: 'Structured storm-flap alpine rucksack in weatherproof slate cordura.',
    },
    {
      id: 'bag-oxide-duffle',
      dept: 'bags',
      subCat: 'totes',
      name: 'Ochre Technical Pack',
      priceStr: '₦330,000',
      price: parseRailPrice('₦330,000'),
      imageUrl: '/assets/store/bag-oxide-duffle.svg',
      story: 'Burnt ochre mountain daypack with compression straps and alloy clips.',
    },
    {
      id: 'bag-cypress-tote',
      dept: 'bags',
      subCat: 'totes',
      name: 'Cypress Alpine Rucksack',
      priceStr: '₦315,000',
      price: parseRailPrice('₦315,000'),
      imageUrl: '/assets/store/bag-cypress-tote.svg',
      story: 'Forest green technical field pack with baffled front pockets.',
    },
    {
      id: 'bag-chalk-crossbody',
      dept: 'bags',
      subCat: 'archive',
      name: 'Chalk Ripstop Daypack',
      priceStr: '₦292,500',
      price: parseRailPrice('₦292,500'),
      imageUrl: '/assets/store/bag-chalk-crossbody.svg',
      story: 'Off-white lightweight ripstop pack with matte charcoal webbing.',
    },
    {
      id: 'bag-archive-duffle',
      dept: 'bags',
      subCat: 'duffles',
      name: 'Charcoal Weekender Duffel',
      priceStr: '₦397,500',
      price: parseRailPrice('₦397,500'),
      imageUrl: '/assets/store/bag-archive-duffle.svg',
      story: '40L slate charcoal expedition duffel with storm-sealed main zip.',
    },
    {
      id: 'bag-asphalt-tote',
      dept: 'bags',
      subCat: 'crossbody',
      name: 'Duo Showroom Canvas Totes',
      priceStr: '₦247,500',
      price: parseRailPrice('₦247,500'),
      imageUrl: '/assets/store/bag-asphalt-tote.svg',
      story: 'Heavy bonded cotton canvas shopper totes in Chalk & Navy.',
    },
    {
      id: 'bag-ice-tote',
      dept: 'bags',
      subCat: 'totes',
      name: 'Forest Trail Pack 32L',
      priceStr: '₦337,500',
      price: parseRailPrice('₦337,500'),
      imageUrl: '/assets/store/bag-ice-tote.svg',
      story: 'Structured deep green field backpack built for daily carry.',
    },
    {
      id: 'bag-cobalt-crossbody',
      dept: 'bags',
      subCat: 'archive',
      name: 'Cobalt Ridge Pack',
      priceStr: '₦345,000',
      price: parseRailPrice('₦345,000'),
      imageUrl: '/assets/store/bag-cobalt-crossbody.svg',
      story: 'Muted slate-blue canvas technical pack with dual compression straps.',
    },
    {
      id: 'bag-slate-sling',
      dept: 'bags',
      subCat: 'duffles',
      name: 'Ochre Cargo Duffel',
      priceStr: '₦412,500',
      price: parseRailPrice('₦412,500'),
      imageUrl: '/assets/store/bag-slate-sling.svg',
      story: 'Wide-barrel burnt ochre travel duffel with reinforced haul straps.',
    },
    {
      id: 'bag-pack-rust-pro',
      dept: 'bags',
      subCat: 'totes',
      name: 'Rust Expedition Pack II',
      priceStr: '₦337,500',
      price: parseRailPrice('₦337,500'),
      imageUrl: '/assets/store/bag-oxide-duffle.svg',
      story: 'Weather-sealed alpine daypack with reinforced utility loops.',
    },
    {
      id: 'bag-duffle-slate',
      dept: 'bags',
      subCat: 'duffles',
      name: 'Slate 40L Barrel Duffel',
      priceStr: '₦405,000',
      price: parseRailPrice('₦405,000'),
      imageUrl: '/assets/store/bag-archive-duffle.svg',
      story: 'Heavy cordura weekend barrel duffel in matte charcoal.',
    },
    {
      id: 'bag-tote-archive',
      dept: 'bags',
      subCat: 'crossbody',
      name: 'Archive Bonded Tote Set',
      priceStr: '₦262,500',
      price: parseRailPrice('₦262,500'),
      imageUrl: '/assets/store/bag-asphalt-tote.svg',
      story: 'Twin architectural canvas totes in washed chalk and navy.',
    },
  ],
};

export function flyShelfItemToBag(
  sourceEl: HTMLElement | null,
  targetEl: HTMLElement | null,
  imageUrl: string,
  blendMultiply?: boolean
): void {
  if (!sourceEl || !targetEl) return;
  const s = sourceEl.getBoundingClientRect();
  const t = targetEl.getBoundingClientRect();
  if (!s.width || !s.height) return;

  const clone = document.createElement('img');
  clone.src = imageUrl;
  clone.alt = '';
  const startW = Math.min(118, s.width * 0.72);
  const startH = Math.min(118, s.height * 0.72);
  Object.assign(clone.style, {
    position: 'fixed',
    left: `${s.left + (s.width - startW) / 2}px`,
    top: `${s.top + (s.height - startH) / 2}px`,
    width: `${startW}px`,
    height: `${startH}px`,
    objectFit: 'contain',
    borderRadius: '14px',
    pointerEvents: 'none',
    zIndex: '120',
    mixBlendMode: blendMultiply ? 'multiply' : 'normal',
    filter: 'drop-shadow(0 16px 26px rgba(22,26,28,0.22))',
    transition:
      'left .66s cubic-bezier(.22, 1, .36, 1), top .66s cubic-bezier(.16, 1, .3, 1), width .66s cubic-bezier(.22, 1, .36, 1), height .66s cubic-bezier(.22, 1, .36, 1), opacity .58s ease, transform .66s cubic-bezier(.22, 1, .36, 1)',
  });
  document.body.appendChild(clone);

  // Target the upper opening rim of the 3D bag icon!
  const endSize = 30;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      clone.style.left = `${t.left + t.width / 2 - endSize / 2}px`;
      clone.style.top = `${t.top + t.height * 0.34 - endSize / 2}px`;
      clone.style.width = `${endSize}px`;
      clone.style.height = `${endSize}px`;
      clone.style.opacity = '0.2';
      clone.style.transform = 'scale(0.55) rotate(-8deg)';
    });
  });

  setTimeout(() => clone.remove(), 700);
}
