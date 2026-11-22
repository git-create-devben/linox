'use client';

import React from 'react';
import type { SubTabOption } from './rail-store-data';

export interface RailHeaderProps {
  subTabs: readonly SubTabOption[];
  activeSubKey: string;
  onSelectSubTab: (key: string) => void;
  departmentLabel: string;
  subline?: string;
  activePageLabel: string;
  pageProgress: number;
  onPagePrev: () => void;
  onPageNext: () => void;
  detOpen: boolean;
}

export function RailHeader({
  subTabs,
  activeSubKey,
  onSelectSubTab,
  departmentLabel,
  subline = 'VIRTUAL STORE',
  activePageLabel,
  pageProgress,
  onPagePrev,
  onPageNext,
  detOpen,
}: RailHeaderProps) {
  return (
    <header className={`oc-head oc-dim${detOpen ? ' is-det-open' : ''}`}>
      <div className="oc-tabs" role="tablist" aria-label="Individual department categories">
        {subTabs.map((tab) => {
          const isActive = activeSubKey === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              className="oc-tab"
              data-oc-subtab={tab.key}
              onClick={() => onSelectSubTab(tab.key)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Borderless Top-Center Architectural LINOX Showroom Header Mark */}
      <div className="oc-logo-wrap">
        <div
          className="oc-logo-brand"
          data-oc-logo
          aria-label={`LINOX Virtual Store — ${departmentLabel}`}
        >
          <img
            src="/assets/linox-wordmark.svg"
            alt="LINOX"
            width={88}
            height={24}
            className="oc-logo-mark"
          />
          <span className="oc-logo-subline">{subline}</span>
        </div>
      </div>

      {/* Top-Right Apple Liquid Glass Pagination Capsule */}
      <div className="oc-pager" role="group" aria-label="Piece pagination">
        <button
          type="button"
          className="oc-pager-btn"
          aria-label="Previous piece"
          onClick={onPagePrev}
        >
          <svg
            width={14}
            height={14}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            aria-hidden="true"
          >
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <div className="oc-pager-meta">
          <span className="oc-pager-num" aria-live="polite">
            {activePageLabel}
          </span>
          <span className="oc-pager-track" aria-hidden="true">
            <span
              className="oc-pager-fill"
              style={{ transform: `scaleX(${Math.max(0.08, Math.min(1, pageProgress))})` }}
            />
          </span>
        </div>
        <button
          type="button"
          className="oc-pager-btn"
          aria-label="Next piece"
          onClick={onPageNext}
        >
          <svg
            width={14}
            height={14}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            aria-hidden="true"
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
        </button>
      </div>
    </header>
  );
}
