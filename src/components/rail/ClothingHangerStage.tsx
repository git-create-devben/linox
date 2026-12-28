'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RAIL_POLY } from '@/lib/catalog';
import { clampDiscountPct, formatMoney, getDiscountedPrice } from '@/lib/money';
import { resolveHangerKind } from '@/lib/rail-hanger';
import {
  isItemSoldOut,
  isSizeAvailableForItem,
} from '@/lib/product-availability';
import { resolveGarmentFaceUrl } from '@/lib/collection-gallery';
import type { RailCategoryKey, RailItem } from '@/types/catalog';
import {
  parseRailPrice,
  RAIL_BW,
  RAIL_CH,
  RAIL_CW,
  RAIL_CX,
  RAIL_OPEN_GAP,
  RAIL_PAD,
  RAIL_ROWY,
  RAIL_SH,
  RAIL_SIZES,
  RAIL_SLOT,
  RAIL_SW,
} from './rail-constants';

export interface ClothingHangerStageProps {
  categoryKey: RailCategoryKey;
  items: readonly RailItem[];
  sheetUrl: string;
  activeIndex: number;
  selectedSize: string;
  colorway: string;
  detOpen: boolean;
  onChangeIndex: (nextIndex: number) => void;
  onSelectSize: (size: string) => void;
  onInspect: (index: number) => void;
  onQuickAdd: (index: number, sourceEl: HTMLElement | null) => void;
}

const GARMENT_W = 376;
const GARMENT_H = 390;

