'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  SHELF_DEPT_SIZES,
  STORE_DEPARTMENTS,
  type ShelfProduct,
} from '@/components/rail/rail-store-data';
import type { ShelfDept } from '@/lib/admin-products';
import { parseNairaPrice } from '@/lib/catalog-price-sync';
import { clampDiscountPct, formatMoney, getDiscountedPrice } from '@/lib/money';
import { ADMIN_PIECE_TYPE } from '@/lib/new-arrivals';
import {
  detectSizeScalePreset,
  DISCOUNT_PRESETS,
  MAX_AVAILABLE_PIECES,
  normalizeAvailablePieces,
  normalizeAvailableSizes,
  normalizeCustomSizeToken,
  QUICK_ADD_SIZES,
  SIZE_SCALE_PRESETS,
  type SizeScalePresetKey,
} from '@/lib/product-availability';
import {
  DEFAULT_PLACEMENTS,
  PLACEMENT_GROUPS,
  placementUrl,
  togglePlacement,
} from '@/lib/product-placement';
import { isUploadedPhoto } from '@/lib/rail-hanger';
import type { ProductPlacement, RailCategoryKey, RailItem, RunwayProduct } from '@/types/catalog';
import type { Notify } from './use-image-upload';

const MAX_PHOTOS = 12;
const MAX_SIZES = 16;

const RAIL_CAT_OPTIONS: readonly { key: RailCategoryKey; label: string }[] = [
  { key: 'shirts', label: 'Shirts' },
  { key: 'trousers', label: 'Trousers' },
  { key: 'jorts', label: 'Jorts' },
  { key: 'hoodies', label: 'Hoodies' },
  { key: 'tracksuits', label: 'Tracksuits' },
  { key: 'outerwear', label: 'Outerwear' },
];

const LINK_OPTIONS = [
  { label: 'Clothing', value: '#store-clothing' },
  { label: 'Caps', value: '#store-caps' },
  { label: 'New Arrivals', value: '#new-arrivals' },
] as const;

export type ProductEditorTarget =
  | { mode: 'create'; source: 'runway'; places: ProductPlacement[] }
  | { mode: 'create'; source: 'shelf'; dept: ShelfDept }
  | { mode: 'edit'; source: 'runway'; product: RunwayProduct }
  | { mode: 'edit'; source: 'rail'; origCat: RailCategoryKey; idx: number; item: RailItem }
  | { mode: 'edit'; source: 'shelf'; dept: ShelfDept; idx: number; item: ShelfProduct };

interface ProductEditorModalProps {
  target: ProductEditorTarget;
  existingRunwayProducts: Record<string, RunwayProduct>;
  /** Other unpublished edits exist, so publishing from here sends those too. */
  hasOtherChanges: boolean;
  publishing: boolean;
  onUploadFile: (file: File, bucket: 'products' | 'shelf') => Promise<string | null>;
  onSaveRail: (
    cat: RailCategoryKey,
    item: RailItem,
    editRef: { origCat: RailCategoryKey; idx: number },
    publish: boolean
  ) => void;
  onSaveShelf: (
    dept: ShelfDept,
    item: ShelfProduct,
    editIdx: number | undefined,
    publish: boolean
  ) => void;
  onSaveRunway: (product: RunwayProduct, publish: boolean) => void;
  onClose: () => void;
  onNotify: Notify;
}

type StockMode = 'in' | 'count' | 'out';

interface ProductForm {
  name: string;
  price: string;
  discountPct: number;
  stock: StockMode;
  pieces: string;
  isNew: boolean;
  images: string[];
  /** Sizes offered to pick from; `sizes` are the ones sold, in this order. */
  sizeChoices: string[];
  sizes: string[];
  sizeLegend: string;
  /** Sizes sold but out of stock right now. */
  offSizes: string[];
  railCat: RailCategoryKey;
  shelfSubCat: string;
  shelfStory: string;
  vendor: string;
  destUrl: string;
  drawHanger: boolean;
  showIn: ProductPlacement[];
}

function dedupe(values: readonly (string | undefined)[], max: number): string[] {
  const clean = values.map((v) => v?.trim()).filter((v): v is string => Boolean(v));
  return Array.from(new Set(clean)).slice(0, max);
}

function sizeChoicesFor(sizes: readonly string[]): string[] {
  const isLettered = sizes.some((size) => (QUICK_ADD_SIZES as readonly string[]).includes(size));
  return dedupe([...(isLettered ? QUICK_ADD_SIZES : []), ...sizes], 32);
}

