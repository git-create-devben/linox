'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatMaisonPrice,
  getProductThumbStyle,
  type MaisonCategoryKey,
  type MaisonLookState,
  type MaisonProduct,
  type MaisonTabFilter,
} from '@/lib/maison-data';
import { clampDiscountPct, getDiscountedPrice } from '@/lib/money';
import type { StudioProduct } from '@/lib/studio-types';
import {
  BuilderBudgetCard,
  SORT_LABELS,
  type BudgetSortOrder,
} from './BuilderBudgetCard';

export type BuilderBottomNavKey = 'home' | 'explore' | 'outfits' | 'saved' | 'profile';

const SHOP_TABS: { key: MaisonTabFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 't', label: 'Tops' },
  { key: 'k', label: 'Bottoms' },
  { key: 's', label: 'Shoes' },
  { key: 'g', label: 'Bags' },
  { key: 'acc', label: 'Accessories' },
];

interface BuilderShopPanelProps {
  standalone: boolean;
  look: MaisonLookState;
  search: string;
  onSearchChange: (val: string) => void;
  activeTab: MaisonTabFilter;
  onTabChange: (tab: MaisonTabFilter) => void;
  budget: number;
  maxBudget: number;
  budgetCats: MaisonCategoryKey[];
  sortOrder: BudgetSortOrder;
  wornSelectedTotal: number;
  canAutoStyle: boolean;
  onBudgetChange: (next: number) => void;
  onToggleAllBudgetCats: () => void;
  onToggleBudgetCat: (cat: MaisonCategoryKey) => void;
  onCycleSort: () => void;
  onAutoStyleBudget: () => void;
  onResetAllFilters: () => void;
  gridHeading: string;
  filteredProducts: (StudioProduct | MaisonProduct)[];
  filterVersion: number;
  savedKeys: Set<string>;
  onToggleSave: (key: string, e: React.MouseEvent) => void;
  onWearProduct: (key: string, sourceEl: HTMLElement | null) => void;
  bottomNav: BuilderBottomNavKey;
  onBottomNav: (key: BuilderBottomNavKey) => void;
  onOpenBag: () => void;
}

