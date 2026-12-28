'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { clampDiscountPct, formatMoney, getDiscountedPrice, STUDIO_BUDGET_CAP_NGN } from '@/lib/money';
import {
  AVAILABLE_PIECES_PRESETS,
  DISCOUNT_PRESETS,
  normalizeAvailablePieces,
} from '@/lib/product-availability';
import { parseNairaPrice } from '@/lib/catalog-price-sync';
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

type AdminSection = 'pricing' | 'orders' | 'looks' | 'copy' | 'studio';
type StatusFilter = 'all' | 'admin' | 'processing' | 'ready' | 'failed' | 'archived';

const SECTION_META: Record<AdminSection, { title: string; subtitle: string }> = {
  pricing: {
    title: 'Pricing & Stock',
    subtitle: 'Set Naira prices, discounts, available pieces, and archive status across the store.',
  },
  orders: {
    title: 'Orders & Tracking',
    subtitle: 'Manage customer orders, update delivery stages, and send live updates.',
  },
  looks: {
    title: 'Runway Looks',
    subtitle: 'Edit hero editorial portraits, order, and interactive piece pins.',
  },
  copy: {
    title: 'Banner & Copy',
    subtitle: 'Customize the announcement tag, hero headline, bundle offer, and store info.',
  },
  studio: {
    title: '360° Studio',
    subtitle: 'Upload Studio garments, run background processing, and manage cached looks.',
  },
};

