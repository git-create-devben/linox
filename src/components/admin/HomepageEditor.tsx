'use client';

import React, { useMemo, useState } from 'react';
import { clampDiscountPct, formatMoney, getDiscountedPrice } from '@/lib/money';
import { parseNairaPrice } from '@/lib/catalog-price-sync';
import {
  AVAILABLE_PIECES_PRESETS,
  DISCOUNT_PRESETS,
  isItemSoldOut,
  MAX_AVAILABLE_PIECES,
  normalizeAvailablePieces,
  normalizeAvailableSizes,
} from '@/lib/product-availability';
import {
  SHELF_DEPT_SIZES,
  STORE_DEPARTMENTS,
  type ShelfProduct,
} from '@/components/rail/rail-store-data';
import { useAuth } from '@/context/AuthContext';
import { adminFetch } from '@/lib/admin-client';
import type { RailCategoryKey, RailItem, RunwayLook, RunwayProduct } from '@/types/catalog';
import type { HomePageConfig } from '@/types/homepage';

export type HomepageEditorSection = 'pricing' | 'looks' | 'copy';
type CatalogSource = 'rail' | 'shelf' | 'runway';
type PriceFilter = 'all' | 'priced' | 'discounted' | 'unpriced' | 'soldout' | 'archived';
type ShelfDept = 'caps' | 'bags' | 'shoes';
type RailFilterKey = 'all' | RailCategoryKey;

const RAIL_SIZES = ['S', 'M', 'L', 'XL'] as const;

interface HomepageEditorProps {
  section: HomepageEditorSection;
  draft: HomePageConfig;
  updateDraft: (updater: (prev: HomePageConfig) => HomePageConfig) => void;
  saving: boolean;
  resetting: boolean;
  onReset: () => void;
  onNotify: (msg: string) => void;
}

const RAIL_TAB_ORDER: readonly { key: RailCategoryKey; label: string }[] = [
  { key: 'shirts', label: 'Shirts' },
  { key: 'trousers', label: 'Trousers' },
  { key: 'jorts', label: 'Jorts' },
  { key: 'hoodies', label: 'Hoodies' },
  { key: 'tracksuits', label: 'Tracksuits' },
  { key: 'outerwear', label: 'Outerwear' },
  { key: 'archive', label: 'Archive' },
];

const SHELF_LABELS: Record<ShelfDept, string> = {
  caps: 'Caps',
  bags: 'Bags (Hidden)',
  shoes: 'Shoes (Hidden)',
};

function buildRunwaySizes(preset: 'apparel' | 'shoes'): {
  legend: string;
  sizes: string[];
} {
  if (preset === 'shoes') {
    return { legend: 'Shoe size', sizes: ['40', '41', '42', '43', '44', '45', '46'] };
  }
  return { legend: 'Size', sizes: ['S', 'M', 'L', 'XL'] };
}

function makeUniqueRunwayId(name: string, existing: Record<string, RunwayProduct>): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 28) || 'runway-piece';
  let candidate = base;
  let counter = 2;
  while (existing[candidate]) {
    candidate = `${base}-${counter}`;
    counter += 1;
  }
  return candidate;
}

function makeVariantsForSizes(sizes: string[]) {
  const baseId = Date.now() * 100;
  return sizes.map((sz, idx) => ({
    id: baseId + idx,
    a: true,
    o: [sz],
  }));
}

function matchesPriceFilter(
  entry: {
    price: number;
    soldOut: boolean;
    discountPct: number;
    archived: boolean;
  },
  filter: PriceFilter
): boolean {
  if (filter === 'archived') return entry.archived;
  if (filter === 'all') return true;
  if (entry.archived) return false;
  if (filter === 'priced') return entry.price > 0 && !entry.soldOut;
  if (filter === 'discounted') return entry.discountPct > 0;
  if (filter === 'unpriced') return entry.price <= 0;
  if (filter === 'soldout') return entry.soldOut;
  return true;
}

function numericInputValue(price: number): string {
  return price > 0 ? String(price) : '';
}

function formatLiveRailPrice(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  if (!cleaned) return '₦0';
  return formatMoney(parseNairaPrice(cleaned));
}

function setOptionalDiscountField<T extends { discountPct?: number }>(item: T, pct: number): T {
  const clean = clampDiscountPct(pct);
  if (clean > 0) return { ...item, discountPct: clean };
  const next = { ...item };
  delete next.discountPct;
  return next;
}

function applyAvailabilityPatch<T extends { soldOut?: boolean; availablePieces?: number }>(
  item: T,
  soldOut: boolean,
  availablePieces: number | undefined
): T {
  const next: T = { ...item };
  if (soldOut) {
    next.soldOut = true;
  } else {
    delete next.soldOut;
  }
  if (availablePieces !== undefined) {
    next.availablePieces = availablePieces;
  } else {
    delete next.availablePieces;
  }
  return next;
}

function DiscountSelect({
  value,
  label,
  onChange,
}: {
  value: number;
  label: string;
  onChange: (pct: number) => void;
}) {
  const clean = clampDiscountPct(value);
  const isPreset = (DISCOUNT_PRESETS as readonly number[]).includes(clean);
  const [customMode, setCustomMode] = useState(false);
  const showCustomInput = customMode || !isPreset;
  const selectVal = showCustomInput ? 'custom' : String(clean);

  return (
    <div className="adm-control-group">
      <select
        className="adm-select adm-compact-select"
        aria-label={`Discount for ${label}`}
        value={selectVal}
        onChange={(e) => {
          const next = e.target.value;
          if (next === 'custom') {
            setCustomMode(true);
            return;
          }
          setCustomMode(false);
          onChange(clampDiscountPct(Number(next)));
        }}
      >
        {DISCOUNT_PRESETS.map((pct) => (
          <option key={pct} value={String(pct)}>
            {pct === 0 ? 'No discount (0%)' : `${pct}% off`}
          </option>
        ))}
        <option value="custom">Custom %…</option>
      </select>
      {showCustomInput && (
        <span className="adm-discount-custom-wrap">
          <input
            className="adm-input adm-compact-num"
            type="number"
            min={0}
            max={90}
            aria-label={`Custom discount percent for ${label}`}
            value={clean}
            onChange={(e) => onChange(clampDiscountPct(e.target.value))}
          />
          <span className="adm-unit-suffix" aria-hidden="true">%</span>
        </span>
      )}
    </div>
  );
}

function AvailabilitySelect({
  soldOut,
  availablePieces,
  label,
  onChange,
}: {
  soldOut: boolean;
  availablePieces: number | undefined;
  label: string;
  onChange: (next: { soldOut: boolean; availablePieces: number | undefined }) => void;
}) {
  const isPreset =
    typeof availablePieces === 'number' &&
    (AVAILABLE_PIECES_PRESETS as readonly number[]).includes(availablePieces);
  const [customMode, setCustomMode] = useState(false);

  const selectVal = soldOut
    ? 'soldout'
    : availablePieces === undefined
      ? customMode
        ? 'custom'
        : 'unlimited'
      : isPreset && !customMode
        ? String(availablePieces)
        : 'custom';

  const showExactInput = !soldOut && (selectVal === 'custom' || typeof availablePieces === 'number');

  return (
    <div className="adm-control-group">
      <select
        className={`adm-select adm-compact-select adm-avail-select${soldOut ? ' is-soldout' : ' is-in'}`}
        aria-label={`Availability and available pieces for ${label}`}
        value={selectVal}
        onChange={(e) => {
          const val = e.target.value;
          if (val === 'unlimited') {
            setCustomMode(false);
            onChange({ soldOut: false, availablePieces: undefined });
          } else if (val === 'soldout') {
            setCustomMode(false);
            onChange({ soldOut: true, availablePieces: 0 });
          } else if (val === 'custom') {
            setCustomMode(true);
            if (availablePieces === undefined || availablePieces <= 0) {
              onChange({ soldOut: false, availablePieces: 10 });
            }
          } else {
            setCustomMode(false);
            const num = normalizeAvailablePieces(val) ?? 1;
            onChange({ soldOut: num === 0, availablePieces: num });
          }
        }}
      >
        <option value="unlimited">In stock (Unlimited)</option>
        {AVAILABLE_PIECES_PRESETS.map((n) => (
          <option key={n} value={String(n)}>
            {n === 1 ? '1 piece available' : `${n} pieces available`}
          </option>
        ))}
        <option value="custom">Custom pieces…</option>
        <option value="soldout">Sold out (0 pcs)</option>
      </select>
      {showExactInput && (
        <span className="adm-pieces-input-wrap">
          <input
            className="adm-input adm-compact-num"
            type="number"
            min={0}
            max={MAX_AVAILABLE_PIECES}
            aria-label={`Exact available pieces for ${label}`}
            value={availablePieces ?? 10}
            onChange={(e) => {
              const raw = e.target.value;
              if (raw === '') {
                onChange({ soldOut: false, availablePieces: undefined });
                return;
              }
              const pieces = normalizeAvailablePieces(raw) ?? 0;
              onChange({ soldOut: pieces === 0, availablePieces: pieces });
            }}
          />
          <span className="adm-unit-suffix" aria-hidden="true">pcs</span>
        </span>
      )}
    </div>
  );
}

