'use client';

import React, { useEffect } from 'react';
import { clampDiscountPct, formatMoney, getDiscountedPrice } from '@/lib/money';
import type { ShelfProduct } from './rail-store-data';

export interface MobileRailTarget {
  kind: 'rail';
  idx: number;
  name: string;
  priceStr: string;
  originalPriceStr?: string;
  discountPct?: number;
  isNew?: boolean;
  spriteIndex: number;
  sheetUrl: string;
  imageUrl?: string;
}

export interface MobileShelfTarget {
  kind: 'shelf';
  idx: number;
  item: ShelfProduct;
}

export type MobileDrawerTarget = MobileRailTarget | MobileShelfTarget;

export interface RailMobileDrawerProps {
  target: MobileDrawerTarget | null;
  soldOut?: boolean;
  sizes: readonly string[];
  disabledSizes?: readonly string[];
  selectedSize: string;
  onSelectSize: (size: string) => void;
  onAdd: () => void;
  onInspectDetail: () => void;
  onClose: () => void;
}

export function RailMobileDrawer({
  target,
  soldOut = false,
  sizes,
  disabledSizes = [],
  selectedSize,
  onSelectSize,
  onAdd,
  onInspectDetail,
  onClose,
}: RailMobileDrawerProps) {
  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, onClose]);

  if (!target) return null;

  const isShoe = target.kind === 'shelf' && target.item.dept === 'shoes';
  const title = target.kind === 'shelf' ? target.item.name : target.name;
  const isNew = target.kind === 'shelf' ? Boolean(target.item.isNew) : Boolean(target.isNew);
  const shelfDiscount = target.kind === 'shelf' ? clampDiscountPct(target.item.discountPct) : 0;
  const railDiscount = target.kind === 'rail' ? clampDiscountPct(target.discountPct) : 0;
  const discountPct = target.kind === 'shelf' ? shelfDiscount : railDiscount;
  const hasDiscount =
    target.kind === 'shelf'
      ? shelfDiscount > 0 && target.item.price > 0
      : Boolean(target.originalPriceStr && railDiscount > 0);
  const priceStr =
    target.kind === 'shelf'
      ? hasDiscount
        ? formatMoney(getDiscountedPrice(target.item.price, shelfDiscount))
        : target.item.priceStr
      : target.priceStr;
  const originalPriceStr =
    target.kind === 'shelf'
      ? hasDiscount
        ? target.item.priceStr
        : undefined
      : target.originalPriceStr;
  const disabledSet = new Set(disabledSizes);
  const sizeLabel = isShoe ? 'Shoe size' : 'Select size';

  const spriteBgStyle: React.CSSProperties | undefined =
    target.kind === 'rail'
      ? {
          backgroundImage: `url("${target.sheetUrl}")`,
          backgroundSize: '500% 256.6%',
          backgroundPosition: `${(((target.spriteIndex % 5) + 5) % 5) * 25}% ${
            Math.floor(target.spriteIndex / 5) === 1 ? 84.34 : 9.64
          }%`,
          backgroundRepeat: 'no-repeat',
        }
      : undefined;

  return (
    <div className="oc-mob-drawer-host" role="dialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        className="oc-mob-drawer-scrim"
        aria-label="Close quick-add drawer"
        onClick={onClose}
      />
      <div className="oc-mob-drawer">
        <span className="oc-mob-drawer-handle" aria-hidden="true" />

        <div className="oc-mob-drawer-head">
          <div className="oc-mob-drawer-thumb">
            {target.kind === 'shelf' ? (
              <img
                src={target.item.imageUrl}
                alt={title}
                className={target.item.blendMultiply ? 'is-multiply' : undefined}
              />
            ) : target.imageUrl ? (
              <img src={target.imageUrl} alt={title} />
            ) : (
              <div className="oc-mob-drawer-sprite" style={spriteBgStyle} aria-hidden="true" />
            )}
          </div>
          <div className="oc-mob-drawer-meta">
            {(soldOut || hasDiscount || isNew) && (
              <div className="lx-tag-row">
                {soldOut ? (
                  <span className="lx-tag lx-tag--sm lx-tag--soldout">Sold out</span>
                ) : (
                  hasDiscount && (
                    <span className="lx-tag lx-tag--sm lx-tag--discount">
                      {discountPct}% off
                    </span>
                  )
                )}
                {isNew && <span className="lx-tag lx-tag--sm lx-tag--new">New</span>}
              </div>
            )}
            <span className="oc-mob-drawer-title">{title}</span>
            <span className="oc-mob-drawer-price">
              <strong className="oc-price-current">{priceStr}</strong>
              {originalPriceStr && (
                <>
                  {' '}
                  <s className="oc-price-orig">{originalPriceStr}</s>
                </>
              )}
            </span>
          </div>
          <button
            type="button"
            className="oc-mob-drawer-close"
            aria-label="Close drawer"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="oc-mob-drawer-sizes">
          <div className="oc-mob-drawer-size-head">
            <span className="oc-mob-drawer-size-label">{sizeLabel}</span>
            <button
              type="button"
              className="oc-mob-drawer-inspect"
              onClick={onInspectDetail}
            >
              Inspect detail ↗
            </button>
          </div>
          <div className="oc-mob-drawer-size-grid" role="radiogroup" aria-label={sizeLabel}>
            {sizes.map((sz) => {
              const disabled = disabledSet.has(sz);
              const active = selectedSize === sz && !disabled;
              return (
                <button
                  key={sz}
                  type="button"
                  role="radio"
                  disabled={disabled}
                  aria-checked={active}
                  className={`oc-mob-size-pill${active ? ' is-on' : ''}${disabled ? ' is-unavailable' : ''}`}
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

        <button type="button" className="oc-mob-drawer-add" onClick={onAdd} disabled={soldOut}>
          {soldOut ? 'Sold out' : 'Add to bag'}
        </button>
      </div>
    </div>
  );
}
