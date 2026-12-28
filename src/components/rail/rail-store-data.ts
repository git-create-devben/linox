import type { RailCategoryKey, RailColorVariant, RunwayVariant } from '@/types/catalog';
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

export const SHELF_DEPT_SIZES: Record<'caps' | 'bags' | 'shoes', readonly string[]> = {
  caps: ['S/M', 'M/L', 'OS'],
  bags: ['24L', '32L', 'OS'],
  shoes: ['40', '41', '42', '43', '44'],
};

export interface ShelfProduct {
  id: string;
  dept: 'caps' | 'bags' | 'shoes';
  subCat: string;
  name: string;
  priceStr: string;
  price: number;
  imageUrl: string;
  images?: string[];
  colorways?: readonly RailColorVariant[];
  sizes?: string[];
  isNew?: boolean;
  blendMultiply?: boolean;
  story: string;
  soldOut?: boolean;
  discountPct?: number;
  availablePieces?: number;
  availableSizes?: string[];
  archived?: boolean;
  /** Set only on pieces placed here from the Runway list; the bag adds them by variant. */
  variants?: RunwayVariant[];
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
                  : 'Architectural cropped bombers, varsity wool shells, and storm parkas.',
    })),
  },
  {
    key: 'caps',
    label: 'Caps',
    viewMode: 'shelf',
    sizes: ['S/M', 'M/L', 'OS'],
    subTabs: [
      { key: 'all', label: 'All Caps', watermark: 'CAPS', description: 'Twelve signature LINØX headwear silhouettes across cadet caps, buckets, beanies, and technical visors.' },
      { key: 'cadet', label: 'Cadet & Flat', watermark: 'CADET', description: 'Structured flat-top military cadet caps, belted leather peaks, and burnished flat caps.' },
      { key: 'buckets', label: 'Buckets', watermark: 'BUCKETS', description: 'Heavyweight cotton twill and brushed bucket hats with LX crest and Spencerian calligraphy.' },
      { key: 'beanies', label: 'Beanies', watermark: 'BEANIES', description: 'Distressed ribbed knits, marbled waffle skullcaps, and matte cuffless jersey skullcaps.' },
      { key: 'technical', label: 'Visors & Tech', watermark: 'TECH CAP', description: 'Five-colorway structured sun visors and architectural technical balaclava hoods.' },
    ],
  },
  /* Bags and Shoes hidden for now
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
  */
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
      id: 'cap-moss-crest',
      dept: 'caps',
      subCat: 'cadet',
      name: 'LINØX Calligraphy Cadet Cap',
      priceStr: '₦95,000',
      price: parseRailPrice('₦95,000'),
      imageUrl: '/assets/drop/caps/linox-plaid-calligraphy-cadet-cap.webp',
      colorways: [
        {
          key: 'plaid-gold',
          label: 'Plaid / Gold',
          swatch: '#7D6548',
          imageUrl: '/assets/drop/caps/linox-plaid-calligraphy-cadet-cap.webp',
        },
        {
          key: 'jet-black',
          label: 'Jet Black',
          swatch: '#16181A',
          imageUrl: '/assets/drop/caps/linox-black-calligraphy-cadet-cap.webp',
        },
        {
          key: 'navy-plaid',
          label: 'Navy Plaid',
          swatch: '#233348',
          imageUrl: '/assets/drop/caps/linox-navy-plaid-calligraphy-cadet-cap.webp',
        },
      ],
      story: 'Structured flat-top military cadet cap embroidered with ornate Spencerian Linøx calligraphy across Earth Plaid, Jet Black, and Midnight Navy Plaid.',
    },
    {
      id: 'cap-obsidian-6p',
      dept: 'caps',
      subCat: 'cadet',
      name: 'LINØX Camo Studded Cadet Cap',
      priceStr: '₦93,000',
      price: parseRailPrice('₦93,000'),
      imageUrl: '/assets/drop/caps/linox-camo-studded-cadet-cap.webp',
      colorways: [
        {
          key: 'woodland-camo',
          label: 'Woodland Camo',
          swatch: '#4F5841',
          imageUrl: '/assets/drop/caps/linox-camo-studded-cadet-cap.webp',
        },
        {
          key: 'arctic-camo',
          label: 'Arctic Camo',
          swatch: '#7A838A',
          imageUrl: '/assets/drop/caps/linox-camo-cadet-arctic.webp',
        },
        {
          key: 'desert-camo',
          label: 'Desert Sand',
          swatch: '#B59D79',
          imageUrl: '/assets/drop/caps/linox-camo-cadet-desert.webp',
        },
      ],
      story: 'Distressed camo flat-top military cadet cap with visor eyelets, twin side buckles, and embroidered starburst LX crest across Woodland, Arctic, and Desert Sand.',
    },
    {
      id: 'cap-chalk-twill',
      dept: 'caps',
      subCat: 'cadet',
      name: 'LINØX Leather Cadet Cap',
      priceStr: '₦115,000',
      price: parseRailPrice('₦115,000'),
      imageUrl: '/assets/drop/caps/linox-mahogany-leather-cadet-cap.webp',
      colorways: [
        {
          key: 'mahogany-smooth',
          label: 'Mahogany',
          swatch: '#4B251B',
          imageUrl: '/assets/drop/caps/linox-mahogany-leather-cadet-cap.webp',
        },
        {
          key: 'obsidian-black',
          label: 'Jet Black',
          swatch: '#161719',
          imageUrl: '/assets/drop/caps/linox-leather-cadet-black.webp',
        },
        {
          key: 'espresso-belted',
          label: 'Espresso Belted',
          swatch: '#382218',
          imageUrl: '/assets/drop/caps/linox-espresso-belted-leather-cadet-cap.webp',
        },
      ],
      story: 'Full-grain leather flat-top military cadet cap in smooth mahogany, obsidian black with LX shield crest, or pebbled espresso with buckled front belt.',
    },
    {
      id: 'cap-oxblood-flat',
      dept: 'caps',
      subCat: 'cadet',
      name: 'LINØX Leather Flat Cap',
      priceStr: '₦112,000',
      price: parseRailPrice('₦112,000'),
      imageUrl: '/assets/drop/caps/linox-oxblood-leather-flat-cap.webp',
      colorways: [
        {
          key: 'oxblood',
          label: 'Oxblood',
          swatch: '#5A1E1B',
          imageUrl: '/assets/drop/caps/linox-oxblood-leather-flat-cap.webp',
        },
        {
          key: 'obsidian-black',
          label: 'Jet Black',
          swatch: '#18191B',
          imageUrl: '/assets/drop/caps/linox-flat-cap-black.webp',
        },
        {
          key: 'cognac-tan',
          label: 'Cognac Tan',
          swatch: '#8F5328',
          imageUrl: '/assets/drop/caps/linox-flat-cap-cognac.webp',
        },
      ],
      story: 'Burnished full-grain leather driving flat cap with contrast stitched crown panels and gunmetal Gothic LX side pin in Oxblood, Jet Black, and Cognac Tan.',
    },
    {
      id: 'cap-ice-technical',
      dept: 'caps',
      subCat: 'buckets',
      name: 'LINØX Starburst Twill Bucket Hat',
      priceStr: '₦102,000',
      price: parseRailPrice('₦102,000'),
      imageUrl: '/assets/drop/caps/linox-olive-twill-bucket-hat.webp',
      colorways: [
        {
          key: 'forest-olive',
          label: 'Forest Olive',
          swatch: '#3E4A35',
          imageUrl: '/assets/drop/caps/linox-olive-twill-bucket-hat.webp',
        },
        {
          key: 'jet-black',
          label: 'Jet Black',
          swatch: '#181A1C',
          imageUrl: '/assets/drop/caps/linox-starburst-bucket-black.webp',
        },
        {
          key: 'sand-khaki',
          label: 'Sand Khaki',
          swatch: '#C4B294',
          imageUrl: '/assets/drop/caps/linox-starburst-bucket-sand.webp',
        },
      ],
      story: 'Heavyweight cotton twill bucket hat with stitched brim and embroidered starburst LX crest in Forest Olive, Jet Black, and Sand Khaki.',
    },
    {
      id: 'cap-white-bucket',
      dept: 'caps',
      subCat: 'buckets',
      name: 'LINØX Gothic LX Bucket Hat',
      priceStr: '₦98,000',
      price: parseRailPrice('₦98,000'),
      imageUrl: '/assets/drop/caps/linox-white-cotton-bucket-hat.webp',
      colorways: [
        {
          key: 'chalk-white',
          label: 'Chalk White',
          swatch: '#F1EFEA',
          imageUrl: '/assets/drop/caps/linox-white-cotton-bucket-hat.webp',
        },
        {
          key: 'jet-black',
          label: 'Jet Black',
          swatch: '#1A1C1E',
          imageUrl: '/assets/drop/caps/linox-gothic-bucket-black.webp',
        },
        {
          key: 'slate-blue',
          label: 'Slate Blue',
          swatch: '#5E7488',
          imageUrl: '/assets/drop/caps/linox-gothic-bucket-slate.webp',
        },
      ],
      story: 'Crisp heavyweight cotton twill bucket hat finished with raised Gothic LX embroidery and woven LINØX brim tab in Chalk White, Jet Black, and Slate Blue.',
    },
    {
      id: 'cap-charcoal-rib',
      dept: 'caps',
      subCat: 'buckets',
      name: 'LINØX Calligraphy Bucket Hat',
      priceStr: '₦98,000',
      price: parseRailPrice('₦98,000'),
      imageUrl: '/assets/drop/caps/linox-espresso-calligraphy-bucket-hat.webp',
      colorways: [
        {
          key: 'espresso-gold',
          label: 'Espresso / Gold',
          swatch: '#3A2922',
          imageUrl: '/assets/drop/caps/linox-espresso-calligraphy-bucket-hat.webp',
        },
        {
          key: 'jet-black-gold',
          label: 'Jet Black / Gold',
          swatch: '#16181A',
          imageUrl: '/assets/drop/caps/linox-calligraphy-bucket-black.webp',
        },
        {
          key: 'midnight-navy',
          label: 'Midnight Navy',
          swatch: '#1D2B44',
          imageUrl: '/assets/drop/caps/linox-calligraphy-bucket-navy.webp',
        },
      ],
      story: 'Brushed cotton twill bucket hat centered with champagne-gold Spencerian Linøx script in Espresso, Jet Black, and Midnight Navy.',
    },
    {
      id: 'cap-sun-visor',
      dept: 'caps',
      subCat: 'technical',
      name: 'LINØX Sun Visor',
      priceStr: '₦65,000',
      price: parseRailPrice('₦65,000'),
      imageUrl: '/assets/drop/caps/linox-visor-cream-black.webp',
      colorways: [
        {
          key: 'cream-black',
          label: 'Cream / Black',
          swatch: '#EAE3D2',
          imageUrl: '/assets/drop/caps/linox-visor-cream-black.webp',
        },
        {
          key: 'digital-camo',
          label: 'Digital Camo',
          swatch: '#6B7872',
          imageUrl: '/assets/drop/caps/linox-visor-digital-camo.webp',
        },
        {
          key: 'crimson-cream',
          label: 'Crimson / Cream',
          swatch: '#B31B24',
          imageUrl: '/assets/drop/caps/linox-visor-crimson-cream.webp',
        },
        {
          key: 'hot-pink',
          label: 'Hot Pink',
          swatch: '#F02E8A',
          imageUrl: '/assets/drop/caps/linox-visor-hot-pink.webp',
        },
        {
          key: 'solar-orange',
          label: 'Solar Orange',
          swatch: '#F25C19',
          imageUrl: '/assets/drop/caps/linox-visor-solar-orange.webp',
        },
      ],
      story: 'Structured cotton twill open-top sun visor finished with raised embroidered LINØX wordmark across five studio colorways.',
    },
    {
      id: 'cap-asphalt-beanie',
      dept: 'caps',
      subCat: 'beanies',
      name: 'LINØX Distressed Ribbed Beanie',
      priceStr: '₦84,000',
      price: parseRailPrice('₦84,000'),
      imageUrl: '/assets/drop/caps/linox-distressed-rib-beanie.webp',
      colorways: [
        {
          key: 'jet-black',
          label: 'Jet Black',
          swatch: '#181A1C',
          imageUrl: '/assets/drop/caps/linox-distressed-rib-beanie.webp',
        },
        {
          key: 'washed-charcoal',
          label: 'Charcoal',
          swatch: '#4C5056',
          imageUrl: '/assets/drop/caps/linox-distressed-beanie-charcoal.webp',
        },
        {
          key: 'oxblood-burgundy',
          label: 'Oxblood',
          swatch: '#6E1D25',
          imageUrl: '/assets/drop/caps/linox-distressed-beanie-oxblood.webp',
        },
      ],
      story: 'Heavyweight ribbed knit beanie with intentional distressing and woven LINØX cuff patch in Jet Black, Washed Charcoal, and Oxblood.',
    },
    {
      id: 'cap-cypress-6p',
      dept: 'caps',
      subCat: 'beanies',
      name: 'LINØX Marbled Knit Skullcap',
      priceStr: '₦84,000',
      price: parseRailPrice('₦84,000'),
      imageUrl: '/assets/drop/caps/linox-solar-marbled-skullcap.webp',
      colorways: [
        {
          key: 'solar-rust',
          label: 'Solar Rust',
          swatch: '#C88A2B',
          imageUrl: '/assets/drop/caps/linox-solar-marbled-skullcap.webp',
        },
        {
          key: 'glacier-blue',
          label: 'Glacier Ice',
          swatch: '#4E82B4',
          imageUrl: '/assets/drop/caps/linox-marbled-skullcap-glacier.webp',
        },
        {
          key: 'crimson-ember',
          label: 'Crimson Ember',
          swatch: '#A4232A',
          imageUrl: '/assets/drop/caps/linox-marbled-skullcap-crimson.webp',
        },
      ],
      story: 'Marbled waffle-knit skullcap finished with crisp white embroidered LINØX script across Solar Rust, Glacier Ice, and Crimson Ember.',
    },
    {
      id: 'cap-black-skullcap',
      dept: 'caps',
      subCat: 'beanies',
      name: 'LINØX Technical Skullcap',
      priceStr: '₦78,000',
      price: parseRailPrice('₦78,000'),
      imageUrl: '/assets/drop/caps/linox-black-calligraphy-skullcap.webp',
      colorways: [
        {
          key: 'calligraphy-script',
          label: 'Black Script',
          swatch: '#141618',
          imageUrl: '/assets/drop/caps/linox-black-calligraphy-skullcap.webp',
        },
        {
          key: 'ash-grey',
          label: 'Ash Grey',
          swatch: '#9FA4AA',
          imageUrl: '/assets/drop/caps/linox-skullcap-ash-grey.webp',
        },
        {
          key: 'minimal-mark',
          label: 'Black Minimal',
          swatch: '#2D3136',
          imageUrl: '/assets/drop/caps/linox-black-minimal-skullcap.webp',
        },
      ],
      story: 'Cuffless technical jersey skullcap available in Black Calligraphy, Ash Grey Calligraphy, and Black Minimal LINØX micro-mark.',
    },
    {
      id: 'cap-tech-balaclava',
      dept: 'caps',
      subCat: 'technical',
      name: 'LINØX Technical Balaclava Hood',
      priceStr: '₦92,000',
      price: parseRailPrice('₦92,000'),
      imageUrl: '/assets/drop/caps/linox-black-technical-balaclava.webp',
      colorways: [
        {
          key: 'obsidian-black',
          label: 'Obsidian Black',
          swatch: '#121315',
          imageUrl: '/assets/drop/caps/linox-black-technical-balaclava.webp',
        },
        {
          key: 'ash-slate',
          label: 'Ash Slate',
          swatch: '#575C63',
          imageUrl: '/assets/drop/caps/linox-balaclava-slate.webp',
        },
        {
          key: 'forest-olive',
          label: 'Forest Olive',
          swatch: '#36432F',
          imageUrl: '/assets/drop/caps/linox-balaclava-olive.webp',
        },
      ],
      story: 'Architectural heavyweight jersey balaclava hood with built-in face gaiter and silver-white Spencerian Linøx collar embroidery in Obsidian Black, Ash Slate, and Forest Olive.',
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
