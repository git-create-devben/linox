'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RAIL_POLY } from '@/lib/catalog';
import { clampDiscountPct, formatMoney, getDiscountedPrice } from '@/lib/money';
import {
  formatAvailablePiecesLabel,
  isItemSoldOut,
  isSizeAvailableForItem,
} from '@/lib/product-availability';
import {
  computeSpecimenSlots,
  computeVitrineTransform,
  hasGarmentBackView,
  resolveGarmentColorway,
  resolveGarmentFaceUrl,
} from '@/lib/collection-gallery';
import type { RailCategoryKey, RailItem } from '@/types/catalog';
import { parseRailPrice, RAIL_SIZES } from './rail-constants';

export interface CollectionGalleryStageProps {
  categoryKey: RailCategoryKey;
  categoryLabel: string;
  items: readonly RailItem[];
  sheetUrl: string;
  activeIndex: number;
  selectedSize: string;
  colorway: string;
  viewFace: 'front' | 'back';
  detOpen: boolean;
  onChangeIndex: (nextIndex: number) => void;
  onSelectSize: (size: string) => void;
  onSelectColorway: (cwKey: string) => void;
  onSelectFace: (face: 'front' | 'back') => void;
  onInspect: (index: number) => void;
  onQuickAdd: (index: number, sourceEl: HTMLElement | null) => void;
}

function spriteBgStyle(sheetUrl: string, spriteIndex: number): React.CSSProperties {
  const safeIdx = ((spriteIndex % 10) + 10) % 10;
  const col = safeIdx % 5;
  const row = Math.floor(safeIdx / 5) === 1 ? 1 : 0;
  return {
    backgroundImage: `url("${sheetUrl}")`,
    backgroundSize: '500% 256.6%',
    backgroundPosition: `${col * 25}% ${row === 0 ? 9.64 : 84.34}%`,
    clipPath: RAIL_POLY[safeIdx] ?? 'none',
  };
}

