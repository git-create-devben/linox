import { clampDiscountPct, formatMoney, MAX_PRODUCT_PRICE_NGN } from '@/lib/money';
import type { RailCategory, RailCategoryKey, RailItem, RunwayProduct } from '@/types/catalog';
import type { HomePageConfig } from '@/types/homepage';

/**
 * Bidirectional aliases between Runway campaign piece cutouts (`/assets/campaign/pieces/...`)
 * and Virtual Store rail cutouts (`/assets/drop/collection/campaign-...`).
 */
export const CAMPAIGN_IMAGE_ALIASES: Readonly<Record<string, readonly string[]>> = {
  '/assets/campaign/pieces/black-graphic-tee.webp': [
    '/assets/drop/collection/campaign-black-sunburst-tee.webp',
  ],
  '/assets/drop/collection/campaign-black-sunburst-tee.webp': [
    '/assets/campaign/pieces/black-graphic-tee.webp',
  ],
  '/assets/campaign/pieces/black-eyelet-jorts.webp': [
    '/assets/drop/collection/campaign-black-eyelet-jorts.webp',
  ],
  '/assets/drop/collection/campaign-black-eyelet-jorts.webp': [
    '/assets/campaign/pieces/black-eyelet-jorts.webp',
  ],
  '/assets/campaign/pieces/white-graphic-tank.webp': [
    '/assets/drop/collection/campaign-illustrated-rib-tank.webp',
  ],
  '/assets/drop/collection/campaign-illustrated-rib-tank.webp': [
    '/assets/campaign/pieces/white-graphic-tank.webp',
  ],
  '/assets/campaign/pieces/white-lx-tee.webp': [
    '/assets/drop/collection/campaign-white-sunburst-tee.webp',
  ],
  '/assets/drop/collection/campaign-white-sunburst-tee.webp': [
    '/assets/campaign/pieces/white-lx-tee.webp',
  ],
  '/assets/campaign/pieces/embellished-jeans.webp': [
    '/assets/drop/collection/campaign-embellished-wide-jeans.webp',
  ],
  '/assets/drop/collection/campaign-embellished-wide-jeans.webp': [
    '/assets/campaign/pieces/embellished-jeans.webp',
  ],
};

const TRACKSUIT_SHORT_IDS = new Set([
  'linox-tracksuit-black-crimson',
  'linox-tracksuit-black-white',
  'linox-tracksuit-blue-yellow',
  'linox-tracksuit-white-blue',
]);

const TRACKSUIT_LONG_IDS = new Set([
  'linox-tracksuit-rust-black',
  'linox-tracksuit-pine-black',
  'linox-tracksuit-black-reflective',
]);

/** Explicit canonical garment-name bridges where Runway and Store use slightly different wording. */
const NAME_EQUIVALENTS: Readonly<Record<string, string>> = {
  'classic carpenter jorts black neon': 'carpenter jorts classic edition',
  'carpenter jorts classic edition': 'carpenter jorts classic edition',
  'slash carpenter jorts ash grey': 'carpenter jorts slash edition',
  'carpenter jorts slash edition': 'carpenter jorts slash edition',
  'beyond the limit star tee pink': 'beyond the limit star tee',
  'beyond the limit star tee': 'beyond the limit star tee',
  'cartoon cap tee washed ash': 'beyond the limit cartoon cap tee',
  'beyond the limit cartoon cap tee': 'beyond the limit cartoon cap tee',
};

/** Parse raw Naira price input (`"₦8,000"`, `"₦8000"`, `"8000"`, `8000`) into a clamped number. */
export function parseNairaPrice(raw: string | number | undefined | null): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return 0;
    return Number(Math.max(0, Math.min(MAX_PRODUCT_PRICE_NGN, raw)).toFixed(2));
  }
  if (typeof raw !== 'string') return 0;
  const cleaned = raw.replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return 0;
  return Number(Math.max(0, Math.min(MAX_PRODUCT_PRICE_NGN, parsed)).toFixed(2));
}

function normalizeImageKey(url: string | undefined): string {
  if (!url) return '';
  return url.trim().split('?')[0].split('#')[0];
}

function expandImageAliases(url: string | undefined): string[] {
  const norm = normalizeImageKey(url);
  if (!norm) return [];
  const aliases = CAMPAIGN_IMAGE_ALIASES[norm] ?? [];
  return [norm, ...aliases];
}

