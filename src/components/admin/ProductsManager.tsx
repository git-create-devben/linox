'use client';

import React, { useMemo, useState } from 'react';
import {
  inSpot,
  listAdminProducts,
  matchesStatus,
  removeProduct,
  saveRailItem,
  saveRunwayProduct,
  saveShelfItem,
  setProductHidden,
  setProductPrice,
  SPOT_FILTERS,
  type AdminProductRow,
  type ProductStatusFilter,
} from '@/lib/admin-products';
import { formatMoney, getDiscountedPrice } from '@/lib/money';
import { DEFAULT_PLACEMENTS, normalizePlacements } from '@/lib/product-placement';
import type { HomePageConfig } from '@/types/homepage';
import { ProductEditorModal, type ProductEditorTarget } from './ProductEditorModal';
import { RowMenu } from './RowMenu';
import { useImageUpload, type Notify } from './use-image-upload';

const PAGE_SIZE = 30;

const STATUS_FILTERS: readonly { key: ProductStatusFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'unpriced', label: 'Needs a price' },
  { key: 'low', label: 'Running low' },
  { key: 'soldout', label: 'Sold out' },
  { key: 'sale', label: 'On sale' },
  { key: 'hidden', label: 'Hidden' },
];

interface ProductsManagerProps {
  draft: HomePageConfig;
  dirty: boolean;
  publishing: boolean;
  status: ProductStatusFilter;
  onStatusChange: (status: ProductStatusFilter) => void;
  /** Opens the add form straight away, for the shortcut on the Home screen. */
  startAdding: boolean;
  onAddingHandled: () => void;
  onChange: (next: HomePageConfig) => void;
  onPublish: (next: HomePageConfig) => void;
  onNotify: Notify;
}

function stockText(row: AdminProductRow): string {
  if (row.soldOut) return 'Sold out';
  if (row.pieces === undefined) return 'In stock';
  return `${row.pieces} left`;
}

function editTarget(config: HomePageConfig, row: AdminProductRow): ProductEditorTarget {
  const { ref } = row;
  if (ref.source === 'runway') {
    return { mode: 'edit', source: 'runway', product: config.runwayProducts[ref.id] };
  }
  if (ref.source === 'rail') {
    return {
      mode: 'edit',
      source: 'rail',
      origCat: ref.cat,
      idx: ref.idx,
      item: config.railCategories[ref.cat].items[ref.idx],
    };
  }
  return {
    mode: 'edit',
    source: 'shelf',
    dept: ref.dept,
    idx: ref.idx,
    item: config.shelfProducts[ref.dept][ref.idx],
  };
}

function createTarget(spot: string): ProductEditorTarget {
  if (spot === 'bags' || spot === 'shoes') return { mode: 'create', source: 'shelf', dept: spot };
  return {
    mode: 'create',
    source: 'runway',
    places: normalizePlacements([spot]) ?? [...DEFAULT_PLACEMENTS],
  };
}

