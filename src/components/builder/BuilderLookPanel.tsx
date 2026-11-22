'use client';

import React, { type MutableRefObject } from 'react';
import {
  formatMaisonPrice,
  getProductThumbStyle,
  MAISON_CAT_ORDER,
  MAISON_PRODUCT_MAP,
  type MaisonCategoryKey,
  type MaisonLookState,
  type MaisonProduct,
} from '@/lib/maison-data';
import type { StudioProduct } from '@/lib/studio-types';
import { useAnimatedNumber } from './useAnimatedNumber';

export interface FitScoreRow {
  id: string;
  label: string;
  score: number;
  note: string;
}

interface BuilderLookPanelProps {
  look: MaisonLookState;
  productMap?: Record<string, StudioProduct | MaisonProduct>;
  lookTotal: number;
  fitScores: FitScoreRow[];
  recommended: MaisonProduct[];
  hoveredCat: MaisonCategoryKey | null;
  lastChangedCat: MaisonCategoryKey | null;
  swapTick: number;
  shopBtnAdded: boolean;
  shopSweepKey: number;
  bagBadgeCount: number;
  onHoverCat: (cat: MaisonCategoryKey | null) => void;
  onCycleCategory: (cat: MaisonCategoryKey, syncTab: boolean) => void;
  onShopLook: () => void;
  onWearProduct: (key: string, sourceEl: HTMLElement | null) => void;
  lookRowThumbRefs: MutableRefObject<Record<MaisonCategoryKey, HTMLDivElement | null>>;
  shopBtnRef: MutableRefObject<HTMLButtonElement | null>;
}

export function BuilderLookPanel({
  look,
  productMap,
  lookTotal,
  fitScores,
  recommended,
  hoveredCat,
  lastChangedCat,
  swapTick,
  shopBtnAdded,
  shopSweepKey,
  bagBadgeCount,
  onHoverCat,
  onCycleCategory,
  onShopLook,
  onWearProduct,
  lookRowThumbRefs,
  shopBtnRef,
}: BuilderLookPanelProps) {
  const animatedTotal = useAnimatedNumber(lookTotal, 600);
  const animScore0 = useAnimatedNumber(fitScores[0].score, 600);
  const animScore1 = useAnimatedNumber(fitScores[1].score, 600);
  const animScore2 = useAnimatedNumber(fitScores[2].score, 600);
  const animatedScores = [animScore0, animScore1, animScore2];

  return (
    <div className="me-right">
      <div className="me-panel me-look-panel">
        <div className="me-look-head">
          <span>YOUR LOOK</span>
          <span className="me-look-total">{formatMaisonPrice(animatedTotal)}</span>
        </div>

        <div className="me-look-rows">
          {MAISON_CAT_ORDER.map((cat) => {
            const p = productMap?.[look[cat]] ?? MAISON_PRODUCT_MAP[look[cat]];
            if (!p) return null;
            const isChanged = lastChangedCat === cat;
            return (
              <button
                key={cat}
                type="button"
                className={`me-look-row${hoveredCat === cat ? ' is-hi' : ''}`}
                onMouseEnter={() => onHoverCat(cat)}
                onMouseLeave={() => onHoverCat(null)}
                onClick={() => onCycleCategory(cat, true)}
              >
                <div
                  key={`${p.key}-${isChanged ? swapTick : 0}`}
                  ref={(el) => {
                    lookRowThumbRefs.current[cat] = el;
                  }}
                  className={`me-look-thumb pt${isChanged ? ' is-swap' : ''}`}
                  style={getProductThumbStyle(p, 450)}
                />
                <div className="me-look-info">
                  <span className="me-look-store">{p.storeLabel}</span>
                  <span className="me-look-name">{p.name}</span>
                  <span className="me-look-price">{formatMaisonPrice(p.price)}</span>
                </div>
                <span className="me-look-chev" aria-hidden="true">
                  ›
                </span>
              </button>
            );
          })}
        </div>

        <div className="me-fit">
          <div className="me-fit-title">STYLE &amp; FIT</div>
          {fitScores.map((row, idx) => {
            const ok = row.score >= 80;
            const displayPct = Math.round(animatedScores[idx]);
            return (
              <div className="me-fit-row" key={row.id} tabIndex={0}>
                <span
                  className={`me-fit-check${ok ? ' is-ok' : ''}`}
                  style={{ transitionDelay: `${idx * 140}ms` }}
                  aria-hidden="true"
                >
                  <svg width={9} height={8} viewBox="0 0 12 10" fill="none">
                    <path
                      d="M1.5 5.2L4.5 8.2L10.5 1.8"
                      stroke="currentColor"
                      strokeWidth={1.8}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <span className="me-fit-label">{row.label}</span>
                <span className="me-fit-info" aria-hidden="true">
                  ⓘ
                </span>
                <span className="me-fit-pct">{displayPct}%</span>
                <span className="me-fit-bubble" role="tooltip">
                  {row.note}
                </span>
              </div>
            );
          })}
        </div>

        <button
          ref={shopBtnRef}
          type="button"
          className={`me-shop-btn${shopBtnAdded ? ' is-added' : ''}`}
          onClick={onShopLook}
        >
          {shopSweepKey > 0 && (
            <span className="me-shop-sweep" key={`sweep-${shopSweepKey}`} aria-hidden="true" />
          )}
          <svg
            width={14}
            height={14}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3" />
          </svg>
          <span>{shopBtnAdded ? 'Added · view bag' : 'Shop the Look'}</span>
          {bagBadgeCount > 0 && <span className="me-shop-badge">{bagBadgeCount}</span>}
        </button>
      </div>

      <div className="me-panel me-rec-panel">
        <div className="me-rec-head">
          <span aria-hidden="true">✦</span>
          <span>Recommended for you</span>
        </div>
        <div className="me-rec-grid">
          {recommended.map((p) => (
            <button
              key={p.key}
              type="button"
              className="me-rec-card"
              onClick={(e) => {
                const thumbEl = e.currentTarget.querySelector('.me-rec-thumb') as HTMLElement | null;
                onWearProduct(p.key, thumbEl);
              }}
            >
              <div className="me-rec-thumb pt" style={getProductThumbStyle(p, 450)} />
              <span className="me-rec-store">{p.storeLabel}</span>
              <span className="me-rec-name">{p.name}</span>
              <span className="me-rec-price">{formatMaisonPrice(p.price)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