/** Caps only come in cap sizes; anything else starts on S to XL. */
function defaultSizesFor(places: readonly ProductPlacement[]): string[] {
  const wearable = places.filter((place) => place !== 'new-arrivals');
  const isCap = wearable.length > 0 && wearable.every((place) => place.startsWith('caps:'));
  return isCap ? [...SHELF_DEPT_SIZES.caps] : ['S', 'M', 'L', 'XL'];
}

function shelfSubCats(dept: ShelfDept) {
  const meta = STORE_DEPARTMENTS.find((entry) => entry.key === dept);
  return (meta?.subTabs ?? []).filter((tab) => tab.key !== 'all');
}

function initialForm(target: ProductEditorTarget): ProductForm {
  const base = {
    railCat: 'shirts' as RailCategoryKey,
    shelfSubCat: 'archive',
    shelfStory: '',
    vendor: 'LINØX | DROP 02',
    destUrl: '#store-clothing',
    drawHanger: true,
    showIn: [...DEFAULT_PLACEMENTS],
    sizeLegend: 'Size',
  };

  if (target.mode === 'create') {
    const isShelf = target.source === 'shelf';
    const sizes = isShelf ? [...SHELF_DEPT_SIZES[target.dept]] : defaultSizesFor(target.places);
    return {
      ...base,
      name: '',
      price: '',
      discountPct: 0,
      stock: 'in',
      pieces: '',
      isNew: true,
      images: [],
      sizes,
      sizeChoices: sizeChoicesFor(sizes),
      offSizes: [],
      ...(isShelf
        ? {
            shelfSubCat: shelfSubCats(target.dept)[0]?.key ?? 'archive',
            sizeLegend: target.dept === 'shoes' ? 'Shoe size' : 'Size',
          }
        : { showIn: [...target.places] }),
    };
  }

  const saved = target.source === 'runway' ? target.product : target.item;
  const fallbackSizes =
    target.source === 'shelf' ? SHELF_DEPT_SIZES[target.dept] : ['S', 'M', 'L', 'XL'];
  const sizes = saved.sizes?.length ? [...saved.sizes] : [...fallbackSizes];
  const offSizes =
    target.source === 'runway'
      ? sizes.filter((size) => target.product.variants.some((v) => v.o[0] === size && !v.a))
      : sizes.filter((size) => target.item.availableSizes?.includes(size) === false);
  const pieces = saved.availablePieces;

  const shared = {
    ...base,
    name: saved.name,
    price: String(parseNairaPrice(saved.price) || ''),
    discountPct: clampDiscountPct(saved.discountPct),
    stock: (saved.soldOut || pieces === 0
      ? 'out'
      : pieces === undefined
        ? 'in'
        : 'count') as StockMode,
    pieces: pieces ? String(pieces) : '',
    isNew: Boolean(saved.isNew),
    sizes,
    sizeChoices: sizeChoicesFor(sizes),
    offSizes,
  };

  if (target.source === 'rail') {
    const { item } = target;
    return {
      ...shared,
      images: dedupe([...(item.images ?? []), item.imageUrl, item.backImageUrl], MAX_PHOTOS),
      railCat: target.origCat,
      drawHanger: !item.photoHasHanger,
    };
  }
  if (target.source === 'shelf') {
    const { item } = target;
    return {
      ...shared,
      images: dedupe([...(item.images ?? []), item.imageUrl], MAX_PHOTOS),
      shelfSubCat: item.subCat || 'archive',
      shelfStory: item.story || '',
      sizeLegend: target.dept === 'shoes' ? 'Shoe size' : 'Size',
    };
  }
  const { product } = target;
  return {
    ...shared,
    images: dedupe([...(product.images ?? []), product.image], MAX_PHOTOS),
    vendor: product.vendor || 'LINØX',
    destUrl: product.url || '#store-clothing',
    showIn: [...(product.showIn ?? DEFAULT_PLACEMENTS)],
    sizeLegend: product.legend || 'Size',
    drawHanger: !product.photoHasHanger,
  };
}

function makeUniqueRunwayId(name: string, existing: Record<string, RunwayProduct>): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 28) || 'runway-piece';
  let candidate = base;
  for (let n = 2; existing[candidate]; n += 1) candidate = `${base}-${n}`;
  return candidate;
}

