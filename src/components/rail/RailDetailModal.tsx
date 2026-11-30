'use client';

import React, { useRef } from 'react';
import { RAIL_COLORWAYS, type RailColorway } from './rail-constants';
import type { ShelfProduct } from './rail-store-data';

interface RailDetailModalProps {
  /** Reuse the existing popup for a standalone collection, without rail canvas IDs. */
  standaloneDetail?: { name: string; imageUrl: string; priceStr: string };
  instanceId?: string;
  status?: string;
  adding?: boolean;
  sizes: readonly string[];
  selectedSize: string;
  colorway: RailColorway['key'];
  colorways?: readonly RailColorway[];
  hasDedicatedBackImage?: boolean;
  viewFace: 'front' | 'back';
  shelfDetailItem: ShelfProduct | null;
  /** The piece on show is sold out: say so and block add to bag. */
  soldOut?: boolean;
  shelfIndexLabel?: string;
  onSelectSize: (sz: string) => void;
  onSelectColorway: (cw: RailColorway['key']) => void;
  onSelectFace: (face: 'front' | 'back') => void;
  onShelfPrev: () => void;
  onShelfNext: () => void;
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
  selectedSize,
  colorway,
  colorways,
  hasDedicatedBackImage = false,
  viewFace,
  shelfDetailItem,
  soldOut = false,
  shelfIndexLabel,
  onSelectSize,
  onSelectColorway,
  onSelectFace,
  onShelfPrev,
  onShelfNext,
  onShelfClose,
  onAddDetailToBag,
}: RailDetailModalProps) {
  const shelfImgRef = useRef<HTMLImageElement | null>(null);
  const detailItem = standaloneDetail ?? shelfDetailItem;
  const isShelf = detailItem !== null;
  const elementId = (id: string) => instanceId ? `${instanceId}-${id}` : id;
  const activeColorways = colorways && colorways.length > 0 ? colorways : RAIL_COLORWAYS;
  const activeCwObj = activeColorways.find((c) => c.key === colorway) ?? activeColorways[0];
  const usesCustomSwatches = Boolean(colorways && colorways.length > 0);

  return (
    <div className="oc-det" id={elementId("det")} data-oc-det>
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

        {/* Standalone high-res visual for Shoes / Caps / Bags detail popup */}
        {detailItem && (
          <div
            className={`oc-shelf-big${viewFace === 'back' && !hasDedicatedBackImage ? ' is-back' : ''}${colorway === 'ecru' ? ' is-ecru' : ''}`}
          >
            <img
              ref={shelfImgRef}
              src={detailItem.imageUrl}
              alt={detailItem.name}
              className={`oc-shelf-big-img${(standaloneDetail || shelfDetailItem?.blendMultiply) ? ' is-multiply' : ''}`}
            />
          </div>
        )}

        {/* Suspended physical swing hangtags on top-right strings (Roobinium-inspired) */}
        <div className="oc-hangtags" role="group" aria-label="Finish colorway tags">
          {activeColorways.map((tag) => {
            const active = activeCwObj?.key === tag.key;
            const light = tag.swatch ? isLightHex(tag.swatch) : tag.key === 'ecru';
            return (
              <button
                key={tag.key}
                type="button"
                className={`oc-hangtag oc-hangtag--${tag.key === 'ecru' ? 'ecru' : 'black'}${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => onSelectColorway(tag.key)}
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
        </div>

        {/* Apple Liquid Glass prev/next arrows */}
        <button
          className="oc-arr oc-prev"
          type="button"
          id={elementId("prev")}
          data-oc-prev
          aria-label="Previous"
          onClick={() => {
            if (isShelf) onShelfPrev();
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
          onClick={() => {
            if (isShelf) onShelfNext();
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
                `${detailItem.priceStr}${soldOut ? ' · Sold out' : ''}`
              ) : (
                <span id={elementId("price")} data-oc-price />
              )}
            </span>
          </div>

          <div className="oc-det-controls">
            {/* Dynamic Size picker pills (EU 40-44 for shoes, S-XL/OS for apparel/caps/bags) */}
            <div className="oc-det-sizes" role="group" aria-label="Select size">
              {sizes.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  className={`oc-det-size${selectedSize === sz ? ' is-on' : ''}`}
                  aria-pressed={selectedSize === sz}
                  onClick={() => onSelectSize(sz)}
                >
                  {sz}
                </button>
              ))}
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
              onClick={() => onAddDetailToBag(shelfImgRef.current)}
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
    </div>
  );
}
