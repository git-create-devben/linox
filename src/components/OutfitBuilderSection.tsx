'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { STUDIO_BUDGET_CAP_MALE_NGN, STUDIO_BUDGET_CAP_NGN } from '@/lib/money';
import { useStylingBag } from '@/context/StylingBagContext';
import { useToast } from '@/context/ToastContext';
import {
  buildLookSignature,
  normalizeLegacyProduct,
  type LookResolveResponse,
  type StudioProduct,
  type StudioSpinFrame,
} from '@/lib/studio-types';
import {
  AI_STYLIST_LOOKS_BY_GENDER,
  formatMaisonPrice,
  getProductThumbStyle,
  MAISON_CAT_NAMES,
  MAISON_CAT_ORDER,
  MAISON_DEFAULT_LOOKS,
  MAISON_PRODUCTS,
  MAISON_PRODUCT_MAP,
  type MaisonCategoryKey,
  type MaisonLookState,
  type MaisonTabFilter,
  type StudioGender,
} from '@/lib/maison-data';
import {
  DEFAULT_INFLUENCER_BY_GENDER,
  getInfluencerById,
} from '@/lib/studio-models';
import type { BudgetSortOrder } from './builder/BuilderBudgetCard';
import { BuilderLookPanel, type FitScoreRow } from './builder/BuilderLookPanel';
import type {
  BuilderPhotoStageHandle,
  InstantSlotOverlay,
} from './builder/BuilderPhotoStage';
import { BuilderShopPanel, type BuilderBottomNavKey } from './builder/BuilderShopPanel';
import { BuilderStage } from './builder/BuilderStage';
import { flyThumbnail } from './builder/flyThumbnail';
import type {
  CameraPresetKey,
  StageViewMode,
  TryOnQualityMode,
} from './builder/three/studio-3d-types';

interface OutfitBuilderSectionProps {
  standalone?: boolean;
  initialStudioProducts?: StudioProduct[];
}

function getCustomPhotoDigest(dataUrl: string | null): string {
  if (!dataUrl) return 'preset';
  return `custom-${dataUrl.length}-${dataUrl.slice(-16)}`;
}

function buildLookCacheKey(
  gender: StudioGender,
  influencerId: string,
  customDataUrl: string | null,
  look: MaisonLookState,
  qualityMode: TryOnQualityMode
): string {
  return [
    gender,
    influencerId,
    getCustomPhotoDigest(customDataUrl),
    look.t,
    look.k,
    look.s,
    look.g,
    qualityMode,
  ].join('|');
}