export function CollectionGalleryStage({
  categoryKey,
  categoryLabel,
  items,
  sheetUrl,
  activeIndex,
  selectedSize,
  colorway,
  viewFace,
  detOpen,
  onChangeIndex,
  onSelectSize,
  onSelectColorway,
  onSelectFace,
  onInspect,
  onQuickAdd,
}: CollectionGalleryStageProps) {
  const deckRef = useRef<HTMLDivElement | null>(null);
  const centerMediaRef = useRef<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState(1280);
  const [isMobile, setIsMobile] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [finePointer, setFinePointer] = useState(false);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isMediaSwapping, setIsMediaSwapping] = useState(false);
  const [tilt, setTilt] = useState<{ rx: number; ry: number; gx: number; gy: number }>({
    rx: 0,
    ry: 0,
    gx: 50,
    gy: 35,
  });

  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startTime: number;
    dx: number;
    moved: boolean;
  } | null>(null);
  const suppressClickUntilRef = useRef(0);
  const lastWheelAtRef = useRef(0);

  const count = items.length;
  const safeActive = count > 0 ? ((activeIndex % count) + count) % count : 0;
  const activeItem = count > 0 ? items[safeActive] : undefined;
  const activeColorwayObj = resolveGarmentColorway(activeItem, colorway);
  const activeHasBack = hasGarmentBackView(activeItem, colorway);

  useEffect(() => {
    const deck = deckRef.current;
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const pointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)');

    const syncEnv = () => {
      setReducedMotion(motionQuery.matches);
      setFinePointer(pointerQuery.matches);
      setIsMobile(window.innerWidth <= 749);
      if (deck) {
        setStageWidth(deck.clientWidth || window.innerWidth);
      }
    };

    syncEnv();
    motionQuery.addEventListener('change', syncEnv);
    pointerQuery.addEventListener('change', syncEnv);
    window.addEventListener('resize', syncEnv);

    let ro: ResizeObserver | null = null;
    if (deck && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        setStageWidth(deck.clientWidth || window.innerWidth);
      });
      ro.observe(deck);
    }

    return () => {
      motionQuery.removeEventListener('change', syncEnv);
      pointerQuery.removeEventListener('change', syncEnv);
      window.removeEventListener('resize', syncEnv);
      ro?.disconnect();
    };
  }, []);

  // Subtle blur crossfade when swapping colorway or front/back face on center piece
  useEffect(() => {
    if (reducedMotion) return;
    setIsMediaSwapping(true);
    const timer = setTimeout(() => setIsMediaSwapping(false), 170);
    return () => clearTimeout(timer);
  }, [colorway, viewFace, safeActive, categoryKey, reducedMotion]);

  // Reset micro-tilt when center item or motion preference changes
  useEffect(() => {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 35 });
  }, [safeActive, categoryKey, reducedMotion]);

  const stepBy = useCallback(
    (delta: number) => {
      if (count <= 1) return;
      onChangeIndex((safeActive + delta + count) % count);
    },
    [count, onChangeIndex, safeActive]
  );

  const slots = useMemo(
    () => computeSpecimenSlots(count, safeActive, isMobile ? 1 : 3),
    [count, safeActive, isMobile]
  );

  const dragUnitPx = isMobile ? Math.max(180, stageWidth * 0.65) : Math.max(240, stageWidth * 0.24);
  const dragProgress = count > 1 ? Math.max(-1.15, Math.min(1.15, dragOffsetPx / dragUnitPx)) : dragOffsetPx * 0.0012;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (detOpen) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        '.cg-console, .cg-card-flip, .cg-card-colors, .cg-study, .cg-nav-arrow, .cg-ticks'
      )
    ) {
      return;
    }
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startTime: performance.now(),
      dx: 0,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    drag.dx = dx;
    if (!drag.moved && Math.abs(dx) > 8) {
      drag.moved = true;
      setIsDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (drag.moved) {
      // Gentle boundary resistance when only 1 piece is on stage
      const damped = count <= 1 ? dx * 0.22 : dx;
      setDragOffsetPx(damped);
    }
  };

  const endPointerDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current = null;
    setIsDragging(false);
    setDragOffsetPx(0);

    if (drag.moved) {
      suppressClickUntilRef.current = performance.now() + 220;
      if (e.type !== 'pointercancel' && count > 1) {
        const elapsedMs = Math.max(16, performance.now() - drag.startTime);
        const velocity = Math.abs(drag.dx) / elapsedMs;
        if (Math.abs(drag.dx) > 48 || velocity > 0.28) {
          if (count === 2) {
            const targetIdx = drag.dx < 0 ? 1 : 0;
            if (targetIdx !== safeActive) onChangeIndex(targetIdx);
          } else {
            stepBy(drag.dx < 0 ? 1 : -1);
          }
        }
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (detOpen || count <= 1) return;
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    if (Math.abs(e.deltaX) > 12 && performance.now() - lastWheelAtRef.current > 320) {
      lastWheelAtRef.current = performance.now();
      stepBy(e.deltaX > 0 ? 1 : -1);
    }
  };

  const handleCenterTiltMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!finePointer || reducedMotion || isDragging) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Number((-ny * 6).toFixed(2)),
      ry: Number((nx * 7).toFixed(2)),
      gx: Math.round((nx + 0.5) * 100),
      gy: Math.round((ny + 0.5) * 100),
    });
  };

  const resetTilt = () => {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 35 });
  };

  if (count === 0) {
    return (
      <div className={`cg-stage oc-dim${detOpen ? ' is-det-open' : ''}`}>
        <div className="cg-spotlight" aria-hidden="true" />
        <div className="cg-watermark" key={categoryKey} aria-hidden="true">
          {categoryLabel.toUpperCase()}
        </div>
        <div className="cg-empty">
          <p className="cg-empty-code">LINØX // {categoryLabel.toUpperCase()}</p>
          <h3 className="cg-empty-title">Archive vault preparing</h3>
          <p className="cg-empty-sub">No pieces are currently exhibited in this capsule.</p>
        </div>
      </div>
    );
  }

  const showColorwayStudy = count === 1 && (activeItem?.colorways?.length ?? 0) > 1;
  const activeColorways = activeItem?.colorways ?? [];
  const activeSoldOut = isItemSoldOut(activeItem);
  const activeBasePrice = activeItem ? parseRailPrice(activeItem.price) : 0;
  const activeDiscountPct = clampDiscountPct(activeItem?.discountPct);
  const activeHasDiscount = activeDiscountPct > 0 && activeBasePrice > 0;
  const activeEffectivePriceStr = activeItem
    ? activeHasDiscount
      ? formatMoney(getDiscountedPrice(activeBasePrice, activeDiscountPct))
      : activeItem.price
    : '';
  const activeSizes = activeItem?.sizes?.length ? activeItem.sizes : RAIL_SIZES;
  const activePiecesLabel = formatAvailablePiecesLabel(activeItem?.availablePieces, activeSoldOut);

  return (
    <div
      className={`cg-stage oc-dim${detOpen ? ' is-det-open' : ''}${isDragging ? ' is-dragging' : ''}`}
    >
      {/* Atmospheric skylight halo + architectural gallery horizon */}
      <div className="cg-spotlight" aria-hidden="true" />
      <div className="cg-horizon" aria-hidden="true">
        <span className="cg-horizon-tick" />
      </div>

      {/* Giant editorial category watermark with gentle drag parallax */}
      <div
        className="cg-watermark"
        key={categoryKey}
        aria-hidden="true"
        style={{
          transform: `translate3d(calc(-50% + ${(dragProgress * 28).toFixed(1)}px), -52%, 0)`,
        }}
      >
        {categoryLabel.toUpperCase()}
      </div>

      {/* 3D Frosted Specimen Vitrine Deck */}
      <div
        ref={deckRef}
        className={`cg-deck${showColorwayStudy ? ' has-study' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endPointerDrag}
        onPointerCancel={endPointerDrag}
        onWheel={handleWheel}
      >
        <div className="cg-vitrines">
          {slots.map((slot) => {
            const item = items[slot.index];
            const isCenter = slot.offset === 0;
            const u = slot.offset + dragProgress;
            const tr = computeVitrineTransform(u, stageWidth, isMobile);
            const itemColorways = item.colorways ?? [];
            const hasMultiColors = itemColorways.length > 1;
            const itemSoldOut = isItemSoldOut(item);
            const itemDiscountPct = clampDiscountPct(item.discountPct);
            const itemBasePrice = parseRailPrice(item.price);
            const itemHasDiscount = itemDiscountPct > 0 && itemBasePrice > 0;
            const itemEffectivePriceStr = itemHasDiscount
              ? formatMoney(getDiscountedPrice(itemBasePrice, itemDiscountPct))
              : item.price;
            const faceUrl = isCenter
              ? resolveGarmentFaceUrl(item, viewFace, colorway)
              : resolveGarmentFaceUrl(item, 'front');

            const cardTransform = isCenter
              ? `translate3d(${tr.tx.toFixed(1)}px, ${tr.ty.toFixed(1)}px, 0) scale(${tr.scale.toFixed(4)}) perspective(1100px) rotateY(${(tr.rotY + tilt.ry).toFixed(2)}deg) rotateX(${tilt.rx.toFixed(2)}deg)`
              : `translate3d(${tr.tx.toFixed(1)}px, ${tr.ty.toFixed(1)}px, 0) scale(${tr.scale.toFixed(4)}) perspective(1100px) rotateY(${tr.rotY.toFixed(2)}deg)`;

            return (
              <div
                key={`${categoryKey}-${slot.index}`}
                className={`cg-card-wrap${isCenter ? ' is-center' : ''}${itemSoldOut ? ' is-soldout' : ''}`}
                style={{
                  transform: cardTransform,
                  opacity: tr.opacity,
                  zIndex: tr.zIndex,
                  filter: tr.blurPx > 0 ? `blur(${tr.blurPx.toFixed(2)}px)` : undefined,
                  pointerEvents: tr.opacity < 0.15 ? 'none' : 'auto',
                }}
              >
                <button
                  type="button"
                  className="cg-card"
                  data-active={isCenter ? 'true' : 'false'}
                  data-index={slot.index}
                  aria-label={
                    isCenter
                      ? `Inspect ${item.name} (${itemSoldOut ? 'sold out' : itemEffectivePriceStr})`
                      : `Focus ${item.name}`
                  }
                  onPointerMove={isCenter ? handleCenterTiltMove : undefined}
                  onPointerLeave={isCenter ? resetTilt : undefined}
                  onClick={() => {
                    if (performance.now() < suppressClickUntilRef.current) return;
                    if (isCenter) {
                      onInspect(slot.index);
                    } else {
                      onChangeIndex(slot.index);
                    }
                  }}
                >
                  {/* Specular sheen following fine pointer on center vitrine */}
                  {isCenter && (
                    <span
                      className="cg-card-sheen"
                      aria-hidden="true"
                      style={{
                        background: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, rgba(255,255,255,0.52) 0%, rgba(255,255,255,0) 62%)`,
                      }}
                    />
                  )}

                  {/* Archival plate index strip + passive color dots */}
                  <div className="cg-card-plate" aria-hidden="true">
                    <div className="cg-card-plate-left">
                      <span className="cg-card-idx">
                        {String(slot.index + 1).padStart(2, '0')}
                      </span>
                      {itemSoldOut ? (
                        <span className="lx-tag lx-tag--sm lx-tag--soldout lx-tag--stamp">
                          Sold out
                        </span>
                      ) : (
                        itemHasDiscount && (
                          <span className="lx-tag lx-tag--sm lx-tag--discount">
                            {itemDiscountPct}% off
                          </span>
                        )
                      )}
                      {item.isNew && (
                        <span className="lx-tag lx-tag--sm lx-tag--new">New</span>
                      )}
                    </div>
                    {!(isCenter && hasMultiColors) && itemColorways.length > 0 && (
                      <span className="cg-card-dot-group">
                        {itemColorways.map((cw) => (
                          <span
                            key={cw.key}
                            className="cg-card-dot"
                            style={{ backgroundColor: cw.swatch }}
                            title={cw.label}
                          />
                        ))}
                      </span>
                    )}
                  </div>

                  {/* Garment artwork — no hangers, crisp studio shadow */}
                  <div
                    ref={isCenter ? centerMediaRef : undefined}
                    className={`cg-garment-frame${
                      isCenter && isMediaSwapping ? ' is-swapping' : ''
                    }${isCenter && viewFace === 'back' && !activeHasBack ? ' is-flipped' : ''}`}
                  >
                    {faceUrl ? (
                      <img
                        src={faceUrl}
                        alt={isCenter ? item.name : ''}
                        className="cg-garment-img"
                        draggable={false}
                        loading={Math.abs(slot.offset) <= 1 ? 'eager' : 'lazy'}
                      />
                    ) : (
                      <div
                        className="cg-garment-sprite"
                        style={spriteBgStyle(sheetUrl, item.spriteIndex)}
                        aria-hidden="true"
                      />
                    )}
                    <span className="cg-contact-shadow" aria-hidden="true" />
                  </div>
                </button>

                {/* Interactive top-right colorway switcher for multi-color center garment */}
                {isCenter && hasMultiColors && (
                  <div
                    className="cg-card-colors"
                    role="group"
                    aria-label="Colorway tone"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {itemColorways.map((cw) => {
                      const active = (activeColorwayObj?.key ?? itemColorways[0].key) === cw.key;
                      return (
                        <button
                          key={cw.key}
                          type="button"
                          className={`cg-card-color-btn${active ? ' is-on' : ''}`}
                          style={{ backgroundColor: cw.swatch }}
                          title={cw.label}
                          aria-label={`Select colorway ${cw.label}`}
                          aria-pressed={active}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectColorway(cw.key);
                          }}
                        />
                      );
                    })}
                  </div>
                )}

                {/* On-card quick Front / Back toggle for center piece */}
                {isCenter && activeHasBack && (
                  <div
                    className="cg-card-flip"
                    role="group"
                    aria-label="Garment view angle"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className={viewFace === 'front' ? 'is-on' : ''}
                      aria-pressed={viewFace === 'front'}
                      onClick={() => onSelectFace('front')}
                    >
                      Front
                    </button>
                    <button
                      type="button"
                      className={viewFace === 'back' ? 'is-on' : ''}
                      aria-pressed={viewFace === 'back'}
                      onClick={() => onSelectFace('back')}
                    >
                      Back
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Sparse-category Colorway Exhibition Strip (e.g. single-item Outerwear capsule) */}
        {showColorwayStudy && (
          <aside className="cg-study" aria-label="Colorway exhibition studies">
            <span className="cg-study-kicker">EDITION TONES</span>
            <div className="cg-study-list">
              {activeColorways.map((cw) => {
                const isSelected = (activeColorwayObj?.key ?? activeColorways[0].key) === cw.key;
                return (
                  <button
                    key={cw.key}
                    type="button"
                    className={`cg-study-tile${isSelected ? ' is-active' : ''}`}
                    aria-pressed={isSelected}
                    aria-label={`Select ${cw.label} tone`}
                    onClick={() => onSelectColorway(cw.key)}
                  >
                    <img src={cw.imageUrl} alt="" draggable={false} />
                    <span
                      className="cg-study-dot"
                      style={{ backgroundColor: cw.swatch }}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </aside>
        )}

        {/* Desktop floating prev / next gallery arrows */}
        {count > 1 && (
          <>
            <button
              type="button"
              className="cg-nav-arrow cg-nav-arrow--prev"
              aria-label="Previous garment"
              onClick={() => stepBy(-1)}
            >
              <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                <path d="M15 5l-7 7 7 7" />
              </svg>
            </button>
            <button
              type="button"
              className="cg-nav-arrow cg-nav-arrow--next"
              aria-label="Next garment"
              onClick={() => stepBy(1)}
            >
              <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                <path d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </>
        )}
      </div>

      {/* Compact Editorial Quick-Add Console + Architectural Tick Scrubber */}
      <div className="cg-footer">
        {activeItem && (
          <div className="cg-console" aria-live="polite">
            <div className="cg-console-head">
              {(activeSoldOut || activeItem.isNew) && (
                <div className="lx-tag-row">
                  {activeSoldOut && (
                    <span className="lx-tag lx-tag--sm lx-tag--soldout">Sold out</span>
                  )}
                  {activeItem.isNew && (
                    <span className="lx-tag lx-tag--sm lx-tag--new">New</span>
                  )}
                </div>
              )}
              <h3 className="cg-console-name">{activeItem.name}</h3>
              <span className="cg-console-price">
                <strong className="oc-price-current">{activeEffectivePriceStr}</strong>
                {activeHasDiscount && (
                  <>
                    {' '}
                    <s className="oc-price-orig">{activeItem.price}</s>
                  </>
                )}
                {activeSoldOut ? ' · Sold out' : activePiecesLabel ? ` · ${activePiecesLabel}` : ''}
              </span>
            </div>

            <div className="cg-sizes" role="group" aria-label="Quick size">
              {activeSizes.map((sz) => {
                const sizeAvail = isSizeAvailableForItem(sz, activeItem);
                return (
                  <button
                    key={sz}
                    type="button"
                    disabled={!sizeAvail}
                    className={`cg-size${selectedSize === sz && sizeAvail ? ' is-on' : ''}${!sizeAvail ? ' is-unavailable' : ''}`}
                    aria-pressed={selectedSize === sz && sizeAvail}
                    onClick={() => {
                      if (sizeAvail) onSelectSize(sz);
                    }}
                  >
                    {sz}
                  </button>
                );
              })}
            </div>

            <div className="cg-cta-group">
              <button
                type="button"
                className="cg-add-btn oc-glass-btn"
                disabled={activeSoldOut}
                onClick={() => onQuickAdd(safeActive, centerMediaRef.current)}
              >
                {activeSoldOut ? 'Sold out' : '+ Add to bag'}
              </button>
              <button
                type="button"
                className="cg-inspect-btn"
                aria-label="Inspect garment details"
                title="Inspect detail"
                onClick={() => onInspect(safeActive)}
              >
                <svg
                  width={13}
                  height={13}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                >
                  <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                </svg>
              </button>
            </div>
          </div>
        )}

        {count > 1 && (
          <div className="cg-ticks" role="tablist" aria-label="Collection index">
            {items.map((item, idx) => {
              const isCurrent = idx === safeActive;
              return (
                <button
                  key={`${categoryKey}-tick-${idx}`}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  aria-label={`View ${item.name}`}
                  className={`cg-tick${isCurrent ? ' is-on' : ''}`}
                  onClick={() => onChangeIndex(idx)}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
