'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RunwayProduct } from '@/types/catalog';
import { useStylingBag } from '@/context/StylingBagContext';
import { RailDetailModal } from './rail/RailDetailModal';
import { NEW_ARRIVALS, arrivalHasAlpha, arrivalImage, arrivalProductId } from '@/lib/new-arrivals';
import { getSimilarArrivalItems } from '@/lib/similar-clothes';

const STEP = 2 * Math.PI / NEW_ARRIVALS.length;
const PAPER_MASK = Array.from({ length: 256 }, (_, value) => value >= 218 && value <= 237 ? '0' : '1').join(' ');
const wrap = (index: number) => ((index % NEW_ARRIVALS.length) + NEW_ARRIVALS.length) % NEW_ARRIVALS.length;

export function NewArrivalsSection({ products }: { products: Record<string, RunwayProduct> }) {
  const [active, setActive] = useState(0);
  const [angle, setAngle] = useState(0);
  const [face, setFace] = useState<'front' | 'back'>('front');
  const [size, setSize] = useState('M');
  const [status, setStatus] = useState('');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(false);
  const [inView, setInView] = useState(false);
  const [paused, setPaused] = useState(false);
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
  const item = NEW_ARRIVALS[active];
  const product = products[arrivalProductId(item.key)];
  const familyOptions = NEW_ARRIVALS.filter((option) => option.family === item.family);
  const selectedVariant = product?.variants.find((variant) => variant.o[0] === size);
  const available = Boolean(selectedVariant?.a && !product?.soldOut);
  const similarArrivals = useMemo(
    () =>
      open
        ? getSimilarArrivalItems({
            arrivals: NEW_ARRIVALS,
            products,
            activeIndex: active,
            limit: 4,
          })
        : [],
    [open, products, active]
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
    const next = wrap(index);
    setActive(next);
    setFace('front');
    setStatus('');
    const nextProduct = products[arrivalProductId(NEW_ARRIVALS[next].key)];
    if (nextProduct && !nextProduct.sizes.includes(size)) setSize(nextProduct.sizes[0]);
    const currentIndex = -targetRef.current / STEP;
    let difference = next - wrap(Math.round(currentIndex));
    if (difference > NEW_ARRIVALS.length / 2) difference -= NEW_ARRIVALS.length;
    if (difference < -NEW_ARRIVALS.length / 2) difference += NEW_ARRIVALS.length;
    rotateTo(targetRef.current - difference * STEP);
  }, [rotateTo, products, size]);

  // Advance one position while visible; interaction and the product popup pause the orbit.
  useEffect(() => {
    if (!inView || paused || interacting || open || reducedMotion) return;
    const timer = setTimeout(() => select(active + 1), 5000);
    return () => clearTimeout(timer);
  }, [active, inView, paused, interacting, open, reducedMotion, select]);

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
          <span>{String(active + 1).padStart(2, '0')} / {String(NEW_ARRIVALS.length).padStart(2, '0')}</span>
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
            select(active + (event.key === 'ArrowRight' ? 1 : -1));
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
          setActive(wrap(Math.round(-angleRef.current / STEP)));
        }}
        onPointerUp={(event) => {
          const drag = dragRef.current;
          if (!drag || drag.id !== event.pointerId) return;
          dragRef.current = null;
          if (drag.moved) {
            suppressClickRef.current = true;
            const index = Math.round(-angleRef.current / STEP);
            setActive(wrap(index));
            setFace('front');
            rotateTo(-index * STEP);
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          setInteracting(false);
        }}
        onPointerCancel={() => { dragRef.current = null; rotateTo(-Math.round(-angleRef.current / STEP) * STEP); setInteracting(false); }}
        onClickCapture={(event) => {
          if (suppressClickRef.current) { event.preventDefault(); event.stopPropagation(); suppressClickRef.current = false; }
        }}
      >
        <div className="arrivals__orbit">
          {NEW_ARRIVALS.map((option, index) => {
            const theta = angle + index * STEP;
            const depth = (Math.cos(theta) + 1) / 2;
            return (
              <button
                key={option.key}
                className={`arrivals__piece arrivals__piece--${option.family}${arrivalHasAlpha(option.key) ? ' is-cutout' : ''}${active === index ? ' is-selected' : ''}`}
                style={{ left: `${50 + Math.sin(theta) * 40}%`, top: `${15 + depth * 43}%`, transform: `translate(-50%, -50%) scale(${.25 + Math.pow(depth, 4) * .75})`, zIndex: Math.round(depth * 100) }}
                aria-label={`Inspect ${option.name} — ${option.color}`}
                aria-haspopup="dialog"
                onClick={() => { select(index); setOpen(true); }}
                type="button"
              >
                <img src={arrivalImage(option.key)} alt="" width={355} height={option.family === 'short' ? 530 : option.family === 'long' ? 680 : 950} loading="lazy" draggable={false} />
              </button>
            );
          })}
        </div>
        <div className="arrivals__controls">
          <button type="button" className="arrivals__caption" aria-haspopup="dialog" onClick={() => setOpen(true)}>
            <span>{item.name}</span><span>{product?.priceStr ?? '₦0'}</span>
          </button>
          <div className="arrivals__arrows">
            <button type="button" className="arrivals__arrow arrivals__arrow--prev" aria-label="Previous arrival" onClick={() => select(active - 1)}>←</button>
            <button type="button" className="arrivals__arrow arrivals__arrow--next" aria-label="Next arrival" onClick={() => select(active + 1)}>→</button>
          </div>
        </div>
      </div>
      <div className="arrivals__motion"><button type="button" aria-pressed={paused} onClick={() => setPaused(!paused)}>{paused ? 'Resume rotation' : 'Pause rotation'}</button><span>Drag to explore · Tap a set to inspect</span></div>
      <dialog ref={dialogRef} className="arrivals-modal oc-section is-open" aria-label={`${item.name} — ${item.color}`} onCancel={() => setOpen(false)} onClose={() => setOpen(false)}>
        {open && <RailDetailModal
          instanceId="arrival"
          standaloneDetail={{ name: item.name, imageUrl: arrivalImage(item.key, face), priceStr: product?.priceStr ?? '₦0', blendMultiply: false }}
          shelfDetailItem={null}
          sizes={product?.sizes ?? ['S', 'M', 'L', 'XL']}
          selectedSize={size}
          colorway={item.key}
          colorways={familyOptions.map((option) => ({ key: option.key, label: option.color, swatch: option.swatch }))}
          hasDedicatedBackImage
          viewFace={face}
          soldOut={!available}
          adding={adding}
          status={status}
          shelfIndexLabel={`${String(active + 1).padStart(2, '0')} / 07`}
          similarItems={similarArrivals}
          onSelectSimilar={(rec) => {
            if (rec.target.kind === 'arrival') select(rec.target.index);
          }}
          onSelectSize={setSize}
          onSelectColorway={(key) => { const index = NEW_ARRIVALS.findIndex((option) => option.key === key); if (index >= 0) select(index); }}
          onSelectFace={setFace}
          onShelfPrev={() => select(active - 1)}
          onShelfNext={() => select(active + 1)}
          onShelfClose={() => setOpen(false)}
          onAddDetailToBag={() => { void addSet(); }}
        />}
      </dialog>
    </section>
  );
}
