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
  viewMode?: 'gallery' | 'rail';
  onSelectViewMode?: (mode: 'gallery' | 'rail') => void;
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
  viewMode,
  onSelectViewMode,
}: RailHeaderProps) {
  const showViewSwitch = Boolean(viewMode && onSelectViewMode);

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

      {/* Borderless Top-Center Architectural LINØX Showroom Header Mark */}
      <div className="oc-logo-wrap">
        <div
          className="oc-logo-brand"
          data-oc-logo
          aria-label={`LINØX Virtual Store — ${departmentLabel}`}
        >
          <img
            src="/assets/linox-wordmark.svg"
            alt="LINØX"
            width={88}
            height={24}
            className="oc-logo-mark"
          />
          <span className="oc-logo-subline">{subline}</span>
        </div>
      </div>

      {/* Top-Right View Switch + Apple Liquid Glass Pagination Capsule */}
      <div className={`oc-head-right${showViewSwitch ? ' has-switch' : ''}`}>
        {showViewSwitch && (
          <div className="oc-view-switch" role="group" aria-label="Clothing display view">
            <button
              type="button"
              className="oc-view-btn"
              data-oc-view-btn="rail"
              aria-pressed={viewMode === 'rail'}
              onClick={() => onSelectViewMode?.('rail')}
            >
              <svg
                width={13}
                height={13}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                aria-hidden="true"
              >
                <path d="M3 7h18" />
                <path d="M8 7v11M12 7v11M16 7v11" />
              </svg>
              <span>Rail</span>
            </button>
            <button
              type="button"
              className="oc-view-btn"
              data-oc-view-btn="gallery"
              aria-pressed={viewMode === 'gallery'}
              onClick={() => onSelectViewMode?.('gallery')}
            >
              <svg
                width={13}
                height={13}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                aria-hidden="true"
              >
                <rect x="4" y="4" width="16" height="16" rx="3" />
                <path d="M9 9h6v6H9z" />
              </svg>
              <span>Gallery</span>
            </button>
          </div>
        )}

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
      </div>
    </header>
  );
}
