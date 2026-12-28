'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { RailDetailModal } from '@/components/rail/RailDetailModal';
import { useStylingBag } from '@/context/StylingBagContext';
import { resolveGarmentGallery } from '@/lib/collection-gallery';
import { clampDiscountPct, formatMoney, getDiscountedPrice } from '@/lib/money';
import {
  firstAvailableSize,
  formatAvailablePiecesLabel,
  isItemSoldOut,
  isSizeAvailableForItem,
} from '@/lib/product-availability';
import {
  buildStoreBagLine,
  splitProductRef,
  storeProductColorways,
  storeProductImage,
  storeProductPrice,
  storeProductSizes,
  type StoreProduct,
} from '@/lib/store-products';
import type { HomePoliciesConfig } from '@/types/homepage';

interface ProductPopupContextValue {
  /**
   * Open the single-product popup. Pass the refs shown beside it (such as the other
   * pieces in a look) to let shoppers step between them.
   */
  openProduct: (ref: string, siblings?: readonly string[]) => void;
}

const ProductPopupContext = createContext<ProductPopupContextValue | null>(null);

export function useProductPopup(): ProductPopupContextValue {
  const ctx = useContext(ProductPopupContext);
  if (!ctx) throw new Error('useProductPopup must be used inside ProductPopupProvider');
  return ctx;
}

interface ProductPopupProviderProps {
  /** Products this page can open. Refs outside this list are ignored. */
  products: readonly StoreProduct[];
  policies?: HomePoliciesConfig;
  children: React.ReactNode;
}

/** Wrap a page in this, inside StylingBagProvider, to open any of its products from anywhere. */
export function ProductPopupProvider({ products, policies, children }: ProductPopupProviderProps) {
  const [shown, setShown] = useState<{ refs: readonly string[]; index: number } | null>(null);
  const byRef = useMemo(() => new Map(products.map((p) => [p.ref, p])), [products]);

  const openProduct = useCallback(
    (ref: string, siblings: readonly string[] = [ref]) => {
      const refs = siblings.filter((r) => byRef.has(splitProductRef(r).productRef));
      const index = refs.indexOf(ref);
      if (index >= 0) setShown({ refs, index });
    },
    [byRef]
  );
  const value = useMemo(() => ({ openProduct }), [openProduct]);

  const activeRef = shown?.refs[shown.index];
  const product = activeRef ? byRef.get(splitProductRef(activeRef).productRef) : undefined;

  return (
    <ProductPopupContext.Provider value={value}>
      {children}
      {shown && activeRef && product && (
        <ProductPopupDialog
          label={product.item.name}
          onClose={() => setShown(null)}
          onStep={
            shown.refs.length > 1
              ? (delta) =>
                  setShown({
                    refs: shown.refs,
                    index: (shown.index + delta + shown.refs.length) % shown.refs.length,
                  })
              : undefined
          }
        >
          {(controls) => (
            <ProductDetail
              key={activeRef}
              product={product}
              initialColorway={splitProductRef(activeRef).colorwayKey}
              policies={policies}
              positionLabel={
                shown.refs.length > 1 ? `${shown.index + 1} / ${shown.refs.length}` : undefined
              }
              {...controls}
            />
          )}
        </ProductPopupDialog>
      )}
    </ProductPopupContext.Provider>
  );
}

interface DialogControls {
  onClose: () => void;
  onStep?: (delta: 1 | -1) => void;
}

function ProductPopupDialog({
  label,
  onClose,
  onStep,
  children,
}: DialogControls & {
  label: string;
  children: (controls: DialogControls) => React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  // Always close through the native dialog: it returns focus to the opener, then fires onClose.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="arrivals-modal product-popup oc-section is-open"
      aria-label={label}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') onStep?.(1);
        if (e.key === 'ArrowLeft') onStep?.(-1);
      }}
    >
      {children({ onClose: () => dialogRef.current?.close(), onStep })}
    </dialog>
  );
}

/** Items without named colours show no colour tags. */
const NO_COLORWAYS = [{ key: 'black', label: '' }];

function ProductDetail({
  product,
  initialColorway,
  policies,
  positionLabel,
  onClose,
  onStep,
}: DialogControls & {
  product: StoreProduct;
  initialColorway?: string;
  policies?: HomePoliciesConfig;
  positionLabel?: string;
}) {
  const { addItems, addRailItem } = useStylingBag();
  const colorways = storeProductColorways(product);
  const [colorwayKey, setColorwayKey] = useState(initialColorway);
  const [size, setSize] = useState('M');
  const [status, setStatus] = useState('');

  const { item } = product;
  const colorway = colorways.find((c) => c.key === colorwayKey) ?? colorways[0];
  const sizes = storeProductSizes(product);
  const selectedSize = firstAvailableSize(sizes, item, size);
  const soldOut = isItemSoldOut(item);
  const price = storeProductPrice(product);
  const discountPct = clampDiscountPct(item.discountPct);
  const hasDiscount = discountPct > 0 && price > 0;
  const imageUrl = storeProductImage(product);

  const addToBag = async () => {
    const line = buildStoreBagLine(product, selectedSize, colorway?.key);
    try {
      if (!line) throw new Error('This size is not available.');
      if (line.type === 'variant') await addItems([{ id: line.id }]);
      else addRailItem(line.payload);
      setStatus('Added to your bag.');
    } catch {
      setStatus('This size could not be added. Choose another and try again.');
    }
  };

  return (
    <RailDetailModal
      instanceId="product"
      policies={policies}
      standaloneDetail={{
        name: item.name,
        imageUrl: colorway?.imageUrl ?? imageUrl,
        images: resolveGarmentGallery(
          product.kind === 'runway' ? { imageUrl, images: product.item.images } : product.item,
          colorway?.key
        ),
        isNew: Boolean(item.isNew),
        priceStr: formatMoney(getDiscountedPrice(price, discountPct)),
        originalPriceStr: hasDiscount ? formatMoney(price) : undefined,
        discountPct: hasDiscount ? discountPct : undefined,
        availablePiecesLabel: formatAvailablePiecesLabel(item.availablePieces, soldOut) ?? undefined,
        blendMultiply: product.kind === 'shelf' && Boolean(product.item.blendMultiply),
      }}
      shelfDetailItem={null}
      sizes={sizes}
      disabledSizes={sizes.filter((sz) => !isSizeAvailableForItem(sz, item))}
      selectedSize={selectedSize}
      colorway={colorway?.key ?? NO_COLORWAYS[0].key}
      colorways={colorways.length > 0 ? colorways : NO_COLORWAYS}
      soldOut={soldOut}
      status={status}
      shelfIndexLabel={positionLabel}
      onSelectSize={(next) => {
        setSize(next);
        setStatus('');
      }}
      onSelectColorway={(next) => {
        setColorwayKey(next);
        setStatus('');
      }}
      onShelfPrev={onStep && (() => onStep(-1))}
      onShelfNext={onStep && (() => onStep(1))}
      onShelfClose={onClose}
      onAddDetailToBag={() => void addToBag()}
    />
  );
}
