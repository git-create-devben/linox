'use client';

import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  MAISON_MODEL_IMAGES,
  MAISON_SWEEP_RANGES,
  type MaisonCategoryKey,
  type MaisonLookState,
} from '@/lib/maison-data';
import { MAISON_MASKS } from '@/lib/maison-masks';
import type { StudioSpinFrame } from '@/lib/studio-types';

export interface BuilderPhotoStageHandle {
  captureCurrentDataUrl: () => string | null;
}

export interface InstantSlotOverlay {
  cat: MaisonCategoryKey;
  url: string;
  name: string;
}

interface BuilderPhotoStageProps {
  stageRef?: React.Ref<BuilderPhotoStageHandle>;
  figureAlt: string;
  useInstantFemaleMasks: boolean;
  look: MaisonLookState;
  lastChangedCat: MaisonCategoryKey | null;
  swapTick: number;
  photoSrc: string;
  spinFrames?: StudioSpinFrame[];
  instantOverlays?: InstantSlotOverlay[];
  avatarLayers?: Partial<Record<MaisonCategoryKey, string>>;
  renderBadge?: string;
  zoomed: boolean;
}

type AssetKey = keyof typeof MAISON_MODEL_IMAGES;

export function BuilderPhotoStage({
  stageRef,
  figureAlt,
  useInstantFemaleMasks,
  look,
  lastChangedCat,
  swapTick,
  photoSrc,
  spinFrames = [],
  instantOverlays = [],
  avatarLayers,
  renderBadge,
  zoomed,
}: BuilderPhotoStageProps) {
  const [ryDeg, setRyDeg] = useState(0);
  const [angleIdx, setAngleIdx] = useState(0);
  const [autoPlay, setAutoPlay] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragStateRef = useRef<{
    down: boolean;
    startX: number;
    baseRy: number;
    baseAngleIdx: number;
  }>({
    down: false,
    startX: 0,
    baseRy: 0,
    baseAngleIdx: 0,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const imagesCacheRef = useRef<Partial<Record<AssetKey, HTMLImageElement>>>({});
  const masksCacheRef = useRef<Partial<Record<string, HTMLImageElement>>>({});
  const maskedLayersRef = useRef<Partial<Record<string, HTMLCanvasElement>>>({});
  const dynamicImagesCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const glintRef = useRef<HTMLDivElement | null>(null);
  const animRafRef = useRef(0);
  const [ready, setReady] = useState(false);
  const [dynamicReadyTick, setDynamicReadyTick] = useState(0);

  const hasAvatarLayers = useMemo(
    () => Boolean(avatarLayers && Object.values(avatarLayers).some(Boolean)),
    [avatarLayers]
  );
  const useCompositeCanvas = useInstantFemaleMasks || hasAvatarLayers;
  const allowFemaleBuiltinMasks =
    useInstantFemaleMasks || (hasAvatarLayers && photoSrc === MAISON_MODEL_IMAGES.base);

  const modelFrames = useMemo(
    () => spinFrames.filter((f) => f.kind === 'model'),
    [spinFrames]
  );
  const activeFrames = modelFrames.length > 1 ? modelFrames : spinFrames;
  const hasMultiAngle = activeFrames.length > 1;
  const spinSig = useMemo(
    () => activeFrames.map((f) => f.url).join('|'),
    [activeFrames]
  );

  // Reset turntable angle when switching look or photo
  useEffect(() => {
    setAngleIdx(0);
    setAutoPlay(false);
    setRyDeg(0);
  }, [spinSig, photoSrc]);

  // Preload multi-angle frame URLs for zero-flicker scrubbing
  useEffect(() => {
    if (!hasMultiAngle) return;
    for (const frame of activeFrames) {
      const im = new Image();
      im.src = frame.url;
    }
  }, [hasMultiAngle, activeFrames]);

  // Auto-turntable loop when user clicks 360° button
  useEffect(() => {
    if (!autoPlay || dragging) return;
    if (hasMultiAngle) {
      const timer = setInterval(() => {
        setAngleIdx((curr) => (curr + 1) % activeFrames.length);
      }, 360);
      return () => clearInterval(timer);
    }

    const tiltSteps = [-16, 0, 16, 0];
    let step = 0;
    const timer = setInterval(() => {
      setRyDeg(tiltSteps[step % tiltSteps.length]);
      step += 1;
    }, 600);
    return () => {
      clearInterval(timer);
      setRyDeg(0);
    };
  }, [autoPlay, dragging, hasMultiAngle, activeFrames.length]);

  useImperativeHandle(
    stageRef,
    () => ({
      captureCurrentDataUrl: () => {
        if (useCompositeCanvas && canvasRef.current) {
          try {
            return canvasRef.current.toDataURL('image/png');
          } catch {
            return null;
          }
        }
        return null;
      },
    }),
    [useCompositeCanvas]
  );

  // Preload instant Female high-res photo cutouts & soft region masks once
  useEffect(() => {
    let cancelled = false;
    const imgEntries = Object.entries(MAISON_MODEL_IMAGES) as [AssetKey, string][];
    const maskEntries = Object.entries(MAISON_MASKS);

    const loadImgs = imgEntries.map(
      ([k, src]) =>
        new Promise<void>((resolve) => {
          const im = new Image();
          im.onload = () => {
            imagesCacheRef.current[k] = im;
            resolve();
          };
          im.onerror = () => resolve();
          im.src = src;
        })
    );

    const loadMasks = maskEntries.map(
      ([k, src]) =>
        new Promise<void>((resolve) => {
          const im = new Image();
          im.onload = () => {
            masksCacheRef.current[k] = im;
            resolve();
          };
          im.onerror = () => resolve();
          im.src = src;
        })
    );

    Promise.all([...loadImgs, ...loadMasks]).then(() => {
      if (cancelled) return;
      for (const [k, maskImg] of Object.entries(masksCacheRef.current)) {
        const photo = imagesCacheRef.current[k as AssetKey];
        if (!photo || !maskImg) continue;
        const c = document.createElement('canvas');
        c.width = 1360;
        c.height = 2048;
        const x = c.getContext('2d');
        if (!x) continue;
        x.drawImage(maskImg, 0, 0, 1360, 2048);
        x.globalCompositeOperation = 'source-in';
        x.drawImage(photo, 0, 0, 1360, 2048);
        maskedLayersRef.current[k] = c;
      }
      setReady(true);
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(animRafRef.current);
    };
  }, []);

  // Preload dynamic base photo & pre-baked per-garment avatar layers
  useEffect(() => {
    if (!hasAvatarLayers) return;
    let cancelled = false;
    const urls = [photoSrc, ...Object.values(avatarLayers ?? {}).filter((u): u is string => Boolean(u))];
    const missing = urls.filter((url) => !dynamicImagesCacheRef.current.has(url));
    if (missing.length === 0) return;

    for (const url of missing) {
      const im = new Image();
      im.onload = () => {
        dynamicImagesCacheRef.current.set(url, im);
        if (!cancelled) setDynamicReadyTick((t) => t + 1);
      };
      im.onerror = () => {
        if (!cancelled) setDynamicReadyTick((t) => t + 1);
      };
      im.src = url;
    }

    return () => {
      cancelled = true;
    };
  }, [hasAvatarLayers, photoSrc, avatarLayers]);

  const dynamicAssetsLoaded = useMemo(() => {
    void dynamicReadyTick;
    if (!hasAvatarLayers) return true;
    if (!dynamicImagesCacheRef.current.has(photoSrc)) return false;
    return Object.values(avatarLayers ?? {}).every(
      (url) => !url || dynamicImagesCacheRef.current.has(url)
    );
  }, [hasAvatarLayers, photoSrc, avatarLayers, dynamicReadyTick]);

  const canRenderComposite = useCompositeCanvas && (useInstantFemaleMasks ? ready : dynamicAssetsLoaded && (!allowFemaleBuiltinMasks || ready));

  // Draw photorealistic composite when wearing Sora masks or pre-baked avatar layers
  useEffect(() => {
    if (!canRenderComposite) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!offscreenRef.current) {
      offscreenRef.current = document.createElement('canvas');
      offscreenRef.current.width = 1360;
      offscreenRef.current.height = 2048;
    }
    const offCtx = offscreenRef.current.getContext('2d');
    if (!offCtx) return;

    const getLayerSource = (cat: MaisonCategoryKey, itemKey: string): CanvasImageSource | undefined => {
      const dynamicUrl = avatarLayers?.[cat];
      if (dynamicUrl) {
        return dynamicImagesCacheRef.current.get(dynamicUrl);
      }
      if (!allowFemaleBuiltinMasks || itemKey.endsWith('1')) return undefined;
      return maskedLayersRef.current[itemKey];
    };

    const baseSource =
      dynamicImagesCacheRef.current.get(photoSrc) ??
      (allowFemaleBuiltinMasks ? imagesCacheRef.current.base : undefined);

    const renderFrame = (sweepCat: MaisonCategoryKey | null, progress: number) => {
      ctx.clearRect(0, 0, 1360, 2048);
      if (baseSource) ctx.drawImage(baseSource, 0, 0, 1360, 2048);

      const drawOrder: MaisonCategoryKey[] = ['s', 'k', 't', 'g'];
      for (const c of drawOrder) {
        const itemKey = look[c];
        if (!itemKey) continue;
        const layer = getLayerSource(c, itemKey);
        if (!layer) continue;

        if (c === sweepCat && progress < 1) {
          const [yTopFrac, yBotFrac] = MAISON_SWEEP_RANGES[c];
          const yTop = Math.floor(yTopFrac * 2048);
          const yBot = Math.ceil(yBotFrac * 2048);
          const sweepY = yTop + (yBot - yTop) * progress;

          offCtx.clearRect(0, 0, 1360, 2048);
          offCtx.globalCompositeOperation = 'source-over';
          offCtx.drawImage(layer, 0, 0, 1360, 2048);
          offCtx.globalCompositeOperation = 'destination-in';
          const fade = 44;
          const grad = offCtx.createLinearGradient(0, sweepY - fade, 0, sweepY + 2);
          grad.addColorStop(0, 'rgba(0,0,0,1)');
          grad.addColorStop(0.75, 'rgba(0,0,0,0.85)');
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          offCtx.fillStyle = '#000';
          offCtx.fillRect(0, 0, 1360, Math.max(0, sweepY - fade));
          offCtx.fillStyle = grad;
          offCtx.fillRect(0, Math.max(0, sweepY - fade), 1360, fade + 4);
          offCtx.globalCompositeOperation = 'source-over';
          ctx.drawImage(offscreenRef.current!, 0, 0);
        } else {
          ctx.drawImage(layer, 0, 0, 1360, 2048);
        }
      }
    };

    cancelAnimationFrame(animRafRef.current);

    if (!lastChangedCat || swapTick === 0) {
      renderFrame(null, 1);
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      renderFrame(null, 1);
      return;
    }

    const cat = lastChangedCat;
    const [yTopFrac, yBotFrac] = MAISON_SWEEP_RANGES[cat];
    const startTime = performance.now();
    const duration = 420;
    const glint = glintRef.current;
    if (glint) glint.style.opacity = '1';

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      renderFrame(cat, eased);

      if (glint) {
        const yPct = (yTopFrac + (yBotFrac - yTopFrac) * eased) * 100;
        glint.style.top = `${yPct.toFixed(2)}%`;
        glint.style.opacity = t < 0.85 ? '1' : `${((1 - t) / 0.15).toFixed(2)}`;
      }

      if (t < 1) {
        animRafRef.current = requestAnimationFrame(tick);
      } else {
        if (glint) glint.style.opacity = '0';
      }
    };
    animRafRef.current = requestAnimationFrame(tick);
  }, [canRenderComposite, allowFemaleBuiltinMasks, photoSrc, avatarLayers, look, lastChangedCat, swapTick]);

  const safeIdx = hasMultiAngle
    ? ((angleIdx % activeFrames.length) + activeFrames.length) % activeFrames.length
    : 0;
  const activeFrame = hasMultiAngle ? activeFrames[safeIdx] : null;
  const activeAngleDeg = activeFrame ? activeFrame.angleDeg : 0;

  const stepAngle = (delta: -1 | 1) => {
    setAutoPlay(false);
    if (hasMultiAngle) {
      const len = activeFrames.length;
      setAngleIdx((curr) => (((curr + delta) % len) + len) % len);
    } else {
      setRyDeg((curr) => Math.max(-22, Math.min(22, curr + delta * 14)));
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setAutoPlay(false);
    dragStateRef.current = {
      down: true,
      startX: e.clientX,
      baseRy: ryDeg,
      baseAngleIdx: safeIdx,
    };
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.down) return;
    const dx = e.clientX - dragStateRef.current.startX;
    if (hasMultiAngle) {
      const len = activeFrames.length;
      const stepDelta = Math.round(dx / 34);
      setAngleIdx((((dragStateRef.current.baseAngleIdx - stepDelta) % len) + len) % len);
      return;
    }
    const next = Math.max(-26, Math.min(26, dragStateRef.current.baseRy + dx * 0.22));
    setRyDeg(next);
  };

  const handlePointerUp = () => {
    dragStateRef.current.down = false;
    setDragging(false);
    if (!hasMultiAngle) {
      setRyDeg(0);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepAngle(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepAngle(1);
    }
  };

  const rxPx = `${((hasMultiAngle ? Math.sin((activeAngleDeg * Math.PI) / 180) * 14 : ryDeg * 0.35)).toFixed(1)}px`;
  const showingModelSpinFrame =
    Boolean(activeFrame && activeFrame.kind === 'model') &&
    (!useCompositeCanvas || safeIdx !== 0);
  const displayedImgSrc = showingModelSpinFrame && activeFrame ? activeFrame.url : photoSrc;
  const showOverlays = !showingModelSpinFrame && instantOverlays.length > 0;

  return (
    <div id="figure" className="me-figure">
      <div className="me-tt">
        <div className="me-tt-side" />
        <div className="me-tt-top">
          <svg
            className="me-tt-ring"
            viewBox="0 0 340 90"
            fill="none"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <ellipse
              cx="170"
              cy="45"
              rx="160"
              ry="37"
              stroke="rgba(16,18,22,0.12)"
              strokeWidth="1.2"
              strokeDasharray="6 6"
            />
          </svg>
        </div>
      </div>

      {/* Interactive 360° Step / Spin Controls */}
      <div className="me-tt-controls" role="group" aria-label="360 degree turntable controls">
        <button
          type="button"
          className="me-tt-btn"
          aria-label="Step previous angle"
          onClick={() => stepAngle(-1)}
        >
          ↺
        </button>
        <button
          type="button"
          className={`me-tt-btn me-tt-btn--center${autoPlay ? ' is-on' : ''}`}
          aria-pressed={autoPlay}
          aria-label={hasMultiAngle ? `Toggle 360 spin (${activeAngleDeg} degrees)` : 'Toggle 360 spin'}
          onClick={() => setAutoPlay((on) => !on)}
        >
          {hasMultiAngle ? `360° · ${activeAngleDeg}°` : '360°'}
        </button>
        <button
          type="button"
          className="me-tt-btn"
          aria-label="Step next angle"
          onClick={() => stepAngle(1)}
        >
          ↻
        </button>
      </div>

      {renderBadge && (
        <div className="me-stage-badge" aria-live="polite">
          {renderBadge}
        </div>
      )}

      <div
        className="me-shadow"
        style={{ '--rx-px': rxPx } as React.CSSProperties}
      />

      <div
        className={`me-body${dragging ? ' is-dragging' : ''}${zoomed ? ' is-zoomed' : ''}`}
        tabIndex={0}
        aria-label="Interactive model stage — drag horizontally or use arrow keys to rotate"
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div
          className="me-spin"
          style={
            {
              '--ry': `${(hasMultiAngle ? 0 : ryDeg).toFixed(1)}deg`,
              transition: dragging ? 'none' : 'transform .55s cubic-bezier(.16,1,.3,1)',
            } as React.CSSProperties
          }
        >
          {useCompositeCanvas && !showingModelSpinFrame ? (
            <>
              <img
                src={photoSrc}
                alt={figureAlt}
                className="me-fallback-img"
                style={{ opacity: canRenderComposite ? 0 : 1 }}
              />
              <canvas
                ref={canvasRef}
                width={1360}
                height={2048}
                className="me-canvas"
                aria-label={figureAlt}
              />
            </>
          ) : (
            <img
              ref={imgRef}
              src={displayedImgSrc}
              alt={figureAlt}
              className="me-fallback-img"
            />
          )}

          {showOverlays && (
            <div className="me-pending-tray" aria-label="Selected unbaked pieces ready for AI Try-On">
              {instantOverlays.map((ov) => (
                <div className="me-pending-chip" key={`${ov.cat}-${ov.url}`}>
                  <img src={ov.url} alt={ov.name} />
                  <span>{ov.name}</span>
                </div>
              ))}
            </div>
          )}

          <div className="me-glint" ref={glintRef} />
        </div>
      </div>

    </div>
  );
}