export function OutfitBuilderSection({
  standalone = false,
  initialStudioProducts,
}: OutfitBuilderSectionProps) {
  const { addMaisonLook, openBag } = useStylingBag();

  const [studioProducts, setStudioProducts] = useState<StudioProduct[]>(
    () => initialStudioProducts ?? MAISON_PRODUCTS.map((p) => normalizeLegacyProduct(p))
  );
  const productMap = useMemo<Record<string, StudioProduct>>(() => {
    const map: Record<string, StudioProduct> = {};
    for (const p of MAISON_PRODUCTS) {
      map[p.key] = normalizeLegacyProduct(p);
    }
    for (const p of studioProducts) {
      map[p.key] = p;
    }
    return map;
  }, [studioProducts]);

  const [gender, setGender] = useState<StudioGender>('female');
  const [influencerByGender, setInfluencerByGender] =
    useState<Record<StudioGender, string>>(DEFAULT_INFLUENCER_BY_GENDER);
  const [customPhotoByGender, setCustomPhotoByGender] = useState<
    Record<StudioGender, string | null>
  >({ female: null, male: null });

  const [looksByGender, setLooksByGender] =
    useState<Record<StudioGender, MaisonLookState>>(MAISON_DEFAULT_LOOKS);
  const [historyByGender, setHistoryByGender] = useState<
    Record<StudioGender, MaisonLookState[]>
  >({ female: [], male: [] });

  const look = looksByGender[gender];
  const history = historyByGender[gender];
  const lookRef = useRef<MaisonLookState>(look);
  lookRef.current = look;

  const influencerId = influencerByGender[gender];
  const influencer = useMemo(
    () => getInfluencerById(influencerId, gender),
    [influencerId, gender]
  );
  const customModelDataUrl = customPhotoByGender[gender];

  // Live AI Studio caches & provider state (on-demand by default to keep AI spend low)
  const [aiQualityMode, setAiQualityMode] = useState<TryOnQualityMode>('balanced');
  const [autoTryOn, setAutoTryOn] = useState(false);
  const [studioReady, setStudioReady] = useState(true);
  const [studioProvider, setStudioProvider] = useState<'hf-free' | 'fal'>('hf-free');
  const [providerLabel, setProviderLabel] = useState('Free Open-Source · Leffa + InstantMesh 3D');
  const [hasHfToken, setHasHfToken] = useState(false);
  const [falSetupOpen, setFalSetupOpen] = useState(false);

  const [liveTryOnMap, setLiveTryOnMap] = useState<Record<string, string>>({});
  const [liveSpinMap, setLiveSpinMap] = useState<Record<string, StudioSpinFrame[]>>({});
  const [resolvedLookMap, setResolvedLookMap] = useState<Record<string, LookResolveResponse>>({});
  const [glbMap, setGlbMap] = useState<Record<string, string>>({});
  const [viewMode, setViewMode] = useState<StageViewMode>('photo');
  const [photoZoomed, setPhotoZoomed] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPresetKey>('front');
  const [cameraPresetTick, setCameraPresetTick] = useState(0);
  const [autoSpin3d, setAutoSpin3d] = useState(true);

  const [aiBusy, setAiBusy] = useState<'tryon' | '3d' | null>(null);
  const [aiStatusText, setAiStatusText] = useState('');
  const aiAbortRef = useRef<AbortController | null>(null);
  const aiTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<MaisonTabFilter>('all');
  const [savedOnly, setSavedOnly] = useState(false);
  const [bottomNav, setBottomNav] = useState<BuilderBottomNavKey>('home');
  const [budget, setBudget] = useState<number>(600_000);
  const [budgetCats, setBudgetCats] = useState<MaisonCategoryKey[]>(MAISON_CAT_ORDER);
  const [sortOrder, setSortOrder] = useState<BudgetSortOrder>('featured');
  const [savedKeys, setSavedKeys] = useState<Set<string>>(() => new Set(['k2', 'mt1']));
  const [filterVersion, setFilterVersion] = useState(0);

  const [arMode, setArMode] = useState(false);
  const [arScanSeq, setArScanSeq] = useState(0);
  const [hoveredCat, setHoveredCat] = useState<MaisonCategoryKey | null>(null);
  const [lastChangedCat, setLastChangedCat] = useState<MaisonCategoryKey | null>(null);
  const [swapTick, setSwapTick] = useState(0);
  const [stylistActive, setStylistActive] = useState(false);
  const stylistIndexRef = useRef(0);
  const stylistTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const [bagBadgeCount, setBagBadgeCount] = useState(0);
  const [shopBtnAdded, setShopBtnAdded] = useState(false);
  const [shopSweepKey, setShopSweepKey] = useState(0);
  const globalToast = useToast();

  const photoStageRef = useRef<BuilderPhotoStageHandle | null>(null);
  const stripSlotRefs = useRef<Record<MaisonCategoryKey, HTMLButtonElement | null>>({
    t: null,
    k: null,
    s: null,
    g: null,
  });
  const lookRowThumbRefs = useRef<Record<MaisonCategoryKey, HTMLDivElement | null>>({
    t: null,
    k: null,
    s: null,
    g: null,
  });
  const shopBtnRef = useRef<HTMLButtonElement | null>(null);

  const genderProducts = useMemo(
    () => studioProducts.filter((p) => p.published && p.gender === gender),
    [studioProducts, gender]
  );

  const maxBudget = useMemo(() => {
    const baseCap = gender === 'male' ? STUDIO_BUDGET_CAP_MALE_NGN : STUDIO_BUDGET_CAP_NGN;
    const highest = genderProducts.reduce((mx, p) => Math.max(mx, Math.ceil(p.price / 5_000) * 5_000), 0);
    return Math.max(baseCap, highest);
  }, [gender, genderProducts]);

  const simpleLookSignature = useMemo(
    () => buildLookSignature(gender, influencer.id, look),
    [gender, influencer.id, look]
  );
  const resolvedEntry = !customModelDataUrl
    ? resolvedLookMap[simpleLookSignature]?.entry
    : undefined;
  const resolvedProductGlb = !customModelDataUrl
    ? resolvedLookMap[simpleLookSignature]?.productGlbUrl
    : undefined;

  const lookSignature = useMemo(
    () => buildLookCacheKey(gender, influencer.id, customModelDataUrl, look, aiQualityMode),
    [gender, influencer.id, customModelDataUrl, look, aiQualityMode]
  );

  const allBuiltinSoraPieces = useMemo(
    () =>
      gender === 'female' &&
      Boolean(influencer.supportsInstantFemaleMasks) &&
      MAISON_CAT_ORDER.every((cat) => productMap[look[cat]]?.source === 'builtin'),
    [gender, influencer.supportsInstantFemaleMasks, productMap, look]
  );

  const liveTryOnUrl =
    liveTryOnMap[lookSignature] ??
    (!customModelDataUrl && resolvedEntry?.source === 'tryon'
      ? resolvedEntry.frontImageUrl
      : null);
  const cachedPrebakeUrl =
    !customModelDataUrl && resolvedEntry?.frontImageUrl ? resolvedEntry.frontImageUrl : null;
  const useInstantFemaleMasks =
    allBuiltinSoraPieces && !customModelDataUrl && !liveTryOnUrl;
  const currentPhotoSrc = liveTryOnUrl ?? cachedPrebakeUrl ?? customModelDataUrl ?? influencer.imageUrl;

  const wornAdminSpinFrames = useMemo<StudioSpinFrame[]>(() => {
    const priority: MaisonCategoryKey[] = lastChangedCat
      ? [lastChangedCat, ...MAISON_CAT_ORDER.filter((c) => c !== lastChangedCat)]
      : MAISON_CAT_ORDER;
    for (const c of priority) {
      const p = productMap[look[c]];
      if (p?.assets?.spinFrames && p.assets.spinFrames.length > 1) {
        return p.assets.spinFrames;
      }
    }
    return [];
  }, [lastChangedCat, productMap, look]);

  const activeSpinFrames = useMemo<StudioSpinFrame[]>(() => {
    const live = liveSpinMap[lookSignature];
    if (live && live.length > 1) return live;
    if (!customModelDataUrl && resolvedEntry?.spinFrames && resolvedEntry.spinFrames.length > 1) {
      return resolvedEntry.spinFrames;
    }
    return wornAdminSpinFrames;
  }, [liveSpinMap, lookSignature, customModelDataUrl, resolvedEntry, wornAdminSpinFrames]);

  const instantOverlays = useMemo<InstantSlotOverlay[]>(() => {
    if (customModelDataUrl || liveTryOnUrl || cachedPrebakeUrl) return [];
    const zOrder: MaisonCategoryKey[] = ['s', 'k', 't', 'g'];
    const overlays: InstantSlotOverlay[] = [];
    for (const c of zOrder) {
      const p = productMap[look[c]];
      if (!p) continue;
      if (p.source === 'admin') {
        const overlayUrl = p.assets.cutoutUrl ?? p.assets.originalUrl ?? p.imageUrl;
        if (overlayUrl) {
          overlays.push({ cat: c, url: overlayUrl, name: p.name });
        }
      }
    }
    return overlays;
  }, [customModelDataUrl, liveTryOnUrl, cachedPrebakeUrl, productMap, look]);

  const renderBadge = useMemo(() => {
    if (liveTryOnUrl) return 'AI Dressed · Sequential';
    if (cachedPrebakeUrl) {
      return resolvedEntry?.budgetTag
        ? `Cached 360° · ${resolvedEntry.budgetTag}`
        : 'Cached 360° Look';
    }
    if (instantOverlays.length > 0) return 'Layered Preview';
    if (activeSpinFrames.length > 1) return '360° Turntable';
    return undefined;
  }, [liveTryOnUrl, cachedPrebakeUrl, resolvedEntry, instantOverlays.length, activeSpinFrames.length]);

  const wornProductGlbUrl = useMemo(() => {
    for (const cat of MAISON_CAT_ORDER) {
      const p = productMap[look[cat]];
      const g = p?.assets?.glbUrl ?? p?.model3d?.glbUrl;
      if (g) return g;
    }
    return null;
  }, [productMap, look]);

  const activeGlbKey = liveTryOnUrl ?? cachedPrebakeUrl ?? lookSignature;
  const activeGlbUrl =
    glbMap[activeGlbKey] ?? resolvedEntry?.glbUrl ?? resolvedProductGlb ?? wornProductGlbUrl ?? null;

  const showToast = useCallback(
    (msg: string, durationMs = 2800) => {
      const isErr = /fail|error|unable|missing|invalid|limit|quota/i.test(msg);
      globalToast.show({
        tone: isErr ? 'error' : 'info',
        eyebrow: 'LINOX STUDIO',
        title: isErr ? 'Studio notice' : 'Outfit Studio',
        message: msg,
        durationMs: Math.max(durationMs, 2600),
      });
    },
    [globalToast]
  );

  const stopAiProgress = useCallback(() => {
    if (aiTimerRef.current) {
      clearInterval(aiTimerRef.current);
      aiTimerRef.current = null;
    }
    setAiBusy(null);
    setAiStatusText('');
  }, []);

  const startAiProgress = useCallback(
    (kind: 'tryon' | '3d', label: string) => {
      stopAiProgress();
      const started = Date.now();
      setAiBusy(kind);
      setAiStatusText(`${label} · 0s`);
      aiTimerRef.current = setInterval(() => {
        const secs = Math.floor((Date.now() - started) / 1000);
        setAiStatusText(`${label} · ${secs}s`);
      }, 450);
    },
    [stopAiProgress]
  );

  // Sync dynamic studio catalog & resolve pre-baked/cached looks cleanly
  useEffect(() => {
    let active = true;
    const fetchCatalog = () => {
      fetch('/api/studio/products')
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { products?: StudioProduct[] } | null) => {
          if (active && Array.isArray(data?.products)) {
            setStudioProducts(data.products);
            setResolvedLookMap({});
          }
        })
        .catch(() => {});
    };

    if (!initialStudioProducts) {
      fetchCatalog();
    }
    window.addEventListener('linox:studio-catalog-refresh', fetchCatalog);
    return () => {
      active = false;
      window.removeEventListener('linox:studio-catalog-refresh', fetchCatalog);
    };
  }, [initialStudioProducts]);

  useEffect(() => {
    if (customModelDataUrl) return;
    if (resolvedLookMap[simpleLookSignature]) return;

    const controller = new AbortController();
    const qs = new URLSearchParams({
      gender,
      modelId: influencer.id,
      t: look.t,
      k: look.k,
      s: look.s,
      g: look.g,
    });
    fetch(`/api/studio/looks/resolve?${qs.toString()}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: LookResolveResponse | null) => {
        if (data) {
          setResolvedLookMap((prev) => ({
            ...prev,
            [simpleLookSignature]: data,
          }));
        }
      })
      .catch(() => {});

    return () => controller.abort();
  }, [
    customModelDataUrl,
    gender,
    influencer.id,
    look.t,
    look.k,
    look.s,
    look.g,
    simpleLookSignature,
    resolvedLookMap,
  ]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/studio/status')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ready?: boolean;
            provider?: 'hf-free' | 'fal';
            providerLabel?: string;
            hasHfToken?: boolean;
            falConfigured?: boolean;
          } | null
        ) => {
          if (!cancelled && data) {
            setStudioReady(
              typeof data.ready === 'boolean' ? data.ready : Boolean(data.falConfigured)
            );
            if (data.provider) setStudioProvider(data.provider);
            if (data.providerLabel) setProviderLabel(data.providerLabel);
            if (typeof data.hasHfToken === 'boolean') setHasHfToken(data.hasHfToken);
          }
        }
      )
      .catch(() => {});

    return () => {
      cancelled = true;
      aiAbortRef.current?.abort();
      if (aiTimerRef.current) clearInterval(aiTimerRef.current);
      stylistTimersRef.current.forEach((t) => clearTimeout(t));
    };
  }, []);

  const handleCancelAi = useCallback(() => {
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    stopAiProgress();
    showToast('AI request cancelled');
  }, [stopAiProgress, showToast]);

  const triggerAiTryOn = useCallback(
    async (opts?: {
      nextLook?: MaisonLookState;
      changedCat?: MaisonCategoryKey;
      currentImageUrl?: string | null;
      fullLook?: boolean;
      preferAiOverPrebaked?: boolean;
      targetGender?: StudioGender;
      targetInfluencerId?: string;
      targetCustomPhoto?: string | null;
    }) => {
      const g = opts?.targetGender ?? gender;
      const inf = getInfluencerById(opts?.targetInfluencerId ?? influencer.id, g);
      const custom = opts?.targetCustomPhoto !== undefined ? opts.targetCustomPhoto : customModelDataUrl;
      const targetLook = opts?.nextLook ?? lookRef.current;
      const cacheKey = buildLookCacheKey(g, inf.id, custom, targetLook, aiQualityMode);

      if (liveTryOnMap[cacheKey] && !opts?.preferAiOverPrebaked) {
        setViewMode('photo');
        return;
      }

      if (!studioReady) {
        setFalSetupOpen(true);
        return;
      }

      aiAbortRef.current?.abort();
      const controller = new AbortController();
      aiAbortRef.current = controller;

      const engineTag = studioProvider === 'hf-free' ? 'Leffa Open-Source' : 'FASHN v1.6';
      const label = opts?.changedCat
        ? `${engineTag} · ${productMap[targetLook[opts.changedCat]]?.name ?? MAISON_PRODUCT_MAP[targetLook[opts.changedCat]]?.name ?? 'Piece'}`
        : `${studioProvider === 'hf-free' ? 'Leffa Open-Source' : 'fal.ai'} · Sequential Try-On`;
      startAiProgress('tryon', label);

      try {
        const res = await fetch('/api/studio/try-on', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            gender: g,
            modelId: inf.id,
            customModelDataUrl: custom ?? undefined,
            look: targetLook,
            changedCat: opts?.changedCat,
            currentImageUrl: opts?.currentImageUrl ?? undefined,
            fullLook: Boolean(opts?.fullLook ?? true),
            preferAiOverPrebaked: Boolean(opts?.preferAiOverPrebaked),
            mode: aiQualityMode,
          }),
        });
        const data = (await res.json()) as {
          imageUrl?: string;
          spinFrames?: StudioSpinFrame[];
          cached?: boolean;
          skippedAccessory?: boolean;
          error?: string;
          message?: string;
        };

        if (!res.ok || !data.imageUrl) {
          if (data.error === 'FAL_KEY_MISSING') {
            setStudioReady(false);
            setFalSetupOpen(true);
            return;
          }
          showToast(data.message ?? 'AI Try-On failed', 4500);
          return;
        }

        if (data.skippedAccessory) {
          showToast(data.message ?? 'Piece added to Your Look');
          return;
        }

        setFalSetupOpen(false);
        setLiveTryOnMap((prev) => ({ ...prev, [cacheKey]: data.imageUrl! }));
        if (Array.isArray(data.spinFrames) && data.spinFrames.length > 1) {
          setLiveSpinMap((prev) => ({ ...prev, [cacheKey]: data.spinFrames! }));
        }
        setViewMode('photo');
        showToast(data.cached ? 'Loaded cached AI look' : `AI Dressed · ${inf.name}`);
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          showToast(err instanceof Error ? err.message : 'AI Try-On error', 4500);
        }
      } finally {
        stopAiProgress();
      }
    },
    [
      gender,
      influencer.id,
      customModelDataUrl,
      aiQualityMode,
      liveTryOnMap,
      studioReady,
      studioProvider,
      productMap,
      startAiProgress,
      stopAiProgress,
      showToast,
    ]
  );

  const triggerConvertTo3D = useCallback(async () => {
    if (activeGlbUrl) {
      setViewMode('3d');
      return;
    }
    if (!studioReady) {
      setFalSetupOpen(true);
      return;
    }

    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    startAiProgress(
      '3d',
      studioProvider === 'hf-free' ? 'InstantMesh 3D · Textured GLB' : 'fal-ai/trellis-2 · 1024px GLB'
    );

    try {
      const capturedCanvas = useInstantFemaleMasks
        ? photoStageRef.current?.captureCurrentDataUrl()
        : null;
      const imageUrl = capturedCanvas ?? currentPhotoSrc;

      const res = await fetch('/api/studio/image-to-3d', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          imageUrl,
          gender,
          modelId: influencer.id,
          look: lookRef.current,
        }),
      });
      const data = (await res.json()) as {
        glbUrl?: string;
        cached?: boolean;
        error?: string;
        message?: string;
      };

      if (!res.ok || !data.glbUrl) {
        if (data.error === 'FAL_KEY_MISSING') {
          setStudioReady(false);
          setFalSetupOpen(true);
          return;
        }
        showToast(data.message ?? '3D mesh conversion failed', 4500);
        return;
      }

      setFalSetupOpen(false);
      setGlbMap((prev) => ({ ...prev, [activeGlbKey]: data.glbUrl! }));
      setCameraPreset('front');
      setCameraPresetTick((t) => t + 1);
      setViewMode('3d');
      showToast(data.cached ? 'Loaded cached 3D spin' : '3D Spin Ready · Drag to orbit');
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        showToast(err instanceof Error ? err.message : '3D generation error', 4500);
      }
    } finally {
      stopAiProgress();
    }
  }, [
    activeGlbUrl,
    studioReady,
    studioProvider,
    startAiProgress,
    stopAiProgress,
    useInstantFemaleMasks,
    currentPhotoSrc,
    activeGlbKey,
    gender,
    influencer.id,
    showToast,
  ]);

  const handleSelectGender = useCallback(
    (nextGender: StudioGender) => {
      if (nextGender === gender) return;
      stylistTimersRef.current.forEach((t) => clearTimeout(t));
      stylistTimersRef.current = [];
      aiAbortRef.current?.abort();
      stopAiProgress();
      setStylistActive(false);
      setGender(nextGender);
      setViewMode('photo');
      setPhotoZoomed(false);
      setShopBtnAdded(false);
      setLastChangedCat(null);
      setFilterVersion((v) => v + 1);
      setBudget((curr) =>
        nextGender === 'male' ? Math.max(curr, STUDIO_BUDGET_CAP_NGN) : Math.min(curr, 675_000)
      );
      const nextInf = getInfluencerById(influencerByGender[nextGender], nextGender);
      showToast(`Switched to ${nextInf.name} (${nextGender === 'male' ? 'Male' : 'Female'})`);
    },
    [gender, influencerByGender, stopAiProgress, showToast]
  );

  const wear = useCallback(
    (
      key: string,
      opts?: {
        sourceEl?: HTMLElement | null;
        silentToast?: boolean;
        syncTab?: boolean;
        forceTryOn?: boolean;
      }
    ) => {
      const product = productMap[key] ?? MAISON_PRODUCT_MAP[key];
      if (!product || product.gender !== gender) return;
      const cat = product.cat;
      const prevLook = lookRef.current;

      if (prevLook[cat] === key && !opts?.forceTryOn) {
        if (!opts?.silentToast) showToast(`Already wearing · ${product.name}`);
        return;
      }

      const nextLook: MaisonLookState =
        prevLook[cat] === key ? prevLook : { ...prevLook, [cat]: key };
      if (prevLook[cat] !== key) {
        setHistoryByGender((prev) => ({
          ...prev,
          [gender]: [...prev[gender].slice(-24), prevLook],
        }));
        setLooksByGender((prev) => ({ ...prev, [gender]: nextLook }));
        setLastChangedCat(cat);
        setSwapTick((n) => n + 1);
      }
      setViewMode('photo');
      setShopBtnAdded(false);

      if (opts?.syncTab) setActiveTab(cat);

      if (opts?.sourceEl) {
        flyThumbnail(
          opts.sourceEl,
          stripSlotRefs.current[cat],
          getProductThumbStyle(product, 400)
        );
      }

      if (opts?.forceTryOn || (studioReady && autoTryOn && !allBuiltinSoraPieces)) {
        void triggerAiTryOn({
          nextLook,
          fullLook: true,
          preferAiOverPrebaked: Boolean(opts?.forceTryOn),
        });
      } else if (!opts?.silentToast) {
        showToast(`Wearing · ${product.name}`);
      }
    },
    [
      productMap,
      gender,
      studioReady,
      autoTryOn,
      allBuiltinSoraPieces,
      triggerAiTryOn,
      showToast,
    ]
  );

  const tryOnProductOnDemand = useCallback(
    (key: string, sourceEl: HTMLElement | null) => {
      wear(key, { sourceEl, silentToast: true, forceTryOn: true });
    },
    [wear]
  );

  const cycleCategory = useCallback(
    (cat: MaisonCategoryKey, syncTab = true) => {
      const options = genderProducts.filter((p) => p.cat === cat);
      if (options.length === 0) return;
      const currIdx = options.findIndex((p) => p.key === lookRef.current[cat]);
      const next = options[(currIdx + 1) % options.length];
      if (next) wear(next.key, { syncTab });
    },
    [genderProducts, wear]
  );

  const handleUndo = useCallback(() => {
    const stack = historyByGender[gender];
    if (stack.length === 0) return;
    const prev = stack[stack.length - 1];
    const curr = lookRef.current;
    const changedCat = MAISON_CAT_ORDER.find((c) => prev[c] !== curr[c]) ?? 't';

    setHistoryByGender((h) => ({ ...h, [gender]: stack.slice(0, -1) }));
    setLooksByGender((l) => ({ ...l, [gender]: prev }));
    setViewMode('photo');
    setLastChangedCat(changedCat);
    setSwapTick((n) => n + 1);
    setShopBtnAdded(false);
    const restoredItem = productMap[prev[changedCat]] ?? MAISON_PRODUCT_MAP[prev[changedCat]];
    showToast(`Undid · ${restoredItem ? restoredItem.name : 'previous piece'}`);
  }, [gender, historyByGender, productMap, showToast]);

  const applyLookCacheOrTryOn = useCallback(
    async (targetLook: MaisonLookState, label: string) => {
      if (customModelDataUrl) {
        if (studioReady) {
          void triggerAiTryOn({ nextLook: targetLook, fullLook: true });
        }
        return;
      }

      const sig = buildLookSignature(gender, influencer.id, targetLook);
      const cachedLocal = resolvedLookMap[sig];
      if (cachedLocal?.hit && cachedLocal.entry) {
        showToast(`${label} · cached 360° ready`);
        return;
      }

      try {
        const qs = new URLSearchParams({
          gender,
          modelId: influencer.id,
          t: targetLook.t,
          k: targetLook.k,
          s: targetLook.s,
          g: targetLook.g,
        });
        const res = await fetch(`/api/studio/looks/resolve?${qs.toString()}`);
        const data = res.ok ? ((await res.json()) as LookResolveResponse) : null;
        if (data?.hit && data.entry) {
          setResolvedLookMap((prev) => ({ ...prev, [sig]: data }));
          showToast(`${label} · cached 360° ready`);
          return;
        }
      } catch {
        // Fall through to on-demand try-on
      }

      if (studioReady) {
        void triggerAiTryOn({ nextLook: targetLook, fullLook: true });
      }
    },
    [
      customModelDataUrl,
      gender,
      influencer.id,
      resolvedLookMap,
      studioReady,
      triggerAiTryOn,
      showToast,
    ]
  );

  const runAiStylist = useCallback(() => {
    stylistTimersRef.current.forEach((t) => clearTimeout(t));
    stylistTimersRef.current = [];

    const presets = AI_STYLIST_LOOKS_BY_GENDER[gender];
    const preset = presets[stylistIndexRef.current % presets.length];
    stylistIndexRef.current += 1;
    setStylistActive(true);
    setViewMode('photo');
    showToast(`AI stylist · ${preset.name}`);

    const catsToSwap = MAISON_CAT_ORDER.filter((cat) => preset.look[cat] !== lookRef.current[cat]);
    const sequence = catsToSwap.length > 0 ? catsToSwap : MAISON_CAT_ORDER;

    sequence.forEach((cat, i) => {
      const timer = setTimeout(() => {
        const pieceKey = preset.look[cat];
        setLooksByGender((prevAll) => {
          const prevLook = prevAll[gender];
          if (prevLook[cat] === pieceKey) return prevAll;
          setHistoryByGender((h) => ({
            ...h,
            [gender]: [...h[gender].slice(-24), prevLook],
          }));
          setLastChangedCat(cat);
          setSwapTick((n) => n + 1);
          setShopBtnAdded(false);
          return { ...prevAll, [gender]: { ...prevLook, [cat]: pieceKey } };
        });
        if (i === sequence.length - 1) {
          setStylistActive(false);
          void applyLookCacheOrTryOn(preset.look, preset.name);
        }
      }, i * 380);
      stylistTimersRef.current.push(timer);
    });
  }, [gender, applyLookCacheOrTryOn, showToast]);

  const wornSelectedTotal = useMemo(
    () =>
      budgetCats.reduce(
        (sum, cat) => sum + ((productMap[look[cat]] ?? MAISON_PRODUCT_MAP[look[cat]])?.price ?? 0),
        0
      ),
    [budgetCats, look, productMap]
  );

  const bestBudgetCombo = useMemo<{ combo: Partial<MaisonLookState>; total: number } | null>(() => {
    if (budgetCats.length === 0) return null;
    const pools = budgetCats.map((cat) => genderProducts.filter((p) => p.cat === cat));
    if (pools.some((pool) => pool.length === 0)) return null;

    let best: { combo: Partial<MaisonLookState>; total: number } | null = null;

    const searchCombos = (
      idx: number,
      runningTotal: number,
      current: Partial<MaisonLookState>
    ) => {
      if (runningTotal > budget + 0.001) return;
      if (idx === pools.length) {
        if (!best || runningTotal > best.total) {
          best = { combo: { ...current }, total: runningTotal };
        }
        return;
      }
      const cat = budgetCats[idx];
      for (const item of pools[idx]) {
        current[cat] = item.key;
        searchCombos(idx + 1, runningTotal + item.price, current);
      }
    };

    searchCombos(0, 0, {});
    return best;
  }, [budget, budgetCats, genderProducts]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = genderProducts.filter((p) => {
      if (savedOnly) return savedKeys.has(p.key);
      if (bottomNav === 'home') {
        return budgetCats.includes(p.cat) && p.price <= budget + 0.001;
      }
      if (activeTab === 'acc') return false;
      if (activeTab !== 'all' && p.cat !== activeTab) return false;
      if (q) {
        const hay = `${p.name} ${p.storeLabel} ${MAISON_CAT_NAMES[p.cat]} ${p.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortOrder === 'asc') return [...list].sort((a, b) => a.price - b.price);
    if (sortOrder === 'desc') return [...list].sort((a, b) => b.price - a.price);
    return list;
  }, [genderProducts, search, savedOnly, bottomNav, budgetCats, budget, activeTab, savedKeys, sortOrder]);

  const gridHeading = useMemo(() => {
    if (savedOnly) return 'Saved pieces';
    if (bottomNav === 'home') {
      const prefix = `Under ${formatMaisonPrice(budget)}`;
      if (budgetCats.length === MAISON_CAT_ORDER.length) return prefix;
      return `${prefix} · ${budgetCats.map((c) => MAISON_CAT_NAMES[c]).join(' & ')}`;
    }
    if (activeTab !== 'all' && activeTab !== 'acc') {
      return `Explore ${MAISON_CAT_NAMES[activeTab].toLowerCase()}`;
    }
    return 'Explore collection';
  }, [savedOnly, bottomNav, budget, budgetCats, activeTab]);

  const wornPieces = useMemo(
    () =>
      MAISON_CAT_ORDER.map((c) => productMap[look[c]] ?? MAISON_PRODUCT_MAP[look[c]]).filter(
        Boolean
      ),
    [look, productMap]
  );
  const lookTotal = useMemo(() => wornPieces.reduce((sum, p) => sum + p.price, 0), [wornPieces]);

  const fitScores = useMemo<FitScoreRow[]>(() => {
    const tagCounts: Record<string, number> = {};
    for (const p of wornPieces) {
      if (!p) continue;
      for (const tag of p.tags) tagCounts[tag] = (tagCounts[tag] ?? 0) + 1;
    }
    const maxTagCount = Math.max(0, ...Object.values(tagCounts));

    return [
      {
        id: 'size',
        label: 'Fits your size',
        score: 100,
        note: `Tailored to ${customModelDataUrl ? 'your uploaded photo' : influencer.name}`,
      },
      {
        id: 'style',
        label: 'Matches your style',
        score: Math.min(99, 58 + 9 * maxTagCount),
        note: `Based on 4 ${gender} pieces in your look`,
      },
      {
        id: 'shape',
        label: 'Complements your body shape',
        score: Math.min(99, 90 + (maxTagCount > 1 ? 6 : 2)),
        note: `Proportions balanced on ${customModelDataUrl ? 'your photo' : influencer.name}`,
      },
    ];
  }, [wornPieces, customModelDataUrl, influencer.name, gender]);

  const recommended = useMemo(() => {
    const wornSet = new Set([look.t, look.k, look.s, look.g]);
    const topMood = productMap[look.t]?.tags[0] ?? MAISON_PRODUCT_MAP[look.t]?.tags[0] ?? 'minimal';
    return genderProducts
      .filter((p) => !wornSet.has(p.key))
      .sort((a, b) => {
        const aMatch = a.tags.includes(topMood) ? 0 : 1;
        const bMatch = b.tags.includes(topMood) ? 0 : 1;
        return aMatch !== bMatch ? aMatch - bMatch : a.key.localeCompare(b.key);
      })
      .slice(0, 3);
  }, [genderProducts, look, productMap]);

  const toggleSave = useCallback((key: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSavedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const handleShopLook = useCallback(() => {
    if (shopBtnAdded) {
      openBag();
      return;
    }
    addMaisonLook(MAISON_CAT_ORDER.map((c) => look[c]));
    MAISON_CAT_ORDER.forEach((cat, i) => {
      const p = productMap[look[cat]] ?? MAISON_PRODUCT_MAP[look[cat]];
      if (!p) return;
      setTimeout(() => {
        flyThumbnail(lookRowThumbRefs.current[cat], shopBtnRef.current, getProductThumbStyle(p, 450));
      }, i * 45);
    });
    setShopSweepKey((n) => n + 1);
    setBagBadgeCount((c) => c + 4);
    setShopBtnAdded(true);
    showToast(`4 pieces added · ${formatMaisonPrice(lookTotal)}`);
  }, [shopBtnAdded, openBag, look, productMap, addMaisonLook, lookTotal, showToast]);

  const handleToggleAllBudgetCats = useCallback(() => {
    setBudgetCats(MAISON_CAT_ORDER);
    setFilterVersion((v) => v + 1);
  }, []);

  const handleToggleBudgetCat = useCallback((cat: MaisonCategoryKey) => {
    setBudgetCats((prev) => {
      if (prev.length === MAISON_CAT_ORDER.length) return [cat];
      if (prev.includes(cat)) {
        if (prev.length === 1) return [cat];
        return prev.filter((c) => c !== cat);
      }
      return MAISON_CAT_ORDER.filter((c) => c === cat || prev.includes(c));
    });
    setFilterVersion((v) => v + 1);
  }, []);

  const handleCycleSort = useCallback(() => {
    setSortOrder((prev) => (prev === 'featured' ? 'asc' : prev === 'asc' ? 'desc' : 'featured'));
    setFilterVersion((v) => v + 1);
  }, []);

  const handleAutoStyleBudget = useCallback(() => {
    if (!bestBudgetCombo) return;
    const prevLook = lookRef.current;
    const nextLook: MaisonLookState = { ...prevLook, ...bestBudgetCombo.combo };
    const changed = MAISON_CAT_ORDER.filter((c) => prevLook[c] !== nextLook[c]);
    if (changed.length === 0) {
      showToast(`Already within ${formatMaisonPrice(budget)} · ${formatMaisonPrice(bestBudgetCombo.total)}`);
      void applyLookCacheOrTryOn(nextLook, `Under ${formatMaisonPrice(budget)}`);
      return;
    }
    setHistoryByGender((prev) => ({
      ...prev,
      [gender]: [...prev[gender].slice(-24), prevLook],
    }));
    setLooksByGender((prev) => ({ ...prev, [gender]: nextLook }));
    setViewMode('photo');
    setLastChangedCat(changed[0]);
    setSwapTick((n) => n + 1);
    setShopBtnAdded(false);
    showToast(`Styled within ${formatMaisonPrice(budget)} · ${formatMaisonPrice(bestBudgetCombo.total)}`);
    void applyLookCacheOrTryOn(nextLook, `Under ${formatMaisonPrice(budget)}`);
  }, [bestBudgetCombo, budget, gender, applyLookCacheOrTryOn, showToast]);

  const handleBottomNav = useCallback(
    (key: BuilderBottomNavKey) => {
      setBottomNav(key);
      if (key === 'home' || key === 'explore') {
        setSavedOnly(false);
        setFilterVersion((v) => v + 1);
      } else if (key === 'saved') {
        setSavedOnly(true);
        setFilterVersion((v) => v + 1);
      } else if (key === 'outfits') {
        setSavedOnly(false);
        runAiStylist();
      } else if (key === 'profile') {
        setPickerOpen((open) => !open);
      }
    },
    [runAiStylist]
  );

  return (
    <section
      id="outfit-builder"
      className={`me-section${standalone ? ' is-standalone' : ''}`}
      aria-label="LINOX Studio — AI Influencer Virtual Try-On & 3D Outfit Builder"
    >
      <div className="me-app" id="app">
        <BuilderShopPanel
          standalone={standalone}
          look={look}
          search={search}
          onSearchChange={(val) => {
            setSearch(val);
            setFilterVersion((v) => v + 1);
          }}
          activeTab={activeTab}
          onTabChange={(tab) => {
            setActiveTab(tab);
            setSavedOnly(false);
            setFilterVersion((v) => v + 1);
          }}
          budget={budget}
          maxBudget={maxBudget}
          budgetCats={budgetCats}
          sortOrder={sortOrder}
          wornSelectedTotal={wornSelectedTotal}
          canAutoStyle={bestBudgetCombo !== null}
          onBudgetChange={(next) => {
            setBudget(next);
            setFilterVersion((v) => v + 1);
          }}
          onToggleAllBudgetCats={handleToggleAllBudgetCats}
          onToggleBudgetCat={handleToggleBudgetCat}
          onCycleSort={handleCycleSort}
          onAutoStyleBudget={handleAutoStyleBudget}
          onResetAllFilters={() => {
            setSearch('');
            setActiveTab('all');
            setSavedOnly(false);
            setBudget(maxBudget);
            setBudgetCats(MAISON_CAT_ORDER);
            setSortOrder('featured');
            setFilterVersion((v) => v + 1);
          }}
          gridHeading={gridHeading}
          filteredProducts={filteredProducts}
          filterVersion={filterVersion}
          savedKeys={savedKeys}
          onToggleSave={toggleSave}
          onWearProduct={(key, sourceEl) => wear(key, { sourceEl })}
          onTryOnProduct={(key, sourceEl) => tryOnProductOnDemand(key, sourceEl)}
          bottomNav={bottomNav}
          onBottomNav={handleBottomNav}
          onOpenBag={openBag}
        />

        <BuilderStage
          photoStageRef={photoStageRef}
          gender={gender}
          influencerId={influencer.id}
          influencerName={influencer.name}
          customModelDataUrl={customModelDataUrl}
          useInstantFemaleMasks={useInstantFemaleMasks}
          photoSrc={currentPhotoSrc}
          isLiveOutput={Boolean(liveTryOnUrl)}
          spinFrames={activeSpinFrames}
          instantOverlays={instantOverlays}
          renderBadge={renderBadge}
          look={look}
          productMap={productMap}
          activeGlbUrl={activeGlbUrl}
          viewMode={viewMode}
          photoZoomed={photoZoomed}
          cameraPreset={cameraPreset}
          cameraPresetTick={cameraPresetTick}
          autoSpin3d={autoSpin3d}
          qualityMode={aiQualityMode}
          autoTryOn={autoTryOn}
          studioReady={studioReady}
          studioProvider={studioProvider}
          providerLabel={providerLabel}
          hasHfToken={hasHfToken}
          falSetupOpen={falSetupOpen}
          aiBusy={aiBusy}
          aiStatusText={aiStatusText}
          pickerOpen={pickerOpen}
          arMode={arMode}
          arScanSeq={arScanSeq}
          canUndo={history.length > 0}
          activeTab={activeTab}
          stylistActive={stylistActive}
          hoveredCat={hoveredCat}
          lastChangedCat={lastChangedCat}
          swapTick={swapTick}
          onSelectGender={handleSelectGender}
          onSelectInfluencer={(id) => {
            setInfluencerByGender((prev) => ({ ...prev, [gender]: id }));
            setCustomPhotoByGender((prev) => ({ ...prev, [gender]: null }));
            setViewMode('photo');
            const inf = getInfluencerById(id, gender);
            showToast(`Model · ${inf.name}`);
          }}
          onUploadCustomPhoto={(dataUrl) => {
            setCustomPhotoByGender((prev) => ({ ...prev, [gender]: dataUrl }));
            setViewMode('photo');
            showToast('Custom model photo loaded');
          }}
          onClearCustomPhoto={() => {
            setCustomPhotoByGender((prev) => ({ ...prev, [gender]: null }));
            setViewMode('photo');
            showToast(`Restored · ${influencer.name}`);
          }}
          onChangeQuality={setAiQualityMode}
          onToggleAutoTryOn={setAutoTryOn}
          onTogglePicker={() => setPickerOpen((o) => !o)}
          onTriggerTryOn={() => {
            void triggerAiTryOn({ fullLook: true, preferAiOverPrebaked: true });
          }}
          onTriggerConvert3D={() => {
            void triggerConvertTo3D();
          }}
          onCancelAi={handleCancelAi}
          onDismissFalSetup={() => setFalSetupOpen(false)}
          onSetViewMode={setViewMode}
          onTogglePhotoZoom={() => setPhotoZoomed((z) => !z)}
          onCameraPreset={(preset) => {
            setCameraPreset(preset);
            setCameraPresetTick((t) => t + 1);
          }}
          onToggleAutoSpin3d={() => setAutoSpin3d((s) => !s)}
          onGlbError={(msg) => {
            setViewMode('photo');
            showToast(msg);
          }}
          onToggleAr={(next) => {
            setArMode(next);
            if (next) setArScanSeq((s) => s + 1);
          }}
          onUndo={handleUndo}
          onCycleCategory={cycleCategory}
          onRunAiStylist={runAiStylist}
          onHoverCat={setHoveredCat}
          stripSlotRefs={stripSlotRefs}
        />

        <BuilderLookPanel
          look={look}
          productMap={productMap}
          lookTotal={lookTotal}
          fitScores={fitScores}
          recommended={recommended}
          hoveredCat={hoveredCat}
          lastChangedCat={lastChangedCat}
          swapTick={swapTick}
          shopBtnAdded={shopBtnAdded}
          shopSweepKey={shopSweepKey}
          bagBadgeCount={bagBadgeCount}
          onHoverCat={setHoveredCat}
          onCycleCategory={cycleCategory}
          onShopLook={handleShopLook}
          onWearProduct={(key, sourceEl) => wear(key, { sourceEl })}
          lookRowThumbRefs={lookRowThumbRefs}
          shopBtnRef={shopBtnRef}
        />
      </div>
    </section>
  );
}