/** Keep saved variant ids, since bags and orders refer to them. */
function buildVariants(
  sizes: string[],
  offSizes: string[],
  existing: RunwayProduct['variants'] = []
): RunwayProduct['variants'] {
  const bySize = new Map(existing.map((variant) => [variant.o[0], variant]));
  const usedIds = new Set(existing.map((variant) => variant.id));
  let nextId = Date.now() * 100;
  return sizes.map((size) => {
    const a = !offSizes.includes(size);
    const saved = bySize.get(size);
    if (saved) return { ...saved, a };
    while (usedIds.has(nextId)) nextId += 1;
    usedIds.add(nextId);
    return { id: nextId, a, o: [size] };
  });
}

/** Fields every kind of product stores the same way. Off values are removed, not saved as false. */
function applyShared<T extends RailItem | ShelfProduct | RunwayProduct>(
  item: T,
  form: ProductForm,
  images: string[],
  allSizesOff: boolean
): T {
  const next: T = { ...item };
  if (images.length > 1) next.images = images;
  else delete next.images;
  if (form.isNew) next.isNew = true;
  else delete next.isNew;
  const discount = clampDiscountPct(form.discountPct);
  if (discount > 0) next.discountPct = discount;
  else delete next.discountPct;
  if (form.stock === 'out' || allSizesOff) next.soldOut = true;
  else delete next.soldOut;
  if (form.stock === 'out') next.availablePieces = 0;
  else if (form.stock === 'count') next.availablePieces = normalizeAvailablePieces(form.pieces);
  else delete next.availablePieces;
  return next;
}

function applyAvailableSizes<T extends RailItem | ShelfProduct>(item: T, form: ProductForm): T {
  const next: T = { ...item };
  const available = normalizeAvailableSizes(
    form.sizes.filter((size) => !form.offSizes.includes(size)),
    form.sizes
  );
  if (available) next.availableSizes = available;
  else delete next.availableSizes;
  return next;
}

