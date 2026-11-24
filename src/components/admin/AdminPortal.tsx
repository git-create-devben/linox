'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { formatMoney, STUDIO_BUDGET_CAP_NGN } from '@/lib/money';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { adminFetch } from '@/lib/admin-client';
import {
  formatMaisonPrice,
  getProductThumbStyle,
  MAISON_CAT_NAMES,
  type StudioGender,
} from '@/lib/maison-data';
import type { LookCacheStats, StudioJob, StudioProduct } from '@/lib/studio-types';
import type { HomePageConfig } from '@/types/homepage';
import type { LinoxOrder } from '@/types/orders';
import { AssetOverrideModal } from './AssetOverrideModal';
import { HomepageEditor } from './HomepageEditor';
import { OrdersManager } from './OrdersManager';
import { ProductUploadForm } from './ProductUploadForm';
import '@/styles/admin-portal.css';

interface AdminPortalProps {
  initialProducts: StudioProduct[];
  initialJobs: StudioJob[];
  initialStats: LookCacheStats;
  initialHomepage: HomePageConfig;
  initialOrders: LinoxOrder[];
  adminEmail: string;
}

type WorkspaceTab = 'homepage' | 'studio' | 'orders';
type StatusFilter = 'all' | 'admin' | 'processing' | 'ready' | 'failed';