function SizeAvailabilityPills({
  sizes,
  isAvailable,
  label,
  onToggle,
}: {
  sizes: readonly string[];
  isAvailable: (size: string) => boolean;
  label: string;
  onToggle: (size: string) => void;
}) {
  return (
    <div className="adm-size-avail-row" role="group" aria-label={`Available sizes for ${label}`}>
      <span className="adm-size-avail-label">Sizes</span>
      {sizes.map((sz) => {
        const active = isAvailable(sz);
        return (
          <button
            key={sz}
            type="button"
            className={`adm-size-chip${active ? ' is-on' : ' is-off'}`}
            aria-pressed={active}
            title={active ? `Mark size ${sz} unavailable` : `Mark size ${sz} available`}
            onClick={() => onToggle(sz)}
          >
            {sz}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Organized Home Page & Catalog CMS editor split across three dedicated admin sections:
 * - `pricing`: Unified Pricing & Stock manager (Clothing Rail, Caps & Shelves, Runway Pieces)
 * - `looks`: Runway Looks carousel editor & pin coordinates
 * - `copy`: Announcement Tag (with live preview), Hero copy, Storefront info & Reset Danger Zone
 */
export function HomepageEditor({
  section,
  draft,
  updateDraft,
  saving,
  resetting,
  onReset,
  onNotify,
}: HomepageEditorProps) {
  const { getIdToken } = useAuth();
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);

  // Pricing & Stock state
  const [catalogSource, setCatalogSource] = useState<CatalogSource>('rail');
  const [railFilter, setRailFilter] = useState<RailFilterKey>('all');
  const [shelfDept, setShelfDept] = useState<ShelfDept>('caps');
  const [priceFilter, setPriceFilter] = useState<PriceFilter>('all');
  const [search, setSearch] = useState('');
  const [addShelfOpen, setAddShelfOpen] = useState(false);
  const [addRunwayOpen, setAddRunwayOpen] = useState(false);

  // Runway Looks state
  const [selectedLookIdx, setSelectedLookIdx] = useState(0);

  // Add Runway product form state
  const [newProdName, setNewProdName] = useState('');
  const [newProdVendor, setNewProdVendor] = useState('LINØX | DROP 02');
  const [newProdPrice, setNewProdPrice] = useState('165000');
  const [newProdDiscountPct, setNewProdDiscountPct] = useState(0);
  const [newProdAvailablePieces, setNewProdAvailablePieces] = useState<number | undefined>(undefined);
  const [newProdSoldOut, setNewProdSoldOut] = useState(false);
  const [newProdPreset, setNewProdPreset] = useState<'apparel' | 'shoes'>('apparel');
  const [newProdImageUrl, setNewProdImageUrl] = useState('');
  const [newProdUrl, setNewProdUrl] = useState('#store-clothing');

  // Add Shelf item form state
  const [newShelfName, setNewShelfName] = useState('');
  const [newShelfPrice, setNewShelfPrice] = useState('75000');
  const [newShelfDiscountPct, setNewShelfDiscountPct] = useState(0);
  const [newShelfAvailablePieces, setNewShelfAvailablePieces] = useState<number | undefined>(undefined);
  const [newShelfSoldOut, setNewShelfSoldOut] = useState(false);
  const [newShelfSubCat, setNewShelfSubCat] = useState('archive');
  const [newShelfStory, setNewShelfStory] = useState('');
  const [newShelfImageUrl, setNewShelfImageUrl] = useState('');

  const uploadImage = async (
    file: File,
    bucket: 'looks' | 'products' | 'shelf',
    busyId: string
  ): Promise<string | null> => {
    setUploadingKey(busyId);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('bucket', bucket);
      const res = await adminFetch(getIdToken, '/api/admin/homepage/upload', {
        method: 'POST',
        body: fd,
      });
      const data = (await res.json()) as { url?: string; message?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.message ?? 'Upload failed');
      }
      onNotify('Image uploaded and optimized.');
      return data.url;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to upload image.');
      return null;
    } finally {
      setUploadingKey(null);
    }
  };

  const runwayProductList = useMemo(
    () => Object.values(draft.runwayProducts),
    [draft.runwayProducts]
  );

  const pinnedProductIds = useMemo(() => {
    const ids = new Set<string>();
    for (const look of draft.looks) {
      for (const pin of look.pins) {
        ids.add(pin.productId);
      }
    }
    return ids;
  }, [draft.looks]);

  const safeLookIdx = Math.min(selectedLookIdx, Math.max(0, draft.looks.length - 1));
  const activeLook: RunwayLook | undefined = draft.looks[safeLookIdx];

  const activeShelfDeptMeta = useMemo(
    () => STORE_DEPARTMENTS.find((d) => d.key === shelfDept),
    [shelfDept]
  );

  const shelfSubCatOptions = useMemo(
    () => (activeShelfDeptMeta?.subTabs ?? []).filter((t) => t.key !== 'all'),
    [activeShelfDeptMeta]
  );

  // Flattened rail rows retaining real [catKey, idx] pointers for accurate edits under "All Clothing"
  const allRailRows = useMemo(() => {
    const rows: Array<{
      catKey: RailCategoryKey;
      catLabel: string;
      idx: number;
      item: RailItem;
      priceNum: number;
    }> = [];
    for (const tab of RAIL_TAB_ORDER) {
      const cat = draft.railCategories[tab.key];
      (cat?.items ?? []).forEach((item, idx) => {
        rows.push({
          catKey: tab.key,
          catLabel: tab.label,
          idx,
          item,
          priceNum: parseNairaPrice(item.price),
        });
      });
    }
    return rows;
  }, [draft.railCategories]);

  const catalogKpis = useMemo(() => {
    const sourceItems: Array<{
      price: number;
      soldOut: boolean;
      discountPct: number;
      archived: boolean;
    }> =
      catalogSource === 'rail'
        ? allRailRows.map((r) => ({
            price: r.priceNum,
            soldOut: isItemSoldOut(r.item),
            discountPct: clampDiscountPct(r.item.discountPct),
            archived: Boolean(r.item.archived),
          }))
        : catalogSource === 'shelf'
          ? (['caps', 'bags', 'shoes'] as const).flatMap((d) =>
              draft.shelfProducts[d].map((it) => ({
                price: parseNairaPrice(it.price),
                soldOut: isItemSoldOut(it),
                discountPct: clampDiscountPct(it.discountPct),
                archived: Boolean(it.archived),
              }))
            )
          : runwayProductList.map((p) => ({
              price: parseNairaPrice(p.price),
              soldOut: isItemSoldOut(p),
              discountPct: clampDiscountPct(p.discountPct),
              archived: Boolean(p.archived),
            }));

    let priced = 0;
    let discounted = 0;
    let unpriced = 0;
    let soldOut = 0;
    let archived = 0;
    for (const entry of sourceItems) {
      if (entry.archived) {
        archived += 1;
        continue;
      }
      if (entry.discountPct > 0) discounted += 1;
      if (entry.soldOut) soldOut += 1;
      if (entry.price <= 0) unpriced += 1;
      else if (!entry.soldOut) priced += 1;
    }
    return { total: sourceItems.length, priced, discounted, unpriced, soldOut, archived };
  }, [catalogSource, allRailRows, draft.shelfProducts, runwayProductList]);

  const filteredRailRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRailRows.filter((row) => {
      if (railFilter !== 'all' && row.catKey !== railFilter) return false;
      if (
        !matchesPriceFilter(
          {
            price: row.priceNum,
            soldOut: isItemSoldOut(row.item),
            discountPct: clampDiscountPct(row.item.discountPct),
            archived: Boolean(row.item.archived),
          },
          priceFilter
        )
      ) {
        return false;
      }
      if (q) {
        const hay = `${row.item.name} ${row.catLabel} ${(row.item.colorways ?? []).map((c) => c.label).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allRailRows, railFilter, priceFilter, search]);

  const filteredShelfItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return draft.shelfProducts[shelfDept]
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => {
        if (
          !matchesPriceFilter(
            {
              price: parseNairaPrice(item.price),
              soldOut: isItemSoldOut(item),
              discountPct: clampDiscountPct(item.discountPct),
              archived: Boolean(item.archived),
            },
            priceFilter
          )
        ) {
          return false;
        }
        if (q) {
          const hay = `${item.name} ${item.subCat} ${item.story}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [draft.shelfProducts, shelfDept, priceFilter, search]);

  const filteredRunwayProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return runwayProductList.filter((prod) => {
      if (
        !matchesPriceFilter(
          {
            price: parseNairaPrice(prod.price),
            soldOut: isItemSoldOut(prod),
            discountPct: clampDiscountPct(prod.discountPct),
            archived: Boolean(prod.archived),
          },
          priceFilter
        )
      ) {
        return false;
      }
      if (q) {
        const hay = `${prod.name} ${prod.vendor} ${prod.type} ${prod.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [runwayProductList, priceFilter, search]);

  const handleAddLook = () => {
    const firstProd = runwayProductList[0]?.id ?? 'tshirt';
    const nextLook: RunwayLook = {
      key: `look-${Date.now().toString(36)}`,
      name: `New Look 0${draft.looks.length + 1}`,
      description: 'Curated editorial silhouette.',
      image640: '/assets/model-1-640.webp',
      image1080: '/assets/model-1-640.webp',
      pins: [{ productId: firstProd, x: 48, y: 42, isNew: true }],
    };
    const nextIdx = draft.looks.length;
    updateDraft((prev) => ({
      ...prev,
      looks: [...prev.looks, nextLook],
    }));
    setSelectedLookIdx(nextIdx);
  };

  const handleMoveLook = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= draft.looks.length) return;
    updateDraft((prev) => {
      const next = [...prev.looks];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return { ...prev, looks: next };
    });
    setSelectedLookIdx(target);
  };

  const handleDeleteLook = (idx: number) => {
    if (draft.looks.length <= 1) {
      onNotify('Keep at least one Runway look on the Home Page.');
      return;
    }
    updateDraft((prev) => ({
      ...prev,
      looks: prev.looks.filter((_, i) => i !== idx),
    }));
    setSelectedLookIdx(Math.max(0, idx - 1));
  };

  const handleAddRunwayProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newProdName.trim();
    const numPrice = parseNairaPrice(newProdPrice);
    if (!cleanName) {
      onNotify('Enter a Runway product name.');
      return;
    }
    if (!newProdImageUrl) {
      onNotify('Upload a Runway product image first.');
      return;
    }

    const id = makeUniqueRunwayId(cleanName, draft.runwayProducts);
    const { legend, sizes } = buildRunwaySizes(newProdPreset);

    const created: RunwayProduct = {
      id,
      name: cleanName,
      vendor: newProdVendor.trim() || 'LINØX',
      type: 'Admin curated piece',
      price: numPrice,
      priceStr: formatMoney(numPrice),
      image: newProdImageUrl,
      w: 400,
      h: 480,
      sw: 160,
      sh: 192,
      legend,
      sizes,
      variants: makeVariantsForSizes(sizes),
      url: newProdUrl.trim() || '#store-clothing',
      ...(newProdDiscountPct > 0 ? { discountPct: clampDiscountPct(newProdDiscountPct) } : {}),
      ...(newProdAvailablePieces !== undefined ? { availablePieces: newProdAvailablePieces } : {}),
      ...(newProdSoldOut || newProdAvailablePieces === 0 ? { soldOut: true } : {}),
    };

    updateDraft((prev) => ({
      ...prev,
      runwayProducts: {
        [id]: created,
        ...prev.runwayProducts,
      },
    }));
    setNewProdName('');
    setNewProdDiscountPct(0);
    setNewProdAvailablePieces(undefined);
    setNewProdSoldOut(false);
    setNewProdImageUrl('');
    setAddRunwayOpen(false);
    onNotify(`Added "${created.name}". Click Publish Changes to make it live.`);
  };

  const handleAddShelfItem = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newShelfName.trim();
    const numPrice = parseNairaPrice(newShelfPrice);
    if (!cleanName) {
      onNotify('Enter an item name.');
      return;
    }
    if (!newShelfImageUrl) {
      onNotify('Upload an item image first.');
      return;
    }

    const item: ShelfProduct = {
      id: `${shelfDept}-adm-${Date.now().toString(36)}`,
      dept: shelfDept,
      subCat: newShelfSubCat || shelfSubCatOptions[0]?.key || 'archive',
      name: cleanName,
      price: numPrice,
      priceStr: formatMoney(Math.round(numPrice)),
      imageUrl: newShelfImageUrl,
      story: newShelfStory.trim() || 'Uploaded via LINØX Admin.',
      ...(newShelfDiscountPct > 0 ? { discountPct: clampDiscountPct(newShelfDiscountPct) } : {}),
      ...(newShelfAvailablePieces !== undefined ? { availablePieces: newShelfAvailablePieces } : {}),
      ...(newShelfSoldOut || newShelfAvailablePieces === 0 ? { soldOut: true } : {}),
    };

    updateDraft((prev) => ({
      ...prev,
      shelfProducts: {
        ...prev.shelfProducts,
        [shelfDept]: [item, ...prev.shelfProducts[shelfDept]],
      },
    }));
    setNewShelfName('');
    setNewShelfDiscountPct(0);
    setNewShelfAvailablePieces(undefined);
    setNewShelfSoldOut(false);
    setNewShelfStory('');
    setNewShelfImageUrl('');
    setAddShelfOpen(false);
    onNotify(`Added "${item.name}" to ${shelfDept}. Click Publish Changes to make it live.`);
  };

  const confirmReset = () => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        'Reset the entire Home Page (prices, looks, banner, and copy) back to factory defaults? This replaces live changes immediately.'
      )
    ) {
      return;
    }
    onReset();
  };

  /* ---------------------------------------------------------
     SECTION 1: Pricing & Stock
     --------------------------------------------------------- */
  if (section === 'pricing') {
    return (
      <div className="adm-section-stack">
        {/* Clickable KPI Filter Cards */}
        <div className="adm-kpi-grid" role="group" aria-label="Filter catalog by price and stock status">
          {(
            [
              { key: 'all', label: 'All Pieces', val: catalogKpis.total, sub: 'In selected section', tone: '' },
              { key: 'priced', label: 'Priced & Live', val: catalogKpis.priced, sub: 'Ready for checkout', tone: 'ok' },
              { key: 'discounted', label: 'Discounted', val: catalogKpis.discounted, sub: 'Active sale %', tone: 'ok' },
              {
                key: 'unpriced',
                label: 'Needs Price (₦0)',
                val: catalogKpis.unpriced,
                sub: 'Blocked until priced',
                tone: catalogKpis.unpriced > 0 ? 'warn' : '',
              },
              { key: 'soldout', label: 'Sold Out', val: catalogKpis.soldOut, sub: 'Blocked from bag', tone: 'err' },
              { key: 'archived', label: 'Archived', val: catalogKpis.archived, sub: 'Hidden from store', tone: 'muted' },
            ] as const
          ).map((kpi) => (
            <button
              key={kpi.key}
              type="button"
              className={`adm-kpi-card${priceFilter === kpi.key ? ' is-on' : ''}${kpi.tone ? ` is-${kpi.tone}` : ''}`}
              aria-pressed={priceFilter === kpi.key}
              onClick={() => setPriceFilter(kpi.key)}
            >
              <span className="adm-stat-label">{kpi.label}</span>
              <strong className="adm-stat-val">{kpi.val}</strong>
              <span className="adm-stat-sub">{kpi.sub}</span>
            </button>
          ))}
        </div>

        <section className="adm-panel">
          {/* Top toolbar: Source switcher + Search */}
          <div className="adm-catalog-toolbar">
            <div className="adm-seg" role="tablist" aria-label="Catalog source">
              {(
                [
                  { key: 'rail', label: `Clothing Rail (${allRailRows.length})` },
                  {
                    key: 'shelf',
                    label: `Caps & Shelves (${
                      draft.shelfProducts.caps.length +
                      draft.shelfProducts.bags.length +
                      draft.shelfProducts.shoes.length
                    })`,
                  },
                  { key: 'runway', label: `Runway Pieces (${runwayProductList.length})` },
                ] as const
              ).map((src) => (
                <button
                  key={src.key}
                  type="button"
                  role="tab"
                  aria-selected={catalogSource === src.key}
                  className={`adm-seg-btn${catalogSource === src.key ? ' is-on' : ''}`}
                  onClick={() => {
                    setCatalogSource(src.key);
                    setPriceFilter('all');
                  }}
                >
                  {src.label}
                </button>
              ))}
            </div>

            <div className="adm-search-wrap">
              <input
                type="search"
                className="adm-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search garments by name…"
                aria-label="Search garments"
              />
              {search && (
                <button
                  type="button"
                  className="adm-search-clear"
                  aria-label="Clear search"
                  onClick={() => setSearch('')}
                >
                  ×
                </button>
              )}
            </div>
          </div>

          {/* CLOTHING RAIL */}
          {catalogSource === 'rail' && (
            <>
              <div className="adm-scroll-pills" role="tablist" aria-label="Clothing categories">
                <button
                  type="button"
                  role="tab"
                  aria-selected={railFilter === 'all'}
                  className={`adm-pill-btn${railFilter === 'all' ? ' is-on' : ''}`}
                  onClick={() => setRailFilter('all')}
                >
                  All Clothing ({allRailRows.length})
                </button>
                {RAIL_TAB_ORDER.map((tab) => {
                  const count = draft.railCategories[tab.key]?.items.length ?? 0;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={railFilter === tab.key}
                      className={`adm-pill-btn${railFilter === tab.key ? ' is-on' : ''}`}
                      onClick={() => setRailFilter(tab.key)}
                    >
                      {tab.label} ({count})
                    </button>
                  );
                })}
              </div>

              <p className="adm-helper-line">
                Editing any price or discount here automatically syncs matching items across Runway, New Arrivals, Jorts &amp; Trousers when you click <strong>Publish Changes</strong>.
              </p>

              {filteredRailRows.length === 0 ? (
                <div className="adm-empty-state">
                  <p>No clothing pieces match your current filter.</p>
                  <button
                    type="button"
                    className="adm-btn adm-btn--sm"
                    onClick={() => {
                      setSearch('');
                      setPriceFilter('all');
                      setRailFilter('all');
                    }}
                  >
                    Reset filters
                  </button>
                </div>
              ) : (
                <div className="adm-catalog-list">
                  {filteredRailRows.map(({ catKey, catLabel, idx, item, priceNum }) => {
                    const needsPrice = priceNum <= 0;
                    const soldOut = isItemSoldOut(item);
                    const discountPct = clampDiscountPct(item.discountPct);
                    const discountedPrice = getDiscountedPrice(priceNum, discountPct);
                    const archived = Boolean(item.archived);
                    const availableSizesSet = new Set(item.availableSizes ?? RAIL_SIZES);
                    return (
                      <div
                        className={`adm-price-row${needsPrice ? ' is-unpriced' : ''}${soldOut ? ' is-soldout' : ''}${archived ? ' is-archived' : ''}`}
                        key={`${catKey}-${idx}`}
                      >
                        <div className="adm-row-thumb">
                          {item.imageUrl ? (
                            <img src={item.imageUrl} alt={item.name} loading="lazy" />
                          ) : (
                            <span>#{String(idx + 1).padStart(2, '0')}</span>
                          )}
                        </div>

                        <div className="adm-row-main">
                          <input
                            className="adm-input adm-row-name-input"
                            type="text"
                            aria-label={`${catLabel} item ${idx + 1} name`}
                            value={item.name}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                railCategories: {
                                  ...p.railCategories,
                                  [catKey]: {
                                    ...p.railCategories[catKey],
                                    items: p.railCategories[catKey].items.map((it, i) =>
                                      i === idx ? { ...it, name: e.target.value } : it
                                    ),
                                  },
                                },
                              }))
                            }
                          />
                          <div className="adm-badge-row">
                            <span className="adm-badge">{catLabel}</span>
                            {item.colorways && item.colorways.length > 0 && (
                              <span className="adm-badge">
                                {item.colorways.length} colorway{item.colorways.length === 1 ? '' : 's'}
                              </span>
                            )}
                            {discountPct > 0 && priceNum > 0 && (
                              <span className="adm-badge adm-badge--discount">
                                -{discountPct}% → {formatMoney(discountedPrice)}
                              </span>
                            )}
                            {!soldOut && typeof item.availablePieces === 'number' && (
                              <span className="adm-badge">
                                {item.availablePieces} {item.availablePieces === 1 ? 'pc' : 'pcs'} left
                              </span>
                            )}
                            {archived && <span className="adm-badge adm-badge--archived">Archived</span>}
                            {needsPrice && !archived && (
                              <span className="adm-badge adm-badge--processing">Needs price</span>
                            )}
                          </div>
                          <SizeAvailabilityPills
                            sizes={RAIL_SIZES}
                            label={item.name}
                            isAvailable={(sz) => availableSizesSet.has(sz)}
                            onToggle={(sz) => {
                              updateDraft((p) => ({
                                ...p,
                                railCategories: {
                                  ...p.railCategories,
                                  [catKey]: {
                                    ...p.railCategories[catKey],
                                    items: p.railCategories[catKey].items.map((it, i) => {
                                      if (i !== idx) return it;
                                      const current = new Set(it.availableSizes ?? RAIL_SIZES);
                                      if (current.has(sz)) current.delete(sz);
                                      else current.add(sz);
                                      const normalizedSizes = normalizeAvailableSizes(
                                        Array.from(current),
                                        RAIL_SIZES
                                      );
                                      const next: RailItem = { ...it };
                                      if (normalizedSizes !== undefined) next.availableSizes = normalizedSizes;
                                      else delete next.availableSizes;
                                      if (Array.isArray(normalizedSizes) && normalizedSizes.length === 0) {
                                        next.soldOut = true;
                                      } else if (next.availablePieces !== 0) {
                                        delete next.soldOut;
                                      }
                                      return next;
                                    }),
                                  },
                                },
                              }));
                            }}
                          />
                        </div>

                        <div className="adm-row-controls">
                          <label className="adm-price-wrap" aria-label={`Price for ${item.name}`}>
                            <span className="adm-price-prefix" aria-hidden="true">₦</span>
                            <input
                              className="adm-input adm-price-input"
                              type="text"
                              inputMode="numeric"
                              placeholder="0"
                              value={numericInputValue(priceNum)}
                              onChange={(e) => {
                                const formatted = formatLiveRailPrice(e.target.value);
                                updateDraft((p) => ({
                                  ...p,
                                  railCategories: {
                                    ...p.railCategories,
                                    [catKey]: {
                                      ...p.railCategories[catKey],
                                      items: p.railCategories[catKey].items.map((it, i) =>
                                        i === idx ? { ...it, price: formatted } : it
                                      ),
                                    },
                                  },
                                }));
                              }}
                            />
                          </label>

                          <DiscountSelect
                            value={discountPct}
                            label={item.name}
                            onChange={(nextPct) =>
                              updateDraft((p) => ({
                                ...p,
                                railCategories: {
                                  ...p.railCategories,
                                  [catKey]: {
                                    ...p.railCategories[catKey],
                                    items: p.railCategories[catKey].items.map((it, i) =>
                                      i === idx ? setOptionalDiscountField(it, nextPct) : it
                                    ),
                                  },
                                },
                              }))
                            }
                          />

                          <AvailabilitySelect
                            soldOut={soldOut}
                            availablePieces={item.availablePieces}
                            label={item.name}
                            onChange={({ soldOut: nextSold, availablePieces: nextPieces }) =>
                              updateDraft((p) => ({
                                ...p,
                                railCategories: {
                                  ...p.railCategories,
                                  [catKey]: {
                                    ...p.railCategories[catKey],
                                    items: p.railCategories[catKey].items.map((it, i) =>
                                      i === idx ? applyAvailabilityPatch(it, nextSold, nextPieces) : it
                                    ),
                                  },
                                },
                              }))
                            }
                          />

                          <button
                            type="button"
                            className="adm-btn adm-btn--sm"
                            onClick={() => {
                              const nextArchived = !archived;
                              updateDraft((p) => ({
                                ...p,
                                railCategories: {
                                  ...p.railCategories,
                                  [catKey]: {
                                    ...p.railCategories[catKey],
                                    items: p.railCategories[catKey].items.map((it, i) => {
                                      if (i !== idx) return it;
                                      const next: RailItem = { ...it };
                                      if (nextArchived) next.archived = true;
                                      else delete next.archived;
                                      return next;
                                    }),
                                  },
                                },
                              }));
                              onNotify(
                                nextArchived
                                  ? `Archived "${item.name}". Click Publish Changes to update the live store.`
                                  : `Restored "${item.name}". Click Publish Changes to make it live.`
                              );
                            }}
                          >
                            {archived ? 'Restore' : 'Archive'}
                          </button>

                          <button
                            type="button"
                            className="adm-btn adm-btn--sm adm-btn--danger"
                            onClick={() => {
                              if (
                                typeof window !== 'undefined' &&
                                !window.confirm(`Delete "${item.name}" from ${catLabel}?`)
                              ) {
                                return;
                              }
                              updateDraft((p) => ({
                                ...p,
                                railCategories: {
                                  ...p.railCategories,
                                  [catKey]: {
                                    ...p.railCategories[catKey],
                                    items: p.railCategories[catKey].items.filter((_, i) => i !== idx),
                                  },
                                },
                              }));
                              onNotify(`Deleted "${item.name}". Click Publish Changes to update the live store.`);
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* CAPS & SHELVES */}
          {catalogSource === 'shelf' && (
            <>
              <div className="adm-shelf-head-row">
                <div className="adm-scroll-pills" role="tablist" aria-label="Shelf departments">
                  {(['caps', 'bags', 'shoes'] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      role="tab"
                      aria-selected={shelfDept === d}
                      className={`adm-pill-btn${shelfDept === d ? ' is-on' : ''}`}
                      onClick={() => {
                        setShelfDept(d);
                        setNewShelfSubCat('archive');
                      }}
                    >
                      {SHELF_LABELS[d]} ({draft.shelfProducts[d].length})
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="adm-btn adm-btn--sm adm-btn--primary"
                  onClick={() => setAddShelfOpen((v) => !v)}
                >
                  {addShelfOpen ? 'Close form' : `+ Add ${shelfDept.slice(0, -1)}`}
                </button>
              </div>

              {addShelfOpen && (
                <form className="adm-form adm-subcard adm-add-drawer" onSubmit={handleAddShelfItem}>
                  <span className="adm-field-label">
                    Add New {shelfDept.slice(0, -1).toUpperCase()} Item
                  </span>
                  <div className="adm-field-row">
                    <input
                      className="adm-input"
                      type="text"
                      placeholder="Item name"
                      value={newShelfName}
                      onChange={(e) => setNewShelfName(e.target.value)}
                      required
                    />
                    <label className="adm-price-wrap">
                      <span className="adm-price-prefix">₦</span>
                      <input
                        className="adm-input adm-price-input"
                        type="text"
                        inputMode="numeric"
                        placeholder="75000"
                        value={newShelfPrice}
                        onChange={(e) => setNewShelfPrice(e.target.value.replace(/[^0-9.]/g, ''))}
                        required
                      />
                    </label>
                  </div>
                  <div className="adm-field-row">
                    <select
                      className="adm-select"
                      value={newShelfSubCat}
                      onChange={(e) => setNewShelfSubCat(e.target.value)}
                    >
                      {shelfSubCatOptions.map((opt) => (
                        <option key={opt.key} value={opt.key}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <input
                      className="adm-input"
                      style={{ paddingTop: 7 }}
                      type="file"
                      accept="image/*"
                      disabled={uploadingKey === 'new-shelf-item'}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        const url = await uploadImage(file, 'shelf', 'new-shelf-item');
                        if (url) setNewShelfImageUrl(url);
                      }}
                    />
                  </div>
                  {newShelfImageUrl && (
                    <img
                      src={newShelfImageUrl}
                      alt="New shelf item preview"
                      className="adm-mini-preview"
                    />
                  )}
                  <input
                    className="adm-input"
                    type="text"
                    placeholder="Short story / material note"
                    value={newShelfStory}
                    onChange={(e) => setNewShelfStory(e.target.value)}
                  />
                  <div className="adm-field-row">
                    <div className="adm-field">
                      <span className="adm-field-label">Discount</span>
                      <DiscountSelect
                        value={newShelfDiscountPct}
                        label="new shelf item"
                        onChange={setNewShelfDiscountPct}
                      />
                    </div>
                    <div className="adm-field">
                      <span className="adm-field-label">Available Pieces</span>
                      <AvailabilitySelect
                        soldOut={newShelfSoldOut}
                        availablePieces={newShelfAvailablePieces}
                        label="new shelf item"
                        onChange={({ soldOut: s, availablePieces: pcs }) => {
                          setNewShelfSoldOut(s);
                          setNewShelfAvailablePieces(pcs);
                        }}
                      />
                    </div>
                  </div>
                  <div>
                    <button
                      type="submit"
                      className="adm-btn adm-btn--primary"
                      disabled={uploadingKey === 'new-shelf-item'}
                    >
                      Add Shelf Item
                    </button>
                  </div>
                </form>
              )}

              {filteredShelfItems.length === 0 ? (
                <div className="adm-empty-state">
                  <p>No shelf items match your filter.</p>
                  <button
                    type="button"
                    className="adm-btn adm-btn--sm"
                    onClick={() => {
                      setSearch('');
                      setPriceFilter('all');
                    }}
                  >
                    Reset filters
                  </button>
                </div>
              ) : (
                <div className="adm-catalog-list">
                  {filteredShelfItems.map(({ item, idx }) => {
                    const priceNum = parseNairaPrice(item.price);
                    const needsPrice = priceNum <= 0;
                    const soldOut = isItemSoldOut(item);
                    const discountPct = clampDiscountPct(item.discountPct);
                    const discountedPrice = getDiscountedPrice(priceNum, discountPct);
                    const archived = Boolean(item.archived);
                    const deptSizes = SHELF_DEPT_SIZES[shelfDept];
                    const availSet = new Set(item.availableSizes ?? deptSizes);
                    return (
                      <div
                        className={`adm-price-row${needsPrice ? ' is-unpriced' : ''}${soldOut ? ' is-soldout' : ''}${archived ? ' is-archived' : ''}`}
                        key={item.id}
                      >
                        <div className="adm-row-thumb">
                          <img src={item.imageUrl} alt={item.name} loading="lazy" />
                        </div>

                        <div className="adm-row-main">
                          <input
                            className="adm-input adm-row-name-input"
                            type="text"
                            aria-label={`Shelf item name ${item.name}`}
                            value={item.name}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                shelfProducts: {
                                  ...p.shelfProducts,
                                  [shelfDept]: p.shelfProducts[shelfDept].map((it, i) =>
                                    i === idx ? { ...it, name: e.target.value } : it
                                  ),
                                },
                              }))
                            }
                          />
                          <input
                            className="adm-input adm-row-sub-input"
                            type="text"
                            aria-label={`Story for ${item.name}`}
                            placeholder="Material / story note"
                            value={item.story}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                shelfProducts: {
                                  ...p.shelfProducts,
                                  [shelfDept]: p.shelfProducts[shelfDept].map((it, i) =>
                                    i === idx ? { ...it, story: e.target.value } : it
                                  ),
                                },
                              }))
                            }
                          />
                          <div className="adm-badge-row">
                            {discountPct > 0 && priceNum > 0 && (
                              <span className="adm-badge adm-badge--discount">
                                -{discountPct}% → {formatMoney(discountedPrice)}
                              </span>
                            )}
                            {!soldOut && typeof item.availablePieces === 'number' && (
                              <span className="adm-badge">
                                {item.availablePieces} {item.availablePieces === 1 ? 'pc' : 'pcs'} left
                              </span>
                            )}
                            {archived && <span className="adm-badge adm-badge--archived">Archived</span>}
                            {needsPrice && !archived && (
                              <span className="adm-badge adm-badge--processing">Needs price</span>
                            )}
                          </div>
                          <SizeAvailabilityPills
                            sizes={deptSizes}
                            label={item.name}
                            isAvailable={(sz) => availSet.has(sz)}
                            onToggle={(sz) =>
                              updateDraft((p) => ({
                                ...p,
                                shelfProducts: {
                                  ...p.shelfProducts,
                                  [shelfDept]: p.shelfProducts[shelfDept].map((it, i) => {
                                    if (i !== idx) return it;
                                    const current = new Set(it.availableSizes ?? deptSizes);
                                    if (current.has(sz)) current.delete(sz);
                                    else current.add(sz);
                                    const normalizedSizes = normalizeAvailableSizes(
                                      Array.from(current),
                                      deptSizes
                                    );
                                    const next: ShelfProduct = { ...it };
                                    if (normalizedSizes !== undefined) next.availableSizes = normalizedSizes;
                                    else delete next.availableSizes;
                                    if (Array.isArray(normalizedSizes) && normalizedSizes.length === 0) {
                                      next.soldOut = true;
                                    } else if (next.availablePieces !== 0) {
                                      delete next.soldOut;
                                    }
                                    return next;
                                  }),
                                },
                              }))
                            }
                          />
                        </div>

                        <div className="adm-row-controls">
                          <label className="adm-price-wrap" aria-label={`Price for ${item.name}`}>
                            <span className="adm-price-prefix">₦</span>
                            <input
                              className="adm-input adm-price-input"
                              type="text"
                              inputMode="numeric"
                              placeholder="0"
                              value={numericInputValue(priceNum)}
                              onChange={(e) => {
                                const nextVal = parseNairaPrice(e.target.value);
                                updateDraft((p) => ({
                                  ...p,
                                  shelfProducts: {
                                    ...p.shelfProducts,
                                    [shelfDept]: p.shelfProducts[shelfDept].map((it, i) =>
                                      i === idx
                                        ? {
                                            ...it,
                                            price: nextVal,
                                            priceStr: formatMoney(Math.round(nextVal)),
                                          }
                                        : it
                                    ),
                                  },
                                }));
                              }}
                            />
                          </label>

                          <DiscountSelect
                            value={discountPct}
                            label={item.name}
                            onChange={(nextPct) =>
                              updateDraft((p) => ({
                                ...p,
                                shelfProducts: {
                                  ...p.shelfProducts,
                                  [shelfDept]: p.shelfProducts[shelfDept].map((it, i) =>
                                    i === idx ? setOptionalDiscountField(it, nextPct) : it
                                  ),
                                },
                              }))
                            }
                          />

                          <AvailabilitySelect
                            soldOut={soldOut}
                            availablePieces={item.availablePieces}
                            label={item.name}
                            onChange={({ soldOut: nextSold, availablePieces: nextPieces }) =>
                              updateDraft((p) => ({
                                ...p,
                                shelfProducts: {
                                  ...p.shelfProducts,
                                  [shelfDept]: p.shelfProducts[shelfDept].map((it, i) =>
                                    i === idx ? applyAvailabilityPatch(it, nextSold, nextPieces) : it
                                  ),
                                },
                              }))
                            }
                          />

                          <button
                            type="button"
                            className="adm-btn adm-btn--sm"
                            onClick={() => {
                              const nextArchived = !archived;
                              updateDraft((p) => ({
                                ...p,
                                shelfProducts: {
                                  ...p.shelfProducts,
                                  [shelfDept]: p.shelfProducts[shelfDept].map((it, i) => {
                                    if (i !== idx) return it;
                                    const next: ShelfProduct = { ...it };
                                    if (nextArchived) next.archived = true;
                                    else delete next.archived;
                                    return next;
                                  }),
                                },
                              }));
                              onNotify(
                                nextArchived
                                  ? `Archived "${item.name}". Click Publish Changes to update the live store.`
                                  : `Restored "${item.name}". Click Publish Changes to make it live.`
                              );
                            }}
                          >
                            {archived ? 'Restore' : 'Archive'}
                          </button>

                          <button
                            type="button"
                            className="adm-btn adm-btn--sm adm-btn--danger"
                            onClick={() => {
                              if (
                                typeof window !== 'undefined' &&
                                !window.confirm(`Delete "${item.name}" from ${shelfDept}?`)
                              ) {
                                return;
                              }
                              updateDraft((p) => ({
                                ...p,
                                shelfProducts: {
                                  ...p.shelfProducts,
                                  [shelfDept]: p.shelfProducts[shelfDept].filter((_, i) => i !== idx),
                                },
                              }));
                              onNotify(`Deleted "${item.name}". Click Publish Changes to update the live store.`);
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* RUNWAY PIECES */}
          {catalogSource === 'runway' && (
            <>
              <div className="adm-shelf-head-row">
                <span className="adm-meta-line">
                  Showing {filteredRunwayProducts.length} of {runwayProductList.length} Runway &amp; New Arrivals pieces
                </span>
                <button
                  type="button"
                  className="adm-btn adm-btn--sm adm-btn--primary"
                  onClick={() => setAddRunwayOpen((v) => !v)}
                >
                  {addRunwayOpen ? 'Close form' : '+ Add Runway piece'}
                </button>
              </div>

              {addRunwayOpen && (
                <form className="adm-form adm-subcard adm-add-drawer" onSubmit={handleAddRunwayProduct}>
                  <span className="adm-field-label">Add New Runway Piece</span>
                  <div className="adm-field-row">
                    <label className="adm-field">
                      <span className="adm-field-label">Product Name</span>
                      <input
                        className="adm-input"
                        type="text"
                        value={newProdName}
                        onChange={(e) => setNewProdName(e.target.value)}
                        placeholder="e.g. LINØX Atelier Bomber"
                        required
                      />
                    </label>
                    <label className="adm-field">
                      <span className="adm-field-label">Price (NGN)</span>
                      <span className="adm-price-wrap">
                        <span className="adm-price-prefix">₦</span>
                        <input
                          className="adm-input adm-price-input"
                          type="text"
                          inputMode="numeric"
                          value={newProdPrice}
                          onChange={(e) => setNewProdPrice(e.target.value.replace(/[^0-9.]/g, ''))}
                          required
                        />
                      </span>
                    </label>
                  </div>
                  <div className="adm-field-row">
                    <label className="adm-field">
                      <span className="adm-field-label">Vendor / Drop Tag</span>
                      <input
                        className="adm-input"
                        type="text"
                        value={newProdVendor}
                        onChange={(e) => setNewProdVendor(e.target.value)}
                      />
                    </label>
                    <label className="adm-field">
                      <span className="adm-field-label">Size Scale</span>
                      <select
                        className="adm-select"
                        value={newProdPreset}
                        onChange={(e) =>
                          setNewProdPreset(e.target.value === 'shoes' ? 'shoes' : 'apparel')
                        }
                      >
                        <option value="apparel">Apparel (S, M, L, XL)</option>
                        <option value="shoes">Shoes (40 – 46)</option>
                      </select>
                    </label>
                  </div>
                  <div className="adm-field-row">
                    <label className="adm-field">
                      <span className="adm-field-label">Product Image</span>
                      <input
                        className="adm-input"
                        style={{ paddingTop: 7 }}
                        type="file"
                        accept="image/*"
                        disabled={uploadingKey === 'new-runway-prod'}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          const url = await uploadImage(file, 'products', 'new-runway-prod');
                          if (url) setNewProdImageUrl(url);
                        }}
                      />
                    </label>
                    <label className="adm-field">
                      <span className="adm-field-label">Destination Link</span>
                      <input
                        className="adm-input"
                        type="text"
                        value={newProdUrl}
                        onChange={(e) => setNewProdUrl(e.target.value)}
                      />
                    </label>
                  </div>
                  {newProdImageUrl && (
                    <img
                      src={newProdImageUrl}
                      alt="New runway product preview"
                      className="adm-mini-preview"
                    />
                  )}
                  <div className="adm-field-row">
                    <div className="adm-field">
                      <span className="adm-field-label">Discount</span>
                      <DiscountSelect
                        value={newProdDiscountPct}
                        label="new runway product"
                        onChange={setNewProdDiscountPct}
                      />
                    </div>
                    <div className="adm-field">
                      <span className="adm-field-label">Available Pieces</span>
                      <AvailabilitySelect
                        soldOut={newProdSoldOut}
                        availablePieces={newProdAvailablePieces}
                        label="new runway product"
                        onChange={({ soldOut: s, availablePieces: pcs }) => {
                          setNewProdSoldOut(s);
                          setNewProdAvailablePieces(pcs);
                        }}
                      />
                    </div>
                  </div>
                  <div>
                    <button
                      type="submit"
                      className="adm-btn adm-btn--primary"
                      disabled={uploadingKey === 'new-runway-prod'}
                    >
                      Add to Runway Products
                    </button>
                  </div>
                </form>
              )}

              {filteredRunwayProducts.length === 0 ? (
                <div className="adm-empty-state">
                  <p>No Runway pieces match your filter.</p>
                  <button
                    type="button"
                    className="adm-btn adm-btn--sm"
                    onClick={() => {
                      setSearch('');
                      setPriceFilter('all');
                    }}
                  >
                    Reset filters
                  </button>
                </div>
              ) : (
                <div className="adm-catalog-list">
                  {filteredRunwayProducts.map((prod) => {
                    const isPinned = pinnedProductIds.has(prod.id);
                    const priceNum = parseNairaPrice(prod.price);
                    const needsPrice = priceNum <= 0;
                    const soldOut = isItemSoldOut(prod);
                    const discountPct = clampDiscountPct(prod.discountPct);
                    const discountedPrice = getDiscountedPrice(priceNum, discountPct);
                    const archived = Boolean(prod.archived);
                    return (
                      <div
                        className={`adm-price-row${needsPrice ? ' is-unpriced' : ''}${soldOut ? ' is-soldout' : ''}${archived ? ' is-archived' : ''}`}
                        key={prod.id}
                      >
                        <div className="adm-row-thumb">
                          <img src={prod.image} alt={prod.name} loading="lazy" />
                        </div>

                        <div className="adm-row-main">
                          <input
                            className="adm-input adm-row-name-input"
                            type="text"
                            aria-label={`Product name for ${prod.id}`}
                            value={prod.name}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                runwayProducts: {
                                  ...p.runwayProducts,
                                  [prod.id]: { ...prod, name: e.target.value },
                                },
                              }))
                            }
                          />
                          <div className="adm-badge-row">
                            <span className="adm-badge">{prod.vendor}</span>
                            {isPinned && <span className="adm-badge adm-badge--ready">Pinned on Runway</span>}
                            {discountPct > 0 && priceNum > 0 && (
                              <span className="adm-badge adm-badge--discount">
                                -{discountPct}% → {formatMoney(discountedPrice)}
                              </span>
                            )}
                            {!soldOut && typeof prod.availablePieces === 'number' && (
                              <span className="adm-badge">
                                {prod.availablePieces} {prod.availablePieces === 1 ? 'pc' : 'pcs'} left
                              </span>
                            )}
                            {archived && <span className="adm-badge adm-badge--archived">Archived</span>}
                            {needsPrice && !archived && (
                              <span className="adm-badge adm-badge--processing">Needs price</span>
                            )}
                          </div>
                          {prod.sizes.length > 0 && (
                            <SizeAvailabilityPills
                              sizes={prod.sizes}
                              label={prod.name}
                              isAvailable={(sz) =>
                                prod.variants.some((v) => v.a && v.o[0] === sz)
                              }
                              onToggle={(sz) =>
                                updateDraft((p) => {
                                  const currentProd = p.runwayProducts[prod.id];
                                  if (!currentProd) return p;
                                  const nextVariants = currentProd.variants.map((v) =>
                                    v.o[0] === sz ? { ...v, a: !v.a } : v
                                  );
                                  const allOff = nextVariants.length > 0 && nextVariants.every((v) => !v.a);
                                  const nextProd: RunwayProduct = {
                                    ...currentProd,
                                    variants: nextVariants,
                                  };
                                  if (allOff) nextProd.soldOut = true;
                                  else if (nextProd.availablePieces !== 0) delete nextProd.soldOut;
                                  return {
                                    ...p,
                                    runwayProducts: {
                                      ...p.runwayProducts,
                                      [prod.id]: nextProd,
                                    },
                                  };
                                })
                              }
                            />
                          )}
                        </div>

                        <div className="adm-row-controls">
                          <label className="adm-price-wrap" aria-label={`Price for ${prod.name}`}>
                            <span className="adm-price-prefix">₦</span>
                            <input
                              className="adm-input adm-price-input"
                              type="text"
                              inputMode="numeric"
                              placeholder="0"
                              value={numericInputValue(priceNum)}
                              onChange={(e) => {
                                const nextPrice = parseNairaPrice(e.target.value);
                                updateDraft((p) => ({
                                  ...p,
                                  runwayProducts: {
                                    ...p.runwayProducts,
                                    [prod.id]: {
                                      ...prod,
                                      price: nextPrice,
                                      priceStr: formatMoney(nextPrice),
                                    },
                                  },
                                }));
                              }}
                            />
                          </label>

                          <DiscountSelect
                            value={discountPct}
                            label={prod.name}
                            onChange={(nextPct) =>
                              updateDraft((p) => ({
                                ...p,
                                runwayProducts: {
                                  ...p.runwayProducts,
                                  [prod.id]: setOptionalDiscountField(prod, nextPct),
                                },
                              }))
                            }
                          />

                          <AvailabilitySelect
                            soldOut={soldOut}
                            availablePieces={prod.availablePieces}
                            label={prod.name}
                            onChange={({ soldOut: nextSold, availablePieces: nextPieces }) =>
                              updateDraft((p) => ({
                                ...p,
                                runwayProducts: {
                                  ...p.runwayProducts,
                                  [prod.id]: applyAvailabilityPatch(prod, nextSold, nextPieces),
                                },
                              }))
                            }
                          />

                          <label className="adm-btn adm-btn--sm" style={{ cursor: 'pointer' }}>
                            {uploadingKey === `rp-${prod.id}` ? 'Uploading…' : 'Photo'}
                            <input
                              type="file"
                              accept="image/*"
                              style={{ display: 'none' }}
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file) return;
                                const url = await uploadImage(file, 'products', `rp-${prod.id}`);
                                if (!url) return;
                                updateDraft((p) => ({
                                  ...p,
                                  runwayProducts: {
                                    ...p.runwayProducts,
                                    [prod.id]: { ...prod, image: url },
                                  },
                                }));
                              }}
                            />
                          </label>

                          <button
                            type="button"
                            className="adm-btn adm-btn--sm"
                            onClick={() => {
                              const nextArchived = !archived;
                              updateDraft((p) => {
                                const currentProd = p.runwayProducts[prod.id];
                                if (!currentProd) return p;
                                const nextProd: RunwayProduct = { ...currentProd };
                                if (nextArchived) nextProd.archived = true;
                                else delete nextProd.archived;
                                return {
                                  ...p,
                                  runwayProducts: {
                                    ...p.runwayProducts,
                                    [prod.id]: nextProd,
                                  },
                                };
                              });
                              onNotify(
                                nextArchived
                                  ? `Archived "${prod.name}". Click Publish Changes to update the live store.`
                                  : `Restored "${prod.name}". Click Publish Changes to make it live.`
                              );
                            }}
                          >
                            {archived ? 'Restore' : 'Archive'}
                          </button>

                          <button
                            type="button"
                            className="adm-btn adm-btn--sm adm-btn--danger"
                            onClick={() => {
                              const confirmMsg = isPinned
                                ? `Delete "${prod.name}"? It will also be unpinned from Runway Looks.`
                                : `Delete "${prod.name}"?`;
                              if (typeof window !== 'undefined' && !window.confirm(confirmMsg)) {
                                return;
                              }
                              updateDraft((p) => {
                                const nextRunway = { ...p.runwayProducts };
                                delete nextRunway[prod.id];
                                const nextLooks = p.looks.map((lk) => ({
                                  ...lk,
                                  pins: lk.pins.filter((pin) => pin.productId !== prod.id),
                                }));
                                const nextDeleted = Array.from(
                                  new Set([...(p.deletedProductIds ?? []), prod.id])
                                );
                                return {
                                  ...p,
                                  runwayProducts: nextRunway,
                                  looks: nextLooks,
                                  deletedProductIds: nextDeleted,
                                };
                              });
                              onNotify(`Deleted "${prod.name}". Click Publish Changes to update the live store.`);
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    );
  }

  /* ---------------------------------------------------------
     SECTION 2: Runway Looks
     --------------------------------------------------------- */
  if (section === 'looks') {
    return (
      <div className="adm-looks-layout">
        {/* Compact horizontal strip on mobile (< 980px), vertical list on desktop */}
        <section className="adm-panel adm-looks-list-panel">
          <div className="adm-panel-head">
            <div>
              <h2>Runway Looks ({draft.looks.length})</h2>
              <span className="adm-panel-sub">Select, reorder, or add hero looks</span>
            </div>
            <button
              type="button"
              className="adm-btn adm-btn--sm adm-btn--primary"
              onClick={handleAddLook}
            >
              + Add Look
            </button>
          </div>

          <div className="adm-looks-list">
            {draft.looks.map((look, idx) => (
              <div
                key={look.key}
                className={`adm-look-row${idx === safeLookIdx ? ' is-selected' : ''}`}
              >
                <button
                  type="button"
                  className="adm-look-select"
                  onClick={() => setSelectedLookIdx(idx)}
                >
                  <img src={look.image640} alt="" className="adm-look-thumb" />
                  <div className="adm-look-meta">
                    <strong>
                      {String(idx + 1).padStart(2, '0')} · {look.name}
                    </strong>
                    <span>{look.pins.length} pinned piece{look.pins.length === 1 ? '' : 's'}</span>
                  </div>
                </button>
                <div className="adm-look-btns">
                  <button
                    type="button"
                    className="adm-btn adm-btn--sm"
                    disabled={idx === 0}
                    aria-label={`Move ${look.name} up`}
                    onClick={() => handleMoveLook(idx, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="adm-btn adm-btn--sm"
                    disabled={idx === draft.looks.length - 1}
                    aria-label={`Move ${look.name} down`}
                    onClick={() => handleMoveLook(idx, 1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="adm-btn adm-btn--sm adm-btn--danger"
                    disabled={draft.looks.length <= 1}
                    onClick={() => handleDeleteLook(idx)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {activeLook && (
          <section className="adm-panel">
            <div className="adm-panel-head">
              <div>
                <h2>
                  Edit Look {String(safeLookIdx + 1).padStart(2, '0')} — {activeLook.name}
                </h2>
                <span className="adm-panel-sub">Model photo, title, and interactive hotspot pins</span>
              </div>
            </div>

            <div className="adm-form">
              <div className="adm-look-preview-bar">
                <img
                  src={activeLook.image640}
                  alt={activeLook.name}
                  className="adm-look-preview-img"
                />
                <div className="adm-field" style={{ flex: 1 }}>
                  <span className="adm-field-label">Upload Model Photo</span>
                  <input
                    className="adm-input"
                    style={{ paddingTop: 7 }}
                    type="file"
                    accept="image/*"
                    disabled={uploadingKey === `look-${safeLookIdx}`}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      const url = await uploadImage(file, 'looks', `look-${safeLookIdx}`);
                      if (!url) return;
                      updateDraft((p) => ({
                        ...p,
                        looks: p.looks.map((lk, i) =>
                          i === safeLookIdx ? { ...lk, image640: url, image1080: url } : lk
                        ),
                      }));
                    }}
                  />
                  <span className="adm-meta-line">
                    {uploadingKey === `look-${safeLookIdx}`
                      ? 'Optimizing & uploading photo…'
                      : activeLook.image640}
                  </span>
                </div>
              </div>

              <div className="adm-field-row">
                <label className="adm-field">
                  <span className="adm-field-label">Look Name</span>
                  <input
                    className="adm-input"
                    type="text"
                    value={activeLook.name}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        looks: p.looks.map((lk, i) =>
                          i === safeLookIdx ? { ...lk, name: e.target.value } : lk
                        ),
                      }))
                    }
                  />
                </label>

                <label className="adm-field">
                  <span className="adm-field-label">Description</span>
                  <input
                    className="adm-input"
                    type="text"
                    value={activeLook.description}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        looks: p.looks.map((lk, i) =>
                          i === safeLookIdx ? { ...lk, description: e.target.value } : lk
                        ),
                      }))
                    }
                  />
                </label>
              </div>

              <div className="adm-pins-head">
                <span className="adm-field-label">Pinned Pieces ({activeLook.pins.length})</span>
                <button
                  type="button"
                  className="adm-btn adm-btn--sm"
                  onClick={() => {
                    const fallbackId = runwayProductList[0]?.id ?? 'tshirt';
                    updateDraft((p) => ({
                      ...p,
                      looks: p.looks.map((lk, i) =>
                        i === safeLookIdx
                          ? {
                              ...lk,
                              pins: [...lk.pins, { productId: fallbackId, x: 50, y: 50 }],
                            }
                          : lk
                      ),
                    }));
                  }}
                >
                  + Add Pin
                </button>
              </div>

              <div className="adm-list">
                {activeLook.pins.map((pin, pIdx) => {
                  const selectedProd = draft.runwayProducts[pin.productId];
                  return (
                    <div className="adm-pin-row" key={`${activeLook.key}-pin-${pIdx}`}>
                      <div className="adm-pin-product">
                        <div className="adm-pin-thumb">
                          {selectedProd?.image ? (
                            <img src={selectedProd.image} alt="" loading="lazy" />
                          ) : (
                            <span>#{pIdx + 1}</span>
                          )}
                        </div>
                        <select
                          className="adm-select"
                          aria-label={`Pin ${pIdx + 1} product`}
                          value={pin.productId}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              looks: p.looks.map((lk, i) =>
                                i === safeLookIdx
                                  ? {
                                      ...lk,
                                      pins: lk.pins.map((pn, j) =>
                                        j === pIdx ? { ...pn, productId: e.target.value } : pn
                                      ),
                                    }
                                  : lk
                              ),
                            }))
                          }
                        >
                          {runwayProductList.map((prod) => (
                            <option key={prod.id} value={prod.id}>
                              {prod.name} ({prod.priceStr})
                            </option>
                          ))}
                        </select>
                      </div>

                      <label className="adm-pin-coord">
                        <span>X%</span>
                        <input
                          className="adm-input"
                          type="number"
                          min={5}
                          max={95}
                          value={pin.x}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              looks: p.looks.map((lk, i) =>
                                i === safeLookIdx
                                  ? {
                                      ...lk,
                                      pins: lk.pins.map((pn, j) =>
                                        j === pIdx ? { ...pn, x: Number(e.target.value) || 50 } : pn
                                      ),
                                    }
                                  : lk
                              ),
                            }))
                          }
                        />
                      </label>

                      <label className="adm-pin-coord">
                        <span>Y%</span>
                        <input
                          className="adm-input"
                          type="number"
                          min={5}
                          max={95}
                          value={pin.y}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              looks: p.looks.map((lk, i) =>
                                i === safeLookIdx
                                  ? {
                                      ...lk,
                                      pins: lk.pins.map((pn, j) =>
                                        j === pIdx ? { ...pn, y: Number(e.target.value) || 50 } : pn
                                      ),
                                    }
                                  : lk
                              ),
                            }))
                          }
                        />
                      </label>

                      <label className="adm-check" style={{ whiteSpace: 'nowrap' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(pin.isNew)}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              looks: p.looks.map((lk, i) =>
                                i === safeLookIdx
                                  ? {
                                      ...lk,
                                      pins: lk.pins.map((pn, j) =>
                                        j === pIdx ? { ...pn, isNew: e.target.checked } : pn
                                      ),
                                    }
                                  : lk
                              ),
                            }))
                          }
                        />
                        <span>New</span>
                      </label>

                      <button
                        type="button"
                        className="adm-btn adm-btn--sm adm-btn--danger"
                        aria-label={`Remove pin ${pIdx + 1}`}
                        onClick={() =>
                          updateDraft((p) => ({
                            ...p,
                            looks: p.looks.map((lk, i) =>
                              i === safeLookIdx
                                ? { ...lk, pins: lk.pins.filter((_, j) => j !== pIdx) }
                                : lk
                            ),
                          }))
                        }
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}
      </div>
    );
  }

  /* ---------------------------------------------------------
     SECTION 3: Banner & Copy
     --------------------------------------------------------- */
  return (
    <div className="adm-section-stack">
      <section className="adm-panel">
        <div className="adm-panel-head">
          <div>
            <h2>Announcement Tag</h2>
            <span className="adm-panel-sub">
              Hangs under the logo on the home page. Editing the message makes it reappear for visitors who dismissed it.
            </span>
          </div>
          <span
            className={`adm-badge ${
              draft.announcement.enabled && draft.announcement.message.trim()
                ? 'adm-badge--ready'
                : ''
            }`}
          >
            {draft.announcement.enabled && draft.announcement.message.trim() ? 'Live' : 'Hidden'}
          </span>
        </div>

        <div className="adm-announce-preview" aria-label="Live announcement tag preview">
          <span className="adm-announce-preview-label">Preview</span>
          <div className="adm-announce-pill">
            {draft.announcement.eyebrow && (
              <span className="adm-announce-eyebrow">{draft.announcement.eyebrow}</span>
            )}
            <span className="adm-announce-msg">
              {draft.announcement.message.trim() || 'Add a message below to display the banner.'}
            </span>
            {draft.announcement.linkLabel && (
              <span className="adm-announce-cta">{draft.announcement.linkLabel} →</span>
            )}
          </div>
        </div>

        <div className="adm-form">
          <label className="adm-check">
            <input
              type="checkbox"
              checked={draft.announcement.enabled}
              onChange={(e) =>
                updateDraft((p) => ({
                  ...p,
                  announcement: { ...p.announcement, enabled: e.target.checked },
                }))
              }
            />
            <span>Show the announcement banner on the Home Page</span>
          </label>

          <div className="adm-field-row">
            <label className="adm-field">
              <span className="adm-field-label">Small Label / Eyebrow</span>
              <input
                className="adm-input"
                type="text"
                maxLength={40}
                placeholder="December Gift"
                value={draft.announcement.eyebrow}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    announcement: { ...p.announcement, eyebrow: e.target.value },
                  }))
                }
              />
            </label>
            <label className="adm-field">
              <span className="adm-field-label">Button Label (optional)</span>
              <input
                className="adm-input"
                type="text"
                maxLength={40}
                placeholder="Shop now"
                value={draft.announcement.linkLabel}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    announcement: { ...p.announcement, linkLabel: e.target.value },
                  }))
                }
              />
            </label>
          </div>

          <label className="adm-field">
            <span className="adm-field-label">Message</span>
            <textarea
              className="adm-textarea"
              rows={2}
              maxLength={160}
              placeholder="Zero delivery fees all December. Every piece ships on us."
              value={draft.announcement.message}
              onChange={(e) =>
                updateDraft((p) => ({
                  ...p,
                  announcement: { ...p.announcement, message: e.target.value },
                }))
              }
            />
          </label>

          <label className="adm-field">
            <span className="adm-field-label">Button Link (optional)</span>
            <input
              className="adm-input"
              type="text"
              maxLength={300}
              placeholder="#store-clothing or https://…"
              value={draft.announcement.linkUrl}
              onChange={(e) =>
                updateDraft((p) => ({
                  ...p,
                  announcement: { ...p.announcement, linkUrl: e.target.value },
                }))
              }
            />
          </label>
        </div>
      </section>

      <div className="adm-home-grid">
        <section className="adm-panel">
          <div className="adm-panel-head">
            <div>
              <h2>Hero &amp; Bundle Offer</h2>
              <span className="adm-panel-sub">Top showcase headline, bundle discount, and rotation</span>
            </div>
          </div>

          <div className="adm-form">
            <label className="adm-field">
              <span className="adm-field-label">Hero Title</span>
              <input
                className="adm-input"
                type="text"
                value={draft.hero.title}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, hero: { ...p.hero, title: e.target.value } }))
                }
              />
            </label>

            <label className="adm-field">
              <span className="adm-field-label">Hero Subtitle</span>
              <textarea
                className="adm-textarea"
                rows={2}
                value={draft.hero.subtitle}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    hero: { ...p.hero, subtitle: e.target.value },
                  }))
                }
              />
            </label>

            <div className="adm-field-row">
              <label className="adm-field">
                <span className="adm-field-label">Look Panel Heading</span>
                <input
                  className="adm-input"
                  type="text"
                  value={draft.hero.panelTitle}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      hero: { ...p.hero, panelTitle: e.target.value },
                    }))
                  }
                />
              </label>

              <label className="adm-field">
                <span className="adm-field-label">Bundle Title</span>
                <input
                  className="adm-input"
                  type="text"
                  value={draft.hero.bundleTitle}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      hero: { ...p.hero, bundleTitle: e.target.value },
                    }))
                  }
                />
              </label>
            </div>

            <div className="adm-field-row">
              <label className="adm-field">
                <span className="adm-field-label">Bundle Discount (%)</span>
                <input
                  className="adm-input"
                  type="number"
                  min={0}
                  max={80}
                  value={draft.hero.bundleDiscountPct}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      hero: {
                        ...p.hero,
                        bundleDiscountPct: Number(e.target.value) || 0,
                      },
                    }))
                  }
                />
              </label>

              <label className="adm-field">
                <span className="adm-field-label">Autoplay Speed (ms)</span>
                <input
                  className="adm-input"
                  type="number"
                  min={2000}
                  max={15000}
                  step={250}
                  value={draft.hero.autoplaySpeedMs}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      hero: {
                        ...p.hero,
                        autoplaySpeedMs: Number(e.target.value) || 5000,
                      },
                    }))
                  }
                />
              </label>
            </div>

            <label className="adm-check">
              <input
                type="checkbox"
                checked={draft.hero.autoplay}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    hero: { ...p.hero, autoplay: e.target.checked },
                  }))
                }
              />
              <span>Enable automatic look rotation on page load</span>
            </label>
          </div>
        </section>

        <section className="adm-panel">
          <div className="adm-panel-head">
            <div>
              <h2>Virtual Store Info Copy</h2>
              <span className="adm-panel-sub">Header subline and floating info popover copy</span>
            </div>
          </div>

          <div className="adm-form">
            <label className="adm-field">
              <span className="adm-field-label">Showroom Subline</span>
              <input
                className="adm-input"
                type="text"
                value={draft.storefront.subline}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    storefront: { ...p.storefront, subline: e.target.value },
                  }))
                }
              />
            </label>

            <label className="adm-field">
              <span className="adm-field-label">Info Popover Title</span>
              <input
                className="adm-input"
                type="text"
                value={draft.storefront.guideTitle}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    storefront: { ...p.storefront, guideTitle: e.target.value },
                  }))
                }
              />
            </label>

            <label className="adm-field">
              <span className="adm-field-label">Info Popover Copy</span>
              <textarea
                className="adm-textarea"
                rows={3}
                value={draft.storefront.guideBody}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    storefront: { ...p.storefront, guideBody: e.target.value },
                  }))
                }
              />
            </label>

            <label className="adm-field">
              <span className="adm-field-label">Outfit Studio CTA Label</span>
              <input
                className="adm-input"
                type="text"
                value={draft.storefront.studioCtaLabel}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    storefront: { ...p.storefront, studioCtaLabel: e.target.value },
                  }))
                }
              />
            </label>
          </div>
        </section>
      </div>

      {/* Danger Zone */}
      <section className="adm-panel adm-danger-zone">
        <div className="adm-panel-head" style={{ marginBottom: 0 }}>
          <div>
            <h2>Danger Zone — Reset Home Page</h2>
            <span className="adm-panel-sub">
              Restores seeded factory defaults across prices, looks, banner, and copy. This cannot be undone.
            </span>
          </div>
          <button
            type="button"
            className="adm-btn adm-btn--danger"
            disabled={resetting || saving}
            onClick={confirmReset}
          >
            {resetting ? 'Resetting…' : 'Reset to Factory Defaults'}
          </button>
        </div>
      </section>
    </div>
  );
}