export function ProductEditorModal({
  target,
  existingRunwayProducts,
  hasOtherChanges,
  publishing,
  onUploadFile,
  onSaveRail,
  onSaveShelf,
  onSaveRunway,
  onClose,
  onNotify,
}: ProductEditorModalProps) {
  const [form, setForm] = useState(() => initialForm(target));
  const [startedAs] = useState(() => JSON.stringify(initialForm(target)));
  const [uploadingCount, setUploadingCount] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const [customSize, setCustomSize] = useState('');
  const [customDiscount, setCustomDiscount] = useState(
    () => !(DISCOUNT_PRESETS as readonly number[]).includes(form.discountPct)
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);

  const set = (patch: Partial<ProductForm>) => setForm((prev) => ({ ...prev, ...patch }));
  const isUploading = uploadingCount > 0;
  const { images, sizes, offSizes } = form;

  const requestClose = () => {
    if (isUploading) return;
    if (
      JSON.stringify(form) !== startedAs &&
      !window.confirm('Close without saving? Your changes to this product will be lost.')
    ) {
      return;
    }
    onClose();
  };

  // The key listener outlives a render, so it reads the current close handler from here
  const requestCloseRef = useRef(requestClose);
  useEffect(() => {
    requestCloseRef.current = requestClose;
  });

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    titleRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
      previousFocus?.focus();
    };
  }, []);

  // Built-in pieces have fixed spots in the store; only pieces added here can be moved around
  const canPlace =
    target.source === 'runway' &&
    (target.mode === 'create' || target.product.type === ADMIN_PIECE_TYPE);
  // Built-in photos have a fixed hanger setup, so the switch is only for uploads on the clothing rail
  const canChooseHanger =
    (images.length === 0 || isUploadedPhoto(images[0])) &&
    (target.source === 'rail' ||
      (canPlace && form.showIn.some((place) => place.startsWith('clothing:'))));
  const priceNum = parseNairaPrice(form.price);
  const isLinkPreset = LINK_OPTIONS.some((option) => option.value === form.destUrl);

  const addPhotos = async (files: FileList) => {
    const photos = Array.from(files).filter((file) => file.type.startsWith('image/'));
    if (photos.length === 0) {
      onNotify('Choose a photo: PNG, WebP or JPG.', 'error');
      return;
    }
    const batch = photos.slice(0, MAX_PHOTOS - images.length);
    if (batch.length < photos.length) {
      onNotify(`A product can have ${MAX_PHOTOS} photos. Extra photos were left out.`, 'error');
    }
    setUploadingCount((n) => n + batch.length);
    try {
      const bucket = target.source === 'shelf' ? 'shelf' : 'products';
      const urls = await Promise.all(batch.map((file) => onUploadFile(file, bucket)));
      setForm((prev) => ({
        ...prev,
        images: dedupe([...prev.images, ...urls.map((url) => url ?? undefined)], MAX_PHOTOS),
      }));
    } finally {
      setUploadingCount((n) => Math.max(0, n - batch.length));
    }
  };

  const movePhoto = (from: number, to: number) => {
    const next = [...images];
    const [photo] = next.splice(from, 1);
    next.splice(to, 0, photo);
    set({ images: next });
  };

  const togglePlace = (place: ProductPlacement) => {
    const showIn = togglePlacement(form.showIn, place);
    const untouched = sizes.join() === defaultSizesFor(form.showIn).join();
    const next = defaultSizesFor(showIn);
    set({
      showIn,
      ...(target.mode === 'create' && untouched
        ? { sizes: next, sizeChoices: sizeChoicesFor(next) }
        : {}),
    });
  };

  const toggleSize = (size: string) => {
    if (sizes.includes(size)) {
      if (sizes.length === 1) {
        onNotify('Keep at least one size.', 'error');
        return;
      }
      set({
        sizes: sizes.filter((s) => s !== size),
        offSizes: offSizes.filter((s) => s !== size),
      });
      return;
    }
    if (sizes.length >= MAX_SIZES) return;
    set({ sizes: form.sizeChoices.filter((s) => s === size || sizes.includes(s)) });
  };

  const addCustomSizes = () => {
    const added = customSize
      .split(/[,;]+/)
      .map(normalizeCustomSizeToken)
      .filter((size): size is string => Boolean(size));
    if (added.length === 0) return;
    set({
      sizeChoices: dedupe([...form.sizeChoices, ...added], 32),
      sizes: dedupe([...sizes, ...added], MAX_SIZES),
    });
    setCustomSize('');
  };

  const choosePreset = (key: SizeScalePresetKey) => {
    const preset = SIZE_SCALE_PRESETS.find((entry) => entry.key === key);
    if (!preset || key === 'CUSTOM') return;
    set({
      sizes: [...preset.sizes],
      sizeChoices: sizeChoicesFor(preset.sizes),
      sizeLegend: preset.legend,
      offSizes: [],
    });
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isUploading || publishing) return;
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const publish = submitter?.value === 'publish';

    const problem = !form.name.trim()
      ? 'Enter a product name.'
      : images.length === 0
        ? 'Add at least one photo.'
        : priceNum <= 0 && target.mode === 'create'
          ? 'Enter a price.'
          : form.stock === 'count' && !normalizeAvailablePieces(form.pieces)
            ? 'Enter how many pieces you have, or choose Sold out.'
            : canPlace && form.showIn.length === 0
              ? 'Choose at least one place to show this product.'
              : null;
    if (problem) {
      onNotify(problem, 'error');
      return;
    }

    const name = form.name.trim();
    const cover = images[0];
    const allSizesOff = sizes.every((size) => offSizes.includes(size));

    if (target.source === 'rail') {
      const item = applyShared<RailItem>(
        { ...target.item, name, price: formatMoney(priceNum), imageUrl: cover, sizes: [...sizes] },
        form,
        images,
        allSizesOff
      );
      if (images[1]) item.backImageUrl = images[1];
      else delete item.backImageUrl;
      if (form.drawHanger) delete item.photoHasHanger;
      else item.photoHasHanger = true;
      onSaveRail(
        form.railCat,
        applyAvailableSizes(item, form),
        { origCat: target.origCat, idx: target.idx },
        publish
      );
    } else if (target.source === 'shelf') {
      const existing = target.mode === 'edit' ? target.item : undefined;
      const item = applyShared<ShelfProduct>(
        {
          ...(existing ?? { id: `${target.dept}-adm-${Date.now().toString(36)}` }),
          dept: target.dept,
          subCat: form.shelfSubCat || 'archive',
          name,
          price: priceNum,
          priceStr: formatMoney(Math.round(priceNum)),
          imageUrl: cover,
          story: form.shelfStory.trim(),
          sizes: [...sizes],
        },
        form,
        images,
        allSizesOff
      );
      onSaveShelf(
        target.dept,
        applyAvailableSizes(item, form),
        target.mode === 'edit' ? target.idx : undefined,
        publish
      );
    } else {
      const existing = target.mode === 'edit' ? target.product : undefined;
      const product = applyShared<RunwayProduct>(
        {
          ...(existing ?? { type: ADMIN_PIECE_TYPE, w: 400, h: 480, sw: 160, sh: 192 }),
          id: existing?.id ?? makeUniqueRunwayId(name, existingRunwayProducts),
          name,
          vendor: form.vendor.trim() || 'LINØX',
          price: priceNum,
          priceStr: formatMoney(priceNum),
          image: cover,
          legend: form.sizeLegend,
          sizes: [...sizes],
          variants: buildVariants(sizes, offSizes, existing?.variants),
          url: canPlace ? placementUrl(form.showIn) : form.destUrl.trim() || '#store-clothing',
        },
        form,
        images,
        allSizesOff
      );
      if (canPlace) product.showIn = [...form.showIn];
      if (form.drawHanger) delete product.photoHasHanger;
      else product.photoHasHanger = true;
      onSaveRunway(product, publish);
    }
    onClose();
  };

  return (
    <div className="adm-modal-backdrop adm-prod-modal-backdrop">
      <form
        className="adm-prod-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="adm-prod-modal-title"
        noValidate
        onSubmit={handleSubmit}
      >
        <div className="adm-prod-modal-head">
          <h2 id="adm-prod-modal-title" ref={titleRef} tabIndex={-1}>
            {target.mode === 'create' ? 'Add product' : 'Edit product'}
          </h2>
          <button
            type="button"
            className="adm-modal-close-btn"
            aria-label="Close"
            disabled={isUploading}
            onClick={requestClose}
          >
            ×
          </button>
        </div>

        <div className="adm-prod-modal-body">
          <section className="adm-form-block" aria-labelledby="adm-photos-title">
            <h3 id="adm-photos-title">Photos</h3>
            <p>The first photo is what shoppers see. Put the back view second.</p>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files?.length) void addPhotos(e.target.files);
                e.target.value = '';
              }}
            />
            <div
              className={`adm-photos${dragOver ? ' is-drag' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (e.dataTransfer.files.length) void addPhotos(e.dataTransfer.files);
              }}
            >
              {images.map((url, i) => (
                <figure className="adm-photo" key={url}>
                  <img src={url} alt={`Photo ${i + 1}`} />
                  <button
                    type="button"
                    className="adm-photo-remove"
                    aria-label={`Remove photo ${i + 1}`}
                    onClick={() => set({ images: images.filter((_, j) => j !== i) })}
                  >
                    ×
                  </button>
                  <figcaption>
                    {i === 0 ? (
                      'Main photo'
                    ) : (
                      <button type="button" onClick={() => movePhoto(i, i - 1)}>
                        {i === 1 ? 'Make main' : 'Move earlier'}
                      </button>
                    )}
                  </figcaption>
                </figure>
              ))}
              {Array.from({ length: uploadingCount }, (_, i) => (
                <div className="adm-photo is-uploading" key={`uploading-${i}`}>
                  <span className="adm-upload-spinner" aria-hidden="true" />
                  <span>Uploading</span>
                </div>
              ))}
              {images.length + uploadingCount < MAX_PHOTOS && (
                <button
                  type="button"
                  className="adm-photo-add"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <span aria-hidden="true">+</span>
                  {images.length ? 'Add more' : 'Add photos'}
                </button>
              )}
            </div>
          </section>

          <section className="adm-form-block" aria-label="Name and price">
            <label className="adm-field">
              <span className="adm-field-label">Name</span>
              <input
                className="adm-input"
                type="text"
                placeholder="LINØX Atelier Bomber"
                value={form.name}
                onChange={(e) => set({ name: e.target.value })}
              />
            </label>
            <div className="adm-field-row">
              <label className="adm-field">
                <span className="adm-field-label">Price in naira</span>
                <input
                  className="adm-input"
                  type="text"
                  inputMode="numeric"
                  placeholder="25000"
                  value={form.price}
                  onChange={(e) => set({ price: e.target.value.replace(/[^0-9.]/g, '') })}
                />
              </label>
              <label className="adm-field">
                <span className="adm-field-label">Discount</span>
                <select
                  className="adm-select"
                  value={customDiscount ? 'custom' : String(form.discountPct)}
                  onChange={(e) => {
                    const isCustom = e.target.value === 'custom';
                    setCustomDiscount(isCustom);
                    if (!isCustom) set({ discountPct: clampDiscountPct(e.target.value) });
                  }}
                >
                  {DISCOUNT_PRESETS.map((pct) => (
                    <option key={pct} value={String(pct)}>
                      {pct === 0 ? 'No discount' : `${pct}% off`}
                    </option>
                  ))}
                  <option value="custom">Another amount</option>
                </select>
              </label>
            </div>
            {customDiscount && (
              <label className="adm-field">
                <span className="adm-field-label">Percent off, up to 90</span>
                <input
                  className="adm-input"
                  type="number"
                  min={0}
                  max={90}
                  value={form.discountPct}
                  onChange={(e) => set({ discountPct: clampDiscountPct(e.target.value) })}
                />
              </label>
            )}
            {priceNum > 0 && form.discountPct > 0 && (
              <p>
                Shoppers pay <strong>{formatMoney(getDiscountedPrice(priceNum, form.discountPct))}</strong>{' '}
                instead of {formatMoney(priceNum)}.
              </p>
            )}
          </section>

          <section className="adm-form-block" aria-labelledby="adm-where-title">
            <h3 id="adm-where-title">Where to show it</h3>
            {canPlace &&
              PLACEMENT_GROUPS.map((group) => (
                <div className="adm-where" key={group.label} role="group" aria-label={group.label}>
                  <span className="adm-field-label">
                    {group.label}
                    {group.single && <small> Pick one</small>}
                  </span>
                  <div className="adm-chips">
                    {group.options.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className="adm-chip"
                        aria-pressed={form.showIn.includes(option.value)}
                        onClick={() => togglePlace(option.value)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            {target.source === 'rail' && (
              <label className="adm-field">
                <span className="adm-field-label">Clothing category</span>
                <select
                  className="adm-select"
                  value={form.railCat}
                  onChange={(e) => set({ railCat: e.target.value as RailCategoryKey })}
                >
                  {RAIL_CAT_OPTIONS.map((option) => (
                    <option key={option.key} value={option.key}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {target.source === 'shelf' && (
              <>
                <label className="adm-field">
                  <span className="adm-field-label">Type</span>
                  <select
                    className="adm-select"
                    value={form.shelfSubCat}
                    onChange={(e) => set({ shelfSubCat: e.target.value })}
                  >
                    {shelfSubCats(target.dept).map((option) => (
                      <option key={option.key} value={option.key}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="adm-field">
                  <span className="adm-field-label">Short description</span>
                  <input
                    className="adm-input"
                    type="text"
                    placeholder="Heavyweight brushed twill with embroidered LX crest."
                    value={form.shelfStory}
                    onChange={(e) => set({ shelfStory: e.target.value })}
                  />
                </label>
              </>
            )}
            {target.source === 'runway' && !canPlace && (
              <p>
                This piece came with the store, so its place is fixed. To put it on a home page
                photo, open Home page and choose a look.
              </p>
            )}
            {canChooseHanger && (
              <label className="adm-switch">
                <input
                  type="checkbox"
                  checked={form.drawHanger}
                  onChange={(e) => set({ drawHanger: e.target.checked })}
                />
                <span>
                  <strong>Add a hanger</strong>
                  Turn this off if your photo already shows one. Photos cropped close to the
                  clothing hang best.
                </span>
              </label>
            )}
            <label className="adm-switch">
              <input
                type="checkbox"
                checked={form.isNew}
                onChange={(e) => set({ isNew: e.target.checked })}
              />
              <span>
                <strong>Show the New tag</strong>
              </span>
            </label>
          </section>

          <section className="adm-form-block" aria-labelledby="adm-stock-title">
            <h3 id="adm-stock-title">Stock</h3>
            <div className="adm-seg" role="group" aria-labelledby="adm-stock-title">
              {(
                [
                  { key: 'in', label: 'In stock' },
                  { key: 'count', label: 'Set a number' },
                  { key: 'out', label: 'Sold out' },
                ] as const
              ).map((option) => (
                <button
                  key={option.key}
                  type="button"
                  className={`adm-seg-btn${form.stock === option.key ? ' is-on' : ''}`}
                  aria-pressed={form.stock === option.key}
                  onClick={() =>
                    set({
                      stock: option.key,
                      // Coming back from sold out with every size off would leave it unbuyable
                      ...(option.key !== 'out' && sizes.every((s) => offSizes.includes(s))
                        ? { offSizes: [] }
                        : {}),
                    })
                  }
                >
                  {option.label}
                </button>
              ))}
            </div>
            {form.stock === 'count' && (
              <label className="adm-field adm-field--short">
                <span className="adm-field-label">Pieces you have</span>
                <input
                  className="adm-input"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_AVAILABLE_PIECES}
                  value={form.pieces}
                  onChange={(e) => set({ pieces: e.target.value })}
                />
              </label>
            )}
          </section>

          <section className="adm-form-block" aria-labelledby="adm-sizes-title">
            <h3 id="adm-sizes-title">Sizes</h3>
            <label className="adm-field">
              <span className="adm-field-label">Size type</span>
              <select
                className="adm-select"
                value={detectSizeScalePreset(sizes)}
                onChange={(e) => choosePreset(e.target.value as SizeScalePresetKey)}
              >
                {SIZE_SCALE_PRESETS.map((preset) => (
                  <option
                    key={preset.key}
                    value={preset.key}
                    disabled={preset.key === 'CUSTOM'}
                  >
                    {preset.key === 'CUSTOM' ? 'My own mix' : preset.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="adm-where" role="group" aria-label="Sizes you sell">
              <span className="adm-field-label">Tap the sizes you sell</span>
              <div className="adm-chips">
                {form.sizeChoices.map((size) => (
                  <button
                    key={size}
                    type="button"
                    className="adm-chip"
                    aria-pressed={sizes.includes(size)}
                    onClick={() => toggleSize(size)}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </div>
            <div className="adm-inline-add">
              <input
                className="adm-input"
                type="text"
                placeholder="Another size, like 4XL"
                aria-label="Another size"
                value={customSize}
                onChange={(e) => setCustomSize(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  addCustomSizes();
                }}
              />
              <button type="button" className="adm-btn" onClick={addCustomSizes}>
                Add size
              </button>
            </div>
            {target.mode === 'edit' && form.stock !== 'out' && (
              <div className="adm-where" role="group" aria-label="Sizes that have run out">
                <span className="adm-field-label">Tap any size that has run out</span>
                <div className="adm-chips">
                  {sizes.map((size) => (
                    <button
                      key={size}
                      type="button"
                      className="adm-chip adm-chip--out"
                      aria-pressed={offSizes.includes(size)}
                      onClick={() =>
                        set({
                          offSizes: offSizes.includes(size)
                            ? offSizes.filter((s) => s !== size)
                            : [...offSizes, size],
                        })
                      }
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {target.source === 'runway' && (
            <details className="adm-more">
              <summary>More options</summary>
              <label className="adm-field">
                <span className="adm-field-label">Brand line above the name</span>
                <input
                  className="adm-input"
                  type="text"
                  value={form.vendor}
                  onChange={(e) => set({ vendor: e.target.value })}
                />
              </label>
              {!canPlace && (
                <label className="adm-field">
                  <span className="adm-field-label">Opens this part of the store</span>
                  <select
                    className="adm-select"
                    value={isLinkPreset ? form.destUrl : 'custom'}
                    onChange={(e) =>
                      set({ destUrl: e.target.value === 'custom' ? '' : e.target.value })
                    }
                  >
                    {LINK_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                    <option value="custom">Another link</option>
                  </select>
                </label>
              )}
              {!canPlace && !isLinkPreset && (
                <label className="adm-field">
                  <span className="adm-field-label">Link</span>
                  <input
                    className="adm-input"
                    type="text"
                    placeholder="https://"
                    value={form.destUrl}
                    onChange={(e) => set({ destUrl: e.target.value })}
                  />
                </label>
              )}
            </details>
          )}
        </div>

        <div className="adm-prod-modal-foot">
          {hasOtherChanges && (
            <p>Save and publish also publishes your other unpublished changes.</p>
          )}
          {/* First in the form, so pressing Enter in a field never publishes */}
          <button
            type="submit"
            value="save"
            className="adm-btn"
            disabled={isUploading || publishing}
          >
            Save for later
          </button>
          <button
            type="submit"
            value="publish"
            className="adm-btn adm-btn--primary"
            disabled={isUploading || publishing}
          >
            {isUploading ? 'Uploading photos…' : 'Save and publish'}
          </button>
        </div>
      </form>
    </div>
  );
}