export function BuilderShopPanel({
  standalone,
  look,
  search,
  onSearchChange,
  activeTab,
  onTabChange,
  budget,
  maxBudget,
  budgetCats,
  sortOrder,
  wornSelectedTotal,
  canAutoStyle,
  onBudgetChange,
  onToggleAllBudgetCats,
  onToggleBudgetCat,
  onCycleSort,
  onAutoStyleBudget,
  onResetAllFilters,
  gridHeading,
  filteredProducts,
  filterVersion,
  savedKeys,
  onToggleSave,
  onWearProduct,
  bottomNav,
  onBottomNav,
  onOpenBag,
}: BuilderShopPanelProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const tabsWrapRef = useRef<HTMLDivElement | null>(null);
  const tabBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [tabBarStyle, setTabBarStyle] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });

  const measureTabBar = useCallback(() => {
    const activeBtn = tabBtnRefs.current[activeTab];
    const wrap = tabsWrapRef.current;
    if (!activeBtn || !wrap) return;
    setTabBarStyle({ left: activeBtn.offsetLeft, width: activeBtn.offsetWidth });
  }, [activeTab]);

  useEffect(() => {
    measureTabBar();
    const wrap = tabsWrapRef.current;
    if (!wrap || typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measureTabBar);
    });
    ro.observe(wrap);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [measureTabBar, bottomNav]);

  return (
    <div className="me-left">
      {!standalone && (
        <div className="me-topbar">
          <div className="me-logo">
            <img src="/assets/linox-wordmark.svg" alt="LINØX" className="me-logo-img" />
            <span className="me-logo-tag">STUDIO</span>
          </div>
          <div className="me-menu-wrap">
            <button
              type="button"
              className="me-menu-btn"
              aria-label="Navigation menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <svg width={22} height={16} viewBox="0 0 22 16" fill="none" aria-hidden="true">
                <path
                  d="M1 2h20M1 8h20M1 14h20"
                  stroke="currentColor"
                  strokeWidth={1.6}
                  strokeLinecap="round"
                />
              </svg>
            </button>
            {menuOpen && (
              <div className="me-menu-pop" role="menu">
                <a
                  href="#Runway-template--28035983671601__the_runway_wdM8BG"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                >
                  Try the Look — Runway
                </a>
                <a
                  href="#rail-shirts"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                >
                  3D Clothing Rail
                </a>
                <a
                  href="/builder"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                >
                  Open Full-Screen Builder
                </a>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenBag();
                  }}
                >
                  Open Styling Bag
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="me-panel me-shop">
        {bottomNav === 'home' && (
          <BuilderBudgetCard
            budget={budget}
            maxBudget={maxBudget}
            selectedCats={budgetCats}
            sortOrder={sortOrder}
            wornSelectedTotal={wornSelectedTotal}
            canAutoStyle={canAutoStyle}
            onBudgetChange={onBudgetChange}
            onToggleAllCats={onToggleAllBudgetCats}
            onToggleCat={onToggleBudgetCat}
            onCycleSort={onCycleSort}
            onAutoStyleBudget={onAutoStyleBudget}
          />
        )}

        {bottomNav === 'explore' && (
          <>
            <label className="me-search">
              <svg
                width={15}
                height={15}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
              </svg>
              <input
                type="search"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search for products, brands or styles..."
                aria-label="Search for products, brands or styles"
              />
            </label>

            <div className="me-tabs" ref={tabsWrapRef} role="tablist" aria-label="Product categories">
              {SHOP_TABS.map((tab) => {
                const isActive = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    ref={(el) => {
                      tabBtnRefs.current[tab.key] = el;
                    }}
                    aria-selected={isActive}
                    className={`me-tab${isActive ? ' is-on' : ''}`}
                    onClick={() => onTabChange(tab.key)}
                  >
                    {tab.label}
                  </button>
                );
              })}
              <span
                className="me-tab-bar"
                style={{
                  transform: `translateX(${tabBarStyle.left}px)`,
                  width: `${tabBarStyle.width}px`,
                }}
                aria-hidden="true"
              />
            </div>
          </>
        )}

        <div className="me-scroll">
          <div className="me-sec-head me-sec-head--grid">
            <span>{gridHeading}</span>
            <div className="me-grid-tools">
              {bottomNav === 'explore' && (
                <button type="button" className="me-sort-mini" onClick={onCycleSort}>
                  {SORT_LABELS[sortOrder]}
                </button>
              )}
              <span className="me-count">
                {filteredProducts.length} {filteredProducts.length === 1 ? 'item' : 'items'}
              </span>
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="me-empty">
              <p>No pieces match your current filter.</p>
              <button type="button" className="me-empty-btn" onClick={onResetAllFilters}>
                Show all pieces
              </button>
            </div>
          ) : (
            <div className="me-grid" key={`grid-${filterVersion}`}>
              {filteredProducts.map((p, idx) => {
                const isWorn = look[p.cat] === p.key;
                const isSaved = savedKeys.has(p.key);
                const studioItem = 'processing' in p ? (p as StudioProduct) : null;
                const studioDiscountPct = studioItem ? clampDiscountPct(studioItem.discountPct) : 0;
                const hasStudioDiscount = studioDiscountPct > 0 && p.price > 0;
                const discountedPrice = hasStudioDiscount
                  ? getDiscountedPrice(p.price, studioDiscountPct)
                  : p.price;
                const isProcessing =
                  studioItem?.processing.status === 'queued' ||
                  studioItem?.processing.status === 'processing';
                const hasGlb = Boolean(studioItem?.assets?.glbUrl || p.model3d.glbUrl);
                const hasSpin = (studioItem?.assets?.spinFrames?.length ?? 0) > 1;
                return (
                  <article
                    key={p.key}
                    className={`me-card${isWorn ? ' is-worn' : ''}`}
                    style={{ animationDelay: `${idx * 35}ms` }}
                    onClick={(e) => {
                      const thumbEl = e.currentTarget.querySelector('.me-thumb') as HTMLElement | null;
                      onWearProduct(p.key, thumbEl);
                    }}
                  >
                    <div className="me-thumb pt" style={getProductThumbStyle(p, 400)}>
                      {hasStudioDiscount ? (
                        <span className="lx-tag lx-tag--sm lx-tag--discount me-discount-badge">
                          {studioDiscountPct}% off
                        </span>
                      ) : isProcessing ? (
                        <span className="me-asset-badge is-proc">Processing</span>
                      ) : hasGlb && hasSpin ? (
                        <span className="me-asset-badge">3D · 360°</span>
                      ) : hasGlb ? (
                        <span className="me-asset-badge">3D</span>
                      ) : hasSpin ? (
                        <span className="me-asset-badge">360°</span>
                      ) : null}
                      <button
                        type="button"
                        className={`me-heart${isSaved ? ' is-saved' : ''}`}
                        aria-label={isSaved ? `Remove ${p.name} from saved` : `Save ${p.name}`}
                        aria-pressed={isSaved}
                        onClick={(e) => onToggleSave(p.key, e)}
                      >
                        <svg
                          width={13}
                          height={12}
                          viewBox="0 0 24 22"
                          fill={isSaved ? 'currentColor' : 'none'}
                          stroke="currentColor"
                          strokeWidth={1.8}
                          aria-hidden="true"
                        >
                          <path d="M12 20.3S2 14.1 2 7.2A5.2 5.2 0 0 1 12 4.6 5.2 5.2 0 0 1 22 7.2c0 6.9-10 13.1-10 13.1z" />
                        </svg>
                      </button>
                      {isWorn && <span className="me-wearing-tag">WEARING</span>}
                      <button
                        type="button"
                        className="me-try-chip"
                        aria-label={`Put ${p.name} on the model`}
                        onClick={(e) => {
                          e.stopPropagation();
                          const thumbEl = e.currentTarget.closest('.me-thumb') as HTMLElement | null;
                          onWearProduct(p.key, thumbEl);
                        }}
                      >
                        Try on
                      </button>
                    </div>
                    <div className="me-card-meta">
                      <span className="me-card-store">{p.storeLabel}</span>
                      <span className="me-card-name">{p.name}</span>
                      <span className="me-card-price">
                        {hasStudioDiscount ? (
                          <>
                            <strong>{formatMaisonPrice(discountedPrice)}</strong>{' '}
                            <s className="oc-price-orig">{formatMaisonPrice(p.price)}</s>
                          </>
                        ) : (
                          formatMaisonPrice(p.price)
                        )}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <nav className="me-bnav" aria-label="Shop views">
          {(
            [
              { key: 'home', label: 'Home' },
              { key: 'explore', label: 'Explore' },
              { key: 'outfits', label: 'Outfits' },
              { key: 'saved', label: 'Saved' },
              { key: 'profile', label: 'Profile' },
            ] as const
          ).map((item) => {
            const isOn = bottomNav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                className={`me-bnav-btn${isOn ? ' is-on' : ''}`}
                onClick={() => onBottomNav(item.key)}
              >
                <svg
                  width={17}
                  height={17}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  {item.key === 'home' && (
                    <path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5z" />
                  )}
                  {item.key === 'explore' && (
                    <>
                      <circle cx="11" cy="11" r="7" />
                      <path d="M20 20l-3.5-3.5" />
                    </>
                  )}
                  {item.key === 'outfits' && (
                    <path d="M12 3l2.2 5.3L19.5 10l-5.3 2.2L12 17.5l-2.2-5.3L4.5 10l5.3-1.7L12 3z" />
                  )}
                  {item.key === 'saved' && (
                    <path d="M12 20s-8-4.9-8-10.5A4.5 4.5 0 0 1 12 6.8a4.5 4.5 0 0 1 8 2.7C20 15.1 12 20 12 20z" />
                  )}
                  {item.key === 'profile' && (
                    <>
                      <circle cx="12" cy="8" r="4" />
                      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
                    </>
                  )}
                </svg>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
