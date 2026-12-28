'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { clampDiscountPct, formatMoney, getDiscountedPrice } from '@/lib/money';
import { isItemSoldOut } from '@/lib/product-availability';
import type { ShelfProduct } from './rail-store-data';

export interface CapsShowcaseStageProps {
  items: readonly ShelfProduct[];
  sizes: readonly string[];
  activeIndex: number;
  selectedSizes: Record<string, string>;
  colorway: string;
  detOpen: boolean;
  onChangeIndex: (idx: number) => void;
  onSelectSize: (itemId: string, size: string) => void;
  onSelectColorway: (cwKey: string) => void;
  onOpenDetail: (product: ShelfProduct, idx: number) => void;
  onQuickAdd: (product: ShelfProduct, size: string, sourceEl: HTMLElement | null) => void;
}

export function CapsShowcaseStage({
  items,
  activeIndex,
  colorway,
  detOpen,
  onChangeIndex,
  onOpenDetail,
}: CapsShowcaseStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);

  const [stageWidth, setStageWidth] = useState(1280);
  const [finePointer, setFinePointer] = useState(true);

  const count = items.length;
  const safeActive = count > 0 ? ((activeIndex % count) + count) % count : 0;

  useEffect(() => {
    const pointerQ = window.matchMedia('(hover: hover) and (pointer: fine)');
    const syncPointer = () => setFinePointer(pointerQ.matches);
    syncPointer();
    pointerQ.addEventListener('change', syncPointer);

    const el = stageRef.current;
    const measure = () => {
      if (!el) return;
      if (el.clientWidth > 0) setStageWidth(el.clientWidth);
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(measure) : null;
    if (ro && el) ro.observe(el);
    window.addEventListener('resize', measure);

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      pointerQ.removeEventListener('change', syncPointer);
    };
  }, []);

  const cols = stageWidth <= 649 ? 2 : stageWidth <= 1023 ? 3 : 4;

  const tiers = useMemo(() => {
    const rows: { item: ShelfProduct; idx: number }[][] = [];
    for (let i = 0; i < items.length; i += cols) {
      rows.push(items.slice(i, i + cols).map((item, offset) => ({ item, idx: i + offset })));
    }
    return rows;
  }, [items, cols]);

  if (count === 0) {
    return <div ref={stageRef} className="cap-rack-stage" />;
  }

  return (
    <div ref={stageRef} className={`cap-rack-stage oc-dim${detOpen ? ' is-det-open' : ''}`}>
      <div className="cap-rack-skylight" aria-hidden="true" />

      <div className="cap-rack-scroll">
        <div
          className={`cap-rack cap-rack--cols-${cols} cap-rack--rows-${tiers.length}`}
          role="region"
          aria-label="LINØX Headwear Showroom Cap Rack"
        >
          {/* Left & Right Brushed-Steel Architectural Uprights */}
          <span className="cap-rack-post cap-rack-post--left" aria-hidden="true" />
          <span className="cap-rack-post cap-rack-post--right" aria-hidden="true" />

          {tiers.map((rowItems, rowIndex) => (
            <div key={`cap-tier-${rowIndex}`} className="cap-rack-tier">
              <div
                className="cap-tier-slots"
                style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
              >
                {rowItems.map(({ item, idx }) => {
                  const isActive = idx === safeActive;
                  const itemCws = item.colorways ?? [];
                  const matchedCw = isActive
                    ? itemCws.find((c) => c.key === colorway) ?? itemCws[0]
                    : itemCws[0];
                  const displayUrl = matchedCw?.imageUrl ?? item.imageUrl;
                  const soldOut = isItemSoldOut(item);
                  const discountPct = clampDiscountPct(item.discountPct);
                  const hasDiscount = discountPct > 0 && item.price > 0;
                  const effectivePriceStr = hasDiscount
                    ? formatMoney(getDiscountedPrice(item.price, discountPct))
                    : item.priceStr;

                  return (
                    <article
                      key={item.id}
                      className={`cap-slot${isActive ? ' is-active' : ''}${soldOut ? ' is-soldout' : ''}`}
                      onMouseEnter={() => {
                        if (finePointer && !detOpen && safeActive !== idx) {
                          onChangeIndex(idx);
                        }
                      }}
                    >
                      <button
                        type="button"
                        className="cap-slot-trigger"
                        data-cap-id={item.id}
                        data-active={isActive ? 'true' : 'false'}
                        aria-label={`Inspect ${item.name} (${soldOut ? 'sold out' : effectivePriceStr})`}
                        onClick={() => onOpenDetail(item, idx)}
                      >
                        {(soldOut || hasDiscount || item.isNew) && (
                          <span className="cap-badges">
                            {soldOut ? (
                              <span className="lx-tag lx-tag--sm lx-tag--soldout lx-tag--stamp">
                                Sold out
                              </span>
                            ) : (
                              hasDiscount && (
                                <span className="lx-tag lx-tag--sm lx-tag--discount">
                                  {discountPct}% off
                                </span>
                              )
                            )}
                            {item.isNew && (
                              <span className="lx-tag lx-tag--sm lx-tag--new">New</span>
                            )}
                          </span>
                        )}
                        <img
                          src={displayUrl}
                          alt={item.name}
                          className={`cap-slot-img${soldOut ? ' is-soldout' : ''}`}
                          loading="eager"
                          draggable={false}
                        />
                      </button>

                      {/* Physical Circular Matte-Graphite & Chrome Hat Stand & Stem anchored to rail */}
                      <div className="cap-stand" aria-hidden="true">
                        <span className="cap-stand-shadow" />
                        <span className="cap-stand-cradle" />
                        <span className="cap-stand-stem" />
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Cantilevered Brushed-Chrome + Matte-Graphite Horizontal Cap Bar */}
              <div className="cap-tier-bar" aria-hidden="true">
                <span className="cap-tier-bracket cap-tier-bracket--left" />
                <span className="cap-tier-bracket cap-tier-bracket--right" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