function NavIcon({ name }: { name: AdminSection }) {
  const props = {
    width: 16,
    height: 16,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (name === 'pricing') {
    return (
      <svg {...props}>
        <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
        <circle cx="7" cy="7" r="1.2" />
      </svg>
    );
  }
  if (name === 'orders') {
    return (
      <svg {...props}>
        <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
        <line x1="3" y1="6" x2="21" y2="6" />
        <path d="M16 10a4 4 0 0 1-8 0" />
      </svg>
    );
  }
  if (name === 'looks') {
    return (
      <svg {...props}>
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <path d="M21 15l-5-5L5 21" />
      </svg>
    );
  }
  if (name === 'copy') {
    return (
      <svg {...props}>
        <path d="M3 11l18-5v12L3 14v-3z" />
        <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
      </svg>
    );
  }
  return (
    <svg {...props}>
      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
      <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
      <line x1="12" y1="22.08" x2="12" y2="12" />
    </svg>
  );
}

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
  const router = useRouter();

  const [section, setSection] = useState<AdminSection>('pricing');
  const [homepageConfig, setHomepageConfig] = useState<HomePageConfig>(initialHomepage);
  const [draft, setDraft] = useState<HomePageConfig>(initialHomepage);
  const [dirty, setDirty] = useState(false);
  const [savingHome, setSavingHome] = useState(false);
  const [resettingHome, setResettingHome] = useState(false);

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
  const [editDiscountPct, setEditDiscountPct] = useState('0');
  const [editAvailablePieces, setEditAvailablePieces] = useState('');
  const [prebaking, setPrebaking] = useState(false);
  const [mobileUploadOpen, setMobileUploadOpen] = useState(false);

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

  const updateDraft = useCallback((updater: (prev: HomePageConfig) => HomePageConfig) => {
    setDraft((prev) => updater(prev));
    setDirty(true);
  }, []);

  const handleSaveHomepage = useCallback(async () => {
    setSavingHome(true);
    try {
      const res = await adminFetch(getIdToken, '/api/admin/homepage', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = (await res.json()) as { config?: HomePageConfig; message?: string };
      if (!res.ok || !data.config) {
        throw new Error(data.message ?? 'Unable to publish changes.');
      }
      setHomepageConfig(data.config);
      setDraft(data.config);
      setDirty(false);
      router.refresh();
      setNotice('All Home Page & pricing changes published live.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSavingHome(false);
    }
  }, [draft, getIdToken, router, setNotice]);

  const handleDiscardDraft = useCallback(() => {
    setDraft(homepageConfig);
    setDirty(false);
    setNotice('Unsaved changes discarded.');
  }, [homepageConfig, setNotice]);

  const handleResetHomepage = useCallback(async () => {
    setResettingHome(true);
    try {
      const res = await adminFetch(getIdToken, '/api/admin/homepage', {
        method: 'POST',
      });
      const data = (await res.json()) as { config?: HomePageConfig; message?: string };
      if (!res.ok || !data.config) {
        throw new Error(data.message ?? 'Unable to reset Home Page.');
      }
      setHomepageConfig(data.config);
      setDraft(data.config);
      setDirty(false);
      router.refresh();
      setNotice('Home Page restored to factory defaults.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setResettingHome(false);
    }
  }, [getIdToken, router, setNotice]);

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
    setMobileUploadOpen(false);
  }, []);

  const handlePatchProduct = useCallback(
    async (
      key: string,
      patch: {
        name?: string;
        price?: number;
        published?: boolean;
        archived?: boolean;
        discountPct?: number | null;
        availablePieces?: number | null;
      },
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
    [getIdToken, setNotice]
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
    [getIdToken, setNotice]
  );

  const handleDelete = useCallback(
    async (product: StudioProduct) => {
      if (
        typeof window !== 'undefined' &&
        !window.confirm(`Delete "${product.name}" from 360° Studio?`)
      ) {
        return;
      }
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
    [getIdToken, setNotice]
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
          `Started ${mode === 'ai-tryon' ? 'AI Try-On' : 'fast $0 composite'} look pre-bake.`
        );
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Unable to pre-bake looks');
      } finally {
        setPrebaking(false);
      }
    },
    [getIdToken, setNotice]
  );

  const counts = useMemo(() => {
    let admin = 0;
    let processing = 0;
    let ready = 0;
    let failed = 0;
    let archived = 0;
    for (const p of products) {
      if (p.archived) archived += 1;
      if (p.source === 'admin') admin += 1;
      if (p.processing.status === 'queued' || p.processing.status === 'processing') processing += 1;
      else if (p.processing.status === 'failed') failed += 1;
      else ready += 1;
    }
    return { total: products.length, admin, processing, ready, failed, archived };
  }, [products]);

  const unpricedRailCount = useMemo(() => {
    let unpriced = 0;
    for (const cat of Object.values(draft.railCategories)) {
      for (const it of cat.items) {
        if (!it.archived && parseNairaPrice(it.price) <= 0) unpriced += 1;
      }
    }
    return unpriced;
  }, [draft.railCategories]);

  const totalRailCount = useMemo(
    () =>
      Object.values(draft.railCategories).reduce(
        (sum, cat) => sum + cat.items.filter((it) => !it.archived).length,
        0
      ),
    [draft.railCategories]
  );

  const activeOrderCount = useMemo(
    () => orders.filter((o) => o.status !== 'delivered').length,
    [orders]
  );

  const announcementLive = Boolean(
    draft.announcement.enabled && draft.announcement.message.trim()
  );

  const navItems: Array<{
    key: AdminSection;
    label: string;
    badge: string;
    tone?: 'warn' | 'ok' | 'muted';
  }> = [
    {
      key: 'pricing',
      label: 'Pricing & Stock',
      badge: unpricedRailCount > 0 ? `${unpricedRailCount} ₦0` : String(totalRailCount),
      tone: unpricedRailCount > 0 ? 'warn' : undefined,
    },
    {
      key: 'orders',
      label: 'Orders & Tracking',
      badge: String(activeOrderCount),
      tone: activeOrderCount > 0 ? 'ok' : undefined,
    },
    {
      key: 'looks',
      label: 'Runway Looks',
      badge: String(draft.looks.length),
    },
    {
      key: 'copy',
      label: 'Banner & Copy',
      badge: announcementLive ? 'Live' : 'Off',
      tone: announcementLive ? 'ok' : 'muted',
    },
    {
      key: 'studio',
      label: '360° Studio',
      badge: 'Waitlist',
      tone: 'muted',
    },
  ];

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
      if (statusFilter === 'archived' && !p.archived) return false;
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

  const activeMeta = SECTION_META[section];

  return (
    <div className={`adm-page${dirty ? ' has-save-dock' : ''}`}>
      <div className="adm-layout">
        {/* Desktop Sticky Sidebar */}
        <aside className="adm-sidebar" aria-label="Admin navigation">
          <div className="adm-sidebar-head">
            <span className="adm-banner-kicker">LINØX ADMIN</span>
            <strong className="adm-sidebar-email" title={adminEmail}>
              {adminEmail}
            </strong>
          </div>

          <nav className="adm-sidebar-nav" role="tablist" aria-label="Admin sections">
            {navItems.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={section === item.key}
                className={`adm-nav-item${section === item.key ? ' is-on' : ''}`}
                onClick={() => setSection(item.key)}
              >
                <span className="adm-nav-item-left">
                  <NavIcon name={item.key} />
                  <span>{item.label}</span>
                </span>
                <span
                  className={`adm-nav-badge${item.tone ? ` is-${item.tone}` : ''}`}
                >
                  {item.badge}
                </span>
              </button>
            ))}
          </nav>

          <div className="adm-sidebar-foot">
            <Link href="/" className="adm-btn" style={{ width: '100%' }}>
              View Live Store ↗
            </Link>
            <Link href="/orders" className="adm-btn" style={{ width: '100%' }}>
              Track Orders Page ↗
            </Link>
          </div>
        </aside>

        {/* Main Workspace Area */}
        <div className="adm-main">
          {/* Mobile & Tablet Horizontal Scroll Nav Bar */}
          <div className="adm-mobile-nav-wrap">
            <div className="adm-mobile-nav" role="tablist" aria-label="Admin sections">
              {navItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={section === item.key}
                  className={`adm-mobile-tab${section === item.key ? ' is-on' : ''}`}
                  onClick={() => setSection(item.key)}
                >
                  <NavIcon name={item.key} />
                  <span>{item.label}</span>
                  <span className={`adm-nav-badge${item.tone ? ` is-${item.tone}` : ''}`}>
                    {item.badge}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Compact Contextual Section Header */}
          <header className="adm-section-header">
            <div className="adm-section-header-copy">
              <h1>{activeMeta.title}</h1>
              <p>{activeMeta.subtitle}</p>
            </div>
            <div className="adm-section-header-actions">
              <span className={`adm-badge ${dirty ? 'adm-badge--processing' : 'adm-badge--ready'}`}>
                {dirty ? 'Unsaved draft' : 'Published live'}
              </span>
              <Link href="/" className="adm-btn adm-btn--sm adm-mobile-store-link">
                Store ↗
              </Link>
            </div>
          </header>

          {/* Active Section Content */}
          {section === 'pricing' || section === 'looks' || section === 'copy' ? (
            <HomepageEditor
              section={section}
              draft={draft}
              updateDraft={updateDraft}
              saving={savingHome}
              resetting={resettingHome}
              onReset={() => void handleResetHomepage()}
              onNotify={setNotice}
            />
          ) : section === 'orders' ? (
            <OrdersManager
              initialOrders={orders}
              onUpdated={setOrders}
              onNotify={setNotice}
            />
          ) : (
            <div className="adm-section-stack">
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

              <div className="adm-studio-mobile-toggle">
                <button
                  type="button"
                  className="adm-btn adm-btn--primary"
                  style={{ width: '100%' }}
                  onClick={() => setMobileUploadOpen((v) => !v)}
                >
                  {mobileUploadOpen ? 'Hide Upload Form' : '+ Upload New 360° Piece'}
                </button>
              </div>

              <div className="adm-grid">
                <div className={`adm-col adm-studio-upload-col${mobileUploadOpen ? ' is-open' : ''}`}>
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
                    <div className="adm-scroll-pills" role="tablist" aria-label="Filter by status">
                      {(
                        [
                          { key: 'all', label: `All (${counts.total})` },
                          { key: 'admin', label: `Uploads (${counts.admin})` },
                          { key: 'processing', label: `Processing (${counts.processing})` },
                          { key: 'ready', label: `Ready (${counts.ready})` },
                          { key: 'failed', label: `Failed (${counts.failed})` },
                          { key: 'archived', label: `Archived (${counts.archived})` },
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

                    <div className="adm-scroll-pills" role="group" aria-label="Filter by gender">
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
                              <div className="adm-form">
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
                                <div className="adm-field-row">
                                  <select
                                    className="adm-select"
                                    aria-label="Edit piece discount"
                                    value={editDiscountPct}
                                    onChange={(e) => setEditDiscountPct(e.target.value)}
                                  >
                                    {DISCOUNT_PRESETS.map((pct) => (
                                      <option key={pct} value={String(pct)}>
                                        {pct === 0 ? 'No discount (0%)' : `${pct}% off`}
                                      </option>
                                    ))}
                                    {!(DISCOUNT_PRESETS as readonly number[]).includes(
                                      Number(editDiscountPct)
                                    ) && (
                                      <option value={editDiscountPct}>
                                        {editDiscountPct}% off
                                      </option>
                                    )}
                                  </select>
                                  <select
                                    className="adm-select"
                                    aria-label="Edit available pieces"
                                    value={editAvailablePieces}
                                    onChange={(e) => setEditAvailablePieces(e.target.value)}
                                  >
                                    <option value="">Unlimited stock</option>
                                    {AVAILABLE_PIECES_PRESETS.map((n) => (
                                      <option key={n} value={String(n)}>
                                        {n === 1 ? '1 piece' : `${n} pieces`}
                                      </option>
                                    ))}
                                    <option value="0">0 pieces (Sold out)</option>
                                    {editAvailablePieces !== '' &&
                                      editAvailablePieces !== '0' &&
                                      !(AVAILABLE_PIECES_PRESETS as readonly number[]).includes(
                                        Number(editAvailablePieces)
                                      ) && (
                                        <option value={editAvailablePieces}>
                                          {editAvailablePieces} pieces
                                        </option>
                                      )}
                                  </select>
                                </div>
                              </div>
                            ) : (
                              <div className="adm-item-top">
                                <span className="adm-item-name">{p.name}</span>
                                <span className="adm-item-price">
                                  {formatMaisonPrice(
                                    getDiscountedPrice(p.price, p.discountPct)
                                  )}
                                </span>
                                {clampDiscountPct(p.discountPct) > 0 && (
                                  <span className="adm-badge adm-badge--discount">
                                    -{clampDiscountPct(p.discountPct)}%
                                  </span>
                                )}
                                {typeof p.availablePieces === 'number' && (
                                  <span className="adm-badge">
                                    {p.availablePieces} {p.availablePieces === 1 ? 'pc' : 'pcs'}
                                  </span>
                                )}
                                <span className="adm-badge">
                                  {p.gender} · {MAISON_CAT_NAMES[p.cat]}
                                </span>
                                {p.archived && <span className="adm-badge adm-badge--archived">Archived</span>}
                                {!p.published && <span className="adm-badge">Hidden</span>}
                                {p.budgetEligible && p.price <= STUDIO_BUDGET_CAP_NGN && (
                                  <span className="adm-badge">
                                    Under {formatMoney(STUDIO_BUDGET_CAP_NGN)}
                                  </span>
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
                                      {
                                        name: editName.trim(),
                                        price: num,
                                        discountPct: clampDiscountPct(editDiscountPct),
                                        availablePieces:
                                          editAvailablePieces === ''
                                            ? null
                                            : normalizeAvailablePieces(editAvailablePieces) ?? null,
                                      },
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
                                    setEditDiscountPct(String(clampDiscountPct(p.discountPct)));
                                    setEditAvailablePieces(
                                      p.availablePieces !== undefined ? String(p.availablePieces) : ''
                                    );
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
                                  onClick={() =>
                                    void handlePatchProduct(
                                      p.key,
                                      { archived: !p.archived },
                                      p.archived
                                        ? `Restored "${p.name}" in Studio.`
                                        : `Archived "${p.name}".`
                                    )
                                  }
                                >
                                  {p.archived ? 'Restore' : 'Archive'}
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
                                <button
                                  type="button"
                                  className="adm-btn adm-btn--sm adm-btn--danger"
                                  onClick={() => void handleDelete(p)}
                                >
                                  Delete
                                </button>
                              </>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Sticky Floating Save Dock (shown on any tab when draft has unsaved changes) */}
      {dirty && (
        <div className="adm-save-dock" role="region" aria-label="Unsaved changes">
          <div className="adm-save-dock-inner">
            <div className="adm-save-dock-copy">
              <span className="adm-save-dot" aria-hidden="true" />
              <strong>Unsaved changes</strong>
              <span className="adm-save-dock-sub">Ready to publish live</span>
            </div>
            <div className="adm-save-dock-actions">
              <button
                type="button"
                className="adm-btn adm-btn--sm"
                disabled={savingHome}
                onClick={handleDiscardDraft}
              >
                Discard
              </button>
              <button
                type="button"
                className="adm-btn adm-btn--primary"
                disabled={savingHome || resettingHome}
                onClick={() => void handleSaveHomepage()}
              >
                {savingHome ? 'Publishing…' : 'Publish Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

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
