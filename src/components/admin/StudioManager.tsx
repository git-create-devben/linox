'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { adminFetch } from '@/lib/admin-client';
import { getProductThumbStyle, MAISON_CAT_NAMES, type StudioGender } from '@/lib/maison-data';
import { clampDiscountPct, formatMoney, getDiscountedPrice, STUDIO_BUDGET_CAP_NGN } from '@/lib/money';
import { MAX_AVAILABLE_PIECES, normalizeAvailablePieces } from '@/lib/product-availability';
import type { LookCacheStats, StudioJob, StudioProduct } from '@/lib/studio-types';
import { AssetOverrideModal } from './AssetOverrideModal';
import { ProductUploadForm } from './ProductUploadForm';
import { RowMenu } from './RowMenu';
import type { Notify } from './use-image-upload';

type StatusFilter = 'all' | 'admin' | 'processing' | 'failed' | 'archived';

const PAGE_SIZE = 30;

const STATUS_FILTERS: readonly { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'admin', label: 'Added by you' },
  { key: 'processing', label: 'Getting ready' },
  { key: 'failed', label: 'Has a problem' },
  { key: 'archived', label: 'Archived' },
];

const isBusy = (p: StudioProduct) =>
  p.processing.status === 'queued' || p.processing.status === 'processing';

function matchesStatus(p: StudioProduct, status: StatusFilter): boolean {
  if (status === 'admin') return p.source === 'admin';
  if (status === 'processing') return isBusy(p);
  if (status === 'failed') return p.processing.status === 'failed';
  if (status === 'archived') return Boolean(p.archived);
  return true;
}

interface PieceEdit {
  key: string;
  name: string;
  price: string;
  discount: string;
  /** Empty means no limit. */
  pieces: string;
  /** The count when editing began. */
  savedPieces: string;
}

type PiecePatch = {
  name?: string;
  price?: number;
  published?: boolean;
  archived?: boolean;
  discountPct?: number | null;
  availablePieces?: number | null;
};

interface StudioManagerProps {
  initialProducts: StudioProduct[];
  initialJobs: StudioJob[];
  initialStats: LookCacheStats;
  onNotify: Notify;
}

