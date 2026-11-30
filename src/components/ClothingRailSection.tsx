'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { RAIL_POLY } from '@/lib/catalog';
import { useStylingBag } from '@/context/StylingBagContext';
import type { RailCategory, RailCategoryKey } from '@/types/catalog';
import {
  DEFAULT_HOME_STOREFRONT,
  type HomeShelfMap,
  type HomeStorefrontConfig,
} from '@/types/homepage';
import {
  flyRailToBag,
  paintRailSprite,
  parseRailPrice,
  RAIL_CX,
  RAIL_EASE,
  RAIL_N,
  RAIL_SLOT,
  RAIL_OPEN_GAP,
  RAIL_SIZES,
  RAIL_STORIES,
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
  const activeShelfCatalog = useMemo<Record<'caps' | 'bags' | 'shoes', readonly ShelfProduct[]>>(
    () =>
      shelfProducts ?? {
        caps: SHELF_PRODUCTS.caps,
        bags: SHELF_PRODUCTS.bags,
        shoes: SHELF_PRODUCTS.shoes,
      },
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
      const arrivalsTop = document.getElementById('new-arrivals')?.getBoundingClientRect().top ?? Infinity;
      setStoreInView(rect.top < innerHeight * .55 && rect.bottom > innerHeight * .45 && arrivalsTop >= innerHeight);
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
  const [selectedSize, setSelectedSize] = useState<string>('M');
  const [selectedShelfSizes, setSelectedShelfSizes] = useState<Record<string, string>>({});
  const [colorway, setColorway] = useState<RailColorway['key']>('black');
  const [viewFace, setViewFace] = useState<'front' | 'back'>('front');
  const [activePageIdx, setActivePageIdx] = useState(0);
  const [railDetOpen, setRailDetOpen] = useState(false);

  // Shelf showroom view states (Caps / Bags / Shoes carousel panes)
  const [shelfFocusedIdx, setShelfFocusedIdx] = useState(0);
  const [shelfHoveredId, setShelfHoveredId] = useState<string | null>(null);
  const [shelfDetailIdx, setShelfDetailIdx] = useState<number | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [mobileDrawerTarget, setMobileDrawerTarget] = useState<MobileDrawerTarget | null>(null);

  const selectedSizeRef = useRef<string>('M');
  const colorwayRef = useRef<RailColorway['key']>('black');
  const addRailItemRef = useRef(addRailItem);
  const getBagTargetElRef = useRef(getBagTargetEl);

  selectedSizeRef.current = selectedSize;
  colorwayRef.current = colorway;
  addRailItemRef.current = addRailItem;
  getBagTargetElRef.current = getBagTargetEl;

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

  const railApiRef = useRef<{
    setCategory: (cat: RailCategoryKey) => void;
    slideRack: (dir?: number) => void;
    refit: () => void;
    stepPager: (dir: number) => void;
    addHoverToBag: () => void;
    addDetailToBag: () => void;
    closeDetail: () => void;
    openDetailAt: (idx: number) => void;
    repaintDetail: (face: 'front' | 'back', cwKey: string) => void;
    getCurrentHoverInfo: () => { idx: number; name: string; priceStr: string; spriteIndex: number } | null;
  } | null>(null);

  useEffect(() => {
    const sec = secRef.current;
    if (!sec) return;

    const stageEl = sec.querySelector('[data-oc-stage]') as HTMLElement | null;
    const art = sec.querySelector('[data-oc-art]') as HTMLElement | null;
    const bgWordEl = sec.querySelector('[data-oc-bg-word]') as HTMLElement | null;
    const storyTrEl = sec.querySelector('[data-oc-story-tr]') as HTMLElement | null;
    const rack = sec.querySelector('[data-oc-rack]') as HTMLElement | null;
    const cap = sec.querySelector('[data-oc-cap]') as HTMLElement | null;
    const capName = sec.querySelector('[data-oc-cap-name]') as HTMLElement | null;
    const capPrice = sec.querySelector('[data-oc-cap-price]') as HTMLElement | null;
    const detArt = sec.querySelector('[data-oc-det-art]') as HTMLElement | null;
    const big = sec.querySelector('[data-oc-big]') as HTMLElement | null;
    const big2 = sec.querySelector('[data-oc-big2]') as HTMLElement | null;
    const hit = sec.querySelector('[data-oc-hit]') as HTMLElement | null;
    const prevBtn = sec.querySelector('[data-oc-prev]') as HTMLElement | null;
    const nextBtn = sec.querySelector('[data-oc-next]') as HTMLElement | null;
    const numEl = sec.querySelector('[data-oc-num]') as HTMLElement | null;
    const nameEl = sec.querySelector('[data-oc-name]') as HTMLElement | null;
    const priceEl = sec.querySelector('[data-oc-price]') as HTMLElement | null;
    const closeBtn = sec.querySelector('[data-oc-close]') as HTMLElement | null;

    if (
      !stageEl ||
      !art ||
      !rack ||
      !cap ||
      !capName ||
      !capPrice ||
      !detArt ||
      !big ||
      !big2 ||
      !hit ||
      !prevBtn ||
      !nextBtn ||
      !numEl ||
      !nameEl ||
      !priceEl ||
      !closeBtn
    ) {
      return;
    }

    const resolveItemFaceUrl = (
      item: RailCategory['items'][number] | undefined,
      face: 'front' | 'back' = 'front',
      cwKey?: string
    ): string | undefined => {
      if (!item) return undefined;
      if (item.colorways && item.colorways.length > 0) {
        const matched =
          (cwKey ? item.colorways.find((c) => c.key === cwKey) : undefined) ?? item.colorways[0];
        if (face === 'back' && matched.backImageUrl) return matched.backImageUrl;
        return matched.imageUrl;
      }
      if (face === 'back' && item.backImageUrl) return item.backImageUrl;
      return item.imageUrl;
    };

    const paint = (
      el: HTMLElement,
      item: RailCategory['items'][number],
      face: 'front' | 'back' = 'front',
      cwKey?: string
    ) => paintRailSprite(el, item.spriteIndex, sheetUrl, RAIL_POLY, resolveItemFaceUrl(item, face, cwKey));

    let activeCat: RailCategoryKey = 'shirts';
    let ITEMS = categories[activeCat]?.items ?? [];

    const itemCount = () => Math.max(1, ITEMS.length);
    let carouselIndex = 0;
    const relativeSlot = (idx: number) => {
      const count = itemCount();
      return ((idx - carouselIndex + Math.floor(count / 2) + count) % count) - Math.floor(count / 2);
    };

    let isMob = window.innerWidth <= 749;
    let currentK = 1;
    let detK = 1;
    let hov = isMob ? 0 : -1;
    let open = -1;
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    let leaveTimer: ReturnType<typeof setTimeout> | undefined;
    let suppressClickUntil = 0;
    let roRaf = 0;

    const clampVal = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

    const fit = () => {
      const prevMob = isMob;
      isMob = window.innerWidth <= 749;
      const vw = stageEl.clientWidth || sec.clientWidth;
      const vh = stageEl.clientHeight || Math.max(420, sec.clientHeight - 72);
      if (!vw || !vh) return;

      if (isMob && !prevMob) {
        if (open < 0) hov = carouselIndex;
      } else if (!isMob && prevMob) {
        if (open < 0) hov = -1;
      }

      if (isMob) {
        sec.classList.add('is-zoomed');
        stageEl.classList.add('is-zoomed');
        const k = Math.min(vw / 540, (vh - 90) / 590) * 1.02;
        currentK = k;
        art.style.transform = `scale(${k})`;
        art.style.left = `${(vw - 1500 * k) / 2}px`;
        art.style.top = `${Math.max(-88, (vh - 760 * k) / 2 - 34)}px`;
      } else {
        sec.classList.remove('is-zoomed');
        stageEl.classList.remove('is-zoomed');
        const k = Math.min(vw / 1500, vh / 780) * 1.1;
        currentK = k;
        art.style.transform = `scale(${k})`;
        art.style.left = `${(vw - 1500 * k) / 2}px`;
        art.style.top = `${(vh - 820 * k) / 2}px`;
      }

      detK = Math.min(vw / 1500, (vh + 40) / 880);
      if (isMob) detK = Math.max(detK, vw / 640);
      detArt.style.transform = `scale(${detK})`;
      detArt.style.left = `${(vw - 1500 * detK) / 2}px`;
      detArt.style.top = `${(vh - 860 * detK) / 2}px`;
      layout();
    };

    const panToGarment = (k: number) => {
      if (k < 0) return;
      carouselIndex = k;
      layout();
    };

    function moveCarousel(dir: number) {
      if (!ITEMS.length) return;
      carouselIndex = (carouselIndex + dir + itemCount()) % itemCount();
      hov = isMob ? carouselIndex : -1;
      layout();
    }

    let G: HTMLElement[] = [];

    const buildRack = (animate = false) => {
      rack!.innerHTML = '';
      G = [];
      for (let i = 0; i < ITEMS.length; i++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'oc-g';
        btn.dataset.index = String(i);
        // Lookbook cutouts have no hanger; keep their hardware separate from the product photo.
        const faceUrl = resolveItemFaceUrl(ITEMS[i]);
        if (faceUrl?.includes('/drop/lookbook/') && !faceUrl.includes('cartoon-cap-tee')) {
          btn.dataset.hanger = activeCat === 'jorts' || activeCat === 'trousers'
            ? 'clip'
            : faceUrl.includes('womens-tank') ? 'tank' : 'shoulder';
        }
        btn.setAttribute('aria-label', ITEMS[i].name);

        const inner = document.createElement('i');
        const garment = document.createElement('span');
        garment.className = 'oc-garment';
        inner.appendChild(garment);
        btn.appendChild(inner);

        btn.addEventListener('pointerenter', (e) => {
          if (open >= 0 || isMob || e.pointerType === 'touch') return;
          clearTimeout(leaveTimer);
          if (hov !== i) {
            hov = i;
            layout();
          }
        });

        btn.addEventListener('pointerleave', (e) => {
          if (open >= 0 || isMob || e.pointerType === 'touch') return;
          scheduleLeave();
        });

        btn.addEventListener('click', () => {
          if (performance.now() < suppressClickUntil) return;
          if (isMob && open < 0 && hov !== i) {
            hov = i;
            layout();
            panToGarment(i);
            return;
          }
          openG(i);
        });

        rack!.appendChild(btn);
        paint(garment, ITEMS[i], 'front');
        if (animate) {
          inner.animate(
            [
              { transform: 'rotateY(-92deg)', opacity: 0.4 },
              { transform: 'rotateY(-48deg)', opacity: 1 },
            ],
            { duration: 480, delay: Math.min(i, 12) * 30, easing: RAIL_EASE }
          );
        }
        G.push(btn);
      }
    };

    function layout() {
      const activeIdx = hov >= 0 ? Math.min(hov, itemCount() - 1) : carouselIndex;
      setActivePageIdx(activeIdx);
      const stepPx = RAIL_SLOT;

      G.forEach((g, i) => {
        const offset = relativeSlot(i);
        const hoverOffset = hov >= 0 ? relativeSlot(hov) : 0;
        const dx = hov >= 0 ? Math.sign(offset - hoverOffset) * RAIL_OPEN_GAP : 0;
        const visible = Math.abs(offset) <= (isMob ? 1 : 3);
        g.style.left = `${RAIL_CX + offset * stepPx + dx}px`;
        g.style.zIndex = i === hov ? '30' : String(20 - Math.abs(offset));
        g.style.visibility = visible && i !== open ? 'visible' : 'hidden';
        g.style.opacity = visible ? '1' : '0';
        g.style.pointerEvents = visible ? '' : 'none';
        g.tabIndex = visible ? 0 : -1;
        g.setAttribute('aria-hidden', String(!visible));
        g.classList.toggle('face', i === hov);
      });

      if (hov >= 0 && ITEMS[hov]) {
        const activeCenter = RAIL_CX + relativeSlot(hov) * stepPx;
        cap!.style.left = `${clampVal(activeCenter, 220, 1280)}px`;
        capName!.textContent = ITEMS[hov].name;
        capPrice!.textContent = ITEMS[hov].soldOut ? `${ITEMS[hov].price} · Sold out` : ITEMS[hov].price;
        cap!.classList.add('on');
      } else {
        cap!.classList.remove('on');
      }
    }

    const scheduleLeave = () => {
      if (open >= 0 || isMob) return;
      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(() => {
        if (open >= 0 || isMob) return;
        hov = -1;
        const focused = cap!.querySelector(':focus') as HTMLElement | null;
        if (focused) focused.blur();
        layout();
      }, 150);
    };

    const cancelLeave = () => {
      clearTimeout(leaveTimer);
    };

    buildRack(false);

    rack.addEventListener('pointerleave', scheduleLeave);
    stageEl.addEventListener('pointerleave', scheduleLeave);
    cap.addEventListener('pointerenter', cancelLeave);
    cap.addEventListener('pointerleave', scheduleLeave);

    function setCategory(cat: RailCategoryKey) {
      const data = categories[cat];
      if (!data || cat === activeCat) return;
      if (open >= 0) closeG();
      activeCat = cat;
      ITEMS = data.items;
      sec!.dataset.ocRail = cat;

      if (bgWordEl) {
        bgWordEl.textContent = data.label.toUpperCase();
        bgWordEl.classList.remove('is-swap');
        void bgWordEl.offsetWidth;
        bgWordEl.classList.add('is-swap');
      }

      if (storyTrEl) {
        storyTrEl.textContent = RAIL_STORIES[cat];
      }

      carouselIndex = 0;
      hov = isMob ? 0 : -1;
      setActivePageIdx(Math.max(0, hov));
      buildRack(true);
      layout();
    }

    let dragPid: number | null = null;
    let dragStartX = 0;
    let dragDistance = 0;
    let didPan = false;
    let lastWheelAt = 0;

    const onPointerDown = (e: PointerEvent) => {
      if (open >= 0 || sec.dataset.ocMode === 'shelf') return;
      if ((e.target as HTMLElement | null)?.closest('.oc-cap')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      dragPid = e.pointerId;
      dragStartX = e.clientX;
      dragDistance = 0;
      didPan = false;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (dragPid === null || e.pointerId !== dragPid) return;
      dragDistance = e.clientX - dragStartX;
      if (!didPan && Math.abs(dragDistance) > 10) {
        didPan = true;
        stageEl.classList.add('is-panning');
        stageEl.setPointerCapture(dragPid);
      }
      if (didPan) rack.style.transform = `translateX(${Math.max(-140, Math.min(140, dragDistance / currentK))}px)`;
    };

    const endPan = (e: PointerEvent) => {
      if (dragPid === null || e.pointerId !== dragPid) return;
      if (stageEl.hasPointerCapture(dragPid)) stageEl.releasePointerCapture(dragPid);
      dragPid = null;
      stageEl.classList.remove('is-panning');
      rack.style.transform = '';
      if (didPan) {
        suppressClickUntil = performance.now() + 200;
        if (e.type !== 'pointercancel' && Math.abs(dragDistance) > 40) moveCarousel(dragDistance < 0 ? 1 : -1);
        didPan = false;
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (open >= 0 || sec.dataset.ocMode === 'shelf') return;
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      if (Math.abs(e.deltaX) > 12 && performance.now() - lastWheelAt > 350) {
        lastWheelAt = performance.now();
        moveCarousel(e.deltaX > 0 ? 1 : -1);
      }
    };

    stageEl.addEventListener('pointerdown', onPointerDown);
    stageEl.addEventListener('pointermove', onPointerMove);
    stageEl.addEventListener('pointerup', endPan);
    stageEl.addEventListener('pointercancel', endPan);
    stageEl.addEventListener('wheel', onWheel, { passive: false });

    function fill(k: number) {
      const count = itemCount();
      numEl!.textContent = `${String(k + 1).padStart(2, '0')} / ${String(count).padStart(2, '0')}`;
      nameEl!.textContent = ITEMS[k].name;
      priceEl!.textContent = ITEMS[k].soldOut ? `${ITEMS[k].price} · Sold out` : ITEMS[k].price;
      setActivePageIdx(k);
    }

    function getLiftTransform(k: number) {
      const gRect = G[k].getBoundingClientRect();
      const bRect = big!.getBoundingClientRect();
      if (!bRect.width || !gRect.width) return 'none';
      const gx = gRect.left + gRect.width * 0.5;
      const gy = gRect.top + gRect.height * 0.04;
      const bx = bRect.left + bRect.width * 0.5;
      const by = bRect.top + bRect.height * 0.04;
      const dx = (gx - bx) / detK;
      const dy = (gy - by) / detK;
      const sc = gRect.width / bRect.width;
      return `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${sc.toFixed(4)})`;
    }

    function openG(k: number) {
      if (!ITEMS[k]) return;
      if (open >= 0 || sec!.dataset.ocMode === 'shelf' || !ITEMS[k]) return;
      clearTimeout(closeTimer);
      clearTimeout(leaveTimer);
      open = k;
      hov = k;
      const defaultCw = ITEMS[k].colorways?.[0]?.key ?? 'black';
      setColorway(defaultCw);
      colorwayRef.current = defaultCw;
      setViewFace('front');
      layout();
      big!.getAnimations().forEach((a) => a.cancel());
      paint(big!, ITEMS[k], 'front', defaultCw);
      fill(k);
      const fromTrans = getLiftTransform(k);
      setRailDetOpen(true);
      big!.animate(
        [
          { transform: fromTrans, opacity: 1 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: 750, easing: RAIL_EASE, fill: 'forwards' }
      );
      G[k].style.visibility = 'hidden';
    }

    function step(d: number) {
      if (open < 0) return;
      const count = itemCount();
      const from = open;
      open = (open + d + count) % count;
      const nextDefaultCw = ITEMS[open]?.colorways?.[0]?.key ?? 'black';
      setColorway(nextDefaultCw);
      colorwayRef.current = nextDefaultCw;
      setViewFace('front');
      fill(open);
      G[from].style.visibility = '';
      G[open].style.visibility = 'hidden';
      hov = open;
      layout();
      panToGarment(open);

      paint(big2!, ITEMS[from], 'front', colorwayRef.current);
      big2!.getAnimations().forEach((a) => a.cancel());
      big2!.animate(
        [
          { transform: 'none', opacity: 1, filter: 'blur(0px)' },
          { transform: `translateX(${-d * 120}px) scale(.94)`, opacity: 0, filter: 'blur(6px)' },
        ],
        { duration: 600, easing: RAIL_EASE }
      );

      big!.getAnimations().forEach((a) => a.cancel());
      paint(big!, ITEMS[open], 'front', nextDefaultCw);
      big!.animate(
        [
          { transform: `translateX(${d * 120}px) scale(.94)`, opacity: 0, filter: 'blur(6px)' },
          { transform: 'none', opacity: 1, filter: 'blur(0px)' },
        ],
        { duration: 600, easing: RAIL_EASE, fill: 'forwards' }
      );
    }

    function closeG() {
      if (open < 0) return;
      const k = open;
      const toTrans = getLiftTransform(k);
      big!.animate(
        [
          { transform: 'none', opacity: 1 },
          { transform: toTrans, opacity: 1 },
        ],
        { duration: 650, easing: RAIL_EASE, fill: 'forwards' }
      );
      setRailDetOpen(false);
      clearTimeout(closeTimer);
      closeTimer = setTimeout(() => {
        G[k].style.visibility = '';
        big!.getAnimations().forEach((a) => a.cancel());
        big!.style.opacity = '0';
        open = -1;
        hov = isMob ? k : -1;
        layout();
      }, 650);
    }

    const addGarmentIdxToBag = (idx: number, sourceEl: HTMLElement | null) => {
      if (idx < 0 || idx >= ITEMS.length) return;
      const item = ITEMS[idx];
      if (item.soldOut) return;
      const size = selectedSizeRef.current;
      const matchedCw = item.colorways?.find((c) => c.key === colorwayRef.current) ?? item.colorways?.[0];
      const cwLabel = (matchedCw?.label ?? colorwayRef.current).toUpperCase();
      const activeImg = matchedCw?.imageUrl ?? item.imageUrl;
      addRailItemRef.current({
        id: `${activeCat}-${item.spriteIndex}-${size}-${cwLabel}`,
        name: item.name,
        category: categories[activeCat].label,
        priceStr: item.price,
        price: parseRailPrice(item.price),
        size,
        colorway: cwLabel,
        spriteIndex: item.spriteIndex,
        imageUrl: activeImg,
        sourceType: 'rail',
      });
      flyRailToBag(sourceEl, getBagTargetElRef.current(), sheetUrl, item.spriteIndex, activeImg);
    };

    railApiRef.current = {
      setCategory,
      slideRack(dir = 1) {
        rack!.animate(
          [
            { transform: `translateX(${dir * 64}px)`, opacity: 0.68 },
            { transform: 'translateX(0)', opacity: 1 },
          ],
          { duration: 520, easing: RAIL_EASE }
        );
      },
      refit: fit,
      stepPager(dir: number) {
        if (open >= 0) {
          step(dir);
          return;
        }
        clearTimeout(leaveTimer);
        moveCarousel(dir);
      },
      addHoverToBag() {
        const idx = hov >= 0 ? hov : carouselIndex;
        addGarmentIdxToBag(idx, G[idx] || cap);
      },
      addDetailToBag() {
        const idx = open >= 0 ? open : Math.max(0, hov);
        addGarmentIdxToBag(idx, big);
      },
      closeDetail() {
        closeG();
      },
      openDetailAt(idx: number) {
        if (idx >= 0 && idx < ITEMS.length) openG(idx);
      },
      repaintDetail(face: 'front' | 'back', cwKey: string) {
        if (open < 0 || !ITEMS[open]) return;
        paint(big!, ITEMS[open], face, cwKey);
      },
      getCurrentHoverInfo() {
        const idx = hov >= 0 ? hov : carouselIndex;
        const item = ITEMS[idx];
        if (!item) return null;
        return {
          idx,
          name: item.name,
          priceStr: item.price,
          spriteIndex: item.spriteIndex,
        };
      },
    };

    const onPrev = () => {
      if (open >= 0) step(-1);
    };
    const onNext = () => {
      if (open >= 0) step(1);
    };
    const onClose = () => {
      if (open >= 0) closeG();
    };
    prevBtn.addEventListener('click', onPrev);
    nextBtn.addEventListener('click', onNext);
    closeBtn.addEventListener('click', onClose);
    hit.addEventListener('click', onClose);

    window.addEventListener('resize', fit);
    const stageRO = new ResizeObserver(() => {
      cancelAnimationFrame(roRaf);
      roRaf = requestAnimationFrame(fit);
    });
    stageRO.observe(stageEl);

    fit();
    layout();

    const api = {
      sec,
      get open() {
        return open;
      },
      get hov() {
        return hov;
      },
      setCategory,
      openG,
      step,
      closeG,
      setHov(k: number) {
        hov = k;
        layout();
        if (k >= 0) panToGarment(k);
      },
      handleKey(key: string) {
        if (open >= 0) {
          if (key === 'ArrowRight') step(1);
          else if (key === 'ArrowLeft') step(-1);
          else if (key === 'Escape') closeG();
          return;
        }
        if (key === 'ArrowRight') {
          moveCarousel(1);
        } else if (key === 'ArrowLeft') {
          moveCarousel(-1);
        } else if (key === 'Enter') {
          openG(hov >= 0 ? hov : carouselIndex);
        }
      },
    };
    window.__closet = api;

    const onWindowKey = (e: KeyboardEvent) => {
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
      if (sec.dataset.ocMode === 'shelf') return;
      if (e.key === 'Enter' && target?.closest('button, a')) return;
      if (!['ArrowRight', 'ArrowLeft', 'Enter', 'Escape'].includes(e.key)) return;
      if (open >= 0) {
        api.handleKey(e.key);
        return;
      }
      const rect = sec.getBoundingClientRect();
      if (rect.bottom > 0 && rect.top < window.innerHeight) {
        api.handleKey(e.key);
      }
    };
    window.addEventListener('keydown', onWindowKey);

    return () => {
      clearTimeout(closeTimer);
      clearTimeout(leaveTimer);
      cancelAnimationFrame(roRaf);
      stageRO.disconnect();
      window.removeEventListener('resize', fit);
      window.removeEventListener('keydown', onWindowKey);
      rack.removeEventListener('pointerleave', scheduleLeave);
      stageEl.removeEventListener('pointerleave', scheduleLeave);
      cap.removeEventListener('pointerenter', cancelLeave);
      cap.removeEventListener('pointerleave', scheduleLeave);
      stageEl.removeEventListener('pointerdown', onPointerDown);
      stageEl.removeEventListener('pointermove', onPointerMove);
      stageEl.removeEventListener('pointerup', endPan);
      stageEl.removeEventListener('pointercancel', endPan);
      stageEl.removeEventListener('wheel', onWheel);
      prevBtn.removeEventListener('click', onPrev);
      nextBtn.removeEventListener('click', onNext);
      closeBtn.removeEventListener('click', onClose);
      hit.removeEventListener('click', onClose);
      rack.innerHTML = '';
      railApiRef.current = null;
      delete window.__closet;
    };
  }, [categories, sheetUrl]);

  // Refit rail when returning to rail view mode & support Escape in shelf detail mode
  useEffect(() => {
    if (!isShelfMode) {
      requestAnimationFrame(() => railApiRef.current?.refit());
      return;
    }
    if (shelfDetailIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') {
        setShelfDetailIdx(null);
      } else if (e.key === 'ArrowRight' && shelfItems.length > 0) {
        setShelfDetailIdx((prev) => (prev === null ? 0 : (prev + 1) % shelfItems.length));
      } else if (e.key === 'ArrowLeft' && shelfItems.length > 0) {
        setShelfDetailIdx((prev) =>
          prev === null ? 0 : (prev - 1 + shelfItems.length) % shelfItems.length
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isShelfMode, shelfDetailIdx, shelfItems.length]);

  const handleSelectDepartment = useCallback(
    (deptKey: StoreDepartmentKey) => {
      const nextDept = STORE_DEPARTMENTS.find((d) => d.key === deptKey);
      if (!nextDept) return;
      if (railDetOpen) railApiRef.current?.closeDetail();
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
        railApiRef.current?.setCategory(defaultSub.railCat);
        if (activeDept !== deptKey) {
          railApiRef.current?.slideRack(1);
        }
      }
    },
    [activeDept, railDetOpen]
  );

  const handleSelectDepartmentRef = useRef(handleSelectDepartment);
  handleSelectDepartmentRef.current = handleSelectDepartment;

  useEffect(() => {
    const parseHashDept = (hash: string): StoreDepartmentKey | null => {
      const clean = hash.replace(/^#/, '').toLowerCase();
      if (clean === 'store-clothing' || clean === 'rail-shirts') return 'clothing';
      if (clean === 'store-caps') return 'caps';
      if (clean === 'store-bags') return 'bags';
      if (clean === 'store-shoes') return 'shoes';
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
      const detail = (evt as CustomEvent<{ dept?: StoreDepartmentKey }>).detail;
      if (detail?.dept) {
        handleSelectDepartmentRef.current(detail.dept);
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
        railApiRef.current?.setCategory(sub.railCat);
      }
    },
    [deptMeta]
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
    railApiRef.current?.stepPager(-1);
  }, [isShelfMode, shelfItems.length, shelfDetailIdx]);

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
    railApiRef.current?.stepPager(1);
  }, [isShelfMode, shelfItems.length, shelfDetailIdx]);

  const addProductToBag = useCallback(
    (item: ShelfProduct, size: string, sourceEl: HTMLElement | null) => {
      if (item.soldOut) return;
      const cwLabel = colorway.toUpperCase();
      addRailItem({
        id: `${item.id}-${size}-${cwLabel}`,
        name: item.name,
        category: item.dept.charAt(0).toUpperCase() + item.dept.slice(1),
        priceStr: item.priceStr,
        price: item.price,
        size,
        colorway: cwLabel,
        spriteIndex: 0,
        imageUrl: item.imageUrl,
        sourceType: 'shelf',
      });
      flyShelfItemToBag(sourceEl, getBagTargetEl(), item.imageUrl, item.blendMultiply);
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

  // Repaint the enlarged rail garment whenever the user switches colorway hangtag or Front/Back view
  useEffect(() => {
    if (!railDetOpen || isShelfMode) return;
    railApiRef.current?.repaintDetail(viewFace, colorway);
  }, [railDetOpen, isShelfMode, viewFace, colorway]);

  const shelfCount = Math.max(1, shelfItems.length);
  const activeShelfIdx = shelfDetailIdx ?? shelfFocusedIdx;
  const activeRailCatItems = categories[activeSubKey as RailCategoryKey]?.items ?? [];
  const railCount = Math.max(1, activeRailCatItems.length);
  const activePageLabel = isShelfMode
    ? `${String((activeShelfIdx % shelfCount) + 1).padStart(2, '0')} / ${String(shelfItems.length).padStart(2, '0')}`
    : `${String((activePageIdx % railCount) + 1).padStart(2, '0')} / ${String(railCount).padStart(2, '0')}`;
  const pageProgress = isShelfMode
    ? ((activeShelfIdx % shelfCount) + 1) / shelfCount
    : ((activePageIdx % railCount) + 1) / railCount;

  const detOpen = isShelfMode ? shelfDetailIdx !== null : railDetOpen;
  const activeShelfDetailItem =
    isShelfMode && shelfDetailIdx !== null ? (shelfItems[shelfDetailIdx] ?? null) : null;
  const activeSizes = isShelfMode ? deptMeta.sizes : RAIL_SIZES;
  const activeRailItem = isShelfMode ? undefined : activeRailCatItems[activePageIdx];
  const activeRailColorways = useMemo(
    () =>
      activeRailItem?.colorways && activeRailItem.colorways.length > 0
        ? activeRailItem.colorways.map((c) => ({ key: c.key, label: c.label, swatch: c.swatch }))
        : undefined,
    [activeRailItem]
  );
  const hasDedicatedBackImage = useMemo(() => {
    if (isShelfMode || !activeRailItem) return false;
    if (activeRailItem.colorways && activeRailItem.colorways.length > 0) {
      const cw =
        activeRailItem.colorways.find((c) => c.key === colorway) ?? activeRailItem.colorways[0];
      return Boolean(cw?.backImageUrl);
    }
    return Boolean(activeRailItem.backImageUrl);
  }, [activeRailItem, colorway, isShelfMode]);
  const railSoldOut = Boolean(activeRailItem?.soldOut);
  const detailSoldOut = activeShelfDetailItem
    ? Boolean(activeShelfDetailItem.soldOut)
    : railSoldOut;

  return (
    <section
      className={`oc-section${detOpen ? ' is-open' : ''}${isShelfMode ? ' is-shelf-mode' : ''}`}
      id="rail-shirts"
      ref={secRef}
      data-oc-rail="shirts"
      data-oc-mode={isShelfMode ? 'shelf' : 'rail'}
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
        subTabs={deptMeta.subTabs.filter((tab) => !tab.railCat || categories[tab.railCat]?.items.length > 0)}
        activeSubKey={activeSubKey}
        onSelectSubTab={handleSelectSubTab}
        departmentLabel={activeSubMeta.label}
        subline={storefront.subline}
        activePageLabel={activePageLabel}
        pageProgress={pageProgress}
        onPagePrev={handlePagePrev}
        onPageNext={handlePageNext}
        detOpen={detOpen}
      />

      <div className="oc-stage" data-oc-stage role="region" aria-roledescription="carousel" aria-label="Virtual store carousel" tabIndex={0}>
        {/* Horizontal 4-Pane Carousel Track (Store/Clothing | Caps | Bags | Shoes) */}
        <div
          className="oc-carousel-track"
          style={{ transform: `translate3d(-${carouselIndex * 100}%, 0, 0)` }}
        >
          {/* Slide 0: Clothing Rail */}
          <div className="oc-carousel-pane" aria-hidden={carouselIndex !== 0}>
            <div className="oc-art" id="art" data-oc-art>
              <div className="oc-rail oc-dim" id="rail" data-oc-rail-bar />
              <div className="oc-rack oc-dim" id="rack" data-oc-rack />

              <div className="oc-cap oc-dimmer" id="cap" data-oc-cap>
                <div className="oc-cap-head">
                  <b data-oc-cap-name />
                  <span data-oc-cap-price />
                </div>
                <div className="oc-cap-sizes" role="group" aria-label="Quick size">
                  {RAIL_SIZES.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      className={`oc-cap-size${selectedSize === sz ? ' is-on' : ''}`}
                      aria-pressed={selectedSize === sz}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedSize(sz);
                      }}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="oc-cap-add oc-glass-btn"
                  data-oc-cap-add
                  disabled={railSoldOut}
                  onClick={(e) => {
                    e.stopPropagation();
                    railApiRef.current?.addHoverToBag();
                  }}
                >
                  {railSoldOut ? 'Sold out' : '+ Add to bag'}
                </button>
              </div>
            </div>
          </div>

          {/* Slide 1: Centered Birch Wood Pegboard (Caps) */}
          <div className="oc-carousel-pane" aria-hidden={carouselIndex !== 1}>
            <RailShelfGrid
              fixtureType="caps"
              items={capsPaneItems}
              sizes={['S/M', 'M/L', 'OS']}
              focusedIdx={carouselIndex === 1 ? shelfFocusedIdx : -1}
              hoveredId={carouselIndex === 1 ? shelfHoveredId : null}
              selectedSizes={selectedShelfSizes}
              detOpen={detOpen}
              onHoverId={setShelfHoveredId}
              onSelectSize={(itemId, sz) =>
                setSelectedShelfSizes((prev) => ({ ...prev, [itemId]: sz }))
              }
              onOpenDetail={(item, idx) => openShelfItemOnClick(item, idx, 'M/L')}
              onQuickAdd={(item, sz, el) => addProductToBag(item, sz, el)}
            />
          </div>

          {/* Slide 2: Centered Birch Wood Cubbies (Bags) */}
          <div className="oc-carousel-pane" aria-hidden={carouselIndex !== 2}>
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
          </div>

          {/* Slide 3: Centered Cantilevered 4-Bar Steel Shoe Rack (Shoes) */}
          <div className="oc-carousel-pane" aria-hidden={carouselIndex !== 3}>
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
          </div>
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
          {isShelfMode ? 'Tap any item on the fixture to inspect' : 'Drag rail or use arrows to explore'}
        </div>
      </div>

      <RailDetailModal
        sizes={activeSizes}
        selectedSize={selectedSize}
        colorway={colorway}
        colorways={activeRailColorways}
        hasDedicatedBackImage={hasDedicatedBackImage}
        viewFace={viewFace}
        shelfDetailItem={activeShelfDetailItem}
        shelfIndexLabel={activePageLabel}
        soldOut={detailSoldOut}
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
        onShelfClose={() => setShelfDetailIdx(null)}
        onAddDetailToBag={(shelfImgEl) => {
          if (activeShelfDetailItem) {
            addProductToBag(activeShelfDetailItem, selectedSize, shelfImgEl);
          } else {
            railApiRef.current?.addDetailToBag();
          }
        }}
      />

      <RailMobileDrawer
        target={mobileDrawerTarget}
        soldOut={mobileDrawerTarget?.kind === 'shelf' && Boolean(mobileDrawerTarget.item.soldOut)}
        sizes={activeSizes}
        selectedSize={selectedSize}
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
            addProductToBag(mobileDrawerTarget.item, selectedSize, null);
          } else {
            railApiRef.current?.addHoverToBag();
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
            railApiRef.current?.openDetailAt(t.idx);
          }
        }}
        onClose={() => setMobileDrawerTarget(null)}
      />
    </section>
  );
}