/** Every product in one list: change a price in place, open a piece for everything else. */
export function ProductsManager({
  draft,
  dirty,
  publishing,
  status,
  onStatusChange,
  startAdding,
  onAddingHandled,
  onChange,
  onPublish,
  onNotify,
}: ProductsManagerProps) {
  const { uploadImage } = useImageUpload(onNotify);
  const [spot, setSpot] = useState('all');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [opened, setOpened] = useState<ProductEditorTarget | null>(null);
  const target = opened ?? (startAdding ? createTarget('all') : null);

  const rows = useMemo(() => listAdminProducts(draft), [draft]);
  const spotRows = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter((row) => {
      if (!inSpot(row, spot)) return false;
      const text = `${row.name} ${row.spotLabels.join(' ')}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [rows, spot, search]);
  const matching = spotRows.filter((row) => matchesStatus(row, status));
  const shown = matching.slice(0, limit);

  const closeEditor = () => {
    setOpened(null);
    if (startAdding) onAddingHandled();
  };

  const finishEdit = (next: HomePageConfig, name: string, publish: boolean) => {
    if (publish) {
      onPublish(next);
      return;
    }
    onChange(next);
    onNotify(`“${name}” is saved here. Publish when you want shoppers to see it.`);
  };

  const deleteRow = (row: AdminProductRow) => {
    const extra = row.spots.includes('looks')
      ? '\n\nIt will also be taken off the looks on your home page.'
      : '';
    if (
      !window.confirm(
        `Delete “${row.name}”?${extra}\n\nTo take it off the store and keep it, choose “Hide from store” instead.`
      )
    ) {
      return;
    }
    onChange(removeProduct(draft, row.ref));
    onNotify(`“${row.name}” is deleted here. Publish to remove it from the store.`);
  };

  return (
    <div className="adm-section-stack">
      <div className="adm-products-bar">
        <input
          type="search"
          className="adm-input adm-products-search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setLimit(PAGE_SIZE);
          }}
          placeholder="Search products"
          aria-label="Search products"
        />
        <select
          className="adm-select adm-products-spot"
          aria-label="Show products from"
          value={spot}
          onChange={(e) => {
            setSpot(e.target.value);
            setLimit(PAGE_SIZE);
          }}
        >
          {SPOT_FILTERS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="adm-btn adm-btn--primary adm-products-add"
          onClick={() => setOpened(createTarget(spot))}
        >
          Add product
        </button>
      </div>

      <div className="adm-scroll-pills" role="group" aria-label="Filter products">
        {STATUS_FILTERS.map((option) => {
          const count = spotRows.filter((row) => matchesStatus(row, option.key)).length;
          if (count === 0 && option.key !== 'all' && option.key !== status) return null;
          return (
            <button
              key={option.key}
              type="button"
              className={`adm-pill-btn${status === option.key ? ' is-on' : ''}`}
              aria-pressed={status === option.key}
              onClick={() => {
                onStatusChange(option.key);
                setLimit(PAGE_SIZE);
              }}
            >
              {option.label} <span className="adm-pill-count">{count}</span>
            </button>
          );
        })}
      </div>

      {matching.length === 0 ? (
        <div className="adm-empty-state">
          <p>No products match. Try another word or show everything again.</p>
          <button
            type="button"
            className="adm-btn"
            onClick={() => {
              setSearch('');
              setSpot('all');
              onStatusChange('all');
            }}
          >
            Show all products
          </button>
        </div>
      ) : (
        <ul className="adm-products">
          {shown.map((row) => {
            const open = () => setOpened(editTarget(draft, row));
            const unpriced = row.price <= 0;
            const onSale = row.discountPct > 0 && !unpriced;
            return (
              <li className={`adm-product${row.hidden ? ' is-hidden' : ''}`} key={row.key}>
                <button type="button" className="adm-product-open" onClick={open}>
                  <span className="adm-product-photo">
                    {row.image && <img src={row.image} alt="" loading="lazy" />}
                  </span>
                  <span className="adm-product-copy">
                    <strong>{row.name}</strong>
                    <span>{row.spotLabels.join(', ') || 'Not shown in the store'}</span>
                    {(row.hidden || row.isNew || onSale) && (
                      <span className="adm-product-tags">
                        {row.hidden && <span className="adm-badge">Hidden</span>}
                        {row.isNew && <span className="adm-badge">New</span>}
                        {onSale && (
                          <span className="adm-badge adm-badge--ready">
                            {row.discountPct}% off, sells for{' '}
                            {formatMoney(getDiscountedPrice(row.price, row.discountPct))}
                          </span>
                        )}
                      </span>
                    )}
                  </span>
                </button>

                <label className={`adm-product-price${unpriced ? ' is-missing' : ''}`}>
                  <span aria-hidden="true">₦</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Add price"
                    aria-label={`Price for ${row.name}`}
                    value={unpriced ? '' : row.price.toLocaleString('en-NG')}
                    onChange={(e) => onChange(setProductPrice(draft, row.ref, e.target.value))}
                  />
                </label>

                <button
                  type="button"
                  className={`adm-product-stock${row.soldOut ? ' is-out' : ''}`}
                  aria-label={`${stockText(row)}. Change stock for ${row.name}`}
                  onClick={open}
                >
                  {stockText(row)}
                </button>

                <button type="button" className="adm-btn adm-product-edit" onClick={open}>
                  Edit
                </button>
                <RowMenu
                  label={row.name}
                  actions={[
                    {
                      label: row.hidden ? 'Show in store' : 'Hide from store',
                      onSelect: () => {
                        onChange(setProductHidden(draft, row.ref, !row.hidden));
                        onNotify(
                          row.hidden
                            ? `“${row.name}” will be back in the store when you publish.`
                            : `“${row.name}” will be hidden when you publish.`
                        );
                      },
                    },
                    { label: 'Delete', danger: true, onSelect: () => deleteRow(row) },
                  ]}
                />
              </li>
            );
          })}
        </ul>
      )}

      {matching.length > shown.length && (
        <button
          type="button"
          className="adm-btn adm-show-more"
          onClick={() => setLimit((n) => n + PAGE_SIZE)}
        >
          Show more ({matching.length - shown.length} left)
        </button>
      )}

      <p className="adm-helper-line">
        If a product is in more than one place, changing its price, discount or New tag updates
        every copy when you publish. Stock and hiding are set on each copy.
      </p>

      {target && (
        <ProductEditorModal
          target={target}
          existingRunwayProducts={draft.runwayProducts}
          hasOtherChanges={dirty}
          publishing={publishing}
          onUploadFile={uploadImage}
          onSaveRail={(cat, item, editRef, publish) =>
            finishEdit(saveRailItem(draft, cat, item, editRef), item.name, publish)
          }
          onSaveShelf={(dept, item, editIdx, publish) =>
            finishEdit(saveShelfItem(draft, dept, item, editIdx), item.name, publish)
          }
          onSaveRunway={(product, publish) =>
            finishEdit(saveRunwayProduct(draft, product), product.name, publish)
          }
          onClose={closeEditor}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
