'use client';

import React, { useEffect, useRef, useState } from 'react';
import { clampDiscountPct, formatMoney, getDiscountedPrice } from '@/lib/money';
import { formatAvailablePiecesLabel, isItemSoldOut } from '@/lib/product-availability';
import { formatDeliveryWindowText } from '@/lib/store-policies';
import type { SimilarClothRecommendation } from '@/lib/similar-clothes';
import { DEFAULT_HOME_POLICIES, type HomePoliciesConfig } from '@/types/homepage';
import { RAIL_COLORWAYS, type RailColorway } from './rail-constants';
import type { ShelfProduct } from './rail-store-data';

interface RailDetailModalProps {
  /** Reuse the existing popup for a standalone collection, without rail canvas IDs. */
  standaloneDetail?: {
    name: string;
    imageUrl?: string;
    images?: readonly string[];
    isNew?: boolean;
    priceStr: string;
    originalPriceStr?: string;
    discountPct?: number;
    availablePiecesLabel?: string;
    blendMultiply?: boolean;
    spriteFallback?: { sheetUrl: string; spriteIndex: number; clipPath: string };
  };
  policies?: HomePoliciesConfig;
  instanceId?: string;
  status?: string;
  adding?: boolean;
  sizes: readonly string[];
  disabledSizes?: readonly string[];
  selectedSize: string;
  colorway: RailColorway['key'];
  colorways?: readonly RailColorway[];
  shelfDetailItem: ShelfProduct | null;
  /** The piece on show is sold out: say so and block add to bag. */
  soldOut?: boolean;
  shelfIndexLabel?: string;
  similarItems?: readonly SimilarClothRecommendation[];
  onSelectSimilar?: (item: SimilarClothRecommendation) => void;
  onSelectSize: (sz: string) => void;
  onSelectColorway: (cw: RailColorway['key']) => void;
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

function renderShippingNote(note: string) {
  if (/^shipping\b/i.test(note)) {
    const firstWord = note.slice(0, 8);
    const rest = note.slice(8);
    return (
      <>
        <span className="oc-shipping-link">{firstWord}</span>
        {rest}
      </>
    );
  }
  return note;
}

export function RailDetailModal({
  standaloneDetail,
  policies,
  instanceId,
  status,
  adding = false,
  sizes,
  disabledSizes = [],
  selectedSize,
  colorway,
  colorways,
  shelfDetailItem,
  soldOut = false,
  shelfIndexLabel,
  similarItems,
  onSelectSimilar,
  onSelectSize,
  onSelectColorway,
  onShelfPrev,
  onShelfNext,
  onShelfClose,
  onAddDetailToBag,
}: RailDetailModalProps) {
  const shelfImgRef = useRef<HTMLImageElement | null>(null);
  const spriteRef = useRef<HTMLDivElement | null>(null);
  const detRef = useRef<HTMLDivElement | null>(null);
  const activePolicies = policies ?? DEFAULT_HOME_POLICIES;
  const detailItem = standaloneDetail ?? shelfDetailItem;
  const isShelf = detailItem !== null;
  const isNew = Boolean(standaloneDetail ? standaloneDetail.isNew : shelfDetailItem?.isNew);
  const galleryImages = standaloneDetail?.images?.length
    ? standaloneDetail.images
    : shelfDetailItem?.images?.length
      ? shelfDetailItem.images
      : [];
  const [selectedGalleryUrl, setSelectedGalleryUrl] = useState<string | null>(null);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [mountedNow, setMountedNow] = useState<Date | undefined>(undefined);

  useEffect(() => {
    setMountedNow(new Date());
  }, []);

  const gallerySig = galleryImages.join('|');
  useEffect(() => {
    setSelectedGalleryUrl(null);
    setPolicyOpen(false);
  }, [gallerySig, detailItem?.name]);

  // Similar pieces sit at the end of the scroll on small screens, so start each piece at the top
  useEffect(() => {
    detRef.current?.scrollTo({ top: 0 });
  }, [detailItem?.name, shelfIndexLabel]);

  const displayImageUrl =
    selectedGalleryUrl && galleryImages.includes(selectedGalleryUrl)
      ? selectedGalleryUrl
      : detailItem?.imageUrl;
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
  const elementId = (id: string) => (instanceId ? `${instanceId}-${id}` : id);
  const activeColorways = colorways && colorways.length > 0 ? colorways : RAIL_COLORWAYS;
  const activeCwObj = activeColorways.find((c) => c.key === colorway) ?? activeColorways[0];
  const usesCustomSwatches = Boolean(colorways && colorways.length > 0);
  // Pieces added in the admin have no colour name, so there is nothing to choose between
  const hasColorwayNames = activeColorways.some((c) => c.label);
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
        if (activeIdx >= clamped + MAX_VISIBLE_TAGS) {
          return Math.min(activeIdx - MAX_VISIBLE_TAGS + 1, maxTagStart);
        }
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

  const deliveryText = activePolicies.deliveryEnabled
    ? formatDeliveryWindowText(activePolicies, mountedNow)
    : '';
  const hasPolicyRows =
    Boolean(deliveryText) ||
    (activePolicies.returnsEnabled && Boolean(activePolicies.returnsText.trim())) ||
    (activePolicies.shippingEnabled && Boolean(activePolicies.shippingText.trim())) ||
    (activePolicies.pickupEnabled && Boolean(activePolicies.pickupTitle.trim()));
  const showAccordion =
    activePolicies.accordionEnabled && Boolean(activePolicies.accordionTitle.trim());

  return (
    <div ref={detRef} className={`oc-det${hasSimilar ? ' has-similar' : ''}`} id={elementId('det')} data-oc-det>
      <div
        className="oc-hit"
        data-oc-hit
        onClick={() => {
          if (isShelf) onShelfClose();
        }}
      />

      <button
        className="oc-close oc-glass-pill oc-ui"
        type="button"
        id={elementId('close')}
        data-oc-close
        onClick={() => {
          if (isShelf) onShelfClose();
        }}
      >
        Close
      </button>

      <div className="oc-det-shell" data-oc-det-art>
        {/* Left column: Visual Garment Showcase */}
        <div className="oc-det-stage">
          {/* Legacy imperative canvas hooks kept hidden for compatibility */}
          <div
            className="oc-big2"
            id={elementId('big2')}
            data-oc-big2
            style={{ opacity: 0, pointerEvents: 'none' }}
          />
          <div
            className={`oc-big${
              !usesCustomSwatches && colorway === 'ecru' ? ' is-ecru' : ''
            }`}
            id={elementId('big')}
            data-oc-big
            style={{ opacity: 0, pointerEvents: 'none' }}
          />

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
            {hasColorwayNames && visibleColorways.map((tag, localIdx) => {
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

          <button
            className="oc-arr oc-prev"
            type="button"
            id={elementId('prev')}
            data-oc-prev
            aria-label="Previous"
            hidden={!onShelfPrev}
            onClick={() => {
              if (isShelf) onShelfPrev?.();
            }}
          >
            <svg
              width={18}
              height={18}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              aria-hidden="true"
            >
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>

          {detailItem && (
            <div
              className={`oc-shelf-big${
                !usesCustomSwatches && colorway === 'ecru' ? ' is-ecru' : ''
              }`}
            >
              {displayImageUrl ? (
                <img
                  ref={shelfImgRef}
                  src={displayImageUrl}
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

          <button
            className="oc-arr oc-next"
            type="button"
            id={elementId('next')}
            data-oc-next
            aria-label="Next"
            hidden={!onShelfNext}
            onClick={() => {
              if (isShelf) onShelfNext?.();
            }}
          >
            <svg
              width={18}
              height={18}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              aria-hidden="true"
            >
              <path d="M9 5l7 7-7 7" />
            </svg>
          </button>

          {galleryImages.length > 1 && (
            <div className="oc-stage-bar">
              <div className="oc-gallery-strip" role="group" aria-label="Product gallery">
                {galleryImages.map((url, idx) => {
                  const active = (displayImageUrl ?? galleryImages[0]) === url;
                  return (
                    <button
                      key={`${url}-${idx}`}
                      type="button"
                      className={`oc-gallery-thumb${active ? ' is-on' : ''}`}
                      aria-label={`Photo ${idx + 1}`}
                      aria-pressed={active}
                      onClick={() => setSelectedGalleryUrl(url)}
                    >
                      <img src={url} alt="" loading="lazy" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right column: Upsized Editorial Product Dossier */}
        <div className="oc-info" id={elementId('info')} data-oc-info>
          <div className="oc-info-top">
            {(soldOut || discountPct > 0 || isNew) && (
              <div className="lx-tag-row">
                {soldOut ? (
                  <span className="lx-tag lx-tag--lg lx-tag--soldout">Sold out</span>
                ) : (
                  discountPct > 0 && (
                    <span className="lx-tag lx-tag--lg lx-tag--discount">
                      {discountPct}% off
                    </span>
                  )
                )}
                {isNew && <span className="lx-tag lx-tag--lg lx-tag--new">New</span>}
              </div>
            )}
            <div className="oc-num">
              LINØX{hasColorwayNames ? ` · ${(activeCwObj?.label ?? colorway).toUpperCase()}` : ''}
              {isShelf && shelfIndexLabel ? (
                <span> · {shelfIndexLabel}</span>
              ) : (
                <span id={elementId('num')} data-oc-num />
              )}
            </div>
          </div>

          <h2 className="oc-name">
            {detailItem ? detailItem.name : <span id={elementId('name')} data-oc-name />}
          </h2>

          <div className="oc-price-block">
            <div className="oc-meta">
              {detailItem ? (
                <>
                  <strong className="oc-detail-price-current">{effectivePriceStr}</strong>
                  {originalPriceStr && (
                    <s className="oc-detail-price-orig">{originalPriceStr}</s>
                  )}
                  {soldOut ? (
                    <span className="oc-detail-stock-pill">Sold out</span>
                  ) : (
                    availablePiecesLabel && (
                      <span className="oc-detail-stock-pill">{availablePiecesLabel}</span>
                    )
                  )}
                </>
              ) : (
                <span id={elementId('price')} data-oc-price />
              )}
            </div>
            {activePolicies.shippingNote.trim() && (
              <p className="oc-shipping-note">
                {renderShippingNote(activePolicies.shippingNote.trim())}
              </p>
            )}
          </div>

          <div className="oc-size-block">
            <div className="oc-size-label">
              SIZE : <span>{selectedSize}</span>
            </div>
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
          </div>

          <div className="oc-det-actions">
            <button
              className="oc-det-cta oc-glass-btn"
              type="button"
              data-oc-det-add
              disabled={soldOut || adding}
              onClick={() => onAddDetailToBag(shelfImgRef.current ?? spriteRef.current)}
            >
              <span>
                {soldOut ? 'Sold out' : adding ? 'Adding…' : `Add to bag · Size ${selectedSize}`}
              </span>
              {!soldOut && (
                <span className="oc-det-cta-icon" aria-hidden="true">
                  <svg
                    width={17}
                    height={17}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.8}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M6 7h12l1.2 13H4.8L6 7z" />
                    <path d="M9 7V5a3 3 0 0 1 6 0v2" />
                  </svg>
                </span>
              )}
            </button>
          </div>
          {status && (
            <p className="oc-detail-status" role="status">
              {status}
            </p>
          )}

          {hasPolicyRows && (
            <ul className="oc-policies" aria-label="Delivery and store policies">
              {deliveryText && (
                <li className="oc-policy-row">
                  <svg
                    className="oc-policy-icon"
                    width={18}
                    height={18}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M1 4h14v12H1z" />
                    <path d="M15 8h4l4 4v4h-8z" />
                    <circle cx="5.5" cy="18.5" r="2" />
                    <circle cx="18.5" cy="18.5" r="2" />
                  </svg>
                  <span suppressHydrationWarning>{deliveryText}</span>
                </li>
              )}
              {activePolicies.returnsEnabled && activePolicies.returnsText.trim() && (
                <li className="oc-policy-row">
                  <svg
                    className="oc-policy-icon"
                    width={18}
                    height={18}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                    <path d="M3 3v5h5" />
                  </svg>
                  <span>{activePolicies.returnsText.trim()}</span>
                </li>
              )}
              {activePolicies.shippingEnabled && activePolicies.shippingText.trim() && (
                <li className="oc-policy-row">
                  <svg
                    className="oc-policy-icon"
                    width={18}
                    height={18}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="9" />
                    <path d="M3.6 9h16.8M3.6 15h16.8" />
                    <path d="M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18" />
                  </svg>
                  <span>{activePolicies.shippingText.trim()}</span>
                </li>
              )}
              {activePolicies.pickupEnabled && activePolicies.pickupTitle.trim() && (
                <li className="oc-policy-row">
                  <svg
                    className="oc-policy-icon"
                    width={18}
                    height={18}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.8}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12.5l4.5 4.5L19 7" />
                  </svg>
                  <div className="oc-policy-copy">
                    <span>{activePolicies.pickupTitle.trim()}</span>
                    {activePolicies.pickupSubtitle.trim() && (
                      <small>{activePolicies.pickupSubtitle.trim()}</small>
                    )}
                  </div>
                </li>
              )}
            </ul>
          )}

          {showAccordion && (
            <div className={`oc-policy-accordion${policyOpen ? ' is-open' : ''}`}>
              <button
                type="button"
                className="oc-policy-acc-trigger"
                aria-expanded={policyOpen}
                onClick={() => setPolicyOpen((prev) => !prev)}
              >
                <span>{activePolicies.accordionTitle.trim()}</span>
                <span className="oc-policy-acc-symbol" aria-hidden="true">
                  {policyOpen ? '−' : '+'}
                </span>
              </button>
              {policyOpen && activePolicies.accordionBody.trim() && (
                <div className="oc-policy-acc-body">
                  {activePolicies.accordionBody.trim()}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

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
