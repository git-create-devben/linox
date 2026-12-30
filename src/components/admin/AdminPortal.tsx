'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { adminFetch } from '@/lib/admin-client';
import type { ProductStatusFilter } from '@/lib/admin-products';
import { replayEdits } from '@/lib/replay-edits';
import type { LookCacheStats, StudioJob, StudioProduct } from '@/lib/studio-types';
import type { HomePageConfig } from '@/types/homepage';
import type { LinoxOrder } from '@/types/orders';
import { AdminHome } from './AdminHome';
import { ConnectedApps } from './ConnectedApps';
import { DeliveryEditor } from './DeliveryEditor';
import { LookbookManager } from './LookbookManager';
import { LooksEditor } from './LooksEditor';
import { OrdersManager, type OrderFilter } from './OrdersManager';
import { ProductsManager } from './ProductsManager';
import { StoreTextEditor } from './StoreTextEditor';
import { StudioManager } from './StudioManager';
import type { Notify } from './use-image-upload';
import '@/styles/admin-portal.css';

interface AdminPortalProps {
  initialProducts: StudioProduct[];
  initialJobs: StudioJob[];
  initialStats: LookCacheStats;
  initialHomepage: HomePageConfig;
  initialOrders: LinoxOrder[];
  adminEmail: string;
  /** AI apps can be connected to this store. */
  hasAiAccess: boolean;
}

