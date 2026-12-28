'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { RAIL_POLY } from '@/lib/catalog';
import {
  hasGarmentBackView,
  resolveGarmentColorway,
  resolveGarmentFaceUrl,
  resolveStoreCollectionTarget,
  type StoreNavigateDetail,
} from '@/lib/collection-gallery';
import {
  getSimilarClothingItems,
  getSimilarShelfItems,
  type SimilarClothRecommendation,
} from '@/lib/similar-clothes';
import { clampDiscountPct, formatMoney, getDiscountedPrice } from '@/lib/money';
import {
  firstAvailableSize,
  formatAvailablePiecesLabel,
  isItemSoldOut,
  isSizeAvailableForItem,
} from '@/lib/product-availability';
import { useStylingBag } from '@/context/StylingBagContext';
import type { RailCategory, RailCategoryKey } from '@/types/catalog';
import {
  DEFAULT_HOME_STOREFRONT,
  type HomeShelfMap,
  type HomeStorefrontConfig,
} from '@/types/homepage';
import { CapsShowcaseStage } from './rail/CapsShowcaseStage';
import { ClothingHangerStage } from './rail/ClothingHangerStage';
import { CollectionGalleryStage } from './rail/CollectionGalleryStage';
import {
  flyRailToBag,
  parseRailPrice,
  RAIL_SIZES,
  type RailColorway,
} from './rail/rail-constants';
import {
  flyShelfItemToBag,
  SHELF_PRODUCTS,
  STORE_DEPARTMENTS,
  type ShelfProduct,
  type StoreDepartmentKey,
} from './rail/rail-store-data';
import { RailDetailModal } from './rail/RailDetailModal';
import { RailHeader } from './rail/RailHeader';
import { RailMobileDrawer, type MobileDrawerTarget } from './rail/RailMobileDrawer';
import { RailShelfGrid } from './rail/RailShelfGrid';

interface Props {
  sheetUrl: string;
  categories: Record<RailCategoryKey, RailCategory>;
  storefrontConfig?: HomeStorefrontConfig;
  shelfProducts?: HomeShelfMap;
}

declare global {
  interface Window {
    __closet?: {
      sec: HTMLElement;
      readonly open: number;
      readonly hov: number;
      readonly view: 'gallery' | 'rail';
      setView: (mode: 'gallery' | 'rail') => void;
      setCategory: (cat: RailCategoryKey) => void;
      openG: (k: number) => void;
      step: (d: number) => void;
      closeG: () => void;
      setHov: (k: number) => void;
      handleKey: (key: string) => void;
    };
  }
}

