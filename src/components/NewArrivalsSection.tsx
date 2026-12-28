'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clampDiscountPct, formatMoney, getDiscountedPrice } from '@/lib/money';
import {
  firstAvailableSize,
  formatAvailablePiecesLabel,
  isItemSoldOut,
  isSizeAvailableForItem,
} from '@/lib/product-availability';
import type { RunwayProduct } from '@/types/catalog';
import type { HomePoliciesConfig } from '@/types/homepage';
import { useStylingBag } from '@/context/StylingBagContext';
import { RailDetailModal } from './rail/RailDetailModal';
import {
  arrivalHasAlpha,
  arrivalImage,
  arrivalOptionImage,
  arrivalOptionProductId,
  resolveArrivals,
} from '@/lib/new-arrivals';
import { getSimilarArrivalItems } from '@/lib/similar-clothes';

const PAPER_MASK = Array.from({ length: 256 }, (_, value) => value >= 218 && value <= 237 ? '0' : '1').join(' ');

export function NewArrivalsSection({
  products,
  deletedProductIds,
  policies,
}: {
  products: Record<string, RunwayProduct>;
  deletedProductIds?: readonly string[];
  policies?: HomePoliciesConfig;
}) {
  const visibleArrivals = useMemo(
    () => resolveArrivals(products, deletedProductIds),
    [products, deletedProductIds]
  );

  const count = visibleArrivals.length;
  const step = count > 0 ? (2 * Math.PI) / count : 1;
  const wrap = useCallback(
    (index: number) => (count > 0 ? ((index % count) + count) % count : 0),
    [count]
  );

  const [active, setActive] = useState(0);
  const [angle, setAngle] = useState(0);
  const [size, setSize] = useState('M');
  const [status, setStatus] = useState('');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(false);
  const [inView, setInView] = useState(false);
  const [interacting, setInteracting] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const angleRef = useRef(0);
  const targetRef = useRef(0);
  const frameRef = useRef(0);
  const dragRef = useRef<{ id: number; startX: number; angle: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const { addItems } = useStylingBag();

  const safeActive = count > 0 ? Math.min(active, count - 1) : 0;
  const item = visibleArrivals[safeActive];
  const product = item ? products[arrivalOptionProductId(item)] : undefined;
  const familyOptions = item
    ? visibleArrivals.filter((option) => option.family === item.family)
    : [];
  const itemSizes = product?.sizes ?? ['S', 'M', 'L', 'XL'];
  const effectiveSize = firstAvailableSize(itemSizes, product, size);
  const selectedVariant = product?.variants.find((variant) => variant.o[0] === effectiveSize);
  const productSoldOut = isItemSoldOut(product);
  const available = Boolean(selectedVariant?.a && !productSoldOut);
  const discountPct = clampDiscountPct(product?.discountPct);
  const basePrice = product?.price ?? 0;
  const hasDiscount = discountPct > 0 && basePrice > 0;
  const effectivePriceStr = product
    ? formatMoney(getDiscountedPrice(basePrice, discountPct))
    : '₦0';
  const piecesLabel = formatAvailablePiecesLabel(product?.availablePieces, productSoldOut);
  const disabledSizes = useMemo(
    () => itemSizes.filter((sz) => !isSizeAvailableForItem(sz, product)),
    [itemSizes, product]
  );

  const similarArrivals = useMemo(
    () =>
      open && count > 1
        ? getSimilarArrivalItems({
            arrivals: visibleArrivals,
            products,
            activeIndex: safeActive,
            limit: 4,
          })
        : [],
    [open, count, visibleArrivals, products, safeActive]
  );

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener('change', update);
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: .25 });
    if (sectionRef.current) observer.observe(sectionRef.current);
    return () => { media.removeEventListener('change', update); observer.disconnect(); cancelAnimationFrame(frameRef.current); };
  }, []);

  const rotateTo = useCallback((next: number) => {
    targetRef.current = next;
    cancelAnimationFrame(frameRef.current);
    const tick = () => {
      const distance = targetRef.current - angleRef.current;
      angleRef.current = reducedMotion || Math.abs(distance) < .001 ? targetRef.current : angleRef.current + distance * .12;
      setAngle(angleRef.current);
      if (Math.abs(targetRef.current - angleRef.current) > .001) frameRef.current = requestAnimationFrame(tick);
    };
    tick();
  }, [reducedMotion]);

  const select = useCallback((index: number) => {
    if (count === 0) return;
    const next = wrap(index);
    setActive(next);
    setStatus('');
    const nextProduct = products[arrivalOptionProductId(visibleArrivals[next])];
    if (nextProduct) {
      setSize(firstAvailableSize(nextProduct.sizes, nextProduct, size));
    }
    const currentIndex = -targetRef.current / step;
    let difference = next - wrap(Math.round(currentIndex));
    if (difference > count / 2) difference -= count;
    if (difference < -count / 2) difference += count;
    rotateTo(targetRef.current - difference * step);
  }, [count, wrap, products, visibleArrivals, size, step, rotateTo]);

  // Advance one position while visible; interaction and the product popup pause the orbit.
  useEffect(() => {
    if (!inView || interacting || open || reducedMotion || count <= 1) return;
    const timer = setTimeout(() => select(safeActive + 1), 5000);
    return () => clearTimeout(timer);
  }, [safeActive, inView, interacting, open, reducedMotion, count, select]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [open]);

  const addSet = async () => {
    if (!selectedVariant || !available || adding) return;
    setAdding(true);
    setStatus('');
    try {
      await addItems([{ id: selectedVariant.id, quantity: 1 }]);
      setStatus('Set added to your bag.');
    } catch {
      setStatus('Unable to add this set. Please try again.');
    } finally {
      setAdding(false);
    }
  };

  if (count === 0 || !item) return null;

  return (
    <section className="arrivals" id="new-arrivals" aria-labelledby="arrivals-title" ref={sectionRef}>
      {/* Remove the PDF's narrow pale-paper tone at render time; keep its garment pixels. */}
      <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
        <defs><filter id="arrival-paper-key" colorInterpolationFilters="sRGB">
          <feColorMatrix in="SourceGraphic" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  .3333 .3333 .3333 0 0" />
          <feComponentTransfer result="paperMask"><feFuncA type="discrete" tableValues={PAPER_MASK} /></feComponentTransfer>
          <feComposite in="SourceGraphic" in2="paperMask" operator="in" />
        </filter></defs>
      </svg>
      <header className="arrivals__heading">
        <h2 id="arrivals-title">New arrivals</h2>
        <div className="arrivals__counter" aria-live="off">
          <span>{String(safeActive + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}</span>
        </div>
      </header>
      <div
        className="arrivals__universe"
        role="region"
        aria-roledescription="carousel"
        aria-label="New arrivals — drag to rotate, or use left and right arrow keys"
        tabIndex={0}
        onMouseEnter={() => setInteracting(true)}
        onMouseLeave={() => setInteracting(false)}
        onFocusCapture={() => setInteracting(true)}
        onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setInteracting(false); }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            event.preventDefault();
            event.stopPropagation();
            select(safeActive + (event.key === 'ArrowRight' ? 1 : -1));
          }
        }}
        onPointerDown={(event) => {
          if (event.pointerType === 'mouse' && event.button !== 0) return;
          cancelAnimationFrame(frameRef.current);
          suppressClickRef.current = false;
          dragRef.current = { id: event.pointerId, startX: event.clientX, angle: angleRef.current, moved: false };
          setInteracting(true);
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag || drag.id !== event.pointerId) return;
          const delta = event.clientX - drag.startX;
          if (!drag.moved && Math.abs(delta) < 8) return;
          drag.moved = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          angleRef.current = drag.angle + delta * .006;
          targetRef.current = angleRef.current;
          setAngle(angleRef.current);
          setActive(wrap(Math.round(-angleRef.current / step)));
        }}
        onPointerUp={(event) => {
          const drag = dragRef.current;
          if (!drag || drag.id !== event.pointerId) return;
          dragRef.current = null;
          if (drag.moved) {
            suppressClickRef.current = true;
            const index = Math.round(-angleRef.current / step);
            setActive(wrap(index));
            rotateTo(-index * step);
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          setInteracting(false);
        }}
        onPointerCancel={() => { dragRef.current = null; rotateTo(-Math.round(-angleRef.current / step) * step); setInteracting(false); }}
        onClickCapture={(event) => {
          if (suppressClickRef.current) { event.preventDefault(); event.stopPropagation(); suppressClickRef.current = false; }
        }}
      >
        <div className="arrivals__orbit">
          {visibleArrivals.map((option, index) => {
            const theta = angle + index * step;
            const depth = (Math.cos(theta) + 1) / 2;
            return (
              <button
                key={option.key}
                className={`arrivals__piece arrivals__piece--${option.productId ? 'added' : option.family}${arrivalHasAlpha(option.key) ? ' is-cutout' : ''}${safeActive === index ? ' is-selected' : ''}`}
                style={{ left: `${50 + Math.sin(theta) * 40}%`, top: `${15 + depth * 43}%`, transform: `translate(-50%, -50%) scale(${.25 + Math.pow(depth, 4) * .75})`, zIndex: Math.round(depth * 100) }}
                aria-label={`Inspect ${[option.name, option.color].filter(Boolean).join(' — ')}`}
                aria-haspopup="dialog"
                onClick={() => { select(index); setOpen(true); }}
                type="button"
              >
                {(() => {
                  const p = products[arrivalOptionProductId(option)];
                  const pSoldOut = p ? isItemSoldOut(p) : false;
                  const pDiscount = clampDiscountPct(p?.discountPct);
                  const pHasDiscount = pDiscount > 0 && (p?.price ?? 0) > 0;
                  if (!pSoldOut && !pHasDiscount && !p?.isNew) return null;
                  return (
                    <span className="arrivals__badges">
                      {pSoldOut ? (
                        <span className="lx-tag lx-tag--sm lx-tag--soldout lx-tag--stamp">
                          Sold out
                        </span>
                      ) : (
                        pHasDiscount && (
                          <span className="lx-tag lx-tag--sm lx-tag--discount">
                            {pDiscount}% off
                          </span>
                        )
                      )}
                      {p?.isNew && (
                        <span className="lx-tag lx-tag--sm lx-tag--new">New</span>
                      )}
                    </span>
                  );
                })()}
                <img src={arrivalOptionImage(option)} alt="" width={355} height={option.family === 'short' || option.productId ? 530 : option.family === 'long' ? 680 : 950} loading="lazy" draggable={false} />
              </button>
            );
          })}
        </div>
        <div className="arrivals__controls">
          <button type="button" className="arrivals__caption" aria-haspopup="dialog" onClick={() => setOpen(true)}>
            {(productSoldOut || hasDiscount || product?.isNew) && (
              <span className="lx-tag-row">
                {productSoldOut ? (
                  <span className="lx-tag lx-tag--sm lx-tag--soldout">Sold out</span>
                ) : (
                  hasDiscount && (
                    <span className="lx-tag lx-tag--sm lx-tag--discount">
                      {discountPct}% off
                    </span>
                  )
                )}
                {product?.isNew && (
                  <span className="lx-tag lx-tag--sm lx-tag--new">New</span>
                )}
              </span>
            )}
            <span>{item.name}</span>
            <span className="arrivals__price">
              <strong className="oc-price-current">{effectivePriceStr}</strong>
              {hasDiscount && (
                <>
                  {' '}
                  <s className="oc-price-orig">{product?.priceStr}</s>
                </>
              )}
            </span>
          </button>
          <div className="arrivals__arrows">
            <button type="button" className="arrivals__arrow arrivals__arrow--prev" aria-label="Previous arrival" onClick={() => select(safeActive - 1)}>←</button>
            <button type="button" className="arrivals__arrow arrivals__arrow--next" aria-label="Next arrival" onClick={() => select(safeActive + 1)}>→</button>
          </div>
        </div>
      </div>
      <dialog ref={dialogRef} className="arrivals-modal oc-section is-open" aria-label={[item.name, item.color].filter(Boolean).join(' — ')} onCancel={() => setOpen(false)} onClose={() => setOpen(false)}>
        {open && <RailDetailModal
          instanceId="arrival"
          policies={policies}
          standaloneDetail={{
            name: item.name,
            imageUrl: arrivalOptionImage(item),
            images:
              product?.images && product.images.length > 1
                ? product.images
                : item.productId
                  ? [arrivalOptionImage(item)]
                  : [arrivalImage(item.key), arrivalImage(item.key, 'back')],
            isNew: Boolean(product?.isNew),
            priceStr: effectivePriceStr,
            originalPriceStr: hasDiscount ? product?.priceStr : undefined,
            discountPct: hasDiscount ? discountPct : undefined,
            availablePiecesLabel: piecesLabel ?? undefined,
            blendMultiply: false,
          }}
          shelfDetailItem={null}
          sizes={itemSizes}
          disabledSizes={disabledSizes}
          selectedSize={effectiveSize}
          colorway={item.key}
          colorways={familyOptions.map((option) => ({ key: option.key, label: option.color, swatch: option.swatch }))}
          soldOut={!available}
          adding={adding}
          status={status}
          shelfIndexLabel={`${String(safeActive + 1).padStart(2, '0')} / ${String(count).padStart(2, '0')}`}
          similarItems={similarArrivals}
          onSelectSimilar={(rec) => {
            if (rec.target.kind === 'arrival') select(rec.target.index);
          }}
          onSelectSize={setSize}
          onSelectColorway={(key) => { const index = visibleArrivals.findIndex((option) => option.key === key); if (index >= 0) select(index); }}
          onShelfPrev={() => select(safeActive - 1)}
          onShelfNext={() => select(safeActive + 1)}
          onShelfClose={() => setOpen(false)}
          onAddDetailToBag={() => { void addSet(); }}
        />}
      </dialog>
    </section>
  );
}
