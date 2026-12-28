'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { clampDiscountPct, formatMoney, getDiscountedPrice } from '@/lib/money';
import { isItemSoldOut } from '@/lib/product-availability';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import type { RunwayLook, RunwayProduct, RunwayVariant } from '@/types/catalog';
import { computeRunwayBundleDiscount } from '@/lib/runway-bundle';
import { isPaystackCheckoutUrl } from '@/lib/paystack-url';
import { useDraggableOffset } from '@/lib/use-draggable-offset';
import {
  getProductThumbStyle,
  MAISON_PRODUCTS,
  MAISON_PRODUCT_MAP,
  type MaisonProduct,
} from '@/lib/maison-data';
import { normalizeLegacyProduct, type StudioProduct } from '@/lib/studio-types';

const BAG_KEY = 'runway-styling-bag-v3';
const MAISON_BAG_KEY = 'maison-styling-bag-v1';
const RAIL_BAG_KEY = 'linox-rail-bag-v1';

/** Empty the saved bag (all three sections). Called once Paystack confirms payment. */
export function clearStoredBag(): void {
  for (const key of [BAG_KEY, MAISON_BAG_KEY, RAIL_BAG_KEY]) {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore storage errors
    }
  }
}

export interface BagEntry {
  id: number;
  quantity: number;
}

export interface MaisonBagEntry {
  key: string;
  quantity: number;
}

export interface RailBagEntry {
  id: string;
  name: string;
  category: string;
  priceStr: string;
  originalPriceStr?: string;
  discountPct?: number;
  maxQuantity?: number;
  price: number;
  size: string;
  colorway: string;
  spriteIndex: number;
  imageUrl?: string;
  thumbStyle?: Record<string, string>;
  sourceType?: 'rail' | 'shelf';
  quantity: number;
}

export interface AddRailItemPayload {
  id: string;
  name: string;
  category: string;
  priceStr: string;
  originalPriceStr?: string;
  discountPct?: number;
  maxQuantity?: number;
  price: number;
  size: string;
  colorway: string;
  spriteIndex: number;
  imageUrl?: string;
  thumbStyle?: Record<string, string>;
  sourceType?: 'rail' | 'shelf';
}

interface StylingBagContextValue {
  totalCount: number;
  stickyVisible: boolean;
  addItems: (items: { id: number; quantity?: number }[]) => Promise<void>;
  addMaisonLook: (keys: string[]) => void;
  addRailItem: (item: AddRailItemPayload) => void;
  openBag: () => void;
  getBagTargetEl: () => HTMLElement | null;
  pulseStickyBag: () => void;
}

const StylingBagContext = createContext<StylingBagContextValue | null>(null);

export function useStylingBag(): StylingBagContextValue {
  const ctx = useContext(StylingBagContext);
  if (!ctx) throw new Error('useStylingBag must be used inside StylingBagProvider');
  return ctx;
}

function getRailBagThumbStyle(spriteIndex: number): React.CSSProperties {
  const col = ((spriteIndex % 5) + 5) % 5;
  const row = Math.floor(spriteIndex / 5) === 1 ? 1 : 0;
  const posX = col * 25;
  const posY = row === 0 ? 9.64 : 84.34;
  return {
    backgroundImage: 'url("/assets/offcut-sheet.webp")',
    backgroundSize: '500% 256.6%',
    backgroundPosition: `${posX}% ${posY}%`,
    backgroundRepeat: 'no-repeat',
  };
}

interface Props {
  products: Record<string, RunwayProduct>;
  runwayLooks?: RunwayLook[];
  bundleDiscountPct?: number;
  initialStudioProducts?: StudioProduct[];
  children: React.ReactNode;
}