function clampVal(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function getGarmentBgStyle(
  item: RailItem,
  sheetUrl: string,
  faceUrl: string | undefined
): React.CSSProperties {
  if (faceUrl) {
    return {
      backgroundImage: `url("${faceUrl}")`,
      backgroundSize: 'contain',
      backgroundPosition: 'center top',
      clipPath: 'none',
    };
  }
  const safeIdx = ((item.spriteIndex % 10) + 10) % 10;
  const sx = GARMENT_W / RAIL_BW;
  const sy = GARMENT_H / RAIL_CH;
  const xBox = (safeIdx % 5) * RAIL_CW - RAIL_PAD;
  const yBox = RAIL_ROWY[Math.floor(safeIdx / 5)];
  return {
    backgroundImage: `url("${sheetUrl}")`,
    backgroundSize: `${(RAIL_SW * sx).toFixed(2)}px ${(RAIL_SH * sy).toFixed(2)}px`,
    backgroundPosition: `${(-xBox * sx).toFixed(2)}px ${(-yBox * sy).toFixed(2)}px`,
    clipPath: RAIL_POLY[safeIdx] ?? 'none',
  };
}

export function ClothingHangerStage({
  categoryKey,
  items,
  sheetUrl,
  activeIndex,
  selectedSize,
  colorway,
  detOpen,
  onChangeIndex,
  onSelectSize,
  onInspect,
  onQuickAdd,
}: ClothingHangerStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const artRef = useRef<HTMLDivElement | null>(null);
  const capRef = useRef<HTMLDivElement | null>(null);
  const garmentRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const [tier, setTier] = useState<'mobile' | 'tablet' | 'desktop'>('desktop');
  const [isTouchLayout, setIsTouchLayout] = useState(false);
  const [hov, setHov] = useState(-1);
  const [isPanning, setIsPanning] = useState(false);
  const [panOffsetPx, setPanOffsetPx] = useState(0);

  const currentKRef = useRef(1);
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const suppressClickUntilRef = useRef(0);
  const lastWheelAtRef = useRef(0);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    distance: number;
    didPan: boolean;
  } | null>(null);

  const count = items.length;
  const safeActive = count > 0 ? ((activeIndex % count) + count) % count : 0;

  const fitArt = useCallback(() => {
    const stage = stageRef.current;
    const art = artRef.current;
    if (!stage || !art) return;
    const vw = stage.clientWidth || window.innerWidth;
    const vh = stage.clientHeight || 520;
    if (!vw || !vh) return;

    const coarse =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(hover: none), (pointer: coarse)').matches;
    setIsTouchLayout(coarse);

    const nextTier: 'mobile' | 'tablet' | 'desktop' =
      vw <= 640 ? 'mobile' : vw <= 1120 ? 'tablet' : 'desktop';
    setTier(nextTier);

    if (nextTier === 'mobile') {
      const k = Math.min(vw / 460, (vh - 84) / 560);
      currentKRef.current = k;
      art.style.transform = `scale(${k})`;
      art.style.left = `${(vw - 1500 * k) / 2}px`;
      art.style.top = `${Math.max(-72, (vh - 640 * k) / 2 - 42 * k)}px`;
    } else if (nextTier === 'tablet') {
      const k = Math.min(vw / 960, (vh - 64) / 620);
      currentKRef.current = k;
      art.style.transform = `scale(${k})`;
      art.style.left = `${(vw - 1500 * k) / 2}px`;
      art.style.top = `${Math.max(-60, (vh - 680 * k) / 2 - 20 * k)}px`;
    } else {
      const k = Math.min(1.08, Math.min(vw / 1440, (vh - 32) / 680));
      currentKRef.current = k;
      art.style.transform = `scale(${k})`;
      art.style.left = `${(vw - 1500 * k) / 2}px`;
      art.style.top = `${Math.max(-36, (vh - 700 * k) / 2 - 12 * k)}px`;
    }
  }, []);

  useEffect(() => {
    setHov(-1);
    fitArt();
  }, [categoryKey, safeActive, fitArt]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let raf = 0;
    fitArt();
    window.addEventListener('resize', fitArt);
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(fitArt);
          })
        : null;
    ro?.observe(stage);

    return () => {
      clearTimeout(leaveTimerRef.current);
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', fitArt);
    };
  }, [fitArt]);

  const relativeSlot = useCallback(
    (idx: number) => {
      if (count <= 0) return 0;
      const half = Math.floor(count / 2);
      return ((idx - safeActive + half + count) % count) - half;
    },
    [count, safeActive]
  );

  const autoFaceCenter = tier === 'mobile' || isTouchLayout;

  const stepCarousel = useCallback(
    (dir: number) => {
      if (count <= 1) return;
      const next = (safeActive + dir + count) % count;
      onChangeIndex(next);
      setHov(autoFaceCenter ? next : -1);
    },
    [count, safeActive, onChangeIndex, autoFaceCenter]
  );

  const scheduleLeave = useCallback(() => {
    if (detOpen || autoFaceCenter) return;
    clearTimeout(leaveTimerRef.current);
    leaveTimerRef.current = setTimeout(() => {
      if (detOpen || autoFaceCenter) return;
      setHov(-1);
      const focused = capRef.current?.querySelector(':focus') as HTMLElement | null;
      focused?.blur();
    }, 150);
  }, [detOpen, autoFaceCenter]);

  const cancelLeave = useCallback(() => {
    clearTimeout(leaveTimerRef.current);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (detOpen) return;
    if ((e.target as HTMLElement | null)?.closest('.oc-cap')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      distance: 0,
      didPan: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    drag.distance = e.clientX - drag.startX;
    if (!drag.didPan && Math.abs(drag.distance) > 10) {
      drag.didPan = true;
      setIsPanning(true);
      e.currentTarget.setPointerCapture(drag.pointerId);
    }
    if (drag.didPan) {
      const k = Math.max(0.25, currentKRef.current);
      setPanOffsetPx(clampVal(drag.distance / k, -140, 140));
    }
  };

  const endPan = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(drag.pointerId)) {
      e.currentTarget.releasePointerCapture(drag.pointerId);
    }
    dragRef.current = null;
    setIsPanning(false);
    setPanOffsetPx(0);
    if (drag.didPan) {
      suppressClickUntilRef.current = performance.now() + 200;
      if (e.type !== 'pointercancel' && Math.abs(drag.distance) > 40) {
        stepCarousel(drag.distance < 0 ? 1 : -1);
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (detOpen || count <= 1) return;
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    if (Math.abs(e.deltaX) > 12 && performance.now() - lastWheelAtRef.current > 350) {
      lastWheelAtRef.current = performance.now();
      stepCarousel(e.deltaX > 0 ? 1 : -1);
    }
  };

  const isZoomed = tier !== 'desktop';
  const visibleRadius = tier === 'mobile' ? 2 : tier === 'tablet' ? 3 : 5;
  const activeHov = autoFaceCenter ? (count > 0 ? safeActive : -1) : hov;
  const hoverOffset = activeHov >= 0 && activeHov < count ? relativeSlot(activeHov) : 0;
  const capItem = activeHov >= 0 && activeHov < count ? items[activeHov] : undefined;
  const capLeft =
    activeHov >= 0 && capItem
      ? tier === 'mobile'
        ? RAIL_CX
        : tier === 'tablet'
          ? clampVal(RAIL_CX + relativeSlot(activeHov) * RAIL_SLOT, 380, 1120)
          : clampVal(RAIL_CX + relativeSlot(activeHov) * RAIL_SLOT, 220, 1280)
      : RAIL_CX;
  const capSoldOut = isItemSoldOut(capItem);
  const capBasePrice = capItem ? parseRailPrice(capItem.price) : 0;
  const capDiscountPct = clampDiscountPct(capItem?.discountPct);
  const capHasDiscount = capDiscountPct > 0 && capBasePrice > 0;
  const capEffectivePriceStr = capItem
    ? capHasDiscount
      ? formatMoney(getDiscountedPrice(capBasePrice, capDiscountPct))
      : capItem.price
    : '';
  const capSizes = capItem?.sizes?.length ? capItem.sizes : RAIL_SIZES;
  // The brand is already on the wall and the garment, and stock only matters once it runs low
  const capName = capItem?.name.replace(/^LIN[ØO]X\s+/i, '') ?? '';
  const capPieces = capItem?.availablePieces ?? 0;
  const capLowStock = !capSoldOut && capPieces > 0 && capPieces <= 5;

  return (
    <div
      ref={stageRef}
      className={`oc-hanger-stage${isZoomed ? ' is-zoomed' : ''}${isPanning ? ' is-panning' : ''}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endPan}
      onPointerCancel={endPan}
      onPointerLeave={scheduleLeave}
      onWheel={handleWheel}
    >
      <div ref={artRef} className="oc-art" id="art" data-oc-art>
        <div className="oc-rail oc-dim" id="rail" data-oc-rail-bar />
        <div
          className="oc-rack oc-dim"
          id="rack"
          data-oc-rack
          style={isPanning ? { transform: `translateX(${panOffsetPx.toFixed(1)}px)` } : undefined}
          onPointerLeave={scheduleLeave}
        >
          {items.map((item, i) => {
            const offset = relativeSlot(i);
            const dx =
              activeHov >= 0 ? Math.sign(offset - hoverOffset) * RAIL_OPEN_GAP : 0;
            const visible = Math.abs(offset) <= visibleRadius;
            const isFaced = i === activeHov;
            const faceUrl = resolveGarmentFaceUrl(
              item,
              'front',
              i === safeActive ? colorway : undefined
            );
            const hangerKind = resolveHangerKind(faceUrl, categoryKey, item.photoHasHanger);
            const isHiddenOpen = detOpen && i === safeActive;

            return (
              <button
                key={`${categoryKey}-${i}-${item.name}`}
                ref={(el) => {
                  garmentRefs.current[i] = el;
                }}
                type="button"
                className={`oc-g${isFaced ? ' face' : ''}`}
                data-index={i}
                data-hanger={hangerKind}
                aria-label={item.name}
                aria-hidden={!visible}
                tabIndex={visible ? 0 : -1}
                style={{
                  left: `${RAIL_CX + offset * RAIL_SLOT + dx}px`,
                  zIndex: isFaced ? 30 : 20 - Math.abs(offset),
                  visibility: visible && !isHiddenOpen ? 'visible' : 'hidden',
                  opacity: visible ? 1 : 0,
                  pointerEvents: visible ? undefined : 'none',
                }}
                onPointerEnter={(e) => {
                  if (detOpen || autoFaceCenter || e.pointerType === 'touch') return;
                  clearTimeout(leaveTimerRef.current);
                  if (hov !== i) setHov(i);
                }}
                onPointerLeave={(e) => {
                  if (detOpen || autoFaceCenter || e.pointerType === 'touch') return;
                  scheduleLeave();
                }}
                onClick={() => {
                  if (performance.now() < suppressClickUntilRef.current) return;
                  if (autoFaceCenter && !detOpen && activeHov !== i) {
                    onChangeIndex(i);
                    setHov(i);
                    return;
                  }
                  onInspect(i);
                }}
              >
                <i>
                  <span
                    className="oc-garment"
                    style={getGarmentBgStyle(item, sheetUrl, faceUrl)}
                  />
                </i>
                {(() => {
                  const gSoldOut = isItemSoldOut(item);
                  const gDiscount = clampDiscountPct(item.discountPct);
                  const gBasePrice = parseRailPrice(item.price);
                  const gHasDiscount = gDiscount > 0 && gBasePrice > 0;
                  if (!gSoldOut && !gHasDiscount && !item.isNew) return null;
                  return (
                    <>
                      {gHasDiscount && !gSoldOut && (
                        <span className="oc-swing-tag">−{gDiscount}%</span>
                      )}
                      {(gSoldOut || item.isNew) && (
                        <span className="oc-g-badges">
                          {gSoldOut && (
                            <span className="lx-tag lx-tag--sm lx-tag--soldout lx-tag--stamp">
                              Sold out
                            </span>
                          )}
                          {item.isNew && (
                            <span className="lx-tag lx-tag--sm lx-tag--new">New</span>
                          )}
                        </span>
                      )}
                    </>
                  );
                })()}
              </button>
            );
          })}
        </div>

        <div
          ref={capRef}
          className={`oc-cap oc-dimmer${capItem ? ' on' : ''}`}
          id="cap"
          data-oc-cap
          style={{ left: `${capLeft}px` }}
          onPointerEnter={cancelLeave}
          onPointerLeave={scheduleLeave}
        >
          <div className="oc-cap-head">
            {capItem && (capSoldOut || capItem.isNew) && (
              <div className="lx-tag-row oc-cap-tags">
                {capSoldOut && (
                  <span className="lx-tag lx-tag--sm lx-tag--soldout">Sold out</span>
                )}
                {capItem.isNew && (
                  <span className="lx-tag lx-tag--sm lx-tag--new">New</span>
                )}
              </div>
            )}
            <b data-oc-cap-name>
              {capName}
              {capLowStock && <em className="oc-cap-low">{capPieces} left</em>}
            </b>
          </div>
          <div className="oc-cap-price" data-oc-cap-price>
            <strong className="oc-price-current">{capEffectivePriceStr}</strong>
            {capItem && capHasDiscount && (
              <>
                <s className="oc-price-orig">{capItem.price}</s>
                {!capSoldOut && <span className="oc-cap-save">−{capDiscountPct}%</span>}
              </>
            )}
          </div>
          <div className="oc-cap-sizes" role="group" aria-label="Quick size">
            {capSizes.map((sz) => {
              const sizeAvail = capItem ? isSizeAvailableForItem(sz, capItem) : true;
              return (
                <button
                  key={sz}
                  type="button"
                  disabled={!sizeAvail}
                  className={`oc-cap-size${selectedSize === sz && sizeAvail ? ' is-on' : ''}${!sizeAvail ? ' is-unavailable' : ''}`}
                  aria-pressed={selectedSize === sz && sizeAvail}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (sizeAvail) onSelectSize(sz);
                  }}
                >
                  {sz}
                </button>
              );
            })}
          </div>
          <div className="oc-cap-actions">
            <button
              type="button"
              className="oc-cap-details"
              onClick={(e) => {
                e.stopPropagation();
                if (activeHov >= 0) onInspect(activeHov);
              }}
            >
              View details
            </button>
            <button
              type="button"
              className="oc-cap-add oc-glass-btn"
              data-oc-cap-add
              disabled={capSoldOut}
              onClick={(e) => {
                e.stopPropagation();
                if (activeHov >= 0) {
                  onQuickAdd(activeHov, garmentRefs.current[activeHov] ?? capRef.current);
                }
              }}
            >
              {capSoldOut ? 'Sold out' : 'Add to bag'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
