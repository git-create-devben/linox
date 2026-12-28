'use client';

import React, { useState } from 'react';
import type { StoreNavigateDetail } from '@/lib/collection-gallery';
import { clampDiscountPct, formatMoney, getDiscountedPrice } from '@/lib/money';
import {
  firstAvailableSize,
  formatAvailablePiecesLabel,
  isItemSoldOut,
} from '@/lib/product-availability';
import type { RunwayLook, RunwayProduct } from '@/types/catalog';
import { RUNWAY_ID_BASE } from './runway-constants';


interface RunwayLookPanelProps {
  looks: RunwayLook[];
  products: Record<string, RunwayProduct>;
  panelTitle?: string;
  bundleTitle?: string;
  bundleDiscountPct?: number;
}

export function RunwayLookPanel({
  looks,
  products,
  panelTitle = 'In this look',
  bundleTitle = 'Complete the look',
  bundleDiscountPct = 10,
}: RunwayLookPanelProps) {
  const safeDiscount = Math.max(0, Math.min(80, bundleDiscountPct));
  const [selectedProdImages, setSelectedProdImages] = useState<Record<string, string>>({});
  const firstValidCount = looks[0]
    ? looks[0].pins.filter((pin) => {
        const prod = products[pin.productId];
        return Boolean(prod && !prod.archived);
      }).length
    : 0;

  const navigateToStorePiece = (
    e: React.MouseEvent<HTMLAnchorElement>,
    prod: RunwayProduct
  ) => {
    if (prod.url.startsWith('http')) return;
    e.preventDefault();
    const clean = prod.url.replace(/^#/, '').toLowerCase();
    const dept: StoreNavigateDetail['dept'] =
      clean === 'store-caps'
        ? 'caps'
        : clean === 'store-bags'
          ? 'bags'
          : clean === 'store-shoes'
            ? 'shoes'
            : 'clothing';
    window.dispatchEvent(
      new CustomEvent<StoreNavigateDetail>('linox:navigate-store', {
        detail: {
          dept,
          itemName: prod.name,
          imageUrl: prod.image,
          scroll: true,
        },
      })
    );
  };

  return (
    <div className="rw__panel">
      <div className="rw__panel-inner">
        <div className="rw__panel-head">
          <h3 className="rw__panel-title">{panelTitle}</h3>
          <span className="rw__label" data-rw-pieces>
            {firstValidCount === 0 ? 'Campaign' : `${firstValidCount} ${firstValidCount === 1 ? 'piece' : 'pieces'}`}
          </span>
        </div>

        {looks.map((look, i) => {
          const validPins = look.pins.filter((pin) => {
            const prod = products[pin.productId];
            return Boolean(prod && !prod.archived);
          });
          if (validPins.length === 0) {
            return (
              <div
                key={look.key}
                className={`rw__look-panel${i === 0 ? ' is-in' : ''}`}
                data-rw-panel={i}
                hidden={i !== 0}
              >
                <div className="rw__campaign">
                  <span className="rw__label">LINØX / THE STREET EDIT</span>
                  <h3>{look.name}</h3>
                  <p>{look.description}</p>
                  <a className="rw__cta" href="#store-clothing">Explore the collection <span aria-hidden="true">↗</span></a>
                </div>
                <span hidden data-rw-pieces-text>Campaign</span>
              </div>
            );
          }
          const pieceText = `${validPins.length} ${validPins.length === 1 ? 'piece' : 'pieces'}`;
          // Sold-out pieces can't be bought, so they don't count toward the bundle price.
          const rawTotal = validPins.reduce((sum, pin) => {
            const p = products[pin.productId];
            if (!p || isItemSoldOut(p)) return sum;
            return sum + getDiscountedPrice(p.price, p.discountPct);
          }, 0);
          const soldOutCount = validPins.filter((pin) => isItemSoldOut(products[pin.productId])).length;
          const buyableCount = validPins.length - soldOutCount;
          const activeDiscount = buyableCount >= 2 ? safeDiscount : 0;
          const discountedTotal = rawTotal * (1 - activeDiscount / 100);

          return (
            <div
              key={look.key}
              className={`rw__look-panel${i === 0 ? ' is-in' : ''}`}
              data-rw-panel={i}
              hidden={i !== 0}
            >
              <div className="rw__mhead">
                <span className="rw__mhead-title">{look.name}</span>
                <span className="rw__label">{pieceText}</span>
              </div>

              <ul className="rw__items" role="list">
                {validPins.map((pin, pIdx) => {
                  const n = pIdx + 1;
                  const prod = products[pin.productId];
                  const soldOut = isItemSoldOut(prod);
                  const discountPct = clampDiscountPct(prod.discountPct);
                  const hasDiscount = discountPct > 0 && prod.price > 0;
                  const effectivePrice = getDiscountedPrice(prod.price, discountPct);
                  const piecesLabel = formatAvailablePiecesLabel(prod.availablePieces, soldOut);
                  const defaultSize = firstAvailableSize(prod.sizes, prod);
                  const isExternal = prod.url.startsWith('http');
                  const showNewTag = Boolean(pin.isNew || prod.isNew);
                  const prodGallery = prod.images && prod.images.length > 1 ? prod.images : [];
                  const activeProdImg = selectedProdImages[`${look.key}-${prod.id}`] ?? prod.image;
                  const pickerId = `Picker-${RUNWAY_ID_BASE}-look_${look.key}-${n}`;
                  const radioName = `Opt-${RUNWAY_ID_BASE}-look_${look.key}-${n}-1`;
                  return (
                    <li
                      key={`${look.key}-${n}`}
                      className={`rw__item${soldOut ? ' is-soldout' : ''}`}
                      data-rw-card={n}
                      data-rw-soldout={soldOut ? '' : undefined}
                      style={{ '--i': n } as React.CSSProperties}
                      data-title={prod.name}
                    >
                      {showNewTag && (
                        <span className="rw__tag">
                          <span className="lx-tag lx-tag--sm lx-tag--new">New</span>
                        </span>
                      )}
                      <a
                        className="rw__media"
                        href={prod.url}
                        target={isExternal ? '_blank' : undefined}
                        rel={isExternal ? 'noopener noreferrer' : undefined}
                        tabIndex={-1}
                        aria-hidden="true"
                        onClick={(e) => navigateToStorePiece(e, prod)}
                      >
                        <img
                          src={activeProdImg}
                          width={prod.w}
                          height={prod.h}
                          loading="lazy"
                          decoding="async"
                          alt=""
                        />
                        {(soldOut || hasDiscount) && (
                          <span
                            className={`rw__media-badge${showNewTag ? ' has-new-tag' : ''}`}
                          >
                            {soldOut ? (
                              <span className="lx-tag lx-tag--sm lx-tag--soldout lx-tag--stamp">
                                Sold out
                              </span>
                            ) : (
                              <span className="lx-tag lx-tag--sm lx-tag--discount">
                                {discountPct}% off
                              </span>
                            )}
                          </span>
                        )}
                        <span className="rw__num">{n}</span>
                      </a>
                      <div className="rw__info">
                        <span className="rw__type">{prod.vendor}</span>
                        <a
                          className="rw__name"
                          href={prod.url}
                          target={isExternal ? '_blank' : undefined}
                          rel={isExternal ? 'noopener noreferrer' : undefined}
                          onClick={(e) => navigateToStorePiece(e, prod)}
                        >
                          {prod.name}
                        </a>
                        <span className="rw__price">
                          {hasDiscount ? (
                            <>
                              <strong className="rw__price-current">{formatMoney(effectivePrice)}</strong>
                              <s className="rw__price-orig">{prod.priceStr}</s>
                            </>
                          ) : (
                            <span>{prod.priceStr}</span>
                          )}
                          {soldOut && <span className="lx-tag lx-tag--sm lx-tag--soldout">Sold out</span>}
                          {!soldOut && piecesLabel && (
                            <span className="rw__pieces-tag">{piecesLabel}</span>
                          )}
                        </span>
                      </div>
                      <button
                        className="rw__add"
                        type="button"
                        data-rw-add
                        aria-expanded="false"
                        aria-controls={pickerId}
                        aria-label={soldOut ? `${prod.name} is sold out` : `Add to bag: ${prod.name}`}
                        disabled={soldOut}
                        data-added-label={`Added to bag: ${prod.name}`}
                      >
                        <svg
                          className="rw__add-plus"
                          width={20}
                          height={20}
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={1.3}
                          strokeLinecap="round"
                          aria-hidden="true"
                        >
                          <path d="M12 4v16M4 12h16" />
                        </svg>
                        <svg
                          className="rw__add-check"
                          width={20}
                          height={20}
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={1.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M4.5 12.5l5 5L19.5 7" />
                        </svg>
                        <svg
                          className="rw__add-spin"
                          width={18}
                          height={18}
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={1.5}
                          strokeLinecap="round"
                          aria-hidden="true"
                        >
                          <path d="M12 3a9 9 0 1 1-9 9" />
                        </svg>
                      </button>

                      <div
                        className="rw__picker"
                        id={pickerId}
                        data-rw-picker
                        data-rw-variants={JSON.stringify(
                          soldOut ? prod.variants.map((v) => ({ ...v, a: false })) : prod.variants
                        )}
                        hidden
                      >
                        <div className="rw__picker-head">
                          <div className="rw__picker-thumb">
                            <img
                              src={activeProdImg}
                              width={160}
                              height={prod.sh}
                              loading="lazy"
                              decoding="async"
                              alt=""
                            />
                          </div>
                          <div className="rw__picker-meta">
                            {hasDiscount && (
                              <span className="lx-tag lx-tag--sm lx-tag--discount" style={{ alignSelf: 'flex-start', marginBottom: 4 }}>
                                {discountPct}% off
                              </span>
                            )}
                            <span className="rw__picker-title">{prod.name}</span>
                            <span className="rw__picker-price">
                              {hasDiscount ? (
                                <>
                                  <strong className="rw__price-current">{formatMoney(effectivePrice)}</strong>{' '}
                                  <s className="rw__price-orig">{prod.priceStr}</s>
                                </>
                              ) : (
                                prod.priceStr
                              )}
                            </span>
                          </div>
                          <button
                            className="rw__picker-close"
                            type="button"
                            data-rw-pick-close
                            aria-label="Close size picker"
                          >
                            <svg
                              width={16}
                              height={16}
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth={1.5}
                              strokeLinecap="round"
                              aria-hidden="true"
                            >
                              <path d="M5 5l14 14M19 5L5 19" />
                            </svg>
                          </button>
                        </div>
                        {prodGallery.length > 1 && (
                          <div className="rw__picker-gallery" role="group" aria-label={`Photos of ${prod.name}`}>
                            {prodGallery.map((imgUrl, gIdx) => {
                              const isActive = activeProdImg === imgUrl;
                              return (
                                <button
                                  key={`${prod.id}-g-${gIdx}`}
                                  type="button"
                                  className={`rw__picker-gthumb${isActive ? ' is-on' : ''}`}
                                  aria-label={`View photo ${gIdx + 1}`}
                                  aria-pressed={isActive}
                                  onClick={() =>
                                    setSelectedProdImages((prev) => ({
                                      ...prev,
                                      [`${look.key}-${prod.id}`]: imgUrl,
                                    }))
                                  }
                                >
                                  <img src={imgUrl} alt="" loading="lazy" />
                                </button>
                              );
                            })}
                          </div>
                        )}
                        <fieldset className="rw__opt">
                          <legend className="rw__opt-name">{prod.legend}</legend>
                          <div className="rw__pills">
                            {prod.sizes.map((sz) => (
                              <label className="rw__pill" key={sz}>
                                <input
                                  type="radio"
                                  name={radioName}
                                  value={sz}
                                  data-rw-option="0"
                                  defaultChecked={sz === defaultSize}
                                />
                                <span className="rw__pill-label">{sz}</span>
                              </label>
                            ))}
                          </div>
                        </fieldset>
                        <button className="rw__confirm" type="button" data-rw-confirm>
                          <span data-rw-confirm-label data-add="Add to bag">
                            Add to bag
                          </span>
                          <span className="rw__sr"> — {prod.name}</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="rw__bundle">
                <p className="rw__msg" data-rw-msg role="status" aria-live="polite" hidden />
                <div className="rw__bundle-row">
                  <div className="rw__bundle-copy">
                    <span className="rw__bundle-title">{bundleTitle}</span>
                    <span className="rw__bundle-note">
                      {buyableCount === 0
                        ? 'Every piece in this look is sold out'
                        : <>
                            Bundle {soldOutCount > 0 ? 'the' : 'all'} {buyableCount}{' '}
                            {safeDiscount > 0 && activeDiscount > 0 ? `and save ${activeDiscount}%` : 'pieces'}
                            {soldOutCount > 0 && ` · ${soldOutCount} sold out`}
                          </>}
                    </span>
                  </div>
                  <div className="rw__bundle-price">
                    {activeDiscount > 0 && <s>{formatMoney(rawTotal)}</s>}
                    <strong>{formatMoney(discountedTotal)}</strong>
                  </div>
                </div>
                <button
                  className="rw__cta"
                  type="button"
                  data-rw-all
                  disabled={buyableCount === 0}
                >
                  <span className="rw__cta-add">Add full look to bag</span>
                  <span className="rw__cta-m">
                    Add full look — {formatMoney(discountedTotal)}
                  </span>
                  <span className="rw__cta-done">Full look in your bag</span>
                  <svg
                    className="rw__cta-arrow"
                    width={22}
                    height={12}
                    viewBox="0 0 26 14"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M1 7h24M19 1l6 6-6 6" />
                  </svg>
                  <svg
                    className="rw__cta-spin"
                    width={16}
                    height={16}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.8}
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="M12 3a9 9 0 1 1-9 9" />
                  </svg>
                </button>
              </div>
              <span hidden data-rw-pieces-text>
                {pieceText}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