export function StylingBagProvider({
  products,
  runwayLooks,
  bundleDiscountPct = 0,
  initialStudioProducts,
  children,
}: Props) {
  const [studioProducts, setStudioProducts] = useState<StudioProduct[]>(
    () => initialStudioProducts ?? MAISON_PRODUCTS.map((p) => normalizeLegacyProduct(p))
  );

  const studioProductMap = useMemo<Record<string, MaisonProduct | StudioProduct>>(() => {
    const map: Record<string, MaisonProduct | StudioProduct> = { ...MAISON_PRODUCT_MAP };
    for (const p of studioProducts) {
      map[p.key] = p;
    }
    return map;
  }, [studioProducts]);

  useEffect(() => {
    let active = true;
    const loadCatalog = () => {
      fetch('/api/studio/products')
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { products?: StudioProduct[] } | null) => {
          if (active && Array.isArray(data?.products)) {
            setStudioProducts(data.products);
          }
        })
        .catch(() => {});
    };

    if (!initialStudioProducts) {
      loadCatalog();
    }
    window.addEventListener('linox:studio-catalog-refresh', loadCatalog);
    return () => {
      active = false;
      window.removeEventListener('linox:studio-catalog-refresh', loadCatalog);
    };
  }, [initialStudioProducts]);
  const variantMap = useMemo(() => {
    const map = new Map<number, { product: RunwayProduct; variant: RunwayVariant }>();
    for (const product of Object.values(products)) {
      if (
        typeof product.id !== 'string' ||
        !product.id ||
        typeof product.name !== 'string' ||
        !product.name ||
        typeof product.price !== 'number' ||
        !Number.isFinite(product.price) ||
        product.price < 0 ||
        !Array.isArray(product.variants)
      ) {
        throw new Error('The product list is unavailable.');
      }
      for (const variant of product.variants) {
        if (
          !Number.isSafeInteger(variant.id) ||
          typeof variant.a !== 'boolean' ||
          !Array.isArray(variant.o) ||
          !variant.o.every((s) => typeof s === 'string')
        ) {
          throw new Error('The product list is unavailable.');
        }
        map.set(variant.id, { product, variant });
      }
    }
    return map;
  }, [products]);

  const [bagState, setBagState] = useState<BagEntry[]>([]);
  const [maisonBagState, setMaisonBagState] = useState<MaisonBagEntry[]>([]);
  const router = useRouter();
  const { user, openAuthModal, updateDeliveryProfile } = useAuth();
  const toast = useToast();
  const [railBagState, setRailBagState] = useState<RailBagEntry[]>([]);
  const [stickyVisible, setStickyVisible] = useState(false);
  const [stickyPulse, setStickyPulse] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [editingDelivery, setEditingDelivery] = useState(false);
  const [shippingAddress, setShippingAddress] = useState('');
  const [deliveryPhone, setDeliveryPhone] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);

  const hasSavedDelivery = Boolean(
    user?.shippingAddress &&
      user.shippingAddress.trim().length >= 5 &&
      user?.phone &&
      user.phone.replace(/\D/g, '').length >= 7
  );

  // Sync draft delivery fields whenever the signed-in user's saved profile hydrates
  useEffect(() => {
    if (!user) return;
    if (user.shippingAddress) {
      setShippingAddress((prev) => (prev.trim() ? prev : user.shippingAddress ?? ''));
    }
    if (user.phone) {
      setDeliveryPhone((prev) => (prev.trim() ? prev : user.phone ?? ''));
    }
  }, [user]);

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const stickyBagRef = useRef<HTMLButtonElement | null>(null);
  // Shoppers can drag the floating bag anywhere; the spot is remembered.
  useDraggableOffset(stickyBagRef, 'linox:bag-position');
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(BAG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid: BagEntry[] = [];
          for (const entry of parsed) {
            if (
              entry &&
              Number.isSafeInteger(entry.id) &&
              Number.isSafeInteger(entry.quantity) &&
              entry.quantity >= 1 &&
              entry.quantity <= 20 &&
              variantMap.has(entry.id)
            ) {
              valid.push({ id: entry.id, quantity: entry.quantity });
            }
            if (valid.length >= 50) break;
          }
          setBagState(valid);
        }
      }
    } catch {
      // ignore storage errors
    }

    try {
      const rawM = localStorage.getItem(MAISON_BAG_KEY);
      if (rawM) {
        const parsedM = JSON.parse(rawM);
        if (Array.isArray(parsedM)) {
          const validM: MaisonBagEntry[] = [];
          for (const entry of parsedM) {
            if (
              entry &&
              typeof entry.key === 'string' &&
              Number.isSafeInteger(entry.quantity) &&
              entry.quantity >= 1 &&
              entry.quantity <= 20 &&
              studioProductMap[entry.key]
            ) {
              validM.push({ key: entry.key, quantity: entry.quantity });
            }
            if (validM.length >= 50) break;
          }
          setMaisonBagState(validM);
        }
      }
    } catch {
      // ignore storage errors
    }

    try {
      const rawR = localStorage.getItem(RAIL_BAG_KEY);
      if (rawR) {
        const parsedR = JSON.parse(rawR);
        if (Array.isArray(parsedR)) {
          const validR: RailBagEntry[] = [];
          for (const entry of parsedR) {
            if (
              entry &&
              typeof entry.id === 'string' &&
              typeof entry.name === 'string' &&
              Number.isSafeInteger(entry.quantity) &&
              entry.quantity >= 1 &&
              entry.quantity <= 20 &&
              !(entry.sourceType !== 'shelf' && entry.id.startsWith('archive-'))
            ) {
              validR.push(entry);
            }
            if (validR.length >= 50) break;
          }
          if (validR.length !== parsedR.length) {
            try {
              localStorage.setItem(RAIL_BAG_KEY, JSON.stringify(validR));
            } catch {
              // ignore storage errors
            }
          }
          setRailBagState(validR);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [variantMap, studioProductMap]);

  // Show floating sticky glass bag dock once scrolled past the hero section
  useEffect(() => {
    const updateSticky = () => {
      const hero = document.querySelector('runway-section');
      if (!hero) {
        setStickyVisible(window.scrollY > 120);
        return;
      }
      const heroRect = hero.getBoundingClientRect();
      setStickyVisible(heroRect.bottom < window.innerHeight * 0.72);
    };
    updateSticky();
    window.addEventListener('scroll', updateSticky, { passive: true });
    window.addEventListener('resize', updateSticky, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateSticky);
      window.removeEventListener('resize', updateSticky);
    };
  }, []);

  const persistBag = useCallback((next: BagEntry[]) => {
    try {
      localStorage.setItem(BAG_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  const persistMaisonBag = useCallback((next: MaisonBagEntry[]) => {
    try {
      localStorage.setItem(MAISON_BAG_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  const persistRailBag = useCallback((next: RailBagEntry[]) => {
    try {
      localStorage.setItem(RAIL_BAG_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  const showToast = useCallback(
    (msg: string) => {
      toast.info({
        eyebrow: 'STYLING BAG',
        title: 'Bag updated',
        message: msg,
        durationMs: 3200,
      });
    },
    [toast]
  );

  const pulseStickyBag = useCallback(() => {
    setStickyPulse(false);
    if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    requestAnimationFrame(() => {
      setStickyPulse(true);
      pulseTimerRef.current = setTimeout(() => setStickyPulse(false), 620);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    };
  }, []);

  const addItems = useCallback(
    async (items: { id: number; quantity?: number }[]) => {
      if (!Array.isArray(items) || items.length === 0) return;
      for (const req of items) {
        const found = variantMap.get(req.id);
        if (!found || !found.variant.a || found.product.archived || isItemSoldOut(found.product)) {
          throw new Error('Please choose an available size.');
        }
      }
      let cappedMessage: string | null = null;
      setBagState((prev) => {
        const next = prev.map((e) => ({ ...e }));
        for (const req of items) {
          const found = variantMap.get(req.id)!;
          const stockCap =
            typeof found.product.availablePieces === 'number'
              ? Math.min(20, Math.max(0, found.product.availablePieces))
              : 20;
          const qty = req.quantity ?? 1;
          const existing = next.find((e) => e.id === req.id);
          const currentQty = existing ? existing.quantity : 0;
          const desired = currentQty + Math.max(1, qty);
          const clamped = Math.min(stockCap, desired);
          if (clamped < desired && typeof found.product.availablePieces === 'number') {
            cappedMessage = `Only ${found.product.availablePieces} ${
              found.product.availablePieces === 1 ? 'piece' : 'pieces'
            } of ${found.product.name} available.`;
          }
          if (existing) {
            existing.quantity = Math.max(existing.quantity, clamped);
          } else if (next.length < 50 && clamped > 0) {
            next.push({ id: req.id, quantity: clamped });
          }
        }
        persistBag(next);
        return next;
      });
      pulseStickyBag();
      showToast(
        cappedMessage ??
          (items.length === 1
            ? 'Piece saved to your styling bag'
            : 'Look saved to your styling bag')
      );
    },
    [persistBag, pulseStickyBag, showToast, variantMap]
  );

  const addMaisonLook = useCallback(
    (keys: string[]) => {
      if (!Array.isArray(keys) || keys.length === 0) return;
      setMaisonBagState((prev) => {
        const next = prev.map((e) => ({ ...e }));
        for (const key of keys) {
          const prod = studioProductMap[key] as StudioProduct | undefined;
          if (!prod || prod.archived) continue;
          const stockCap =
            typeof prod.availablePieces === 'number'
              ? Math.min(20, Math.max(0, prod.availablePieces))
              : 20;
          if (stockCap <= 0) continue;
          const existing = next.find((e) => e.key === key);
          if (existing) {
            existing.quantity = Math.min(stockCap, existing.quantity + 1);
          } else if (next.length < 50) {
            next.push({ key, quantity: 1 });
          }
        }
        persistMaisonBag(next);
        return next;
      });
      pulseStickyBag();
    },
    [persistMaisonBag, pulseStickyBag, studioProductMap]
  );

  const addRailItem = useCallback(
    (item: AddRailItemPayload) => {
      const stockCap =
        typeof item.maxQuantity === 'number'
          ? Math.min(20, Math.max(0, item.maxQuantity))
          : 20;
      if (stockCap <= 0) {
        showToast(`${item.name} is sold out.`);
        return;
      }
      let capped = false;
      setRailBagState((prev) => {
        const next = prev.map((e) => ({ ...e }));
        const existing = next.find((e) => e.id === item.id);
        if (existing) {
          if (existing.quantity >= stockCap) {
            capped = true;
          } else {
            existing.quantity = Math.min(stockCap, existing.quantity + 1);
          }
          existing.maxQuantity = item.maxQuantity;
          existing.price = item.price;
          existing.priceStr = item.priceStr;
          existing.originalPriceStr = item.originalPriceStr;
          existing.discountPct = item.discountPct;
        } else if (next.length < 50) {
          next.push({ ...item, quantity: 1 });
        }
        persistRailBag(next);
        return next;
      });
      pulseStickyBag();
      if (capped && typeof item.maxQuantity === 'number') {
        showToast(
          `Only ${item.maxQuantity} ${item.maxQuantity === 1 ? 'piece' : 'pieces'} of ${item.name} available.`
        );
      } else {
        showToast(`${item.name} (${item.size}) added to bag`);
      }
    },
    [persistRailBag, pulseStickyBag, showToast]
  );

  const removeEntry = useCallback(
    (id: number) => {
      setBagState((prev) => {
        const next = prev.filter((e) => e.id !== id);
        persistBag(next);
        return next;
      });
    },
    [persistBag]
  );

  const removeMaisonEntry = useCallback(
    (key: string) => {
      setMaisonBagState((prev) => {
        const next = prev.filter((e) => e.key !== key);
        persistMaisonBag(next);
        return next;
      });
    },
    [persistMaisonBag]
  );

  const removeRailEntry = useCallback(
    (id: string) => {
      setRailBagState((prev) => {
        const next = prev.filter((e) => e.id !== id);
        persistRailBag(next);
        return next;
      });
    },
    [persistRailBag]
  );

  const getBagTargetEl = useCallback((): HTMLElement | null => {
    const sticky = stickyBagRef.current;
    if (sticky && stickyVisible) return sticky;
    return document.getElementById('open-bag') || sticky;
  }, [stickyVisible]);

  const openBag = useCallback(() => {
    dialogRef.current?.showModal();
  }, []);

  const closeBag = useCallback(() => {
    dialogRef.current?.close();
  }, []);

  const handleBackdropClick = useCallback(
    (e: React.MouseEvent<HTMLDialogElement>) => {
      const dlg = dialogRef.current;
      if (e.target === dlg && dlg) {
        const r = dlg.getBoundingClientRect();
        if (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        ) {
          dlg.close();
        }
      }
    },
    []
  );

  const totalCount = useMemo(
    () =>
      bagState.reduce((sum, e) => sum + e.quantity, 0) +
      maisonBagState.reduce((sum, e) => sum + e.quantity, 0) +
      railBagState.reduce((sum, e) => sum + e.quantity, 0),
    [bagState, maisonBagState, railBagState]
  );

  const resolvedEntries = useMemo(() => {
    let subtotal = 0;
    const runwayCounts = new Map<string, number>();
    const rows: { entry: BagEntry; product: RunwayProduct; variant: RunwayVariant; href: string }[] = [];
    for (const entry of bagState) {
      const found = variantMap.get(entry.id);
      if (!found) continue;
      let href = '#rail-shirts';
      const rawUrl = found.product.url.trim();
      if (rawUrl.startsWith('/') || rawUrl.startsWith('#')) {
        href = rawUrl;
      } else {
        try {
          const parsed = new URL(rawUrl);
          if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            href = parsed.href;
          }
        } catch {
          // Keep safe fallback link
        }
      }
      subtotal += getDiscountedPrice(found.product.price, found.product.discountPct) * entry.quantity;
      runwayCounts.set(found.product.id, (runwayCounts.get(found.product.id) ?? 0) + entry.quantity);
      rows.push({ entry, product: found.product, variant: found.variant, href });
    }
    const maisonRows: { entry: MaisonBagEntry; product: MaisonProduct }[] = [];
    for (const entry of maisonBagState) {
      const product = studioProductMap[entry.key];
      if (!product) continue;
      subtotal +=
        getDiscountedPrice(product.price, (product as StudioProduct).discountPct) * entry.quantity;
      maisonRows.push({ entry, product });
    }
    for (const entry of railBagState) {
      subtotal += entry.price * entry.quantity;
    }
    const bundle = computeRunwayBundleDiscount({
      runwayLooks,
      runwayProducts: products,
      productQuantities: runwayCounts,
      bundleDiscountPct,
    });
    const discountNaira = Math.min(bundle.discountNaira, subtotal);
    const totalAfterDiscount = Math.max(0, subtotal - discountNaira);
    return {
      rows,
      maisonRows,
      railRows: railBagState,
      subtotal,
      discountNaira,
      totalAfterDiscount,
    };
  }, [bagState, maisonBagState, railBagState, variantMap, studioProductMap, runwayLooks, products, bundleDiscountPct]);

  const value = useMemo(
    () => ({
      totalCount,
      stickyVisible,
      addItems,
      addMaisonLook,
      addRailItem,
      openBag,
      getBagTargetEl,
      pulseStickyBag,
    }),
    [totalCount, stickyVisible, addItems, addMaisonLook, addRailItem, openBag, getBagTargetEl, pulseStickyBag]
  );

  const hasItems =
    resolvedEntries.rows.length > 0 ||
    resolvedEntries.maisonRows.length > 0 ||
    resolvedEntries.railRows.length > 0;

  const startCheckoutWithDetails = async (addrInput: string, phoneInput: string) => {
    if (!hasItems || placingOrder) return;
    if (!user) {
      closeBag();
      openAuthModal('signin');
      toast.info({
        title: 'Sign in required',
        message: 'Sign in to complete your order and track delivery.',
      });
      return;
    }

    const cleanAddr = addrInput.trim();
    if (cleanAddr.length < 5) {
      toast.error({
        title: 'Delivery address required',
        message: 'Enter your street address and city so we can dispatch your order.',
      });
      return;
    }

    const cleanPhone = phoneInput.trim();
    const phoneDigits = cleanPhone.replace(/\D/g, '');
    if (phoneDigits.length < 7) {
      toast.error({
        title: 'Phone number required',
        message: 'Enter your phone or call number so our courier can reach you on delivery.',
      });
      return;
    }

    // Send only WHAT is in the bag. The server looks up every price itself.
    const checkoutItems = [
      ...resolvedEntries.rows.map(({ entry }) => ({
        type: 'runway' as const,
        variantId: entry.id,
        quantity: entry.quantity,
      })),
      ...resolvedEntries.railRows.map((entry) =>
        entry.sourceType === 'shelf'
          ? {
              type: 'shelf' as const,
              id: entry.id,
              size: entry.size,
              colorway: entry.colorway,
              quantity: entry.quantity,
            }
          : {
              type: 'rail' as const,
              id: entry.id,
              size: entry.size,
              colorway: entry.colorway,
              spriteIndex: entry.spriteIndex,
              quantity: entry.quantity,
            }
      ),
      ...resolvedEntries.maisonRows.map(({ entry }) => ({
        type: 'studio' as const,
        key: entry.key,
        quantity: entry.quantity,
      })),
    ];

    setPlacingOrder(true);
    let redirecting = false;
    try {
      // Save/update the user's default delivery address and phone on their profile
      void updateDeliveryProfile({
        phone: cleanPhone,
        shippingAddress: cleanAddr,
      });

      const res = await fetch('/api/checkout/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          shippingAddress: cleanAddr,
          customerPhone: cleanPhone,
          customerName: user.name,
          items: checkoutItems,
        }),
      });
      const data = (await res.json()) as { authorizationUrl?: string; message?: string };
      if (!res.ok || !data.authorizationUrl || !isPaystackCheckoutUrl(data.authorizationUrl)) {
        toast.error({
          title: 'Payment not started',
          message: data.message ?? 'Unable to start payment right now.',
        });
        return;
      }

      // The bag is kept until Paystack confirms payment on /checkout/callback.
      redirecting = true;
      window.location.assign(data.authorizationUrl);
    } catch {
      toast.error({
        title: 'Connection issue',
        message: 'Unable to start payment right now. Please try again.',
      });
    } finally {
      if (!redirecting) setPlacingOrder(false);
    }
  };

  const handleConfirmOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    await startCheckoutWithDetails(shippingAddress, deliveryPhone);
  };

  return (
    <StylingBagContext.Provider value={value}>
      {children}

      <button
        id="sticky-glass-bag"
        ref={stickyBagRef}
        type="button"
        aria-label={`Open styling bag (${totalCount} items)`}
        className={`sticky-glass-bag sticky-glass-bag--3d${stickyVisible ? ' is-visible' : ''}${stickyPulse ? ' is-pulse' : ''}`}
        onClick={openBag}
      >
        <span className="sticky-glass-bag__bag-wrap" aria-hidden="true">
          <img
            src="/assets/linox-real-bag.png"
            alt=""
            width={76}
            height={88}
            className="sticky-glass-bag__bag-img"
          />
          <span className="sticky-glass-bag__count" data-cart-count>
            {totalCount}
          </span>
        </span>
        <span className="sticky-glass-bag__tooltip">
          Bag · {totalCount}
        </span>
      </button>

      <dialog id="bag-dialog" ref={dialogRef} onClick={handleBackdropClick}>
        <div className="bag-heading">
          <h2>Your styling bag</h2>
          <button
            id="close-bag"
            type="button"
            aria-label="Close styling bag"
            onClick={closeBag}
          >
            ×
          </button>
        </div>
        <p className="bag-note">
          Review your pieces below to place an order with live studio tracking.
        </p>
        <div id="bag-items">
          {!hasItems ? (
            <p className="bag-note">
              Your styling bag is empty. Choose a size beside a piece to save it.
            </p>
          ) : (
            <>
              {resolvedEntries.rows.map(({ entry, product, variant, href }) => {
                const discountPct = clampDiscountPct(product.discountPct);
                const hasDiscount = discountPct > 0 && product.price > 0;
                const unitPrice = getDiscountedPrice(product.price, discountPct);
                return (
                <div className="bag-row" key={entry.id}>
                  <img
                    src={product.image}
                    alt={product.name}
                    width={60}
                    height={80}
                    loading="lazy"
                  />
                  <div>
                    <h3>{product.name}</h3>
                    <p>
                      Size {variant.o.join(' / ')} · Quantity {entry.quantity} ·{' '}
                      {hasDiscount ? (
                        <>
                          <s>{formatMoney(product.price)}</s> {formatMoney(unitPrice)} (-{discountPct}%)
                        </>
                      ) : (
                        formatMoney(product.price)
                      )}
                    </p>
                    <a
                      href={href}
                      target={href.startsWith('http') ? '_blank' : undefined}
                      rel={href.startsWith('http') ? 'noopener noreferrer' : undefined}
                      onClick={!href.startsWith('http') ? closeBag : undefined}
                    >
                      View original piece ↗
                    </a>
                  </div>
                  <button
                    className="bag-remove"
                    type="button"
                    aria-label={`Remove ${product.name}`}
                    onClick={() => removeEntry(entry.id)}
                  >
                    ×
                  </button>
                </div>
                );
              })}
              {resolvedEntries.railRows.map((entry) => (
                <div className="bag-row" key={`rail-${entry.id}`}>
                  {entry.imageUrl && !entry.thumbStyle ? (
                    <img
                      src={entry.imageUrl}
                      alt={entry.name}
                      className="oc-bag-thumb oc-bag-thumb--img"
                      loading="lazy"
                    />
                  ) : (
                    <div
                      className="oc-bag-thumb"
                      style={entry.thumbStyle ?? getRailBagThumbStyle(entry.spriteIndex)}
                      role="img"
                      aria-label={entry.name}
                    />
                  )}
                  <div>
                    <h3>{entry.name}</h3>
                    <p>
                      {entry.colorway} · Size {entry.size} · Quantity {entry.quantity} ·{' '}
                      {entry.originalPriceStr && entry.discountPct ? (
                        <>
                          <s>{entry.originalPriceStr}</s> {entry.priceStr} (-{entry.discountPct}%)
                        </>
                      ) : (
                        entry.priceStr
                      )}
                    </p>
                    <a href="#rail-shirts" onClick={closeBag}>
                      View in Virtual Store ↗
                    </a>
                  </div>
                  <button
                    className="bag-remove"
                    type="button"
                    aria-label={`Remove ${entry.name}`}
                    onClick={() => removeRailEntry(entry.id)}
                  >
                    ×
                  </button>
                </div>
              ))}
              {resolvedEntries.maisonRows.map(({ entry, product }) => {
                const studioDiscount = clampDiscountPct((product as StudioProduct).discountPct);
                const hasDiscount = studioDiscount > 0 && product.price > 0;
                const unitPrice = getDiscountedPrice(product.price, studioDiscount);
                return (
                <div className="bag-row" key={`me-${entry.key}`}>
                  <div
                    className="me-bag-thumb"
                    style={getProductThumbStyle(product, 450)}
                    role="img"
                    aria-label={product.name}
                  />
                  <div>
                    <h3>{product.name}</h3>
                    <p>
                      {product.storeLabel} · Quantity {entry.quantity} ·{' '}
                      {hasDiscount ? (
                        <>
                          <s>{formatMoney(product.price)}</s> {formatMoney(unitPrice)} (-{studioDiscount}%)
                        </>
                      ) : (
                        formatMoney(product.price)
                      )}
                    </p>
                    <a href="/builder" onClick={closeBag}>
                      View in Outfit Builder ↗
                    </a>
                  </div>
                  <button
                    className="bag-remove"
                    type="button"
                    aria-label={`Remove ${product.name}`}
                    onClick={() => removeMaisonEntry(entry.key)}
                  >
                    ×
                  </button>
                </div>
                );
              })}
            </>
          )}
        </div>
        <p id="bag-total">
          {hasItems
            ? resolvedEntries.discountNaira > 0
              ? `Look bundle (-${Math.round(bundleDiscountPct)}%): -${formatMoney(resolvedEntries.discountNaira)} · Total ${formatMoney(resolvedEntries.totalAfterDiscount)}`
              : `Subtotal ${formatMoney(resolvedEntries.subtotal)}`
            : ''}
        </p>

        {checkoutOpen && hasItems ? (
          hasSavedDelivery && !editingDelivery ? (
            <div className="bag-checkout-form" aria-label="Confirm saved delivery details">
              <div className="bag-saved-delivery">
                <div className="bag-saved-delivery__head">
                  <span className="bag-checkout-label">Still delivering to this address?</span>
                  <Link
                    href="/profile"
                    className="bag-saved-delivery__link"
                    onClick={closeBag}
                  >
                    Profile settings ↗
                  </Link>
                </div>
                <p className="bag-saved-delivery__addr">{user?.shippingAddress}</p>
                <p className="bag-saved-delivery__phone">
                  Delivery call number: <strong>{user?.phone}</strong>
                </p>
              </div>
              <div className="bag-checkout-actions">
                <button
                  type="button"
                  id="confirm-order-btn"
                  disabled={placingOrder}
                  onClick={() =>
                    void startCheckoutWithDetails(
                      user?.shippingAddress ?? shippingAddress,
                      user?.phone ?? deliveryPhone
                    )
                  }
                >
                  {placingOrder
                    ? 'Opening secure payment…'
                    : `Yes, Pay with Paystack · ${formatMoney(resolvedEntries.totalAfterDiscount)}`}
                </button>
                <button
                  type="button"
                  id="change-delivery-btn"
                  className="bag-secondary-btn"
                  disabled={placingOrder}
                  onClick={() => {
                    setShippingAddress(user?.shippingAddress ?? '');
                    setDeliveryPhone(user?.phone ?? '');
                    setEditingDelivery(true);
                  }}
                >
                  Change address or phone number
                </button>
              </div>
            </div>
          ) : (
            <form className="bag-checkout-form" onSubmit={handleConfirmOrder}>
              <div className="bag-checkout-field">
                <label className="bag-checkout-label" htmlFor="bag-shipping-address">
                  Delivery address
                </label>
                <input
                  id="bag-shipping-address"
                  className="bag-checkout-input"
                  type="text"
                  placeholder="Street, apartment, area, city"
                  value={shippingAddress}
                  disabled={placingOrder}
                  onChange={(e) => setShippingAddress(e.target.value)}
                />
              </div>
              <div className="bag-checkout-field">
                <label className="bag-checkout-label" htmlFor="bag-delivery-phone">
                  Phone / call number for delivery
                </label>
                <input
                  id="bag-delivery-phone"
                  className="bag-checkout-input"
                  type="tel"
                  placeholder="+234 800 000 0000"
                  value={deliveryPhone}
                  disabled={placingOrder}
                  onChange={(e) => setDeliveryPhone(e.target.value)}
                />
              </div>
              <div className="bag-checkout-actions">
                <button
                  type="submit"
                  id="confirm-order-btn"
                  disabled={placingOrder}
                >
                  {placingOrder
                    ? 'Opening secure payment…'
                    : `Pay with Paystack · ${formatMoney(resolvedEntries.totalAfterDiscount)}`}
                </button>
                <button
                  type="button"
                  className="bag-secondary-btn"
                  disabled={placingOrder}
                  onClick={() => {
                    if (hasSavedDelivery && editingDelivery) {
                      setEditingDelivery(false);
                    } else {
                      setCheckoutOpen(false);
                    }
                  }}
                >
                  Back
                </button>
              </div>
            </form>
          )
        ) : (
          <div className="bag-footer-actions">
            <button
              id="checkout-bag"
              type="button"
              disabled={!hasItems}
              onClick={() => {
                if (!user) {
                  closeBag();
                  openAuthModal('signin');
                  toast.info({
                    title: 'Sign in to checkout',
                    message: 'Sign in so your order links directly to your tracking page.',
                  });
                  return;
                }
                if (user.shippingAddress) setShippingAddress(user.shippingAddress);
                if (user.phone) setDeliveryPhone(user.phone);
                setEditingDelivery(!hasSavedDelivery);
                setCheckoutOpen(true);
              }}
            >
              {user ? 'Place order & track delivery' : 'Sign in to place order'}
            </button>
          </div>
        )}
      </dialog>
    </StylingBagContext.Provider>
  );
}