function canonicalNameKey(name: string | undefined): string {
  if (!name) return '';
  const basic = name
    .toLowerCase()
    .replace(/\blin[øo]x\b/g, ' ')
    .replace(/["""'']/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return NAME_EQUIVALENTS[basic] ?? basic;
}

function railItemImageKeys(item: RailItem): Set<string> {
  const keys = new Set<string>();
  for (const url of expandImageAliases(item.imageUrl)) keys.add(url);
  for (const cw of item.colorways ?? []) {
    for (const url of expandImageAliases(cw.imageUrl)) keys.add(url);
  }
  return keys;
}

export interface RailMatch {
  categoryKey: RailCategoryKey;
  index: number;
  item: RailItem;
}

/** Find all rail items across categories matching a Runway product / target piece. */
export function findMatchingRailItems(
  target: { id?: string; name: string; image?: string },
  railCategories: Partial<Record<RailCategoryKey, RailCategory>>
): RailMatch[] {
  const matches: RailMatch[] = [];
  const seen = new Set<string>();
  const push = (categoryKey: RailCategoryKey, index: number, item: RailItem) => {
    const k = `${categoryKey}:${index}`;
    if (seen.has(k)) return;
    seen.add(k);
    matches.push({ categoryKey, index, item });
  };

  // 1. Tracksuit family mapping (New Arrivals <-> Tracksuits rail)
  if (target.id && (TRACKSUIT_SHORT_IDS.has(target.id) || TRACKSUIT_LONG_IDS.has(target.id))) {
    const re = TRACKSUIT_SHORT_IDS.has(target.id)
      ? /hooded short tracksuit/i
      : /technical long tracksuit/i;
    const trackItems = railCategories.tracksuits?.items ?? [];
    trackItems.forEach((item, index) => {
      if (re.test(item.name)) push('tracksuits', index, item);
    });
  }

  const targetImgs = new Set(expandImageAliases(target.image));
  const targetNameKey = canonicalNameKey(target.name);

  for (const [catKey, cat] of Object.entries(railCategories) as [RailCategoryKey, RailCategory | undefined][]) {
    if (!cat?.items) continue;
    cat.items.forEach((item, index) => {
      const itemImgs = railItemImageKeys(item);
      let imgMatched = false;
      for (const img of targetImgs) {
        if (itemImgs.has(img)) {
          imgMatched = true;
          break;
        }
      }
      if (imgMatched) {
        push(catKey, index, item);
        return;
      }
      if (targetNameKey && canonicalNameKey(item.name) === targetNameKey) {
        push(catKey, index, item);
      }
    });
  }

  return matches;
}

type NodeKind = 'runway' | 'rail' | 'shelf';
interface SyncNode {
  id: string;
  kind: NodeKind;
  price: number;
  prevPrice?: number;
  discountPct: number;
  prevDiscountPct?: number;
  isNew: boolean;
  prevIsNew?: boolean;
  apply: (price: number) => void;
  applyDiscount: (discountPct: number) => void;
  applyIsNew: (isNew: boolean) => void;
}

function buildUnionFind(size: number) {
  const parent = Array.from({ length: size }, (_, i) => i);
  const find = (x: number): number => {
    let cur = x;
    while (parent[cur] !== cur) {
      parent[cur] = parent[parent[cur]];
      cur = parent[cur];
    }
    return cur;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  return { find, union };
}

function resolveGroupPrice(members: SyncNode[], hasPrevious: boolean): number | null {
  if (members.length < 2) return null;

  if (hasPrevious) {
    const changed = members.filter(
      (m) => m.prevPrice !== undefined && Math.abs(m.price - m.prevPrice) > 0.001
    );
    if (changed.length > 0) {
      // Prefer a non-zero changed price if multiple members were edited simultaneously.
      const positiveChanged = changed.filter((m) => m.price > 0);
      return (positiveChanged[0] ?? changed[0]).price;
    }
  }

  const positive = members.filter((m) => m.price > 0);
  if (positive.length > 0 && positive.length < members.length) {
    // Propagate positive price to unpriced (₦0) linked counterparts.
    return positive[0].price;
  }

  return null;
}

function resolveGroupDiscount(members: SyncNode[], hasPrevious: boolean): number | null {
  if (members.length < 2) return null;

  if (hasPrevious) {
    const changed = members.filter(
      (m) => m.prevDiscountPct !== undefined && m.discountPct !== m.prevDiscountPct
    );
    if (changed.length > 0) {
      const positiveChanged = changed.filter((m) => m.discountPct > 0);
      return (positiveChanged[0] ?? changed[0]).discountPct;
    }
  }

  const positive = members.filter((m) => m.discountPct > 0);
  if (positive.length > 0 && positive.length < members.length) {
    return positive[0].discountPct;
  }

  return null;
}

function setOptionalDiscount<T extends { discountPct?: number }>(target: T, pct: number): void {
  const clean = clampDiscountPct(pct);
  if (clean > 0) target.discountPct = clean;
  else delete target.discountPct;
}

function setOptionalIsNew<T extends { isNew?: boolean }>(target: T, isNew: boolean): void {
  if (isNew) target.isNew = true;
  else delete target.isNew;
}

function resolveGroupIsNew(members: SyncNode[], hasPrevious: boolean): boolean | null {
  if (members.length < 2) return null;
  if (hasPrevious) {
    const changed = members.filter(
      (m) => m.prevIsNew !== undefined && m.isNew !== m.prevIsNew
    );
    if (changed.length > 0) {
      const enabled = changed.find((m) => m.isNew);
      return enabled ? true : changed[0].isNew;
    }
  }
  const hasTrue = members.some((m) => m.isNew);
  const hasFalse = members.some((m) => !m.isNew);
  if (hasTrue && hasFalse) return true;
  return null;
}

function syncTracksuitFamily(
  runwayProducts: Record<string, RunwayProduct>,
  railCategories: Record<RailCategoryKey, RailCategory>,
  previous?: HomePageConfig | null
) {
  const families: Array<{ ids: Set<string>; re: RegExp }> = [
    { ids: TRACKSUIT_SHORT_IDS, re: /hooded short tracksuit/i },
    { ids: TRACKSUIT_LONG_IDS, re: /technical long tracksuit/i },
  ];

  const trackItems = railCategories.tracksuits?.items ?? [];
  const prevTrackItems = previous?.railCategories?.tracksuits?.items ?? [];

  for (const fam of families) {
    const railIdx = trackItems.findIndex((it) => fam.re.test(it.name));
    const railItem = railIdx >= 0 ? trackItems[railIdx] : undefined;
    const prevRailItem =
      previous && railIdx >= 0
        ? prevTrackItems.find((it) => fam.re.test(it.name)) ?? prevTrackItems[railIdx]
        : undefined;

    const railPrice = railItem ? parseNairaPrice(railItem.price) : undefined;
    const prevRailPrice = prevRailItem ? parseNairaPrice(prevRailItem.price) : undefined;
    const railChanged =
      railPrice !== undefined &&
      prevRailPrice !== undefined &&
      Math.abs(railPrice - prevRailPrice) > 0.001;

    const railDiscount = railItem ? clampDiscountPct(railItem.discountPct) : undefined;
    const prevRailDiscount = prevRailItem ? clampDiscountPct(prevRailItem.discountPct) : undefined;
    const railDiscountChanged =
      railDiscount !== undefined &&
      prevRailDiscount !== undefined &&
      railDiscount !== prevRailDiscount;

    const matchedRunway = Object.values(runwayProducts).filter((p) => fam.ids.has(p.id));
    if (matchedRunway.length === 0 && !railItem) continue;

    if (railDiscountChanged && railDiscount !== undefined) {
      for (const prod of matchedRunway) {
        setOptionalDiscount(prod, railDiscount);
      }
    } else if (railItem && railDiscount !== undefined && railDiscount > 0) {
      for (const prod of matchedRunway) {
        if (!clampDiscountPct(prod.discountPct)) setOptionalDiscount(prod, railDiscount);
      }
    } else if (previous && railItem) {
      const changedRunwayDiscount = matchedRunway.find((prod) => {
        const prevD = clampDiscountPct(previous.runwayProducts[prod.id]?.discountPct);
        return clampDiscountPct(prod.discountPct) !== prevD;
      });
      if (changedRunwayDiscount) {
        setOptionalDiscount(railItem, clampDiscountPct(changedRunwayDiscount.discountPct));
      }
    }

    const railIsNew = railItem ? Boolean(railItem.isNew) : undefined;
    const prevRailIsNew = prevRailItem ? Boolean(prevRailItem.isNew) : undefined;
    const railIsNewChanged =
      railIsNew !== undefined && prevRailIsNew !== undefined && railIsNew !== prevRailIsNew;
    if (railIsNewChanged && railIsNew !== undefined) {
      for (const prod of matchedRunway) {
        setOptionalIsNew(prod, railIsNew);
      }
    } else if (previous && railItem) {
      const changedRunwayIsNew = matchedRunway.find((prod) => {
        const prevN = Boolean(previous.runwayProducts[prod.id]?.isNew);
        return Boolean(prod.isNew) !== prevN;
      });
      if (changedRunwayIsNew) {
        setOptionalIsNew(railItem, Boolean(changedRunwayIsNew.isNew));
      }
    }

    if (railChanged && railPrice !== undefined) {
      for (const prod of matchedRunway) {
        prod.price = railPrice;
        prod.priceStr = formatMoney(railPrice);
      }
      continue;
    }

    if (railItem && railPrice !== undefined) {
      if (railPrice > 0) {
        // Fill only unpriced (₦0) colorway entries; preserve explicit distinct colorway overrides.
        for (const prod of matchedRunway) {
          if (prod.price <= 0) {
            prod.price = railPrice;
            prod.priceStr = formatMoney(railPrice);
          }
        }
      } else if (previous) {
        const changedRunway = matchedRunway.find((prod) => {
          const prevP = previous.runwayProducts[prod.id]?.price;
          return prevP !== undefined && Math.abs(prod.price - prevP) > 0.001 && prod.price > 0;
        });
        if (changedRunway) {
          railItem.price = formatMoney(changedRunway.price);
        }
      }
    }
  }
}

/**
 * Synchronize garment prices across `railCategories` (including duplicate Jorts/Trousers entries),
 * `runwayProducts` (campaign look pins + New Arrivals tracksuits), and `shelfProducts`.
 * Also normalizes all rail price strings to `formatMoney(...)` (e.g. `"₦8000"` -> `"₦8,000"`).
 */
export function syncHomePagePrices(
  next: HomePageConfig,
  previous?: HomePageConfig | null
): HomePageConfig {
  const runwayProducts: Record<string, RunwayProduct> = Object.fromEntries(
    Object.entries(next.runwayProducts).map(([id, prod]) => [id, { ...prod }])
  );
  const railCategories = Object.fromEntries(
    Object.entries(next.railCategories).map(([key, cat]) => [
      key,
      {
        ...cat,
        items: cat.items.map((it) => ({
          ...it,
          price: formatMoney(parseNairaPrice(it.price)),
        })),
      },
    ])
  ) as Record<RailCategoryKey, RailCategory>;
  const shelfProducts: HomePageConfig['shelfProducts'] = {
    caps: next.shelfProducts.caps.map((it) => ({ ...it })),
    bags: next.shelfProducts.bags.map((it) => ({ ...it })),
    shoes: next.shelfProducts.shoes.map((it) => ({ ...it })),
  };

  // First handle New Arrivals Tracksuits <-> railCategories.tracksuits cleanly
  syncTracksuitFamily(runwayProducts, railCategories, previous);

  const nodes: SyncNode[] = [];
  const imgBuckets = new Map<string, number[]>();
  const nameBuckets = new Map<string, number[]>();

  const registerKey = (map: Map<string, number[]>, key: string, idx: number) => {
    if (!key) return;
    const arr = map.get(key);
    if (arr) arr.push(idx);
    else map.set(key, [idx]);
  };

  // Register rail items (excluding tracksuits which are handled above to preserve colorway overrides)
  for (const [catKey, cat] of Object.entries(railCategories) as [RailCategoryKey, RailCategory][]) {
    if (catKey === 'tracksuits') continue;
    cat.items.forEach((item, i) => {
      const prevItems = previous?.railCategories?.[catKey]?.items;
      const prevMatch = prevItems
        ? prevItems.find(
            (pit) =>
              (item.imageUrl && normalizeImageKey(pit.imageUrl) === normalizeImageKey(item.imageUrl)) ||
              pit.name === item.name
          )
        : undefined;
      const nodeIdx = nodes.length;
      nodes.push({
        id: `rail:${catKey}:${i}`,
        kind: 'rail',
        price: parseNairaPrice(item.price),
        prevPrice: prevMatch ? parseNairaPrice(prevMatch.price) : undefined,
        discountPct: clampDiscountPct(item.discountPct),
        prevDiscountPct: prevMatch ? clampDiscountPct(prevMatch.discountPct) : undefined,
        isNew: Boolean(item.isNew),
        prevIsNew: prevMatch ? Boolean(prevMatch.isNew) : undefined,
        apply: (price) => {
          item.price = formatMoney(price);
        },
        applyDiscount: (pct) => setOptionalDiscount(item, pct),
        applyIsNew: (flag) => setOptionalIsNew(item, flag),
      });
      for (const img of railItemImageKeys(item)) registerKey(imgBuckets, img, nodeIdx);
      registerKey(nameBuckets, canonicalNameKey(item.name), nodeIdx);
    });
  }

  // Register runway products (excluding tracksuits handled above)
  for (const prod of Object.values(runwayProducts)) {
    if (TRACKSUIT_SHORT_IDS.has(prod.id) || TRACKSUIT_LONG_IDS.has(prod.id)) continue;
    const prevProd = previous?.runwayProducts?.[prod.id];
    const nodeIdx = nodes.length;
    nodes.push({
      id: `runway:${prod.id}`,
      kind: 'runway',
      price: parseNairaPrice(prod.price),
      prevPrice: prevProd ? parseNairaPrice(prevProd.price) : undefined,
      discountPct: clampDiscountPct(prod.discountPct),
      prevDiscountPct: prevProd ? clampDiscountPct(prevProd.discountPct) : undefined,
      isNew: Boolean(prod.isNew),
      prevIsNew: prevProd ? Boolean(prevProd.isNew) : undefined,
      apply: (price) => {
        prod.price = price;
        prod.priceStr = formatMoney(price);
      },
      applyDiscount: (pct) => setOptionalDiscount(prod, pct),
      applyIsNew: (flag) => setOptionalIsNew(prod, flag),
    });
    for (const img of expandImageAliases(prod.image)) registerKey(imgBuckets, img, nodeIdx);
    registerKey(nameBuckets, canonicalNameKey(prod.name), nodeIdx);
  }

  // Register shelf products (Caps/Bags/Shoes) linked by imageUrl or canonical name
  for (const dept of ['caps', 'bags', 'shoes'] as const) {
    shelfProducts[dept].forEach((item, i) => {
      const prevItem = previous?.shelfProducts?.[dept]?.find((p) => p.id === item.id);
      const nodeIdx = nodes.length;
      nodes.push({
        id: `shelf:${dept}:${i}`,
        kind: 'shelf',
        price: parseNairaPrice(item.price),
        prevPrice: prevItem ? parseNairaPrice(prevItem.price) : undefined,
        discountPct: clampDiscountPct(item.discountPct),
        prevDiscountPct: prevItem ? clampDiscountPct(prevItem.discountPct) : undefined,
        isNew: Boolean(item.isNew),
        prevIsNew: prevItem ? Boolean(prevItem.isNew) : undefined,
        apply: (price) => {
          item.price = price;
          item.priceStr = formatMoney(price);
        },
        applyDiscount: (pct) => setOptionalDiscount(item, pct),
        applyIsNew: (flag) => setOptionalIsNew(item, flag),
      });
      for (const img of expandImageAliases(item.imageUrl)) registerKey(imgBuckets, img, nodeIdx);
      registerKey(nameBuckets, canonicalNameKey(item.name), nodeIdx);
    });
  }

  const uf = buildUnionFind(nodes.length);
  for (const group of imgBuckets.values()) {
    for (let i = 1; i < group.length; i++) uf.union(group[0], group[i]);
  }
  for (const group of nameBuckets.values()) {
    for (let i = 1; i < group.length; i++) uf.union(group[0], group[i]);
  }

  const components = new Map<number, SyncNode[]>();
  nodes.forEach((node, idx) => {
    const root = uf.find(idx);
    const list = components.get(root);
    if (list) list.push(node);
    else components.set(root, [node]);
  });

  const hasPrevious = Boolean(previous);
  for (const members of components.values()) {
    const winner = resolveGroupPrice(members, hasPrevious);
    if (winner !== null) {
      for (const member of members) {
        member.apply(winner);
      }
    }
    const winnerDiscount = resolveGroupDiscount(members, hasPrevious);
    if (winnerDiscount !== null) {
      for (const member of members) {
        member.applyDiscount(winnerDiscount);
      }
    }
    const winnerIsNew = resolveGroupIsNew(members, hasPrevious);
    if (winnerIsNew !== null) {
      for (const member of members) {
        member.applyIsNew(winnerIsNew);
      }
    }
  }

  return {
    ...next,
    runwayProducts,
    railCategories,
    shelfProducts,
  };
}