const SECTIONS = [
  { key: 'home', label: 'Home', icon: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z' },
  { key: 'orders', label: 'Orders', icon: 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2' },
  {
    key: 'products',
    label: 'Products',
    icon: 'M8 4 3 7l2 4 2-1v10h10V10l2 1 2-4-5-3a4 4 0 0 1-8 0z',
  },
  { key: 'looks', label: 'Home page looks', icon: 'M5 3h14v18H5zM12 8.5a1.5 1.5 0 1 0 0-.01M9 17v-3a3 3 0 0 1 6 0v3' },
  { key: 'lookbook', label: 'Lookbook', icon: 'M3 5h13v14H3zM16 7l5 1-2 12-3-.5M3 15l4-4 4 4 2-2 3 3' },
  { key: 'text', label: 'Banner and text', icon: 'M4 6h16M4 12h16M4 18h9' },
  {
    key: 'delivery',
    label: 'Delivery and returns',
    icon: 'M2 6h12v10H2zM14 10h4l4 3v3h-8zM6 19a1.5 1.5 0 1 0 0-.01M18 19a1.5 1.5 0 1 0 0-.01',
  },
  { key: 'studio', label: '360° Studio', icon: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9' },
  { key: 'ai', label: 'AI access', icon: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4' },
] as const;

type SectionKey = (typeof SECTIONS)[number]['key'];

/** Sections with their own spot on the phone bar; the rest sit under More. */
const MAIN_SECTIONS: readonly SectionKey[] = ['home', 'orders', 'products'];

const SECTION_HELP: Record<SectionKey, string> = {
  home: '',
  orders: 'Move paid orders along and keep customers posted.',
  products: 'Change a price right here, or open a product to edit everything else.',
  looks: 'The model photos at the top of your home page.',
  lookbook: 'Photos of models wearing LINØX, shown on the Lookbook page.',
  text: 'Your announcement, headline and other words on the home page.',
  delivery: 'Shown under Add to bag on every product.',
  studio: 'Clothes shoppers can try on in 3D.',
  ai: 'AI apps that can look after the store for you, and what was changed through them.',
};

const sectionsFor = (hasAiAccess: boolean) =>
  SECTIONS.filter((entry) => entry.key !== 'ai' || hasAiAccess);

function sectionFromHash(hasAiAccess: boolean): SectionKey {
  const key = window.location.hash.slice(1);
  return sectionsFor(hasAiAccess).find((entry) => entry.key === key)?.key ?? 'home';
}

function SectionIcon({ path }: { path: string }) {
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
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
  hasAiAccess,
}: AdminPortalProps) {
  const { getIdToken } = useAuth();
  const toast = useToast();
  const router = useRouter();

  // Rendered only after the browser has loaded the admin data, so the address is always available
  const [section, setSection] = useState<SectionKey>(() => sectionFromHash(hasAiAccess));
  const [moreOpen, setMoreOpen] = useState(false);
  const [studioVisited, setStudioVisited] = useState(section === 'studio');

  const [published, setPublished] = useState(initialHomepage);
  const [draft, setDraft] = useState(initialHomepage);
  const [publishing, setPublishing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const [loadingLatest, setLoadingLatest] = useState(false);
  const dirty = draft !== published;
  // Editors are inert while these run, so nothing is changed against a version about to be replaced
  const editorsLocked = publishing || resetting || loadingLatest;
  // Edits that still arrive during a publish, such as a finished photo upload
  const editsDuringSave = useRef<((prev: HomePageConfig) => HomePageConfig)[] | null>(null);

  // The Lookbook is saved and published on its own, so it has its own bar
  const [lookbookDirty, setLookbookDirty] = useState(false);
  const barShown = section === 'lookbook' ? lookbookDirty : dirty;

  const [orders, setOrders] = useState(initialOrders);
  const [orderView, setOrderView] = useState<{ filter: OrderFilter; id?: string }>({
    filter: 'active',
  });
  const [productStatus, setProductStatus] = useState<ProductStatusFilter>('all');
  const [startAdding, setStartAdding] = useState(false);

  const notify = useCallback<Notify>(
    (message, tone = 'success') => {
      if (!message.trim()) return;
      toast.show({
        tone,
        eyebrow: 'LINØX ADMIN',
        title: tone === 'error' ? 'Check this' : 'Done',
        message,
      });
    },
    [toast]
  );

  useEffect(() => {
    const onHashChange = () => {
      const next = sectionFromHash(hasAiAccess);
      setSection(next);
      setMoreOpen(false);
      if (next === 'studio') setStudioVisited(true);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [hasAiAccess]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const goTo = (next: SectionKey) => {
    window.location.hash = next;
  };

  const updateDraft = useCallback((updater: (prev: HomePageConfig) => HomePageConfig) => {
    editsDuringSave.current?.push(updater);
    setDraft(updater);
  }, []);

  const publish = async (config: HomePageConfig) => {
    if (publishing) return;
    setDraft(config);
    setPublishing(true);
    editsDuringSave.current = [];
    try {
      const res = await adminFetch(getIdToken, '/api/admin/homepage', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        // The published version, not the draft's: edits made during a save must not conflict with it
        body: JSON.stringify({ ...config, baseUpdatedAt: published.updatedAt }),
      });
      const data = (await res.json()) as {
        config?: HomePageConfig;
        stockKept?: boolean;
        message?: string;
      };
      if (res.status === 409) {
        setConflict(data.message ?? 'Someone else changed the store.');
        return;
      }
      const saved = data.config;
      if (!res.ok || !saved) throw new Error(data.message ?? 'Your changes were not published.');
      setPublished(saved);
      // Edits made while this was sending stay as unpublished changes, on top of what was saved
      setDraft(replayEdits(saved, editsDuringSave.current ?? []));
      setConflict(null);
      router.refresh();
      notify(
        data.stockKept
          ? 'Published. Stock counts were kept from recent sales, so check any stock you edited.'
          : 'Published. Shoppers can see your changes now.'
      );
    } catch (err) {
      notify(
        `${err instanceof Error ? err.message : 'Your changes were not published.'} They are still here, so you can try again.`,
        'error'
      );
    } finally {
      editsDuringSave.current = null;
      setPublishing(false);
    }
  };

  const discard = () => {
    if (!window.confirm('Undo every change you have not published?')) return;
    setDraft(published);
    setConflict(null);
  };

  const loadLatest = async () => {
    if (!window.confirm('Load the latest version? Your unpublished changes will be lost.')) return;
    setLoadingLatest(true);
    try {
      const res = await adminFetch(getIdToken, '/api/admin/homepage', { cache: 'no-store' });
      const data = (await res.json()) as { config?: HomePageConfig; message?: string };
      if (!res.ok || !data.config) throw new Error(data.message ?? 'The request failed.');
      setPublished(data.config);
      setDraft(data.config);
      setConflict(null);
    } catch (err) {
      notify(
        `The latest version couldn't be loaded. ${err instanceof Error ? err.message : ''} Your changes are still here.`,
        'error'
      );
    } finally {
      setLoadingLatest(false);
    }
  };

  const resetStore = async () => {
    setResetting(true);
    try {
      const res = await adminFetch(getIdToken, '/api/admin/homepage', { method: 'POST' });
      const data = (await res.json()) as { config?: HomePageConfig; message?: string };
      if (!res.ok || !data.config) throw new Error(data.message ?? 'The store was not reset.');
      setPublished(data.config);
      setDraft(data.config);
      setConflict(null);
      router.refresh();
      notify('The store is back to how it started.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'The store was not reset.', 'error');
    } finally {
      setResetting(false);
    }
  };

  const toPrepare = orders.filter((order) => order.status === 'confirmed').length;
  const sections = sectionsFor(hasAiAccess);
  const active = SECTIONS.find((entry) => entry.key === section) ?? SECTIONS[0];
  const inMore = !MAIN_SECTIONS.includes(section);

  const navButton = (entry: (typeof SECTIONS)[number]) => (
    <button
      key={entry.key}
      type="button"
      className={`adm-nav-item${section === entry.key ? ' is-on' : ''}`}
      aria-current={section === entry.key ? 'page' : undefined}
      onClick={() => {
        setMoreOpen(false);
        if (entry.key === 'orders') setOrderView({ filter: 'active' });
        goTo(entry.key);
      }}
    >
      <SectionIcon path={entry.icon} />
      <span>{entry.label}</span>
      {entry.key === 'orders' && toPrepare > 0 && (
        <span className="adm-nav-count" aria-label={`${toPrepare} to prepare`}>
          {toPrepare}
        </span>
      )}
      {entry.key === 'lookbook' && lookbookDirty && (
        <span className="adm-save-dot" role="img" aria-label="Not published yet" />
      )}
    </button>
  );

  return (
    <div className={`adm-page${barShown ? ' has-save-dock' : ''}`}>
      <div className="adm-layout">
        <aside className="adm-sidebar">
          <nav aria-label="Admin">{sections.map(navButton)}</nav>
          <div className="adm-sidebar-foot">
            <Link href="/" target="_blank">
              Open the store
            </Link>
            <Link href="/orders" target="_blank">
              Open Track Orders
            </Link>
            <span title={adminEmail}>{adminEmail}</span>
          </div>
        </aside>

        <div className="adm-main">
          <header className="adm-section-header">
            <h1>{active.label}</h1>
            {SECTION_HELP[section] && <p>{SECTION_HELP[section]}</p>}
          </header>

          {/* Stays mounted so uploads and unpublished photos survive moving between pages */}
          <LookbookManager
            active={section === 'lookbook'}
            homepage={published}
            onDirtyChange={setLookbookDirty}
            onNotify={notify}
          />
          {section === 'home' && (
            <AdminHome
              draft={draft}
              orders={orders}
              onOpenOrders={(filter, id) => {
                setOrderView({ filter, id });
                goTo('orders');
              }}
              onOpenProducts={(status) => {
                setProductStatus(status);
                goTo('products');
              }}
              onAddProduct={() => {
                setProductStatus('all');
                setStartAdding(true);
                goTo('products');
              }}
              onEditBanner={() => goTo('text')}
            />
          )}
          {section === 'orders' && (
            <OrdersManager
              key={`${orderView.filter}-${orderView.id ?? ''}`}
              initialOrders={orders}
              initialFilter={orderView.filter}
              initialOrderId={orderView.id}
              onUpdated={setOrders}
              onNotify={notify}
            />
          )}
          <div inert={editorsLocked}>
            {section === 'products' && (
              <ProductsManager
                draft={draft}
                dirty={dirty}
                publishing={publishing}
                status={productStatus}
                onStatusChange={setProductStatus}
                startAdding={startAdding}
                onAddingHandled={() => setStartAdding(false)}
                onChange={setDraft}
                onPublish={(next) => void publish(next)}
                onNotify={notify}
              />
            )}
            {section === 'looks' && (
              <LooksEditor draft={draft} updateDraft={updateDraft} onNotify={notify} />
            )}
            {section === 'text' && (
              <StoreTextEditor
                draft={draft}
                updateDraft={updateDraft}
                busy={publishing || resetting}
                onReset={() => void resetStore()}
              />
            )}
            {section === 'delivery' && <DeliveryEditor draft={draft} updateDraft={updateDraft} />}
          </div>
          {section === 'ai' && <ConnectedApps />}
          {/* Stays mounted once opened, so photo processing keeps updating in the background */}
          {studioVisited && (
            <div hidden={section !== 'studio'}>
              <StudioManager
                initialProducts={initialProducts}
                initialJobs={initialJobs}
                initialStats={initialStats}
                onNotify={notify}
              />
            </div>
          )}
        </div>
      </div>

      {dirty && section !== 'lookbook' && (
        <div className="adm-save-dock" role="region" aria-label="Unpublished changes">
          <div className={`adm-save-dock-inner${conflict ? ' has-alert' : ''}`}>
            {conflict && (
              <p className="adm-save-dock-alert" role="alert">
                {conflict}
              </p>
            )}
            <div className="adm-save-dock-copy">
              <span className="adm-save-dot" aria-hidden="true" />
              <strong>Not published yet</strong>
            </div>
            <div className="adm-save-dock-actions">
              {conflict && (
                <button
                  type="button"
                  className="adm-btn"
                  disabled={publishing || loadingLatest}
                  onClick={() => void loadLatest()}
                >
                  {loadingLatest ? 'Loading…' : 'Load latest version'}
                </button>
              )}
              <button
                type="button"
                className="adm-btn"
                disabled={publishing || loadingLatest}
                onClick={discard}
              >
                Undo all
              </button>
              <button
                type="button"
                className="adm-btn adm-btn--primary"
                disabled={publishing || resetting || loadingLatest}
                onClick={() => void publish(draft)}
              >
                {publishing ? 'Publishing…' : 'Publish'}
              </button>
            </div>
          </div>
        </div>
      )}

      {moreOpen && (
        <div className="adm-more-sheet" id="adm-more-sheet">
          <button
            type="button"
            className="adm-more-shade"
            aria-label="Close menu"
            onClick={() => setMoreOpen(false)}
          />
          <nav aria-label="More admin pages">
            {sections.filter((entry) => !MAIN_SECTIONS.includes(entry.key)).map(navButton)}
            <Link className="adm-nav-item" href="/" target="_blank">
              <SectionIcon path="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />
              <span>Open the store</span>
            </Link>
          </nav>
        </div>
      )}
      <nav className="adm-tabbar" aria-label="Admin">
        {sections.filter((entry) => MAIN_SECTIONS.includes(entry.key)).map(navButton)}
        <button
          type="button"
          className={`adm-nav-item${inMore || moreOpen ? ' is-on' : ''}`}
          aria-expanded={moreOpen}
          aria-controls="adm-more-sheet"
          onClick={() => setMoreOpen((v) => !v)}
        >
          <SectionIcon path="M4 7h16M4 12h16M4 17h16" />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
