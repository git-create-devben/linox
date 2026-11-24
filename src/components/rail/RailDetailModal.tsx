'use client';

import React, { useRef } from 'react';
import { RAIL_COLORWAYS, type RailColorway } from './rail-constants';
import type { ShelfProduct } from './rail-store-data';

interface RailDetailModalProps {
  sizes: readonly string[];
  selectedSize: string;
  colorway: RailColorway['key'];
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

export function RailDetailModal({
  sizes,
  selectedSize,
  colorway,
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
  const isShelf = shelfDetailItem !== null;

  return (
    <div className="oc-det" id="det" data-oc-det>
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
          id="big2"
          data-oc-big2
          style={isShelf ? { opacity: 0, pointerEvents: 'none' } : undefined}
        />
        <div
          className={`oc-big${viewFace === 'back' ? ' is-back' : ''}${colorway === 'ecru' ? ' is-ecru' : ''}`}
          id="big"
          data-oc-big
          style={isShelf ? { opacity: 0, pointerEvents: 'none' } : undefined}
        />

        {/* Standalone high-res visual for Shoes / Caps / Bags detail popup */}
        {shelfDetailItem && (
          <div
            className={`oc-shelf-big${viewFace === 'back' ? ' is-back' : ''}${colorway === 'ecru' ? ' is-ecru' : ''}`}
          >
            <img
              ref={shelfImgRef}
              src={shelfDetailItem.imageUrl}
              alt={shelfDetailItem.name}
              className={`oc-shelf-big-img${shelfDetailItem.blendMultiply ? ' is-multiply' : ''}`}
            />
          </div>
        )}

        {/* Suspended physical swing hangtags on top-right strings (Roobinium-inspired) */}
        <div className="oc-hangtags" role="group" aria-label="Finish colorway tags">
          {RAIL_COLORWAYS.map((tag) => {
            const active = colorway === tag.key;
            return (
              <button
                key={tag.key}
                type="button"
                className={`oc-hangtag oc-hangtag--${tag.key}${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => onSelectColorway(tag.key)}
              >
                <span className="oc-hangtag-card">
                  <span className="oc-hangtag-hole" aria-hidden="true" />
                  <img
                    src="/assets/linox-x.svg"
                    alt=""
                    width={20}
                    height={20}
                    className="oc-hangtag-mark"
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
          id="prev"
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
          id="next"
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
        <div className="oc-info" id="info" data-oc-info>
          <div className="oc-num">
            {isShelf ? shelfIndexLabel : <span id="num" data-oc-num />}
          </div>
          <div className="oc-name">
            {shelfDetailItem ? shelfDetailItem.name : <span id="name" data-oc-name />}
          </div>
          <div className="oc-meta">
            <span>
              LINØX / {colorway.toUpperCase()} ·{' '}
              {shelfDetailItem ? (
                `${shelfDetailItem.priceStr}${soldOut ? ' · Sold out' : ''}`
              ) : (
                <span id="price" data-oc-price />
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
                {isShelf ? 'Profile' : 'Front'}
              </button>
              <button
                type="button"
                className={viewFace === 'back' ? 'is-on' : ''}
                onClick={() => onSelectFace('back')}
              >
                {isShelf ? 'Alt' : 'Back'}
              </button>
            </div>
          </div>

          <div className="oc-det-actions">
            <button
              className="oc-det-cta oc-glass-btn"
              type="button"
              data-oc-det-add
              disabled={soldOut}
              onClick={() => onAddDetailToBag(shelfImgRef.current)}
            >
              {soldOut ? 'Sold out' : `Add to bag · Size ${selectedSize}`}
            </button>
          </div>
        </div>
      </div>

      <button
        className="oc-close oc-glass-pill oc-ui"
        type="button"
        id="close"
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
