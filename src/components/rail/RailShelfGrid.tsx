'use client';

import React, { useMemo } from 'react';
import { clampDiscountPct, formatMoney, getDiscountedPrice } from '@/lib/money';
import {
  firstAvailableSize,
  formatAvailablePiecesLabel,
  isItemSoldOut,
  isSizeAvailableForItem,
} from '@/lib/product-availability';
import type { ShelfProduct } from './rail-store-data';

export interface RailShelfGridProps {
  fixtureType: 'caps' | 'bags' | 'shoes';
  items: readonly ShelfProduct[];
  sizes: readonly string[];
  focusedIdx: number;
  hoveredId: string | null;
  selectedSizes: Record<string, string>;
  detOpen: boolean;
  onHoverId: (id: string | null) => void;
  onSelectSize: (itemId: string, size: string) => void;
  onOpenDetail: (product: ShelfProduct, idx: number) => void;
  onQuickAdd: (product: ShelfProduct, size: string, sourceEl: HTMLElement | null) => void;
}

export function RailShelfGrid({
  fixtureType,
  items,
  sizes,
  focusedIdx,
  hoveredId,
  selectedSizes,
  detOpen,
  onHoverId,
  onSelectSize,
  onOpenDetail,
  onQuickAdd,
}: RailShelfGridProps) {
  const rows = useMemo(() => {
    const chunked: { item: ShelfProduct; idx: number }[][] = [];
    for (let i = 0; i < items.length; i += 4) {
      chunked.push(
        items.slice(i, i + 4).map((item, offset) => ({ item, idx: i + offset }))
      );
    }
    return chunked;
  }, [items]);

  const blurActive = (container: HTMLElement) => {
    const focused = container.querySelector(':focus') as HTMLElement | null;
    if (focused) focused.blur();
  };

  // Fixture 1: Shoes — Centered Cantilevered 4-Bar Dark-Steel Wall Rack
  if (fixtureType === 'shoes') {
    return (
      <div
        className={`oc-shelf-wrap oc-dim${detOpen ? ' is-det-open' : ''}`}
        onMouseLeave={() => onHoverId(null)}
      >
        <div className={`oc-shelf-unit oc-shelf-unit--rows-${rows.length}`}>
          <div className="oc-shelf-top-bar" aria-hidden="true">
            <span className="oc-shelf-plank-top" />
            <span className="oc-shelf-plank-front" />
          </div>

          <span className="oc-shelf-post oc-shelf-post--0" aria-hidden="true" />
          <span className="oc-shelf-post oc-shelf-post--1" aria-hidden="true" />
          <span className="oc-shelf-post oc-shelf-post--2" aria-hidden="true" />
          <span className="oc-shelf-post oc-shelf-post--3" aria-hidden="true" />
          <span className="oc-shelf-post oc-shelf-post--4" aria-hidden="true" />

          {rows.map((rowItems, rowIndex) => {
            const isRowHovered = rowItems.some(({ item }) => item.id === hoveredId);
            return (
              <div
                className={`oc-shelf-row${isRowHovered ? ' is-row-hovered' : ''}`}
                style={{ zIndex: isRowHovered ? 60 : 10 - rowIndex }}
                key={`shoe-row-${rowIndex}`}
              >
                <div className="oc-shelf-items">
                  {rowItems.map(({ item, idx }) => {
                    const isHovered = hoveredId === item.id;
                    const isFocused = focusedIdx === idx;
                    const soldOut = isItemSoldOut(item);
                    const itemSizes = item.sizes?.length ? item.sizes : sizes;
                    const activeSize = firstAvailableSize(
                      itemSizes,
                      item,
                      selectedSizes[item.id] ?? itemSizes[1] ?? itemSizes[0]
                    );
                    const discountPct = clampDiscountPct(item.discountPct);
                    const hasDiscount = discountPct > 0 && item.price > 0;
                    const effectivePriceStr = hasDiscount
                      ? formatMoney(getDiscountedPrice(item.price, discountPct))
                      : item.priceStr;
                    const piecesLabel = formatAvailablePiecesLabel(item.availablePieces, soldOut);

                    return (
                      <article
                        key={item.id}
                        className={`oc-shelf-slot${isHovered ? ' is-hovered' : ''}${isFocused ? ' is-focused' : ''}`}
                        onMouseEnter={() => onHoverId(item.id)}
                        onMouseLeave={(e) => {
                          onHoverId(null);
                          blurActive(e.currentTarget);
                        }}
                      >
                        <button
                          type="button"
                          className="oc-shelf-trigger"
                          aria-label={`Inspect ${item.name} (${soldOut ? "sold out" : effectivePriceStr})`}
                          onClick={() => onOpenDetail(item, idx)}
                        >
                          {(soldOut || hasDiscount || item.isNew) && (
                            <span className="oc-shelf-badges">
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
                            src={item.imageUrl}
                            alt={item.name}
                            className={`oc-shelf-img${item.blendMultiply ? " is-multiply" : ""}${soldOut ? " is-soldout" : ""}`}
                            loading="eager"
                          />
                        </button>

                        <div className="oc-shelf-hover-card" onClick={(e) => e.stopPropagation()}>
                          <div className="oc-shelf-card-head">
                            {(soldOut || hasDiscount || item.isNew) && (
                              <span className="lx-tag-row">
                                {soldOut ? (
                                  <span className="lx-tag lx-tag--sm lx-tag--soldout">Sold out</span>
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
                            <span className="oc-shelf-card-name">{item.name}</span>
                            <span className="oc-shelf-card-price">
                              <strong className="oc-price-current">{effectivePriceStr}</strong>
                              {hasDiscount && (
                                <>
                                  {' '}
                                  <s className="oc-price-orig">{item.priceStr}</s>
                                </>
                              )}
                              {soldOut ? ' · Sold out' : piecesLabel ? ` · ${piecesLabel}` : ''}
                            </span>
                          </div>
                          <div className="oc-cap-controls">
                            <div className="oc-cap-sizes" role="group" aria-label={`Size for ${item.name}`}>
                              {itemSizes.map((sz) => {
                                const sizeAvail = isSizeAvailableForItem(sz, item);
                                return (
                                  <button
                                    key={sz}
                                    type="button"
                                    disabled={!sizeAvail}
                                    className={`oc-cap-sz${activeSize === sz && sizeAvail ? ' is-on' : ''}${!sizeAvail ? ' is-unavailable' : ''}`}
                                    onClick={() => {
                                      if (sizeAvail) onSelectSize(item.id, sz);
                                    }}
                                  >
                                    {sz}
                                  </button>
                                );
                              })}
                            </div>
                            <button
                              type="button"
                              className="oc-cap-add oc-glass-btn"
                              disabled={soldOut}
                              onClick={(e) => {
                                const slot = e.currentTarget.closest('.oc-shelf-slot') as HTMLElement | null;
                                onQuickAdd(item, activeSize, slot?.querySelector('.oc-shelf-img') ?? e.currentTarget);
                              }}
                            >
                              {soldOut ? 'Sold out' : '+ Add to bag'}
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>

                <div className="oc-shelf-plank" aria-hidden="true">
                  <span className="oc-shelf-plank-top" />
                  <span className="oc-shelf-plank-front" />
                  <span className="oc-shelf-bracket oc-shelf-bracket--0" />
                  <span className="oc-shelf-bracket oc-shelf-bracket--1" />
                  <span className="oc-shelf-bracket oc-shelf-bracket--2" />
                  <span className="oc-shelf-bracket oc-shelf-bracket--3" />
                  <span className="oc-shelf-bracket oc-shelf-bracket--4" />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Helper for standalone centered Wood Cubby (Bags) or Wood Pegboard (Caps) cells
  const renderCellCard = (item: ShelfProduct, idx: number, kind: 'cubby' | 'peg') => {
    const isHov = hoveredId === item.id;
    const isFocused = focusedIdx === idx;
    const soldOut = isItemSoldOut(item);
    const itemSizes = item.sizes?.length ? item.sizes : sizes;
    const activeSize = firstAvailableSize(
      itemSizes,
      item,
      selectedSizes[item.id] ?? itemSizes[1] ?? itemSizes[0]
    );
    const discountPct = clampDiscountPct(item.discountPct);
    const hasDiscount = discountPct > 0 && item.price > 0;
    const effectivePriceStr = hasDiscount
      ? formatMoney(getDiscountedPrice(item.price, discountPct))
      : item.priceStr;
    const piecesLabel = formatAvailablePiecesLabel(item.availablePieces, soldOut);

    return (
      <article
        key={item.id}
        className={`oc-corner-item oc-corner-item--${kind}${isHov ? ' is-hovered' : ''}${isFocused ? ' is-focused' : ''}`}
        onMouseEnter={() => onHoverId(item.id)}
        onMouseLeave={(e) => {
          onHoverId(null);
          blurActive(e.currentTarget);
        }}
      >
        {kind === 'peg' && <span className="oc-peg-knob" aria-hidden="true" />}
        <button
          type="button"
          className="oc-corner-trigger"
          aria-label={`Inspect ${item.name} (${soldOut ? "sold out" : effectivePriceStr})`}
          onClick={() => onOpenDetail(item, idx)}
        >
          {(soldOut || hasDiscount || item.isNew) && (
            <span className="oc-shelf-badges">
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
          <img src={item.imageUrl} alt={item.name} className={`oc-corner-img${soldOut ? " is-soldout" : ""}`} loading="eager" />
        </button>

        <div className="oc-shelf-hover-card oc-corner-hover-card" onClick={(e) => e.stopPropagation()}>
          <div className="oc-shelf-card-head">
            {(soldOut || hasDiscount || item.isNew) && (
              <span className="lx-tag-row">
                {soldOut ? (
                  <span className="lx-tag lx-tag--sm lx-tag--soldout">Sold out</span>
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
            <span className="oc-shelf-card-name">{item.name}</span>
            <span className="oc-shelf-card-price">
              <strong className="oc-price-current">{effectivePriceStr}</strong>
              {hasDiscount && (
                <>
                  {' '}
                  <s className="oc-price-orig">{item.priceStr}</s>
                </>
              )}
              {soldOut ? ' · Sold out' : piecesLabel ? ` · ${piecesLabel}` : ''}
            </span>
          </div>
          {item.colorways && item.colorways.length > 1 && (
            <div className="oc-shelf-swatches" aria-label={`${item.colorways.length} colorways available`}>
              {item.colorways.map((cw) => (
                <span
                  key={cw.key}
                  className="oc-shelf-swatch-dot"
                  title={cw.label}
                  style={{ backgroundColor: cw.swatch }}
                />
              ))}
              <span className="oc-shelf-swatch-count">{item.colorways.length} colors</span>
            </div>
          )}
          <div className="oc-cap-controls">
            <div className="oc-cap-sizes" role="group" aria-label={`Size for ${item.name}`}>
              {itemSizes.map((sz) => {
                const sizeAvail = isSizeAvailableForItem(sz, item);
                return (
                  <button
                    key={sz}
                    type="button"
                    disabled={!sizeAvail}
                    className={`oc-cap-sz${activeSize === sz && sizeAvail ? ' is-on' : ''}${!sizeAvail ? ' is-unavailable' : ''}`}
                    onClick={() => {
                      if (sizeAvail) onSelectSize(item.id, sz);
                    }}
                  >
                    {sz}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="oc-cap-add oc-glass-btn"
              disabled={soldOut}
              onClick={(e) => {
                const slot = e.currentTarget.closest('.oc-corner-item') as HTMLElement | null;
                onQuickAdd(item, activeSize, slot?.querySelector('.oc-corner-img') ?? e.currentTarget);
              }}
            >
              {soldOut ? 'Sold out' : '+ Add to bag'}
            </button>
          </div>
        </div>
      </article>
    );
  };

  // Fixture 2: Bags — Standalone Centered 3x3 Recessed Birch Wood Cubby Cabinet
  if (fixtureType === 'bags') {
    return (
      <div
        className={`oc-shelf-wrap oc-dim${detOpen ? ' is-det-open' : ''}`}
        onMouseLeave={() => onHoverId(null)}
      >
        <div className="oc-wood-cubbies oc-wood-cubbies--centered" aria-label="LINØX Bags Birch Wood Cubbies">
          {items.map((bag, idx) => (
            <div
              key={bag.id}
              className={`oc-cubby-cell${hoveredId === bag.id ? ' is-cell-hovered' : ''}`}
            >
              {renderCellCard(bag, idx, 'cubby')}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Fixture 3: Caps — Standalone Centered Warm Birch Wood Pegboard
  const pegRows = Math.max(1, Math.min(3, Math.ceil(items.length / 4)));
  return (
    <div
      className={`oc-shelf-wrap oc-dim${detOpen ? ' is-det-open' : ''}`}
      onMouseLeave={() => onHoverId(null)}
    >
      <div
        className={`oc-wood-pegboard oc-wood-pegboard--centered oc-wood-pegboard--rows-${pegRows}`}
        aria-label="LINØX Caps Birch Wood Pegboard"
      >
        <div className="oc-pegboard-holes" aria-hidden="true" />
        <div className="oc-pegboard-grid">
          {items.map((cap, idx) => (
            <div
              key={cap.id}
              className={`oc-peg-slot${hoveredId === cap.id ? ' is-cell-hovered' : ''}`}
            >
              {renderCellCard(cap, idx, 'peg')}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
