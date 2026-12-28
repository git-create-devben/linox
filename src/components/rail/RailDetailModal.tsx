'use client';

import React, { useEffect, useRef, useState } from 'react';
import { clampDiscountPct, formatMoney, getDiscountedPrice } from '@/lib/money';
import { formatAvailablePiecesLabel, isItemSoldOut } from '@/lib/product-availability';
import type { SimilarClothRecommendation } from '@/lib/similar-clothes';
import { RAIL_COLORWAYS, type RailColorway } from './rail-constants';
import type { ShelfProduct } from './rail-store-data';

interface RailDetailModalProps {
  /** Reuse the existing popup for a standalone collection, without rail canvas IDs. */
  standaloneDetail?: {
    name: string;
    imageUrl?: string;
    priceStr: string;
    originalPriceStr?: string;
    discountPct?: number;
    availablePiecesLabel?: string;
    blendMultiply?: boolean;
    spriteFallback?: { sheetUrl: string; spriteIndex: number; clipPath: string };
  };
  instanceId?: string;
  status?: string;
  adding?: boolean;
  sizes: readonly string[];
  disabledSizes?: readonly string[];
  selectedSize: string;
  colorway: RailColorway['key'];
  colorways?: readonly RailColorway[];
  hasDedicatedBackImage?: boolean;
  viewFace: 'front' | 'back';
  shelfDetailItem: ShelfProduct | null;
  /** The piece on show is sold out: say so and block add to bag. */
  soldOut?: boolean;
  shelfIndexLabel?: string;
  similarItems?: readonly SimilarClothRecommendation[];
  onSelectSimilar?: (item: SimilarClothRecommendation) => void;
  onSelectSize: (sz: string) => void;
  onSelectColorway: (cw: RailColorway['key']) => void;
  onSelectFace: (face: 'front' | 'back') => void;
  /** Leave both out when there is only one piece to show; the arrows are hidden. */
  onShelfPrev?: () => void;
  onShelfNext?: () => void;
  onShelfClose: () => void;
  onAddDetailToBag: (shelfImgEl: HTMLElement | null) => void;
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 155;
}