export function ClothingRailSection({
  sheetUrl,
  categories,
  storefrontConfig,
  shelfProducts,
}: Props) {
  const storefront = storefrontConfig ?? DEFAULT_HOME_STOREFRONT;
  const activeCategories = useMemo<Record<RailCategoryKey, RailCategory>>(
    () =>
      Object.fromEntries(
        Object.entries(categories).map(([k, cat]) => [
          k,
          { ...cat, items: cat.items.filter((it) => !it.archived) },
        ])
      ) as Record<RailCategoryKey, RailCategory>,
    [categories]
  );
  const activeShelfCatalog = useMemo<Record<'caps' | 'bags' | 'shoes', readonly ShelfProduct[]>>(
    () => ({
      caps: (shelfProducts?.caps ?? SHELF_PRODUCTS.caps).filter((it) => !it.archived),
      bags: (shelfProducts?.bags ?? SHELF_PRODUCTS.bags).filter((it) => !it.archived),
      shoes: (shelfProducts?.shoes ?? SHELF_PRODUCTS.shoes).filter((it) => !it.archived),
    }),
    [shelfProducts]
  );
  const secRef = useRef<HTMLElement | null>(null);
  const { addRailItem, getBagTargetEl, stickyVisible } = useStylingBag();

  const [storeInView, setStoreInView] = useState(false);
  useEffect(() => {
    const section = secRef.current;
    if (!section) return;
    let frame = 0;
    const measure = () => {
      const rect = section.getBoundingClientRect();
      setStoreInView(rect.top < window.innerHeight * 0.45 && rect.bottom > window.innerHeight * 0.45);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  const [activeDept, setActiveDept] = useState<StoreDepartmentKey>('clothing');
  const [activeSubKey, setActiveSubKey] = useState<string>('shirts');
  const [clothingView, setClothingView] = useState<'gallery' | 'rail'>('rail');
  const [activeClothingCat, setActiveClothingCat] = useState<RailCategoryKey>('shirts');
  const [clothingIdx, setClothingIdx] = useState(0);
  const [clothingDetOpen, setClothingDetOpen] = useState(false);
  const [selectedSize, setSelectedSize] = useState<string>('M');
  const [selectedShelfSizes, setSelectedShelfSizes] = useState<Record<string, string>>({});
  const [colorway, setColorway] = useState<RailColorway['key']>('black');
  const [viewFace, setViewFace] = useState<'front' | 'back'>('front');

  // Shelf showroom view states (Caps / Bags / Shoes carousel panes)
  const [shelfFocusedIdx, setShelfFocusedIdx] = useState(0);
  const [shelfHoveredId, setShelfHoveredId] = useState<string | null>(null);
  const [shelfDetailIdx, setShelfDetailIdx] = useState<number | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [mobileDrawerTarget, setMobileDrawerTarget] = useState<MobileDrawerTarget | null>(null);

  const deptMeta = useMemo(
    () => STORE_DEPARTMENTS.find((d) => d.key === activeDept) ?? STORE_DEPARTMENTS[0],
    [activeDept]
  );

  const isShelfMode = deptMeta.viewMode === 'shelf';

  const activeSubMeta = useMemo(
    () => deptMeta.subTabs.find((s) => s.key === activeSubKey) ?? deptMeta.subTabs[0],
    [deptMeta, activeSubKey]
  );

  const shelfItems = useMemo(() => {
    if (!isShelfMode) return [];
    const deptKey = activeDept as 'caps' | 'bags' | 'shoes';
    const all = activeShelfCatalog[deptKey] ?? [];
    if (activeSubKey === 'all') return all;
    const filtered = all.filter((item) => item.subCat === activeSubKey);
    return filtered.length > 0 ? filtered : all;
  }, [activeDept, activeShelfCatalog, activeSubKey, isShelfMode]);

  const activeClothingCatObj = activeCategories[activeClothingCat];
  const clothingItems = useMemo(
    () => activeClothingCatObj?.items ?? [],
    [activeClothingCatObj]
  );
  const clothingCount = clothingItems.length;
  const safeClothingIdx =
    clothingCount > 0 ? ((clothingIdx % clothingCount) + clothingCount) % clothingCount : 0;
  const activeClothingItem = clothingCount > 0 ? clothingItems[safeClothingIdx] : undefined;

  const pendingColorwayRef = useRef<string | null>(null);
  const categoriesRef = useRef(activeCategories);
  categoriesRef.current = activeCategories;
  const activeShelfCatalogRef = useRef(activeShelfCatalog);
  activeShelfCatalogRef.current = activeShelfCatalog;

  // Keep colorway and view face synchronized when switching garment or category
  useEffect(() => {
    const pending = pendingColorwayRef.current;
    pendingColorwayRef.current = null;
    if (pending && activeClothingItem?.colorways?.some((cw) => cw.key === pending)) {
      setColorway(pending);
      setViewFace('front');
      return;
    }
    const defaultCw = activeClothingItem?.colorways?.[0]?.key ?? 'black';
    setColorway(defaultCw);
    setViewFace('front');
  }, [activeClothingCat, safeClothingIdx, activeClothingItem]);

  const selectClothingCategory = useCallback(
    (cat: RailCategoryKey) => {
      if (!categories[cat]) return;
      setClothingDetOpen(false);
      setActiveClothingCat(cat);
      setActiveSubKey(cat);
      setClothingIdx(0);
    },
    [categories]
  );

  const handleSelectDepartment = useCallback(
    (deptKey: StoreDepartmentKey) => {
      const nextDept = STORE_DEPARTMENTS.find((d) => d.key === deptKey);
      if (!nextDept) return;
      setClothingDetOpen(false);
      setShelfDetailIdx(null);
      setShelfHoveredId(null);
      setShelfFocusedIdx(0);
      setMobileDrawerTarget(null);
      setInfoOpen(false);
      setActiveDept(deptKey);
      const defaultSub = nextDept.subTabs[0];
      setActiveSubKey(defaultSub.key);
      setSelectedSize(deptKey === 'shoes' ? '42' : nextDept.sizes[1] ?? nextDept.sizes[0]);
      if (nextDept.viewMode === 'rail' && defaultSub.railCat) {
        setActiveClothingCat(defaultSub.railCat);
        setClothingIdx(0);
      }
    },
    []
  );

  const handleSelectDepartmentRef = useRef(handleSelectDepartment);
  handleSelectDepartmentRef.current = handleSelectDepartment;

  useEffect(() => {
    const parseHashDept = (hash: string): StoreDepartmentKey | null => {
      const clean = hash.replace(/^#/, '').toLowerCase();
      if (clean === 'store-clothing' || clean === 'rail-shirts') return 'clothing';
      if (clean === 'store-caps') return 'caps';
      // if (clean === 'store-bags') return 'bags';
      // if (clean === 'store-shoes') return 'shoes';
      return null;
    };

    const applyFromHash = (scroll: boolean) => {
      const dept = parseHashDept(window.location.hash);
      if (!dept) return;
      handleSelectDepartmentRef.current(dept);
      if (scroll) {
        requestAnimationFrame(() => {
          secRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
    };

    const onNavigateStore = (evt: Event) => {
      const detail = (evt as CustomEvent<StoreNavigateDetail>).detail;
      if (!detail?.dept || !STORE_DEPARTMENTS.some((d) => d.key === detail.dept)) return;
      const hasTargetHint = Boolean(
        detail.itemName || detail.imageUrl || detail.cat || detail.colorwayKey
      );
      if (hasTargetHint) {
        const match = resolveStoreCollectionTarget(
          categoriesRef.current,
          activeShelfCatalogRef.current,
          detail
        );
        if (match) {
          setClothingDetOpen(false);
          setShelfDetailIdx(null);
          setShelfHoveredId(null);
          setMobileDrawerTarget(null);
          setInfoOpen(false);
          if (match.dept === 'clothing') {
            setActiveDept('clothing');
            setActiveClothingCat(match.cat);
            setActiveSubKey(match.cat);
            setClothingIdx(match.index);
            pendingColorwayRef.current = match.colorwayKey ?? null;
            if (match.colorwayKey) {
              setColorway(match.colorwayKey);
            }
            setViewFace('front');
          } else {
            handleSelectDepartmentRef.current(match.dept);
            setShelfFocusedIdx(match.index);
          }
          if (detail.scroll) {
            requestAnimationFrame(() => {
              secRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
          }
          return;
        }
      }
      handleSelectDepartmentRef.current(detail.dept);
      if (detail.scroll) {
        requestAnimationFrame(() => {
          secRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
    };

    const onHashChange = () => applyFromHash(true);

    // Handle deep-links arriving from /builder or direct URLs like /#store-caps
    applyFromHash(true);

    window.addEventListener('linox:navigate-store', onNavigateStore);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('linox:navigate-store', onNavigateStore);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  const handleSelectSubTab = useCallback(
    (subKey: string) => {
      const sub = deptMeta.subTabs.find((t) => t.key === subKey);
      if (!sub) return;
      setActiveSubKey(subKey);
      setShelfFocusedIdx(0);
      setShelfDetailIdx(null);
      if (deptMeta.viewMode === 'rail' && sub.railCat) {
        selectClothingCategory(sub.railCat);
      }
    },
    [deptMeta, selectClothingCategory]
  );

  const handlePagePrev = useCallback(() => {
    if (isShelfMode) {
      if (shelfItems.length === 0) return;
      const len = shelfItems.length;
      if (shelfDetailIdx !== null) {
        setShelfDetailIdx((shelfDetailIdx - 1 + len) % len);
      } else {
        setShelfFocusedIdx((prev) => (prev - 1 + len) % len);
      }
      return;
    }
    if (clothingCount <= 1) return;
    setClothingIdx((prev) => (prev - 1 + clothingCount) % clothingCount);
  }, [isShelfMode, shelfItems.length, shelfDetailIdx, clothingCount]);

  const handlePageNext = useCallback(() => {
    if (isShelfMode) {
      if (shelfItems.length === 0) return;
      const len = shelfItems.length;
      if (shelfDetailIdx !== null) {
        setShelfDetailIdx((shelfDetailIdx + 1) % len);
      } else {
        setShelfFocusedIdx((prev) => (prev + 1) % len);
      }
      return;
    }
    if (clothingCount <= 1) return;
    setClothingIdx((prev) => (prev + 1) % clothingCount);
  }, [isShelfMode, shelfItems.length, shelfDetailIdx, clothingCount]);

  const addClothingItemToBag = useCallback(
    (idx: number, sourceEl: HTMLElement | null) => {
      const item = clothingItems[idx];
      if (!item || isItemSoldOut(item)) return;
      const chosenSize = firstAvailableSize(RAIL_SIZES, item, selectedSize);
      if (!isSizeAvailableForItem(chosenSize, item)) return;
      const matchedCw = resolveGarmentColorway(item, colorway);
      const cwLabel = (matchedCw?.label ?? colorway).toUpperCase();
      const activeImg = matchedCw?.imageUrl ?? item.imageUrl;
      const basePrice = parseRailPrice(item.price);
      const discountPct = clampDiscountPct(item.discountPct);
      const effectivePrice = getDiscountedPrice(basePrice, discountPct);
      const hasDiscount = discountPct > 0 && basePrice > 0;
      addRailItem({
        id: `${activeClothingCat}-${item.spriteIndex}-${chosenSize}-${cwLabel}`,
        name: item.name,
        category: activeCategories[activeClothingCat]?.label ?? 'Clothing',
        priceStr: hasDiscount ? formatMoney(effectivePrice) : item.price,
        originalPriceStr: hasDiscount ? item.price : undefined,
        discountPct: hasDiscount ? discountPct : undefined,
        maxQuantity: item.availablePieces,
        price: effectivePrice,
        size: chosenSize,
        colorway: cwLabel,
        spriteIndex: item.spriteIndex,
        imageUrl: activeImg,
        sourceType: 'rail',
      });
      flyRailToBag(sourceEl, getBagTargetEl(), sheetUrl, item.spriteIndex, activeImg);
    },
    [clothingItems, colorway, activeClothingCat, selectedSize, activeCategories, addRailItem, getBagTargetEl, sheetUrl]
  );

  const inspectClothingAt = useCallback(
    (idx: number) => {
      const item = clothingItems[idx];
      if (!item) return;
      setClothingIdx(idx);
      setClothingDetOpen(true);
    },
    [clothingItems]
  );

  // Keyboard navigation across Clothing Gallery and Shelf detail modes
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (isShelfMode) {
        if (shelfDetailIdx === null || shelfItems.length === 0) return;
        if (e.key === 'Escape') {
          setShelfDetailIdx(null);
        } else if (e.key === 'ArrowRight') {
          setShelfDetailIdx((prev) => (prev === null ? 0 : (prev + 1) % shelfItems.length));
        } else if (e.key === 'ArrowLeft') {
          setShelfDetailIdx((prev) =>
            prev === null ? 0 : (prev - 1 + shelfItems.length) % shelfItems.length
          );
        }
        return;
      }

      if (e.key === 'Enter' && target?.closest('button, a')) return;
      if (!['ArrowRight', 'ArrowLeft', 'Enter', 'Escape'].includes(e.key)) return;

      if (clothingDetOpen) {
        if (e.key === 'Escape') setClothingDetOpen(false);
        else if (e.key === 'ArrowRight') handlePageNext();
        else if (e.key === 'ArrowLeft') handlePagePrev();
        return;
      }

      const sec = secRef.current;
      if (!sec) return;
      const rect = sec.getBoundingClientRect();
      if (rect.bottom > 0 && rect.top < window.innerHeight) {
        if (e.key === 'ArrowRight') handlePageNext();
        else if (e.key === 'ArrowLeft') handlePagePrev();
        else if (e.key === 'Enter') inspectClothingAt(safeClothingIdx);
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    isShelfMode,
    shelfDetailIdx,
    shelfItems.length,
    clothingDetOpen,
    handlePageNext,
    handlePagePrev,
    inspectClothingAt,
    safeClothingIdx,
  ]);

  // Preserve window.__closet debugging/automation handle
  useEffect(() => {
    const sec = secRef.current;
    if (!sec) return;
    window.__closet = {
      sec,
      get open() {
        return clothingDetOpen ? safeClothingIdx : -1;
      },
      get hov() {
        return safeClothingIdx;
      },
      get view() {
        return clothingView;
      },
      setView(mode: 'gallery' | 'rail') {
        setClothingView(mode);
      },
      setCategory: selectClothingCategory,
      openG(k: number) {
        if (k >= 0 && k < clothingCount) {
          setClothingIdx(k);
          setClothingDetOpen(true);
        }
      },
      step(d: number) {
        if (clothingCount <= 1) return;
        setClothingIdx((prev) => (prev + d + clothingCount) % clothingCount);
      },
      closeG() {
        setClothingDetOpen(false);
      },
      setHov(k: number) {
        if (k >= 0 && k < clothingCount) setClothingIdx(k);
      },
      handleKey(key: string) {
        if (clothingDetOpen) {
          if (key === 'ArrowRight') handlePageNext();
          else if (key === 'ArrowLeft') handlePagePrev();
          else if (key === 'Escape') setClothingDetOpen(false);
          return;
        }
        if (key === 'ArrowRight') handlePageNext();
        else if (key === 'ArrowLeft') handlePagePrev();
        else if (key === 'Enter') inspectClothingAt(safeClothingIdx);
      },
    };
    return () => {
      delete window.__closet;
    };
  }, [
    clothingDetOpen,
    safeClothingIdx,
    clothingView,
    clothingCount,
    selectClothingCategory,
    handlePageNext,
    handlePagePrev,
    inspectClothingAt,
  ]);

  const addProductToBag = useCallback(
    (item: ShelfProduct, size: string, sourceEl: HTMLElement | null) => {
      if (isItemSoldOut(item)) return;
      const deptSizes = STORE_DEPARTMENTS.find((d) => d.key === item.dept)?.sizes ?? [size];
      const chosenSize = firstAvailableSize(deptSizes, item, size);
      if (!isSizeAvailableForItem(chosenSize, item)) return;
      const matchedCw = item.colorways?.length
        ? item.colorways.find((c) => c.key === colorway) ?? item.colorways[0]
        : undefined;
      const cwLabel = (matchedCw?.label ?? 'BLACK').toUpperCase();
      const activeImg = matchedCw?.imageUrl ?? item.imageUrl;
      const discountPct = clampDiscountPct(item.discountPct);
      const effectivePrice = getDiscountedPrice(item.price, discountPct);
      const hasDiscount = discountPct > 0 && item.price > 0;
      addRailItem({
        id: `${item.id}-${chosenSize}-${cwLabel}`,
        name: item.name,
        category: item.dept.charAt(0).toUpperCase() + item.dept.slice(1),
        priceStr: hasDiscount ? formatMoney(effectivePrice) : item.priceStr,
        originalPriceStr: hasDiscount ? item.priceStr : undefined,
        discountPct: hasDiscount ? discountPct : undefined,
        maxQuantity: item.availablePieces,
        price: effectivePrice,
        size: chosenSize,
        colorway: cwLabel,
        spriteIndex: 0,
        imageUrl: activeImg,
        sourceType: 'shelf',
      });
      flyShelfItemToBag(sourceEl, getBagTargetEl(), activeImg, item.blendMultiply);
    },
    [colorway, addRailItem, getBagTargetEl]
  );

  const capsPaneItems = useMemo(() => {
    const items = activeShelfCatalog.caps;
    if (activeDept === 'caps' && activeSubKey !== 'all') {
      const f = items.filter((c) => c.subCat === activeSubKey);
      if (f.length > 0) return f;
    }
    return items;
  }, [activeDept, activeShelfCatalog.caps, activeSubKey]);

  /* Bags & Shoes shelf panes commented out for now
  const bagsPaneItems = useMemo(() => {
    const items = activeShelfCatalog.bags;
    if (activeDept === 'bags' && activeSubKey !== 'all') {
      const f = items.filter((b) => b.subCat === activeSubKey);
      if (f.length > 0) return f;
    }
    return items;
  }, [activeDept, activeShelfCatalog.bags, activeSubKey]);

  const shoesPaneItems = useMemo(() => {
    const items = activeShelfCatalog.shoes;
    if (activeDept === 'shoes' && activeSubKey !== 'all') {
      const f = items.filter((s) => s.subCat === activeSubKey);
      if (f.length > 0) return f;
    }
    return items;
  }, [activeDept, activeShelfCatalog.shoes, activeSubKey]);
  */

  const carouselIndex =
    activeDept === 'clothing'
      ? 0
      : activeDept === 'caps'
        ? 1
        : activeDept === 'bags'
          ? 2
          : 3;

  const openShelfItemOnClick = useCallback(
    (item: ShelfProduct, idx: number, defaultSize: string) => {
      const activeSz = selectedShelfSizes[item.id] ?? defaultSize;
      setSelectedSize(activeSz);
      setViewFace('front');
      setShelfFocusedIdx(idx);
      if (typeof window !== 'undefined' && window.innerWidth <= 749) {
        setMobileDrawerTarget({ kind: 'shelf', idx, item });
        return;
      }
      setShelfDetailIdx(idx);
    },
    [selectedShelfSizes]
  );

  const shelfCount = Math.max(1, shelfItems.length);
  const activeShelfIdx = shelfDetailIdx ?? shelfFocusedIdx;
  const safeRailCount = Math.max(1, clothingCount);
  const activePageLabel = isShelfMode
    ? `${String((activeShelfIdx % shelfCount) + 1).padStart(2, '0')} / ${String(shelfItems.length).padStart(2, '0')}`
    : clothingCount === 0
      ? '00 / 00'
      : `${String(safeClothingIdx + 1).padStart(2, '0')} / ${String(clothingCount).padStart(2, '0')}`;
  const pageProgress = isShelfMode
    ? ((activeShelfIdx % shelfCount) + 1) / shelfCount
    : clothingCount === 0
      ? 0
      : (safeClothingIdx + 1) / safeRailCount;

  const detOpen = isShelfMode ? shelfDetailIdx !== null : clothingDetOpen;
  const activeShelfDetailItem =
    isShelfMode && shelfDetailIdx !== null ? (shelfItems[shelfDetailIdx] ?? null) : null;
  const activeSizes = isShelfMode ? deptMeta.sizes : RAIL_SIZES;

  useEffect(() => {
    if (!isShelfMode) return;
    const focused = shelfItems[shelfFocusedIdx] ?? shelfItems[0];
    if (!focused) return;
    const cws = focused.colorways;
    if (cws && cws.length > 0 && !cws.some((c) => c.key === colorway)) {
      setColorway(cws[0].key);
      setViewFace('front');
    } else if (!cws || cws.length === 0) {
      setColorway('black');
    }
  }, [isShelfMode, shelfItems, shelfFocusedIdx, colorway]);

  const activeShelfColorways = useMemo(
    () =>
      activeShelfDetailItem?.colorways && activeShelfDetailItem.colorways.length > 0
        ? activeShelfDetailItem.colorways.map((c) => ({
            key: c.key,
            label: c.label,
            swatch: c.swatch,
          }))
        : undefined,
    [activeShelfDetailItem]
  );

  const resolvedShelfDetailItem = useMemo(() => {
    if (!activeShelfDetailItem) return null;
    const matchedCw =
      activeShelfDetailItem.colorways?.find((c) => c.key === colorway) ??
      activeShelfDetailItem.colorways?.[0];
    if (!matchedCw) return activeShelfDetailItem;
    return {
      ...activeShelfDetailItem,
      imageUrl:
        viewFace === 'back' && matchedCw.backImageUrl
          ? matchedCw.backImageUrl
          : matchedCw.imageUrl,
    };
  }, [activeShelfDetailItem, colorway, viewFace]);

  const activeClothingColorways = useMemo(
    () =>
      activeClothingItem?.colorways && activeClothingItem.colorways.length > 0
        ? activeClothingItem.colorways.map((c) => ({
            key: c.key,
            label: c.label,
            swatch: c.swatch,
          }))
        : undefined,
    [activeClothingItem]
  );

  const hasDedicatedBackImage = useMemo(
    () => (isShelfMode ? false : hasGarmentBackView(activeClothingItem, colorway)),
    [activeClothingItem, colorway, isShelfMode]
  );

  const clothingDetailFaceUrl = useMemo(
    () =>
      !isShelfMode && clothingDetOpen && activeClothingItem
        ? resolveGarmentFaceUrl(activeClothingItem, viewFace, colorway)
        : undefined,
    [isShelfMode, clothingDetOpen, activeClothingItem, viewFace, colorway]
  );

  const clothingStandaloneDetail = useMemo(() => {
    if (isShelfMode || !clothingDetOpen || !activeClothingItem) return undefined;
    const safeSprite = ((activeClothingItem.spriteIndex % 10) + 10) % 10;
    const basePrice = parseRailPrice(activeClothingItem.price);
    const discountPct = clampDiscountPct(activeClothingItem.discountPct);
    const hasDiscount = discountPct > 0 && basePrice > 0;
    const effectivePrice = getDiscountedPrice(basePrice, discountPct);
    const soldOut = isItemSoldOut(activeClothingItem);
    const piecesLabel = formatAvailablePiecesLabel(activeClothingItem.availablePieces, soldOut);
    return {
      name: activeClothingItem.name,
      imageUrl: clothingDetailFaceUrl,
      priceStr: hasDiscount ? formatMoney(effectivePrice) : activeClothingItem.price,
      originalPriceStr: hasDiscount ? activeClothingItem.price : undefined,
      discountPct: hasDiscount ? discountPct : undefined,
      availablePiecesLabel: piecesLabel ?? undefined,
      blendMultiply: false,
      ...(!clothingDetailFaceUrl
        ? {
            spriteFallback: {
              sheetUrl,
              spriteIndex: activeClothingItem.spriteIndex,
              clipPath: RAIL_POLY[safeSprite] ?? 'none',
            },
          }
        : {}),
    };
  }, [isShelfMode, clothingDetOpen, activeClothingItem, clothingDetailFaceUrl, sheetUrl]);

  const activeDetailItem = activeShelfDetailItem ?? activeClothingItem;
  const detailSoldOut = isItemSoldOut(activeDetailItem);
  const detailDisabledSizes = useMemo(
    () => activeSizes.filter((sz) => !isSizeAvailableForItem(sz, activeDetailItem)),
    [activeSizes, activeDetailItem]
  );
  const effectiveDetailSize = firstAvailableSize(activeSizes, activeDetailItem, selectedSize);

  const effectiveRailSize = useMemo(
    () => firstAvailableSize(RAIL_SIZES, activeClothingItem, selectedSize),
    [activeClothingItem, selectedSize]
  );

  const mobileTargetItem =
    mobileDrawerTarget?.kind === 'shelf'
      ? mobileDrawerTarget.item
      : mobileDrawerTarget?.kind === 'rail'
        ? clothingItems[mobileDrawerTarget.idx]
        : undefined;
  const mobileDisabledSizes = useMemo(
    () => activeSizes.filter((sz) => !isSizeAvailableForItem(sz, mobileTargetItem)),
    [activeSizes, mobileTargetItem]
  );
  const effectiveMobileSize = firstAvailableSize(activeSizes, mobileTargetItem, selectedSize);

  const similarDetailItems = useMemo<SimilarClothRecommendation[]>(() => {
    if (!detOpen) return [];
    if (!isShelfMode && activeClothingItem) {
      return getSimilarClothingItems({
        categories: activeCategories,
        activeCat: activeClothingCat,
        activeIndex: safeClothingIdx,
        activeColorwayKey: colorway,
        sheetUrl,
        limit: 5,
      });
    }
    if (isShelfMode && activeShelfDetailItem) {
      const deptKey = activeDept as 'caps' | 'bags' | 'shoes';
      const fullList = activeShelfCatalog[deptKey] ?? [];
      const fullIdx = fullList.findIndex((entry) => entry.id === activeShelfDetailItem.id);
      if (fullIdx < 0) return [];
      return getSimilarShelfItems({
        items: fullList,
        activeIndex: fullIdx,
        limit: 5,
      });
    }
    return [];
  }, [
    detOpen,
    isShelfMode,
    activeClothingItem,
    categories,
    activeClothingCat,
    safeClothingIdx,
    colorway,
    sheetUrl,
    activeShelfDetailItem,
    activeDept,
    activeShelfCatalog,
  ]);

  const hasSimilarDetail = detOpen && similarDetailItems.length > 0;

  // Scale the detail modal stage cleanly across desktop & mobile (and reserve room when similar dock is visible)
  useEffect(() => {
    const sec = secRef.current;
    if (!sec) return;
    const detEl = sec.querySelector('[data-oc-det]') as HTMLElement | null;
    const stageEl = sec.querySelector('[data-oc-stage]') as HTMLElement | null;
    const detArt = sec.querySelector('[data-oc-det-art]') as HTMLElement | null;
    if (!stageEl || !detArt) return;

    let roRaf = 0;
    const fitModal = () => {
      const vw = detEl?.clientWidth || stageEl.clientWidth || sec.clientWidth;
      const fullH = detEl?.clientHeight || sec.clientHeight || Math.max(420, stageEl.clientHeight);
      const vh = stageEl.clientHeight || Math.max(420, sec.clientHeight - 72);
      if (!vw || !vh) return;

      if (hasSimilarDetail) {
        const isMobile = window.innerWidth <= 749;
        const simReserve = isMobile ? 128 : 148;
        const availH = Math.max(360, fullH - simReserve);
        let detK = Math.min(vw / 1500, availH / 760);
        if (isMobile) {
          detK = Math.min(availH / 730, Math.max(detK, vw / 680));
        }
        detArt.style.transform = `scale(${detK})`;
        detArt.style.left = `${(vw - 1500 * detK) / 2}px`;
        detArt.style.top = `${Math.round(availH / 2 - 385 * detK)}px`;
        return;
      }

      let detK = Math.min(vw / 1500, (vh + 40) / 880);
      if (window.innerWidth <= 749) detK = Math.max(detK, vw / 640);
      detArt.style.transform = `scale(${detK})`;
      detArt.style.left = `${(vw - 1500 * detK) / 2}px`;
      detArt.style.top = `${(vh - 860 * detK) / 2}px`;
    };

    fitModal();
    window.addEventListener('resize', fitModal);
    const stageRO = new ResizeObserver(() => {
      cancelAnimationFrame(roRaf);
      roRaf = requestAnimationFrame(fitModal);
    });
    if (detEl) stageRO.observe(detEl);
    stageRO.observe(stageEl);
    stageRO.observe(sec);

    return () => {
      cancelAnimationFrame(roRaf);
      stageRO.disconnect();
      window.removeEventListener('resize', fitModal);
    };
  }, [hasSimilarDetail, detOpen]);

  const handleSelectSimilar = useCallback(
    (rec: SimilarClothRecommendation) => {
      if (rec.target.kind === 'clothing') {
        const target = rec.target;
        pendingColorwayRef.current = target.colorwayKey ?? null;
        setActiveDept('clothing');
        setActiveClothingCat(target.cat);
        setActiveSubKey(target.cat);
        setClothingIdx(target.index);
        if (target.colorwayKey) {
          setColorway(target.colorwayKey);
        }
        setViewFace('front');
        setClothingDetOpen(true);
        return;
      }

      if (rec.target.kind === 'shelf') {
        const target = rec.target;
        const fullList = activeShelfCatalog[target.dept] ?? [];
        const targetItem = fullList[target.index];
        if (!targetItem) return;
        const idxInCurrent = shelfItems.findIndex((entry) => entry.id === targetItem.id);
        const nextIdx = idxInCurrent >= 0 ? idxInCurrent : target.index;
        if (idxInCurrent < 0) {
          setActiveSubKey('all');
        }
        setShelfFocusedIdx(nextIdx);
        setShelfDetailIdx(nextIdx);
        setViewFace('front');
        const defaultSz = target.dept === 'shoes' ? '42' : deptMeta.sizes[1] ?? deptMeta.sizes[0];
        setSelectedSize(selectedShelfSizes[targetItem.id] ?? defaultSz);
      }
    },
    [activeShelfCatalog, shelfItems, deptMeta.sizes, selectedShelfSizes]
  );

  return (
    <section
      className={`oc-section${detOpen ? ' is-open' : ''}${isShelfMode ? ' is-shelf-mode' : ''}`}
      id="rail-shirts"
      ref={secRef}
      data-oc-rail={activeClothingCat}
      data-oc-mode={isShelfMode ? 'shelf' : 'rail'}
      data-oc-view={clothingView}
      data-oc-dept={activeDept}
    >
      {/* Seamless Showroom Plaster Wall + Concrete Floor Backdrop (spanned behind header & stage) */}
      <div className={`oc-room-backdrop oc-room-backdrop--${activeDept}`} aria-hidden="true">
        <div className="oc-room-wall" />
        <div className="oc-room-floor" />
        <svg className="oc-room-contours" viewBox="0 0 1440 420" preserveAspectRatio="none">
          <path d="M-40 360 Q 120 260 220 380 T 460 390" stroke="currentColor" strokeWidth="1" fill="none" />
          <path d="M-40 390 Q 110 295 200 400 T 420 405" stroke="currentColor" strokeWidth="0.9" fill="none" />
          <path d="M1020 395 Q 1210 245 1480 355" stroke="currentColor" strokeWidth="1" fill="none" />
          <path d="M1060 412 Q 1230 285 1480 382" stroke="currentColor" strokeWidth="0.9" fill="none" />
        </svg>
      </div>

      <RailHeader
        subTabs={deptMeta.subTabs.filter((tab) => !tab.railCat || activeCategories[tab.railCat]?.items.length > 0)}
        activeSubKey={activeSubKey}
        onSelectSubTab={handleSelectSubTab}
        departmentLabel={activeSubMeta.label}
        subline={storefront.subline}
        activePageLabel={activePageLabel}
        pageProgress={pageProgress}
        onPagePrev={handlePagePrev}
        onPageNext={handlePageNext}
        detOpen={detOpen}
        viewMode={isShelfMode ? undefined : clothingView}
        onSelectViewMode={isShelfMode ? undefined : setClothingView}
      />

      <div className="oc-stage" data-oc-stage role="region" aria-roledescription="carousel" aria-label="Virtual store carousel" tabIndex={0}>
        {/* Horizontal 4-Pane Carousel Track (Collection Gallery / Rail | Caps | Bags | Shoes) */}
        <div
          className="oc-carousel-track"
          style={{ transform: `translate3d(-${carouselIndex * 100}%, 0, 0)` }}
        >
          {/* Slide 0: Toggle between Atelier Gallery and Classic Hanger Rail */}
          <div className="oc-carousel-pane" aria-hidden={carouselIndex !== 0}>
            {clothingView === 'gallery' ? (
              <CollectionGalleryStage
                categoryKey={activeClothingCat}
                categoryLabel={activeClothingCatObj?.label ?? 'Shirts'}
                items={clothingItems}
                sheetUrl={sheetUrl}
                activeIndex={safeClothingIdx}
                selectedSize={effectiveRailSize}
                colorway={colorway}
                viewFace={viewFace}
                detOpen={detOpen}
                onChangeIndex={setClothingIdx}
                onSelectSize={setSelectedSize}
                onSelectColorway={setColorway}
                onSelectFace={setViewFace}
                onInspect={inspectClothingAt}
                onQuickAdd={addClothingItemToBag}
              />
            ) : (
              <ClothingHangerStage
                categoryKey={activeClothingCat}
                items={clothingItems}
                sheetUrl={sheetUrl}
                activeIndex={safeClothingIdx}
                selectedSize={effectiveRailSize}
                colorway={colorway}
                detOpen={detOpen}
                onChangeIndex={setClothingIdx}
                onSelectSize={setSelectedSize}
                onInspect={inspectClothingAt}
                onQuickAdd={addClothingItemToBag}
              />
            )}
          </div>

          {/* Slide 1: Headwear Atelier Sculptural Plinth Showcase (Caps) */}
          <div className="oc-carousel-pane" aria-hidden={carouselIndex !== 1}>
            <CapsShowcaseStage
              items={capsPaneItems}
              sizes={['S/M', 'M/L', 'OS']}
              activeIndex={carouselIndex === 1 ? shelfFocusedIdx : 0}
              selectedSizes={selectedShelfSizes}
              colorway={colorway}
              detOpen={detOpen}
              onChangeIndex={setShelfFocusedIdx}
              onSelectSize={(itemId, sz) =>
                setSelectedShelfSizes((prev) => ({ ...prev, [itemId]: sz }))
              }
              onSelectColorway={setColorway}
              onOpenDetail={(item, idx) => {
                setSelectedSize(selectedShelfSizes[item.id] ?? 'M/L');
                setViewFace('front');
                setShelfFocusedIdx(idx);
                setShelfDetailIdx(idx);
              }}
              onQuickAdd={(item, sz, el) => addProductToBag(item, sz, el)}
            />
          </div>

          {/* Slide 2: Centered Birch Wood Cubbies (Bags — hidden for now) */}
          {/* <div className="oc-carousel-pane" aria-hidden={carouselIndex !== 2}>
            <RailShelfGrid
              fixtureType="bags"
              items={bagsPaneItems}
              sizes={['24L', '32L', 'OS']}
              focusedIdx={carouselIndex === 2 ? shelfFocusedIdx : -1}
              hoveredId={carouselIndex === 2 ? shelfHoveredId : null}
              selectedSizes={selectedShelfSizes}
              detOpen={detOpen}
              onHoverId={setShelfHoveredId}
              onSelectSize={(itemId, sz) =>
                setSelectedShelfSizes((prev) => ({ ...prev, [itemId]: sz }))
              }
              onOpenDetail={(item, idx) => openShelfItemOnClick(item, idx, '32L')}
              onQuickAdd={(item, sz, el) => addProductToBag(item, sz, el)}
            />
          </div> */}

          {/* Slide 3: Centered Cantilevered 4-Bar Steel Shoe Rack (Shoes — hidden for now) */}
          {/* <div className="oc-carousel-pane" aria-hidden={carouselIndex !== 3}>
            <RailShelfGrid
              fixtureType="shoes"
              items={shoesPaneItems}
              sizes={['40', '41', '42', '43', '44']}
              focusedIdx={carouselIndex === 3 ? shelfFocusedIdx : -1}
              hoveredId={carouselIndex === 3 ? shelfHoveredId : null}
              selectedSizes={selectedShelfSizes}
              detOpen={detOpen}
              onHoverId={setShelfHoveredId}
              onSelectSize={(itemId, sz) =>
                setSelectedShelfSizes((prev) => ({ ...prev, [itemId]: sz }))
              }
              onOpenDetail={(item, idx) => openShelfItemOnClick(item, idx, '42')}
              onQuickAdd={(item, sz, el) => addProductToBag(item, sz, el)}
            />
          </div> */}
        </div>

        {/* Store Info Popover (triggered by bottom 'i' button) */}
        {infoOpen && stickyVisible && storeInView && !detOpen && !mobileDrawerTarget && (
          <div className="oc-info-popover oc-dimmer" role="dialog" aria-label="Virtual store guide">
            <div className="oc-info-popover-head">
              <span>{storefront.guideTitle}</span>
              <button type="button" onClick={() => setInfoOpen(false)} aria-label="Dismiss guide">
                ×
              </button>
            </div>
            <p>{storefront.guideBody}</p>
            <Link href="/builder" className="oc-info-studio-link">
              {storefront.studioCtaLabel}
            </Link>
          </div>
        )}

        {/* Bottom-Center Floating Sticky Apple Liquid Glass Product Switcher Bar */}
        <nav
          className={`oc-dept-bar oc-dimmer${stickyVisible && storeInView && !detOpen && !mobileDrawerTarget ? ' is-visible' : ''}`}
          role="tablist"
          aria-label="Store product switch"
          inert={!stickyVisible || !storeInView || detOpen || Boolean(mobileDrawerTarget)}
        >
          {STORE_DEPARTMENTS.map((dept) => {
            const active = activeDept === dept.key;
            return (
              <button
                key={dept.key}
                type="button"
                role="tab"
                aria-selected={active}
                className={`oc-dept-btn${active ? ' is-active' : ''}`}
                data-oc-dept={dept.key}
                onClick={() => handleSelectDepartment(dept.key)}
              >
                {dept.label}
              </button>
            );
          })}
          <span className="oc-dept-sep" aria-hidden="true" />
          <button
            type="button"
            className={`oc-dept-info${infoOpen ? ' is-active' : ''}`}
            aria-label="Virtual Store info and Outfit Studio link"
            aria-expanded={infoOpen}
            onClick={() => setInfoOpen((v) => !v)}
          >
            i
          </button>
        </nav>

        <div className="oc-swipe-hint oc-dimmer" aria-hidden="true">
          {isShelfMode ? 'Tap any item on the fixture to inspect' : 'Swipe or use arrows to browse the collection'}
        </div>
      </div>

      <RailDetailModal
        standaloneDetail={clothingStandaloneDetail}
        sizes={activeSizes}
        disabledSizes={detailDisabledSizes}
        selectedSize={effectiveDetailSize}
        colorway={colorway}
        colorways={isShelfMode ? activeShelfColorways : activeClothingColorways}
        hasDedicatedBackImage={hasDedicatedBackImage}
        viewFace={viewFace}
        shelfDetailItem={resolvedShelfDetailItem}
        shelfIndexLabel={activePageLabel}
        soldOut={detailSoldOut}
        similarItems={similarDetailItems}
        onSelectSimilar={handleSelectSimilar}
        onSelectSize={(sz) => {
          setSelectedSize(sz);
          if (activeShelfDetailItem) {
            setSelectedShelfSizes((prev) => ({ ...prev, [activeShelfDetailItem.id]: sz }));
          }
        }}
        onSelectColorway={setColorway}
        onSelectFace={setViewFace}
        onShelfPrev={handlePagePrev}
        onShelfNext={handlePageNext}
        onShelfClose={() => {
          if (isShelfMode) setShelfDetailIdx(null);
          else setClothingDetOpen(false);
        }}
        onAddDetailToBag={(detailMediaEl) => {
          if (activeShelfDetailItem) {
            addProductToBag(activeShelfDetailItem, effectiveDetailSize, detailMediaEl);
          } else {
            addClothingItemToBag(safeClothingIdx, detailMediaEl);
          }
        }}
      />

      <RailMobileDrawer
        target={mobileDrawerTarget}
        soldOut={isItemSoldOut(mobileTargetItem)}
        sizes={activeSizes}
        disabledSizes={mobileDisabledSizes}
        selectedSize={effectiveMobileSize}
        onSelectSize={(sz) => {
          setSelectedSize(sz);
          if (mobileDrawerTarget?.kind === 'shelf') {
            setSelectedShelfSizes((prev) => ({
              ...prev,
              [mobileDrawerTarget.item.id]: sz,
            }));
          }
        }}
        onAdd={() => {
          if (!mobileDrawerTarget) return;
          if (mobileDrawerTarget.kind === 'shelf') {
            addProductToBag(mobileDrawerTarget.item, effectiveMobileSize, null);
          } else {
            addClothingItemToBag(mobileDrawerTarget.idx, null);
          }
          setMobileDrawerTarget(null);
        }}
        onInspectDetail={() => {
          if (!mobileDrawerTarget) return;
          const t = mobileDrawerTarget;
          setMobileDrawerTarget(null);
          if (t.kind === 'shelf') {
            setShelfFocusedIdx(t.idx);
            setShelfDetailIdx(t.idx);
          } else {
            setClothingIdx(t.idx);
            setClothingDetOpen(true);
          }
        }}
        onClose={() => setMobileDrawerTarget(null)}
      />
    </section>
  );
}