export function AdminPortal({
  initialProducts,
  initialJobs,
  initialStats,
  initialHomepage,
  initialOrders,
  adminEmail,
}: AdminPortalProps) {
  const { getIdToken } = useAuth();
  const toast = useToast();

  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('homepage');
  const [homepageConfig, setHomepageConfig] = useState<HomePageConfig>(initialHomepage);
  const [orders, setOrders] = useState<LinoxOrder[]>(initialOrders);
  const [products, setProducts] = useState<StudioProduct[]>(initialProducts);
  const [jobs, setJobs] = useState<StudioJob[]>(initialJobs);
  const [stats, setStats] = useState<LookCacheStats>(initialStats);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [genderFilter, setGenderFilter] = useState<'all' | StudioGender>('all');
  const [search, setSearch] = useState('');
  const [overrideProductKey, setOverrideProductKey] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [prebaking, setPrebaking] = useState(false);

  const setNotice = useCallback(
    (msg: string) => {
      if (!msg.trim()) return;
      const isErr = /fail|error|unable|enter a|upload a|keep at least/i.test(msg);
      toast.show({
        tone: isErr ? 'error' : 'success',
        eyebrow: 'LINØX ADMIN',
        title: isErr ? 'Action required' : 'Workspace updated',
        message: msg,
      });
    },
    [toast]
  );

  const hasActiveWork = useMemo(
    () =>
      products.some(
        (p) => p.processing.status === 'queued' || p.processing.status === 'processing'
      ) || jobs.some((j) => j.status === 'queued' || j.status === 'running'),
    [products, jobs]
  );

  const refreshAll = useCallback(async () => {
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
      // ignore transient poll errors
    }
  }, [getIdToken]);

  useEffect(() => {
    if (!hasActiveWork) return;
    const id = setInterval(() => {
      void refreshAll();
    }, 1800);
    return () => clearInterval(id);
  }, [hasActiveWork, refreshAll]);

  const handleCreated = useCallback((product: StudioProduct, job: StudioJob) => {
    setProducts((prev) => [product, ...prev.filter((p) => p.key !== product.key)]);
    setJobs((prev) => [job, ...prev]);
  }, []);

  const handlePatchProduct = useCallback(
    async (
      key: string,
      patch: { name?: string; price?: number; published?: boolean },
      successMsg: string
    ) => {
      try {
        const res = await adminFetch(
          getIdToken,
          `/api/admin/products/${encodeURIComponent(key)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
          }
        );
        const data = (await res.json()) as { product?: StudioProduct; message?: string };
        if (!res.ok || !data.product) {
          throw new Error(data.message ?? 'Update failed');
        }
        setProducts((prev) => prev.map((p) => (p.key === key ? data.product! : p)));
        setNotice(successMsg);
        window.dispatchEvent(new Event('linox:studio-catalog-refresh'));
        return true;
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Unable to update product');
        return false;
      }
    },
    [getIdToken]
  );

  const handleReprocess = useCallback(
    async (
      key: string,
      opts: { clearOverrides?: boolean; generateGlb?: boolean } = {}
    ) => {
      try {
        const res = await adminFetch(
          getIdToken,
          `/api/admin/products/${encodeURIComponent(key)}/reprocess`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(opts),
          }
        );
        const data = (await res.json()) as {
          product?: StudioProduct;
          job?: StudioJob;
          message?: string;
        };
        if (!res.ok || !data.product) {
          throw new Error(data.message ?? 'Reprocess failed');
        }
        setProducts((prev) => prev.map((p) => (p.key === key ? data.product! : p)));
        if (data.job) setJobs((prev) => [data.job!, ...prev]);
        setNotice(`Queued background reprocessing for "${data.product.name}".`);
        window.dispatchEvent(new Event('linox:studio-catalog-refresh'));
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Unable to re-run processing');
      }
    },
    [getIdToken]
  );

  const handleDelete = useCallback(
    async (product: StudioProduct) => {
      try {
        const res = await adminFetch(
          getIdToken,
          `/api/admin/products/${encodeURIComponent(product.key)}`,
          { method: 'DELETE' }
        );
        const data = (await res.json()) as { deleted?: boolean; message?: string };
        if (!res.ok || !data.deleted) {
          throw new Error(data.message ?? 'Delete failed');
        }
        setProducts((prev) => prev.filter((p) => p.key !== product.key));
        setNotice(`Removed "${product.name}" and cleaned cached assets.`);
        window.dispatchEvent(new Event('linox:studio-catalog-refresh'));
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Unable to delete product');
      }
    },
    [getIdToken]
  );

  const handleTriggerPrebake = useCallback(
    async (mode: 'composite' | 'ai-tryon') => {
      setPrebaking(true);
      try {
        const res = await adminFetch(getIdToken, '/api/admin/prebake', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode, budgetCap: STUDIO_BUDGET_CAP_NGN }),
        });
        const data = (await res.json()) as { job?: StudioJob; message?: string };
        if (!res.ok || !data.job) {
          throw new Error(data.message ?? 'Failed to start pre-bake');
        }
        setJobs((prev) => [data.job!, ...prev]);
        setNotice(
          `Started ${mode === 'ai-tryon' ? 'AI Try-On' : 'fast $0 composite'} look pre-bake for Presets & Under ${formatMoney(STUDIO_BUDGET_CAP_NGN)} looks.`
        );
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Unable to pre-bake looks');
      } finally {
        setPrebaking(false);
      }
    },
    [getIdToken]
  );

  const counts = useMemo(() => {
    let admin = 0;
    let processing = 0;
    let ready = 0;
    let failed = 0;
    for (const p of products) {
      if (p.source === 'admin') admin += 1;
      if (p.processing.status === 'queued' || p.processing.status === 'processing') processing += 1;
      else if (p.processing.status === 'failed') failed += 1;
      else ready += 1;
    }
    return { total: products.length, admin, processing, ready, failed };
  }, [products]);

  const homeStoreCount = useMemo(
    () =>
      homepageConfig.shelfProducts.caps.length +
      homepageConfig.shelfProducts.bags.length +
      homepageConfig.shelfProducts.shoes.length,
    [homepageConfig.shelfProducts]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (statusFilter === 'admin' && p.source !== 'admin') return false;
      if (
        statusFilter === 'processing' &&
        p.processing.status !== 'queued' &&
        p.processing.status !== 'processing'
      ) {
        return false;
      }
      if (statusFilter === 'ready' && p.processing.status !== 'ready') return false;
      if (statusFilter === 'failed' && p.processing.status !== 'failed') return false;
      if (genderFilter !== 'all' && p.gender !== genderFilter) return false;
      if (q) {
        const hay = `${p.name} ${p.storeLabel} ${MAISON_CAT_NAMES[p.cat]} ${p.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [products, statusFilter, genderFilter, search]);

  const overrideProduct = useMemo(
    () => products.find((p) => p.key === overrideProductKey) ?? null,
    [products, overrideProductKey]
  );

  return (
    <div className="adm-page">
      <div className="adm-shell">
        <header className="adm-banner">
          <div className="adm-banner-copy">
            <span className="adm-banner-kicker">
              PRIVATE ADMIN WORKSPACE · {adminEmail}
            </span>
            <h1>LINØX Catalog &amp; Home Page Admin</h1>
            <p>
              Upload items, customize Home Page Runway looks &amp; store shelves, and run the 360° Studio pipeline.
            </p>
          </div>
          <div className="adm-banner-actions">
            <Link href="/" className="adm-btn">
              View Home ↗
            </Link>
            <Link href="/builder" className="adm-btn adm-btn--primary">
              Open Outfit Builder ↗
            </Link>
          </div>
        </header>

        <nav className="adm-workspace-tabs" role="tablist" aria-label="Admin sections">
          <button
            type="button"
            role="tab"
            aria-selected={workspaceTab === 'homepage'}
            className={`adm-workspace-tab${workspaceTab === 'homepage' ? ' is-on' : ''}`}
            onClick={() => setWorkspaceTab('homepage')}
          >
            <span>Home Page Editor</span>
            <span className="adm-tab-count">
              {homepageConfig.looks.length} looks · {homeStoreCount} shelf items
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={workspaceTab === 'studio'}
            className={`adm-workspace-tab${workspaceTab === 'studio' ? ' is-on' : ''}`}
            onClick={() => setWorkspaceTab('studio')}
          >
            <span>Studio Catalog &amp; 360°</span>
            <span className="adm-tab-count">
              {counts.total} pieces · {counts.processing} queued
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={workspaceTab === 'orders'}
            className={`adm-workspace-tab${workspaceTab === 'orders' ? ' is-on' : ''}`}
            onClick={() => setWorkspaceTab('orders')}
          >
            <span>Orders &amp; Tracking</span>
            <span className="adm-tab-count">
              {orders.filter((o) => o.status !== 'delivered').length} active · {orders.length} total
            </span>
          </button>
        </nav>

        {workspaceTab === 'homepage' ? (
          <HomepageEditor
            initialConfig={homepageConfig}
            onUpdated={setHomepageConfig}
            onNotify={setNotice}
          />
        ) : workspaceTab === 'orders' ? (
          <OrdersManager
            initialOrders={orders}
            onUpdated={setOrders}
            onNotify={setNotice}
          />
        ) : (
          <>
            <section className="adm-stats" aria-label="Pipeline metrics">
              <div className="adm-stat-card">
                <div className="adm-stat-label">Catalog Items</div>
                <div className="adm-stat-val">{counts.total}</div>
                <div className="adm-stat-sub">{counts.admin} dynamic admin uploads</div>
              </div>
              <div className="adm-stat-card">
                <div className="adm-stat-label">Pipeline Queue</div>
                <div className="adm-stat-val">{counts.processing}</div>
                <div className="adm-stat-sub">
                  {counts.ready} ready · {counts.failed} failed
                </div>
              </div>
              <div className="adm-stat-card">
                <div className="adm-stat-label">Cached Looks</div>
                <div className="adm-stat-val">{stats.totalCachedLooks}</div>
                <div className="adm-stat-sub">
                  {stats.presetCoverage.cached}/{stats.presetCoverage.total} preset looks baked
                </div>
              </div>
              <div className="adm-stat-card">
                <div className="adm-stat-label">Batch Look Pre-Bake</div>
                <div className="adm-badge-row" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="adm-btn adm-btn--sm"
                    disabled={prebaking}
                    onClick={() => void handleTriggerPrebake('composite')}
                  >
                    Pre-bake $0
                  </button>
                  <button
                    type="button"
                    className="adm-btn adm-btn--sm"
                    disabled={prebaking}
                    onClick={() => void handleTriggerPrebake('ai-tryon')}
                  >
                    AI Try-On
                  </button>
                </div>
              </div>
            </section>

            <div className="adm-grid">
              <div className="adm-col">
                <ProductUploadForm onCreated={handleCreated} onNotify={setNotice} />

                <section className="adm-panel" aria-label="Background jobs queue">
                  <div className="adm-panel-head">
                    <div>
                      <h2>Worker Queue &amp; Pre-Bake Log</h2>
                      <span className="adm-panel-sub">
                        {hasActiveWork ? 'Live auto-refresh active…' : 'Idle · all jobs settled'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="adm-btn adm-btn--sm"
                      onClick={() => void refreshAll()}
                    >
                      Refresh
                    </button>
                  </div>

                  <div className="adm-jobs">
                    {jobs.length === 0 ? (
                      <p className="adm-meta-line">No background jobs recorded yet.</p>
                    ) : (
                      jobs.slice(0, 12).map((job) => (
                        <div className="adm-job-row" key={job.id}>
                          <div className="adm-job-head">
                            <span>
                              {job.type === 'prebake-looks'
                                ? `Look Pre-Bake (${job.prebakeOptions?.mode ?? 'composite'})`
                                : `Product · ${job.productKey ?? 'item'}`}
                            </span>
                            <span
                              className={`adm-badge adm-badge--${
                                job.status === 'completed'
                                  ? 'ready'
                                  : job.status === 'failed'
                                    ? 'failed'
                                    : 'processing'
                              }`}
                            >
                              {job.status} · {job.progress}%
                            </span>
                          </div>
                          <div className="adm-job-bar" aria-hidden="true">
                            <span style={{ width: `${job.progress}%` }} />
                          </div>
                          <div className="adm-job-log">
                            {job.error
                              ? `Error: ${job.error}`
                              : job.logs[job.logs.length - 1] ?? job.step}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>

              <section className="adm-panel" aria-label="Catalog items and processing status">
                <div className="adm-panel-head">
                  <div>
                    <h2>Studio Catalog &amp; Asset Status</h2>
                    <span className="adm-panel-sub">
                      Showing {filteredProducts.length} of {products.length} pieces
                    </span>
                  </div>
                  <input
                    type="search"
                    className="adm-search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search pieces, stores, tags…"
                    aria-label="Search admin catalog"
                  />
                </div>

                <div className="adm-toolbar">
                  <div className="adm-filter-bar" role="tablist" aria-label="Filter by status">
                    {(
                      [
                        { key: 'all', label: `All (${counts.total})` },
                        { key: 'admin', label: `Uploads (${counts.admin})` },
                        { key: 'processing', label: `Processing (${counts.processing})` },
                        { key: 'ready', label: `Ready (${counts.ready})` },
                        { key: 'failed', label: `Failed (${counts.failed})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        role="tab"
                        aria-selected={statusFilter === tab.key}
                        className={`adm-pill-btn${statusFilter === tab.key ? ' is-on' : ''}`}
                        onClick={() => setStatusFilter(tab.key)}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="adm-filter-bar" role="group" aria-label="Filter by gender">
                    {(['all', 'female', 'male'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        className={`adm-pill-btn${genderFilter === g ? ' is-on' : ''}`}
                        onClick={() => setGenderFilter(g)}
                      >
                        {g === 'all' ? 'All models' : g === 'female' ? 'Female' : 'Male'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="adm-list">
                  {filteredProducts.map((p) => {
                    const status = p.processing.status;
                    const thumbStyle = getProductThumbStyle(p, 400);
                    const isEditing = editingKey === p.key;
                    return (
                      <article className="adm-item" key={p.key}>
                        <div className="adm-thumb-box" title={p.name}>
                          <div className="adm-thumb-img" style={thumbStyle} />
                        </div>

                        <div className="adm-item-main">
                          {isEditing ? (
                            <div className="adm-field-row">
                              <input
                                className="adm-input"
                                type="text"
                                aria-label="Edit piece name"
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                              />
                              <input
                                className="adm-input"
                                type="number"
                                min={0}
                                step="0.01"
                                aria-label="Edit piece price"
                                value={editPrice}
                                onChange={(e) => setEditPrice(e.target.value)}
                              />
                            </div>
                          ) : (
                            <div className="adm-item-top">
                              <span className="adm-item-name">{p.name}</span>
                              <span className="adm-item-price">{formatMaisonPrice(p.price)}</span>
                              <span className="adm-badge">
                                {p.gender} · {MAISON_CAT_NAMES[p.cat]}
                              </span>
                              {!p.published && <span className="adm-badge">Hidden</span>}
                              {p.budgetEligible && p.price <= STUDIO_BUDGET_CAP_NGN && (
                                <span className="adm-badge">Under {formatMoney(STUDIO_BUDGET_CAP_NGN)}</span>
                              )}
                              <span className={`adm-badge adm-badge--${status}`}>
                                {status === 'processing'
                                  ? `Processing ${p.processing.progress}%`
                                  : status === 'queued'
                                    ? 'Queued'
                                    : status === 'failed'
                                      ? 'Failed'
                                      : 'Ready'}
                              </span>
                            </div>
                          )}

                          <div className="adm-meta-line">
                            {p.storeLabel} · key: <code>{p.key}</code>
                            {p.processing.step ? ` · ${p.processing.step}` : ''}
                          </div>

                          {p.processing.error && (
                            <div className="adm-meta-line" style={{ color: '#9e2a2b' }}>
                              Notice: {p.processing.error}
                            </div>
                          )}

                          <div className="adm-badge-row">
                            <span className="adm-badge">
                              {p.assets.cutoutUrl ? 'Cutout PNG' : 'Sprite / Orig'}
                              {p.assets.overrides.cutout ? ' (Override)' : ''}
                            </span>
                            <span className="adm-badge">
                              {p.assets.spinFrames.length > 0
                                ? `${p.assets.spinFrames.length}× 360° frames`
                                : '2D Fallback'}
                            </span>
                            <span className="adm-badge">
                              {p.assets.glbUrl || p.model3d.glbUrl
                                ? '.GLB Ready'
                                : 'No .GLB (Optional)'}
                            </span>
                          </div>
                        </div>

                        <div className="adm-item-actions">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                className="adm-btn adm-btn--sm adm-btn--primary"
                                onClick={async () => {
                                  const num = Number(editPrice);
                                  if (!editName.trim() || !Number.isFinite(num) || num < 0) {
                                    setNotice('Enter a valid name and price.');
                                    return;
                                  }
                                  const ok = await handlePatchProduct(
                                    p.key,
                                    { name: editName.trim(), price: num },
                                    `Updated "${editName.trim()}".`
                                  );
                                  if (ok) setEditingKey(null);
                                }}
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                className="adm-btn adm-btn--sm"
                                onClick={() => setEditingKey(null)}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="adm-btn adm-btn--sm"
                                onClick={() => {
                                  setEditingKey(p.key);
                                  setEditName(p.name);
                                  setEditPrice(String(p.price));
                                }}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="adm-btn adm-btn--sm"
                                onClick={() =>
                                  void handlePatchProduct(
                                    p.key,
                                    { published: !p.published },
                                    p.published
                                      ? `Hidden "${p.name}" from Studio.`
                                      : `Published "${p.name}" to Studio.`
                                  )
                                }
                              >
                                {p.published ? 'Hide' : 'Publish'}
                              </button>
                              <button
                                type="button"
                                className="adm-btn adm-btn--sm"
                                onClick={() => void handleReprocess(p.key, { generateGlb: false })}
                              >
                                Re-run
                              </button>
                              <button
                                type="button"
                                className="adm-btn adm-btn--sm"
                                onClick={() => setOverrideProductKey(p.key)}
                              >
                                Override
                              </button>
                              {p.source === 'admin' && (
                                <button
                                  type="button"
                                  className="adm-btn adm-btn--sm adm-btn--danger"
                                  onClick={() => void handleDelete(p)}
                                >
                                  Delete
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            </div>
          </>
        )}
      </div>

      <AssetOverrideModal
        product={overrideProduct}
        onClose={() => setOverrideProductKey(null)}
        onUpdated={(updated) => {
          setProducts((prev) => prev.map((p) => (p.key === updated.key ? updated : p)));
        }}
        onReprocess={handleReprocess}
        onNotify={setNotice}
      />
    </div>
  );
}