export function RailDetailModal({
  standaloneDetail,
  instanceId,
  status,
  adding = false,
  sizes,
  disabledSizes = [],
  selectedSize,
  colorway,
  colorways,
  hasDedicatedBackImage = false,
  viewFace,
  shelfDetailItem,
  soldOut = false,
  shelfIndexLabel,
  similarItems,
  onSelectSimilar,
  onSelectSize,
  onSelectColorway,
  onSelectFace,
  onShelfPrev,
  onShelfNext,
  onShelfClose,
  onAddDetailToBag,
}: RailDetailModalProps) {
  const shelfImgRef = useRef<HTMLImageElement | null>(null);
  const spriteRef = useRef<HTMLDivElement | null>(null);
  const detailItem = standaloneDetail ?? shelfDetailItem;
  const isShelf = detailItem !== null;
  const shelfDiscountPct = shelfDetailItem ? clampDiscountPct(shelfDetailItem.discountPct) : 0;
  const shelfHasDiscount =
    Boolean(shelfDetailItem) && shelfDiscountPct > 0 && (shelfDetailItem?.price ?? 0) > 0;
  const effectivePriceStr = standaloneDetail
    ? standaloneDetail.priceStr
    : shelfDetailItem
      ? shelfHasDiscount
        ? formatMoney(getDiscountedPrice(shelfDetailItem.price, shelfDiscountPct))
        : shelfDetailItem.priceStr
      : '';
  const originalPriceStr = standaloneDetail
    ? standaloneDetail.originalPriceStr
    : shelfHasDiscount
      ? shelfDetailItem?.priceStr
      : undefined;
  const discountPct = standaloneDetail
    ? clampDiscountPct(standaloneDetail.discountPct)
    : shelfHasDiscount
      ? shelfDiscountPct
      : 0;
  const availablePiecesLabel = standaloneDetail
    ? standaloneDetail.availablePiecesLabel
    : shelfDetailItem
      ? formatAvailablePiecesLabel(shelfDetailItem.availablePieces, isItemSoldOut(shelfDetailItem)) ?? undefined
      : undefined;
  const disabledSet = new Set(disabledSizes);
  const elementId = (id: string) => instanceId ? `${instanceId}-${id}` : id;
  const activeColorways = colorways && colorways.length > 0 ? colorways : RAIL_COLORWAYS;
  const activeCwObj = activeColorways.find((c) => c.key === colorway) ?? activeColorways[0];
  const usesCustomSwatches = Boolean(colorways && colorways.length > 0);
  const hasSimilar = Boolean(similarItems && similarItems.length > 0 && onSelectSimilar);

  // Sliding 3-tag carousel window so 4+ colorways stay in a single tidy row
  const MAX_VISIBLE_TAGS = 3;
  const maxTagStart = Math.max(0, activeColorways.length - MAX_VISIBLE_TAGS);
  const [tagWindowStart, setTagWindowStart] = useState(0);
  const colorwaySignature = activeColorways.map((c) => c.key).join('|');

  useEffect(() => {
    const activeIdx = activeColorways.findIndex((c) => c.key === activeCwObj?.key);
    if (activeIdx < 0) {
      setTagWindowStart(0);
    } else {
      setTagWindowStart((prev) => {
        const clamped = Math.min(prev, maxTagStart);
        if (activeIdx < clamped) return activeIdx;
        if (activeIdx >= clamped + MAX_VISIBLE_TAGS) return Math.min(activeIdx - MAX_VISIBLE_TAGS + 1, maxTagStart);
        return clamped;
      });
    }
  }, [colorwaySignature, activeCwObj?.key, maxTagStart]);

  const safeTagStart = Math.min(tagWindowStart, maxTagStart);
  const visibleColorways = activeColorways.slice(safeTagStart, safeTagStart + MAX_VISIBLE_TAGS);
  const hasPrevTags = safeTagStart > 0;
  const hasNextTags = safeTagStart < maxTagStart;

  const handleSelectTag = (tagKey: string, localIdx: number) => {
    onSelectColorway(tagKey);
    if (activeColorways.length > MAX_VISIBLE_TAGS) {
      if (localIdx === visibleColorways.length - 1 && safeTagStart < maxTagStart) {
        setTagWindowStart(safeTagStart + 1);
      } else if (localIdx === 0 && safeTagStart > 0) {
        setTagWindowStart(safeTagStart - 1);
      }
    }
  };

  return (
    <div className={`oc-det${hasSimilar ? ' has-similar' : ''}`} id={elementId("det")} data-oc-det>
      <div
        className="oc-hit"
        data-oc-hit
        onClick={() => {
          if (isShelf) onShelfClose();
        }}
      />
      <div className="oc-det-art" data-oc-det-art>
        {/* Clothing Rail enlarged lifted canvases (kept mounted for imperative animation) */}
        <div
          className="oc-big2"
          id={elementId("big2")}
          data-oc-big2
          style={isShelf ? { opacity: 0, pointerEvents: 'none' } : undefined}
        />
        <div
          className={`oc-big${viewFace === 'back' && !hasDedicatedBackImage ? ' is-back' : ''}${
            !usesCustomSwatches && colorway === 'ecru' ? ' is-ecru' : ''
          }`}
          id={elementId("big")}
          data-oc-big
          style={isShelf ? { opacity: 0, pointerEvents: 'none' } : undefined}
        />

        {/* Standalone high-res visual for Clothing Gallery, New Arrivals, and Shelf detail popups */}
        {detailItem && (
          <div
            className={`oc-shelf-big${viewFace === 'back' && !hasDedicatedBackImage ? ' is-back' : ''}${
              !usesCustomSwatches && colorway === 'ecru' ? ' is-ecru' : ''
            }`}
          >
            {detailItem.imageUrl ? (
              <img
                ref={shelfImgRef}
                src={detailItem.imageUrl}
                alt={detailItem.name}
                className={`oc-shelf-big-img${
                  (standaloneDetail ? standaloneDetail.blendMultiply !== false : Boolean(shelfDetailItem?.blendMultiply))
                    ? ' is-multiply'
                    : ''
                }`}
              />
            ) : standaloneDetail?.spriteFallback ? (
              <div
                ref={spriteRef}
                className="oc-shelf-big-sprite"
                role="img"
                aria-label={detailItem.name}
                style={{
                  backgroundImage: `url("${standaloneDetail.spriteFallback.sheetUrl}")`,
                  backgroundSize: '500% 256.6%',
                  backgroundPosition: `${(((standaloneDetail.spriteFallback.spriteIndex % 5) + 5) % 5) * 25}% ${
                    Math.floor((((standaloneDetail.spriteFallback.spriteIndex % 10) + 10) % 10) / 5) === 1
                      ? 84.34
                      : 9.64
                  }%`,
                  clipPath: standaloneDetail.spriteFallback.clipPath,
                }}
              />
            ) : null}
          </div>
        )}

        {/* Suspended physical swing hangtags on top-right strings (3-tag sliding carousel) */}
        <div className="oc-hangtags" role="group" aria-label="Finish colorway tags">
          {hasPrevTags && (
            <button
              type="button"
              className="oc-hangtag-nav"
              aria-label="Previous colors"
              onClick={() => setTagWindowStart(Math.max(0, safeTagStart - 1))}
            >
              ‹
            </button>
          )}
          {visibleColorways.map((tag, localIdx) => {
            const active = activeCwObj?.key === tag.key;
            const light = tag.swatch ? isLightHex(tag.swatch) : tag.key === 'ecru';
            return (
              <button
                key={tag.key}
                type="button"
                className={`oc-hangtag oc-hangtag--${tag.key === 'ecru' ? 'ecru' : 'black'}${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => handleSelectTag(tag.key, localIdx)}
              >
                <span
                  className="oc-hangtag-card"
                  style={
                    tag.swatch
                      ? {
                          background: tag.swatch,
                          borderColor: light ? 'rgba(22, 26, 28, 0.22)' : 'rgba(255, 255, 255, 0.22)',
                        }
                      : undefined
                  }
                >
                  <span className="oc-hangtag-hole" aria-hidden="true" />
                  <img
                    src="/assets/linox-x.svg"
                    alt=""
                    width={20}
                    height={20}
                    className="oc-hangtag-mark"
                    style={
                      tag.swatch
                        ? { filter: light ? 'none' : 'invert(1)' }
                        : undefined
                    }
                    aria-hidden="true"
                  />
                </span>
                <span className="oc-hangtag-name">{tag.label}</span>
              </button>
            );
          })}
          {hasNextTags && (
            <button
              type="button"
              className="oc-hangtag-nav"
              aria-label="More colors"
              onClick={() => setTagWindowStart(Math.min(maxTagStart, safeTagStart + 1))}
            >
              ›
            </button>
          )}
        </div>

        {/* Apple Liquid Glass prev/next arrows */}
        <button
          className="oc-arr oc-prev"
          type="button"
          id={elementId("prev")}
          data-oc-prev
          aria-label="Previous"
          hidden={!onShelfPrev}
          onClick={() => {
            if (isShelf) onShelfPrev?.();
          }}
        >
          <svg
            width={16}
            height={16}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            aria-hidden="true"
          >
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>

        <button
          className="oc-arr oc-next"
          type="button"
          id={elementId("next")}
          data-oc-next
          aria-label="Next"
          hidden={!onShelfNext}
          onClick={() => {
            if (isShelf) onShelfNext?.();
          }}
        >
          <svg
            width={16}
            height={16}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            aria-hidden="true"
          >
            <path d="M9 5l7 7-7 7" />
          </svg>
        </button>

        {/* Centered editorial info + Size picker + Angle toggle + Apple Glass CTA */}
        <div className="oc-info" id={elementId("info")} data-oc-info>
          <div className="oc-num">
            {isShelf ? shelfIndexLabel : <span id={elementId("num")} data-oc-num />}
          </div>
          <div className="oc-name">
            {detailItem ? detailItem.name : <span id={elementId("name")} data-oc-name />}
          </div>
          <div className="oc-meta">
            <span>
              LINØX / {(activeCwObj?.label ?? colorway).toUpperCase()} ·{' '}
              {detailItem ? (
                <>
                  {originalPriceStr && (
                    <>
                      <s className="oc-price-orig">{originalPriceStr}</s>{' '}
                    </>
                  )}
                  {effectivePriceStr}
                  {discountPct > 0 && (
                    <span className="oc-discount-tag"> -{discountPct}%</span>
                  )}
                  {soldOut
                    ? ' · Sold out'
                    : availablePiecesLabel
                      ? ` · ${availablePiecesLabel}`
                      : ''}
                </>
              ) : (
                <span id={elementId("price")} data-oc-price />
              )}
            </span>
          </div>

          <div className="oc-det-controls">
            {/* Dynamic Size picker pills (EU 40-44 for shoes, S-XL/OS for apparel/caps/bags) */}
            <div className="oc-det-sizes" role="group" aria-label="Select size">
              {sizes.map((sz) => {
                const disabled = disabledSet.has(sz);
                return (
                  <button
                    key={sz}
                    type="button"
                    disabled={disabled}
                    className={`oc-det-size${selectedSize === sz && !disabled ? ' is-on' : ''}${disabled ? ' is-unavailable' : ''}`}
                    aria-pressed={selectedSize === sz && !disabled}
                    onClick={() => {
                      if (!disabled) onSelectSize(sz);
                    }}
                  >
                    {sz}
                  </button>
                );
              })}
            </div>

            {/* Front / Back segmented control */}
            <div className="oc-face-seg" role="group" aria-label="Item perspective view">
              <button
                type="button"
                className={viewFace === 'front' ? 'is-on' : ''}
                onClick={() => onSelectFace('front')}
              >
                {isShelf && !standaloneDetail ? 'Profile' : 'Front'}
              </button>
              <button
                type="button"
                className={viewFace === 'back' ? 'is-on' : ''}
                onClick={() => onSelectFace('back')}
              >
                {isShelf && !standaloneDetail ? 'Alt' : 'Back'}
              </button>
            </div>
          </div>

          <div className="oc-det-actions">
            <button
              className="oc-det-cta oc-glass-btn"
              type="button"
              data-oc-det-add
              disabled={soldOut || adding}
              onClick={() => onAddDetailToBag(shelfImgRef.current ?? spriteRef.current)}
            >
              {soldOut ? 'Sold out' : adding ? 'Adding…' : `Add to bag · Size ${selectedSize}`}
            </button>
          </div>
          {status && <p className="oc-detail-status" role="status">{status}</p>}
        </div>
      </div>

      <button
        className="oc-close oc-glass-pill oc-ui"
        type="button"
        id={elementId("close")}
        data-oc-close
        onClick={() => {
          if (isShelf) onShelfClose();
        }}
      >
        Close
      </button>

      {hasSimilar && similarItems && onSelectSimilar && (
        <aside className="oc-similar" data-oc-similar aria-label="Similar pieces">
          <div className="oc-similar-head">
            <div className="oc-similar-title-wrap">
              <span className="oc-similar-title">Similar pieces</span>
              <span className="oc-similar-kicker">BY CUT &amp; TONE</span>
            </div>
            <span className="oc-similar-count">
              {String(similarItems.length).padStart(2, '0')} CURATED
            </span>
          </div>
          <div className="oc-similar-strip">
            {similarItems.map((rec) => (
              <button
                key={rec.id}
                type="button"
                className={`oc-sim-card${rec.soldOut ? ' is-soldout' : ''}`}
                title={`${rec.name} — ${rec.matchReason}`}
                aria-label={`Inspect similar piece: ${rec.name} (${rec.matchReason}, ${rec.soldOut ? 'Sold out' : rec.priceStr})`}
                onClick={() => onSelectSimilar(rec)}
              >
                <span className="oc-sim-thumb" aria-hidden="true">
                  {rec.imageUrl ? (
                    <img
                      src={rec.imageUrl}
                      alt=""
                      loading="lazy"
                      draggable={false}
                      className={rec.blendMultiply ? 'is-multiply' : undefined}
                    />
                  ) : rec.spriteFallback ? (
                    <span
                      className="oc-sim-sprite"
                      style={{
                        backgroundImage: `url("${rec.spriteFallback.sheetUrl}")`,
                        backgroundSize: '500% 256.6%',
                        backgroundPosition: `${(((rec.spriteFallback.spriteIndex % 5) + 5) % 5) * 25}% ${
                          Math.floor((((rec.spriteFallback.spriteIndex % 10) + 10) % 10) / 5) === 1
                            ? 84.34
                            : 9.64
                        }%`,
                        clipPath: rec.spriteFallback.clipPath,
                      }}
                    />
                  ) : null}
                  {rec.swatch && (
                    <span
                      className="oc-sim-swatch"
                      style={{ backgroundColor: rec.swatch }}
                    />
                  )}
                </span>
                <span className="oc-sim-meta">
                  <span className="oc-sim-reason">
                    {rec.soldOut ? 'Sold out' : rec.matchReason}
                  </span>
                  <span className="oc-sim-name">{rec.displayName}</span>
                  <span className="oc-sim-sub">
                    {rec.categoryLabel} · {rec.priceStr}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </aside>
      )}
    </div>
  );
}