/** Clothes shoppers can try on in the 360° Studio. Changes here save straight away. */
export function StudioManager({
  initialProducts,
  initialJobs,
  initialStats,
  onNotify,
}: StudioManagerProps) {
  const { getIdToken } = useAuth();
  const [products, setProducts] = useState(initialProducts);
  const [jobs, setJobs] = useState(initialJobs);
  const [stats, setStats] = useState(initialStats);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [gender, setGender] = useState<'all' | StudioGender>('all');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [edit, setEdit] = useState<PieceEdit | null>(null);
  const [replaceKey, setReplaceKey] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [preparing, setPreparing] = useState(false);

  const hasActiveWork =
    products.some(isBusy) || jobs.some((j) => j.status === 'queued' || j.status === 'running');

  const refresh = useCallback(async () => {
    try {
      const res = await adminFetch(getIdToken, '/api/admin/products', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        products?: StudioProduct[];
        jobs?: StudioJob[];
        lookCacheStats?: LookCacheStats;
      };
      if (data.products) setProducts(data.products);
      if (data.jobs) setJobs(data.jobs);
      if (data.lookCacheStats) setStats(data.lookCacheStats);
    } catch {
      // The next poll tries again
    }
  }, [getIdToken]);

  useEffect(() => {
    if (!hasActiveWork) return;
    const id = setInterval(() => void refresh(), 1800);
    return () => clearInterval(id);
  }, [hasActiveWork, refresh]);

  const send = async <T extends { message?: string }>(
    path: string,
    init: RequestInit,
    fallback: string
  ): Promise<T | null> => {
    try {
      const res = await adminFetch(getIdToken, path, init);
      const data = (await res.json()) as T;
      if (!res.ok) throw new Error(data.message ?? fallback);
      return data;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : fallback, 'error');
      return null;
    }
  };

  const json = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const announceCatalogChange = () =>
    window.dispatchEvent(new Event('linox:studio-catalog-refresh'));

  const patchPiece = async (key: string, patch: PiecePatch, done: string): Promise<boolean> => {
    const data = await send<{ product?: StudioProduct; message?: string }>(
      `/api/admin/products/${encodeURIComponent(key)}`,
      json('PATCH', patch),
      'The piece was not updated.'
    );
    const updated = data?.product;
    if (!updated) return false;
    setProducts((prev) => prev.map((p) => (p.key === key ? updated : p)));
    onNotify(done);
    announceCatalogChange();
    return true;
  };

  const reprocess = async (
    key: string,
    opts: { clearOverrides?: boolean; generateGlb?: boolean } = {}
  ) => {
    const data = await send<{ product?: StudioProduct; job?: StudioJob; message?: string }>(
      `/api/admin/products/${encodeURIComponent(key)}/reprocess`,
      json('POST', opts),
      'The photos were not prepared again.'
    );
    const updated = data?.product;
    if (!updated) return;
    const { job } = data;
    setProducts((prev) => prev.map((p) => (p.key === key ? updated : p)));
    if (job) setJobs((prev) => [job, ...prev]);
    onNotify(`Preparing the photos for “${updated.name}” again.`);
    announceCatalogChange();
  };

  const deletePiece = async (piece: StudioProduct) => {
    if (!window.confirm(`Delete “${piece.name}” from the 360° Studio? This happens straight away.`)) {
      return;
    }
    const data = await send<{ deleted?: boolean; message?: string }>(
      `/api/admin/products/${encodeURIComponent(piece.key)}`,
      { method: 'DELETE' },
      'The piece was not deleted.'
    );
    if (!data) return;
    if (!data.deleted) {
      onNotify(data.message ?? 'The piece was not deleted.', 'error');
      return;
    }
    setProducts((prev) => prev.filter((p) => p.key !== piece.key));
    onNotify(`Deleted “${piece.name}”.`);
    announceCatalogChange();
  };

  const prepareLooks = async (mode: 'composite' | 'ai-tryon') => {
    if (
      mode === 'ai-tryon' &&
      !window.confirm('Prepare looks with AI? This can use paid AI credits.')
    ) {
      return;
    }
    setPreparing(true);
    const data = await send<{ job?: StudioJob; message?: string }>(
      '/api/admin/prebake',
      json('POST', { mode, budgetCap: STUDIO_BUDGET_CAP_NGN }),
      'The looks were not prepared.'
    );
    const job = data?.job;
    if (job) {
      setJobs((prev) => [job, ...prev]);
      onNotify('Preparing looks in the background.');
    }
    setPreparing(false);
  };

  const saveEdit = async () => {
    if (!edit) return;
    const price = Number(edit.price);
    if (!edit.name.trim() || edit.price.trim() === '' || !Number.isFinite(price) || price < 0) {
      onNotify('Enter a name and a price.', 'error');
      return;
    }
    const ok = await patchPiece(
      edit.key,
      {
        name: edit.name.trim(),
        price,
        discountPct: clampDiscountPct(edit.discount),
        // Sent only when changed, so saving a name or price cannot undo a sale made meanwhile.
        ...(edit.pieces !== edit.savedPieces && {
          availablePieces:
            edit.pieces.trim() === '' ? null : (normalizeAvailablePieces(edit.pieces) ?? null),
        }),
      },
      `Saved “${edit.name.trim()}”.`
    );
    if (ok) setEdit(null);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (!matchesStatus(p, status)) return false;
      if (gender !== 'all' && p.gender !== gender) return false;
      const text = `${p.name} ${p.storeLabel} ${MAISON_CAT_NAMES[p.cat]} ${p.tags.join(' ')}`;
      return text.toLowerCase().includes(q);
    });
  }, [products, status, gender, search]);

  const pieceState = (p: StudioProduct): string => {
    if (p.processing.status === 'failed') return 'Has a problem';
    if (isBusy(p)) return `Getting ready, ${p.processing.progress}%`;
    if (p.archived) return 'Archived';
    if (!p.published) return 'Hidden';
    return 'Showing';
  };

  return (
    <div className="adm-section-stack">
      <p className="adm-helper-line">
        These clothes are only for the 360° Studio, which is still on a waitlist. Changes here save
        straight away.
      </p>

      <div className="adm-products-bar">
        <input
          type="search"
          className="adm-input adm-products-search"
          placeholder="Search studio clothes"
          aria-label="Search studio clothes"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setLimit(PAGE_SIZE);
          }}
        />
        <select
          className="adm-select adm-products-spot"
          aria-label="Model"
          value={gender}
          onChange={(e) => {
            setGender(e.target.value as 'all' | StudioGender);
            setLimit(PAGE_SIZE);
          }}
        >
          <option value="all">Both models</option>
          <option value="female">Female</option>
          <option value="male">Male</option>
        </select>
        <button
          type="button"
          className="adm-btn adm-btn--primary adm-products-add"
          aria-expanded={adding}
          onClick={() => setAdding((v) => !v)}
        >
          {adding ? 'Close form' : 'Add studio piece'}
        </button>
      </div>

      {adding && (
        <ProductUploadForm
          onCreated={(product, job) => {
            setProducts((prev) => [product, ...prev.filter((p) => p.key !== product.key)]);
            setJobs((prev) => [job, ...prev]);
            setAdding(false);
          }}
          onNotify={onNotify}
        />
      )}

      <div className="adm-scroll-pills" role="group" aria-label="Filter studio clothes">
        {STATUS_FILTERS.map((option) => {
          const count = products.filter((p) => matchesStatus(p, option.key)).length;
          if (count === 0 && option.key !== 'all' && option.key !== status) return null;
          return (
            <button
              key={option.key}
              type="button"
              className={`adm-pill-btn${status === option.key ? ' is-on' : ''}`}
              aria-pressed={status === option.key}
              onClick={() => {
                setStatus(option.key);
                setLimit(PAGE_SIZE);
              }}
            >
              {option.label} <span className="adm-pill-count">{count}</span>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <p className="adm-all-clear">No studio clothes match. Try another word or filter.</p>
      ) : (
        <ul className="adm-products">
          {filtered.slice(0, limit).map((p) => {
            const startEdit = () =>
              setEdit({
                key: p.key,
                name: p.name,
                price: String(p.price),
                discount: String(clampDiscountPct(p.discountPct)),
                pieces: p.availablePieces === undefined ? '' : String(p.availablePieces),
                savedPieces: p.availablePieces === undefined ? '' : String(p.availablePieces),
              });
            if (edit?.key === p.key) {
              const set = (patch: Partial<PieceEdit>) => setEdit({ ...edit, ...patch });
              return (
                <li className="adm-studio-edit" key={p.key}>
                  <label className="adm-field">
                    <span className="adm-field-label">Name</span>
                    <input
                      className="adm-input"
                      value={edit.name}
                      onChange={(e) => set({ name: e.target.value })}
                    />
                  </label>
                  <label className="adm-field">
                    <span className="adm-field-label">Price in naira</span>
                    <input
                      className="adm-input"
                      type="number"
                      min={0}
                      value={edit.price}
                      onChange={(e) => set({ price: e.target.value })}
                    />
                  </label>
                  <label className="adm-field">
                    <span className="adm-field-label">Percent off</span>
                    <input
                      className="adm-input"
                      type="number"
                      min={0}
                      max={90}
                      value={edit.discount}
                      onChange={(e) => set({ discount: e.target.value })}
                    />
                  </label>
                  <label className="adm-field">
                    <span className="adm-field-label">Pieces left</span>
                    <input
                      className="adm-input"
                      type="number"
                      min={0}
                      max={MAX_AVAILABLE_PIECES}
                      placeholder="No limit"
                      value={edit.pieces}
                      onChange={(e) => set({ pieces: e.target.value })}
                    />
                  </label>
                  <div className="adm-studio-edit-actions">
                    <button type="button" className="adm-btn" onClick={() => setEdit(null)}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="adm-btn adm-btn--primary"
                      onClick={() => void saveEdit()}
                    >
                      Save
                    </button>
                  </div>
                </li>
              );
            }
            return (
              <li
                className={`adm-product${p.archived || !p.published ? ' is-hidden' : ''}`}
                key={p.key}
              >
                <button type="button" className="adm-product-open" onClick={startEdit}>
                  <span className="adm-product-photo">
                    <span className="adm-thumb-img" style={getProductThumbStyle(p, 400)} />
                  </span>
                  <span className="adm-product-copy">
                    <strong>{p.name}</strong>
                    <span>
                      {MAISON_CAT_NAMES[p.cat]}, {p.gender} model
                    </span>
                    {p.processing.error && <span className="adm-late">{p.processing.error}</span>}
                  </span>
                </button>
                <span className="adm-product-price is-text">
                  {formatMoney(getDiscountedPrice(p.price, p.discountPct))}
                </span>
                <span className="adm-product-stock is-text">{pieceState(p)}</span>
                <button type="button" className="adm-btn adm-product-edit" onClick={startEdit}>
                  Edit
                </button>
                <RowMenu
                  label={p.name}
                  actions={[
                    {
                      label: p.published ? 'Hide from studio' : 'Show in studio',
                      onSelect: () =>
                        void patchPiece(
                          p.key,
                          { published: !p.published },
                          p.published
                            ? `“${p.name}” is hidden from the studio.`
                            : `“${p.name}” is showing in the studio.`
                        ),
                    },
                    {
                      label: p.archived ? 'Take out of archive' : 'Archive',
                      onSelect: () =>
                        void patchPiece(
                          p.key,
                          { archived: !p.archived },
                          p.archived ? `“${p.name}” is back.` : `“${p.name}” is archived.`
                        ),
                    },
                    { label: 'Replace photos', onSelect: () => setReplaceKey(p.key) },
                    {
                      label: 'Prepare photos again',
                      onSelect: () => void reprocess(p.key, { generateGlb: false }),
                    },
                    { label: 'Delete', danger: true, onSelect: () => void deletePiece(p) },
                  ]}
                />
              </li>
            );
          })}
        </ul>
      )}

      {filtered.length > limit && (
        <button
          type="button"
          className="adm-btn adm-show-more"
          onClick={() => setLimit((n) => n + PAGE_SIZE)}
        >
          Show more ({filtered.length - limit} left)
        </button>
      )}

      <details className="adm-more">
        <summary>Technical tools</summary>
        <p>
          Prepared looks load faster for shoppers. {stats.presetCoverage.cached} of{' '}
          {stats.presetCoverage.total} ready-made looks are prepared, {stats.totalCachedLooks} looks
          in all.
        </p>
        <div className="adm-quick">
          <button
            type="button"
            className="adm-btn"
            disabled={preparing}
            onClick={() => void prepareLooks('composite')}
          >
            Prepare looks (free)
          </button>
          <button
            type="button"
            className="adm-btn"
            disabled={preparing}
            onClick={() => void prepareLooks('ai-tryon')}
          >
            Prepare looks with AI
          </button>
          <button type="button" className="adm-btn" onClick={() => void refresh()}>
            Refresh
          </button>
        </div>
        {jobs.length > 0 && (
          <ul className="adm-messages">
            {jobs.slice(0, 12).map((job) => (
              <li key={job.id}>
                <strong>
                  {job.type === 'prebake-looks'
                    ? 'Preparing looks'
                    : (products.find((p) => p.key === job.productKey)?.name ?? 'Studio piece')}
                </strong>
                <p>{job.error ?? job.logs[job.logs.length - 1] ?? job.step}</p>
                <span>
                  {job.status === 'completed'
                    ? 'Done'
                    : job.status === 'failed'
                      ? 'Did not finish'
                      : `${job.progress}%`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </details>

      <AssetOverrideModal
        product={products.find((p) => p.key === replaceKey) ?? null}
        onClose={() => setReplaceKey(null)}
        onUpdated={(updated) =>
          setProducts((prev) => prev.map((p) => (p.key === updated.key ? updated : p)))
        }
        onReprocess={reprocess}
        onNotify={onNotify}
      />
    </div>
  );
}
