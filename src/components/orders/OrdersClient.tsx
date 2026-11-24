'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { formatMoney } from '@/lib/money';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import {
  ORDER_STAGE_INDEX,
  ORDER_STAGES,
  type LinoxOrder,
  type OrderStatus,
} from '@/types/orders';
import '@/styles/orders.css';

interface OrdersClientProps {
  initialOrders: LinoxOrder[];
  initialSelectedCode?: string;
}

const STAGE_PROGRESS_MAP: Record<
  OrderStatus,
  {
    pct: number;
    distanceKm: string;
    totalKm: string;
    cardPill: string;
    dueCopy: (etaFormatted: string) => string;
  }
> = {
  confirmed: {
    pct: 18,
    distanceKm: '2.4km',
    totalKm: '18.0km',
    cardPill: 'Confirmed',
    dueCopy: (eta) => `Studio dispatch · Due ${eta}`,
  },
  preparing: {
    pct: 38,
    distanceKm: '6.8km',
    totalKm: '18.0km',
    cardPill: 'Preparing',
    dueCopy: (eta) => `In studio prep · Due ${eta}`,
  },
  shipped: {
    pct: 62,
    distanceKm: '11.2km',
    totalKm: '18.0km',
    cardPill: 'On The Way',
    dueCopy: (eta) => `In transit · Arrival ${eta}`,
  },
  out_for_delivery: {
    pct: 84,
    distanceKm: '15.1km',
    totalKm: '18.0km',
    cardPill: 'On Deliver',
    dueCopy: (eta) => `Out for delivery · Arrival ${eta}`,
  },
  delivered: {
    pct: 100,
    distanceKm: '18.0km',
    totalKm: '18.0km',
    cardPill: 'Delivered',
    dueCopy: (eta) => `Delivered · ${eta}`,
  },
};

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatShortDate(dateStr: string): string {
  try {
    const parsed = dateStr.length === 10 ? new Date(`${dateStr}T12:00:00Z`) : new Date(dateStr);
    return new Intl.DateTimeFormat('en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(parsed);
  } catch {
    return dateStr;
  }
}

function stageLabel(status: OrderStatus): string {
  return ORDER_STAGES.find((s) => s.key === status)?.label ?? 'Confirmed';
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'LX';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getRailSpriteStyle(itemId: string): React.CSSProperties | null {
  const match = itemId.match(/^rail-[a-z]+-(\d+)-/i);
  if (!match) return null;
  const spriteIndex = Number(match[1]);
  if (!Number.isFinite(spriteIndex)) return null;
  const col = ((spriteIndex % 5) + 5) % 5;
  const row = Math.floor(spriteIndex / 5) === 1 ? 1 : 0;
  const posX = col * 25;
  const posY = row === 0 ? 9.64 : 84.34;
  return {
    backgroundImage: 'url("/assets/offcut-sheet.webp")',
    backgroundSize: '500% 256.6%',
    backgroundPosition: `${posX}% ${posY}%`,
    backgroundRepeat: 'no-repeat',
  };
}

function shortenDestination(customerName: string, address: string): string {
  const firstName = customerName.trim().split(/\s+/)[0] || 'Client';
  const cleanAddr = address.trim();
  if (!cleanAddr) return `${firstName}’s Home`;
  const firstPart = cleanAddr.split(',')[0]?.trim() || cleanAddr;
  const lastPart =
    cleanAddr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(-1)[0] || '';
  if (lastPart && lastPart.toLowerCase() !== firstPart.toLowerCase() && firstPart.length <= 22) {
    return `${firstPart}, ${lastPart}`;
  }
  return firstPart.length > 28 ? `${firstPart.slice(0, 26)}…` : firstPart;
}

/**
 * Customer-facing order tracking experience (`/orders`).
 * - View 1 (`grid`): 3-column order cards grid inspired by Image 1 in LINØX Porcelain & Glacier Mist palette.
 * - View 2 (`detail`): Track Order Preview with live van route canvas + Recent Orders switcher inspired by Image 2.
 */
export function OrdersClient({ initialOrders, initialSelectedCode }: OrdersClientProps) {
  const { user, loading, openAuthModal } = useAuth();
  const toast = useToast();

  const [orders, setOrders] = useState<LinoxOrder[]>(initialOrders);
  const [selectedId, setSelectedId] = useState<string>(() => {
    if (initialSelectedCode) {
      const hit = initialOrders.find(
        (o) => o.orderNumber.toUpperCase() === initialSelectedCode.toUpperCase()
      );
      if (hit) return hit.id;
    }
    return initialOrders[0]?.id ?? '';
  });
  const [viewMode, setViewMode] = useState<'grid' | 'detail'>(() =>
    initialSelectedCode ? 'detail' : 'grid'
  );
  const [visualTab, setVisualTab] = useState<'route' | 'linear'>('route');
  const [searchQuery, setSearchQuery] = useState('');
  const [fetching, setFetching] = useState(false);

  // Guest / direct Order # + Email lookup drawer
  const [lookupOpen, setLookupOpen] = useState(initialOrders.length === 0);
  const [lookupCode, setLookupCode] = useState(initialSelectedCode ?? '');
  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);

  const recentStripRef = useRef<HTMLDivElement | null>(null);

  const loadMyOrders = useCallback(async () => {
    if (!user) return;
    setFetching(true);
    try {
      const res = await fetch('/api/orders', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { orders?: LinoxOrder[] };
      const list = data.orders ?? [];
      setOrders(list);
      if (list.length > 0) {
        setLookupOpen(false);
        setSelectedId((prev) => (list.some((o) => o.id === prev) ? prev : list[0].id));
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setFetching(false);
    }
  }, [user]);

  useEffect(() => {
    if (!loading && user) {
      void loadMyOrders();
    }
  }, [loading, user, loadMyOrders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter((ord) => {
      const hay = `${ord.orderNumber} ${ord.customerName} ${ord.shippingAddress} ${ord.items
        .map((i) => i.name)
        .join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [orders, searchQuery]);

  const activeOrder = useMemo(
    () =>
      orders.find((o) => o.id === selectedId) ??
      filteredOrders[0] ??
      orders[0] ??
      null,
    [orders, filteredOrders, selectedId]
  );

  // Automatically mark unread admin messages as read when the signed-in owner opens the order in detail view
  useEffect(() => {
    if (!user || !activeOrder || viewMode !== 'detail') return;
    const hasUnread = activeOrder.messages.some((m) => !m.readByCustomer);
    if (!hasUnread) return;

    fetch(`/api/orders/${encodeURIComponent(activeOrder.id)}/read`, {
      method: 'POST',
      credentials: 'same-origin',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { order?: LinoxOrder } | null) => {
        if (!data?.order) return;
        setOrders((prev) => prev.map((o) => (o.id === data.order!.id ? data.order! : o)));
      })
      .catch(() => {});
  }, [activeOrder, user, viewMode]);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = lookupCode.trim();
    const email = lookupEmail.trim();
    if (!code || !email) {
      toast.error({
        title: 'Missing details',
        message: 'Enter both your order number and email address.',
      });
      return;
    }

    setLookupBusy(true);
    try {
      const res = await fetch('/api/orders/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ orderNumber: code, email }),
      });
      const data = (await res.json()) as { order?: LinoxOrder; message?: string };
      if (!res.ok || !data.order) {
        toast.error({
          title: 'Order not found',
          message: data.message ?? 'Check your order number and email and try again.',
        });
        return;
      }

      setOrders((prev) => [data.order!, ...prev.filter((o) => o.id !== data.order!.id)]);
      setSelectedId(data.order.id);
      setViewMode('detail');
      setLookupOpen(false);
      toast.success({
        title: 'Order found',
        message: `Showing live status for ${data.order.orderNumber}.`,
      });
    } catch {
      toast.error({
        title: 'Connection error',
        message: 'Unable to look up that order right now.',
      });
    } finally {
      setLookupBusy(false);
    }
  };

  const openOrderDetails = (orderId: string) => {
    setSelectedId(orderId);
    setViewMode('detail');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const scrollRecentStrip = (dir: -1 | 1) => {
    const el = recentStripRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 310, behavior: 'smooth' });
  };

  const activeStageIdx = activeOrder ? ORDER_STAGE_INDEX[activeOrder.status] : 0;
  const activeStageProgress = activeOrder
    ? STAGE_PROGRESS_MAP[activeOrder.status]
    : STAGE_PROGRESS_MAP.confirmed;

  const stageTimestampMap = useMemo(() => {
    const map: Partial<Record<OrderStatus, string>> = {};
    if (!activeOrder) return map;
    for (const evt of activeOrder.timeline) {
      if (!map[evt.status]) {
        map[evt.status] = evt.at;
      }
    }
    return map;
  }, [activeOrder]);

  const totalUnreadMessages = useMemo(
    () =>
      orders.reduce(
        (sum, ord) => sum + ord.messages.filter((m) => !m.readByCustomer).length,
        0
      ),
    [orders]
  );

  return (
    <div className="ord-page">
      <div className="ord-shell">
        {/* Top Bar: Title + Search + Actions */}
        <header className="ord-topbar">
          <div className="ord-topbar__title">
            <span className="ord-kicker">LINØX CLIENT CARE</span>
            <h1>{viewMode === 'detail' && activeOrder ? 'Track Order' : 'Your Orders'}</h1>
            <p>
              {viewMode === 'detail' && activeOrder
                ? 'Monitor the status, studio preparation, and courier progress of your LINØX pieces in real time.'
                : 'Select any order card below to open live studio tracking, courier progress, and delivery updates.'}
            </p>
          </div>

          <div className="ord-topbar__controls">
            {orders.length > 0 && (
              <label className="ord-search-wrap" aria-label="Search orders">
                <svg
                  width={15}
                  height={15}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="M20 20l-3.5-3.5" />
                </svg>
                <input
                  type="search"
                  className="ord-search-input"
                  placeholder="Search Order #, piece, address…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </label>
            )}

            <button
              type="button"
              className="ord-icon-bell"
              aria-label={
                totalUnreadMessages > 0
                  ? `${totalUnreadMessages} unread studio updates`
                  : 'Order notifications'
              }
              onClick={() => {
                if (activeOrder) {
                  setViewMode('detail');
                } else {
                  setLookupOpen((open) => !open);
                }
              }}
            >
              <svg
                width={17}
                height={17}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                aria-hidden="true"
              >
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {totalUnreadMessages > 0 && <span className="ord-bell-dot" />}
            </button>

            {viewMode === 'detail' && orders.length > 0 && (
              <button
                type="button"
                className="ord-btn"
                id="back-to-orders-grid-btn"
                onClick={() => setViewMode('grid')}
              >
                ← All Orders ({orders.length})
              </button>
            )}

            <button
              type="button"
              className="ord-btn"
              onClick={() => setLookupOpen((open) => !open)}
            >
              {lookupOpen ? 'Hide lookup' : 'Track by order #'}
            </button>

            {user && (
              <>
                <Link href="/profile" className="ord-btn">
                  Delivery settings
                </Link>
                <button
                  type="button"
                  className="ord-btn"
                  disabled={fetching}
                  onClick={() => void loadMyOrders()}
                >
                  {fetching ? 'Refreshing…' : 'Refresh'}
                </button>
              </>
            )}

            <Link href="/" className="ord-btn ord-btn--primary">
              Back to Runway
            </Link>
          </div>
        </header>

        {/* Optional Order Number + Email Lookup Drawer */}
        {lookupOpen && (
          <section className="ord-glass" aria-label="Look up an order">
            <form className="ord-lookup" onSubmit={handleLookup}>
              <label className="ord-field">
                <span className="ord-label">Order number</span>
                <input
                  className="ord-input"
                  type="text"
                  placeholder="LNX-2611-4821"
                  value={lookupCode}
                  onChange={(e) => setLookupCode(e.target.value)}
                />
              </label>
              <label className="ord-field">
                <span className="ord-label">Email used at checkout</span>
                <input
                  className="ord-input"
                  type="email"
                  placeholder="you@example.com"
                  value={lookupEmail}
                  onChange={(e) => setLookupEmail(e.target.value)}
                />
              </label>
              <button type="submit" className="ord-btn ord-btn--primary" disabled={lookupBusy}>
                {lookupBusy ? 'Checking…' : 'Track order'}
              </button>
            </form>
          </section>
        )}

        {/* Empty State */}
        {orders.length === 0 ? (
          <section className="ord-glass ord-empty">
            <h2>{user ? 'No orders yet' : 'Sign in to view your orders'}</h2>
            <p>
              {user
                ? 'Once you complete an order from your styling bag, it will appear here automatically as an order card with live tracking and studio updates.'
                : 'Sign in with the account you used at checkout, or enter your order number and email above to track a specific delivery.'}
            </p>
            <div className="ord-hero-actions" style={{ marginTop: 8 }}>
              {!user && (
                <button
                  type="button"
                  className="ord-btn ord-btn--primary"
                  onClick={() => openAuthModal('signin')}
                >
                  Sign in
                </button>
              )}
              <Link href="/" className={`ord-btn${user ? ' ord-btn--primary' : ''}`}>
                Explore Collection
              </Link>
            </div>
          </section>
        ) : viewMode === 'grid' ? (
          /* ============================================================================
             VIEW 1: ORDER CARDS GRID (Inspired by Image 1 in LINØX Brand Colors)
             ============================================================================ */
          <section aria-label="Your order cards">
            <div className="ord-cards-grid">
              {filteredOrders.map((ord) => {
                const leadItem = ord.items[0];
                const totalItemsCount = ord.items.reduce((sum, item) => sum + item.quantity, 0);
                const stageMeta = STAGE_PROGRESS_MAP[ord.status] ?? STAGE_PROGRESS_MAP.confirmed;
                const unreadCount = ord.messages.filter((m) => !m.readByCustomer).length;
                const destinationShort = shortenDestination(ord.customerName, ord.shippingAddress);

                return (
                  <article
                    key={ord.id}
                    className="ord-grid-card"
                    onClick={() => openOrderDetails(ord.id)}
                  >
                    {/* Top Row: Order ID on left, Arrival + Status pills on right */}
                    <div className="ord-grid-card__top">
                      <div>
                        <span className="ord-grid-card__eyebrow">Order ID</span>
                        <h2 className="ord-grid-card__id">#{ord.orderNumber}</h2>
                      </div>
                      <div className="ord-grid-card__pills">
                        <span className="ord-grid-card__eta-pill">
                          Arrival {formatShortDate(ord.estimatedDelivery)}
                        </span>
                        <span
                          className={`ord-grid-card__status-pill${
                            ord.status === 'delivered'
                              ? ' is-delivered'
                              : ord.deliveryExtended
                                ? ' is-delayed'
                                : ''
                          }`}
                        >
                          {ord.deliveryExtended && ord.status !== 'delivered'
                            ? 'Extended'
                            : stageMeta.cardPill}
                        </span>
                      </div>
                    </div>

                    {/* Route Strip: Origin Pill -----> Destination Pill */}
                    <div className="ord-grid-card__route">
                      <span className="ord-route-chip">
                        <svg
                          width={13}
                          height={13}
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={1.8}
                          aria-hidden="true"
                        >
                          <rect x="1" y="3" width="15" height="13" rx="2" />
                          <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                          <circle cx="5.5" cy="18.5" r="2.5" />
                          <circle cx="18.5" cy="18.5" r="2.5" />
                        </svg>
                        <span>LINØX Studio</span>
                      </span>

                      <span className="ord-route-arrow" aria-hidden="true">
                        <span className="ord-route-arrow__dot" />
                        <span className="ord-route-arrow__line" />
                        <span className="ord-route-arrow__head">→</span>
                      </span>

                      <span className="ord-route-chip ord-route-chip--dest" title={ord.shippingAddress}>
                        <svg
                          width={13}
                          height={13}
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={1.8}
                          aria-hidden="true"
                        >
                          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                          <circle cx="12" cy="10" r="3" />
                        </svg>
                        <span>{destinationShort}</span>
                      </span>
                    </div>

                    {/* Featured Product Showcase Box */}
                    {leadItem && (
                      <div className="ord-grid-card__product">
                        <div className="ord-grid-card__thumb-wrap">
                          {leadItem.imageUrl ? (
                            <img
                              src={leadItem.imageUrl}
                              alt={leadItem.name}
                              className="ord-grid-card__thumb"
                              loading="lazy"
                            />
                          ) : getRailSpriteStyle(leadItem.id) ? (
                            <div
                              className="ord-grid-card__thumb-sprite"
                              style={getRailSpriteStyle(leadItem.id) ?? undefined}
                              role="img"
                              aria-label={leadItem.name}
                            />
                          ) : (
                            <div className="ord-grid-card__thumb-fallback" aria-hidden="true">
                              LX
                            </div>
                          )}
                        </div>
                        <div className="ord-grid-card__prod-info">
                          <h3 className="ord-grid-card__prod-name">{leadItem.name}</h3>
                          <p className="ord-grid-card__prod-price">
                            {formatMoney(ord.subtotal)}
                          </p>
                          <p className="ord-grid-card__prod-meta">
                            Size: <strong>{leadItem.size || 'Standard'}</strong>
                            {ord.items.length > 1 ? ` · +${ord.items.length - 1} more` : ''}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Card Footer: Item Count + Details Button */}
                    <div className="ord-grid-card__foot">
                      <span className="ord-grid-card__count">
                        {totalItemsCount} {totalItemsCount === 1 ? 'Item' : 'Items'}
                        {unreadCount > 0 && (
                          <span className="ord-grid-card__unread">
                            · {unreadCount} new note{unreadCount > 1 ? 's' : ''}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        className="ord-grid-card__details-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          openOrderDetails(ord.id);
                        }}
                      >
                        Details
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : (
          /* ============================================================================
             VIEW 2: TRACK ORDER PREVIEW + RECENT ORDERS STRIP (Inspired by Image 2)
             ============================================================================ */
          activeOrder && (
            <>
              <div className="ord-preview-section-head">
                <h2 className="ord-preview-heading">Order Preview</h2>
                {activeOrder.deliveryExtended && activeOrder.status !== 'delivered' && (
                  <span className="ord-pill ord-pill--delay">Delivery Extended by Studio</span>
                )}
              </div>

              <section
                className="ord-preview-card"
                aria-label={`Order preview for ${activeOrder.orderNumber}`}
              >
                {/* Left Specs Column */}
                <div className="ord-preview-specs">
                  <div className="ord-preview-id-block">
                    <span className="ord-spec-label">ORDER:</span>
                    <h3 className="ord-preview-id">ID {activeOrder.orderNumber}</h3>
                  </div>

                  <div className="ord-spec-block">
                    <span className="ord-spec-label">COURIER / VEHICLE</span>
                    <span className="ord-spec-value">
                      {activeOrder.carrier || 'LINØX Studio Dispatch Van'}
                    </span>
                  </div>

                  <div className="ord-spec-pair">
                    <div className="ord-spec-block">
                      <span className="ord-spec-label">DISTANCE COVERED</span>
                      <span className="ord-spec-metric">
                        <strong>{activeStageProgress.distanceKm}</strong>
                        <small> / {activeStageProgress.totalKm}</small>
                      </span>
                    </div>
                    <div className="ord-spec-block">
                      <span className="ord-spec-label">PERCENTAGE COVERED</span>
                      <span className="ord-spec-metric">
                        <strong>{activeStageProgress.pct}%</strong>
                      </span>
                    </div>
                  </div>

                  <div className="ord-spec-pair">
                    <div className="ord-spec-block">
                      <span className="ord-spec-label">PIECES</span>
                      <span className="ord-spec-value">
                        {activeOrder.items.reduce((s, i) => s + i.quantity, 0)}{' '}
                        {activeOrder.items.reduce((s, i) => s + i.quantity, 0) === 1
                          ? 'Piece'
                          : 'Pieces'}
                      </span>
                    </div>
                    <div className="ord-spec-block">
                      <span className="ord-spec-label">TOTAL PAID</span>
                      <span className="ord-spec-value">{formatMoney(activeOrder.subtotal)}</span>
                    </div>
                  </div>

                  <div className="ord-spec-block">
                    <span className="ord-spec-label">FROM</span>
                    <span className="ord-spec-value">LINØX Flagship Studio</span>
                  </div>

                  <div className="ord-spec-block">
                    <span className="ord-spec-label">DELIVERY ADDRESS</span>
                    <span className="ord-spec-value">{activeOrder.shippingAddress}</span>
                    {activeOrder.customerPhone && (
                      <span className="ord-spec-sub">Call: {activeOrder.customerPhone}</span>
                    )}
                  </div>
                </div>

                {/* Right Visual Canvas Column */}
                <div className="ord-preview-visual-col">
                  <div className="ord-preview-tabs-row">
                    <div className="ord-view-toggle" role="tablist" aria-label="Tracking view mode">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={visualTab === 'route'}
                        className={`ord-view-toggle__btn${visualTab === 'route' ? ' is-active' : ''}`}
                        onClick={() => setVisualTab('route')}
                      >
                        Linear view
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={visualTab === 'linear'}
                        className={`ord-view-toggle__btn${visualTab === 'linear' ? ' is-active' : ''}`}
                        onClick={() => setVisualTab('linear')}
                      >
                        Stage breakdown
                      </button>
                    </div>
                  </div>

                  {visualTab === 'route' ? (
                    <div className="ord-route-stage">
                      {/* Top Status Pill inside canvas */}
                      <div className="ord-route-stage__badge">
                        <span className="ord-route-stage__dot" />
                        <span>
                          {stageLabel(activeOrder.status)} · Est.{' '}
                          {activeOrder.status === 'delivered'
                            ? 'Delivered'
                            : formatShortDate(activeOrder.estimatedDelivery)}
                        </span>
                      </div>

                      {/* Floating Next Stop Callout Card */}
                      <div className="ord-next-stop-card">
                        <span className="ord-next-stop-card__label">
                          {activeOrder.status === 'delivered' ? 'Delivered To' : 'Next Stop'}
                        </span>
                        <strong className="ord-next-stop-card__addr">
                          {activeOrder.shippingAddress}
                        </strong>
                        {activeOrder.trackingNumber && (
                          <span className="ord-next-stop-card__trk">
                            Tracking #{activeOrder.trackingNumber}
                          </span>
                        )}
                      </div>

                      {/* Origin Pole + Road + Animated Delivery Van + Destination Pole */}
                      <div className="ord-road-scene">
                        <div className="ord-road-pole ord-road-pole--origin">
                          <span className="ord-road-pole__head" />
                          <span className="ord-road-pole__stem" />
                          <span className="ord-road-pole__caption">LINØX Studio</span>
                        </div>

                        <div className="ord-road-pole ord-road-pole--dest">
                          <span className="ord-road-pole__head ord-road-pole__head--dest" />
                          <span className="ord-road-pole__stem" />
                          <span className="ord-road-pole__caption">
                            {shortenDestination(
                              activeOrder.customerName,
                              activeOrder.shippingAddress
                            )}
                          </span>
                        </div>

                        {/* Studio Delivery Van positioned along the route according to order status */}
                        <div
                          className="ord-van-actor"
                          style={{
                            left: `clamp(10%, ${activeStageProgress.pct}%, 82%)`,
                          }}
                          aria-label={`Courier progress ${activeStageProgress.pct}%`}
                        >
                          <svg
                            viewBox="0 0 240 112"
                            className="ord-van-svg"
                            role="img"
                            aria-label="LINØX delivery van"
                          >
                            <defs>
                              <linearGradient id="linoxVanBody" x1="0" y1="0" x2="1" y2="1">
                                <stop offset="0%" stopColor="#FFFFFF" />
                                <stop offset="62%" stopColor="#F2F5F7" />
                                <stop offset="100%" stopColor="#DCE6EA" />
                              </linearGradient>
                              <linearGradient id="linoxVanGlass" x1="0" y1="0" x2="1" y2="1">
                                <stop offset="0%" stopColor="#262D31" />
                                <stop offset="100%" stopColor="#161A1C" />
                              </linearGradient>
                            </defs>
                            {/* Ground shadow */}
                            <ellipse
                              cx="118"
                              cy="99"
                              rx="96"
                              ry="6"
                              fill="rgba(22, 26, 28, 0.18)"
                            />
                            {/* Van Cargo + Cab Body */}
                            <path
                              d="M22 30 H152 C163 30 172 34 180 44 L199 64 C205 69 208 75 208 82 V86 C208 89 205 91 202 91 H24 C19 91 16 88 16 83 V36 C16 32 19 30 22 30 Z"
                              fill="url(#linoxVanBody)"
                              stroke="#161A1C"
                              strokeWidth="2.2"
                            />
                            {/* Subtle panel seam lines */}
                            <line
                              x1="96"
                              y1="32"
                              x2="96"
                              y2="89"
                              stroke="#C4D6DB"
                              strokeWidth="1.5"
                            />
                            <line
                              x1="146"
                              y1="32"
                              x2="146"
                              y2="89"
                              stroke="#C4D6DB"
                              strokeWidth="1.5"
                            />
                            {/* Cab Window */}
                            <path
                              d="M152 38 H172 L189 58 H152 Z"
                              fill="url(#linoxVanGlass)"
                            />
                            {/* LINØX Brand Monogram on Cargo Side */}
                            <text
                              x="42"
                              y="62"
                              fill="#161A1C"
                              fontFamily="Bodoni Moda, Georgia, serif"
                              fontSize="15"
                              fontWeight="600"
                              letterSpacing="3"
                            >
                              LINØX
                            </text>
                            {/* Tail lamp & Headlight */}
                            <rect x="16" y="62" width="4" height="16" rx="1.5" fill="#9E2A2B" />
                            <rect x="203" y="70" width="5" height="9" rx="2" fill="#F59E0B" />
                            {/* Bottom trim */}
                            <rect x="20" y="85" width="184" height="4" rx="2" fill="#161A1C" />
                            {/* Rear Wheel */}
                            <g>
                              <circle cx="60" cy="89" r="15" fill="#161A1C" />
                              <circle cx="60" cy="89" r="9" fill="#EAEDF1" />
                              <circle cx="60" cy="89" r="4" fill="#161A1C" />
                            </g>
                            {/* Front Wheel */}
                            <g>
                              <circle cx="172" cy="89" r="15" fill="#161A1C" />
                              <circle cx="172" cy="89" r="9" fill="#EAEDF1" />
                              <circle cx="172" cy="89" r="4" fill="#161A1C" />
                            </g>
                          </svg>
                        </div>

                        {/* Road Track Bar with Filled Progress */}
                        <div className="ord-road-track">
                          <div
                            className="ord-road-track__fill"
                            style={{ width: `${activeStageProgress.pct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* Stage Breakdown View inside the canvas */
                    <div className="ord-route-stage ord-route-stage--stepper">
                      <ol className="ord-stepper" aria-label="Order progress">
                        {ORDER_STAGES.map((stage, idx) => {
                          const isDone = idx < activeStageIdx;
                          const isCurrent = idx === activeStageIdx;
                          const ts = stageTimestampMap[stage.key];
                          return (
                            <li
                              key={stage.key}
                              className={`ord-step${isDone ? ' is-done' : ''}${
                                isCurrent ? ' is-current' : ''
                              }`}
                              aria-current={isCurrent ? 'step' : undefined}
                            >
                              <span className="ord-step-dot" aria-hidden="true">
                                {isDone || (isCurrent && stage.key === 'delivered')
                                  ? '✓'
                                  : idx + 1}
                              </span>
                              <div>
                                <div className="ord-step-title">{stage.shortLabel}</div>
                                <div className="ord-step-time">
                                  {ts
                                    ? formatShortDate(ts)
                                    : isCurrent
                                      ? 'In progress'
                                      : 'Pending'}
                                </div>
                              </div>
                            </li>
                          );
                        })}
                      </ol>

                      {activeOrder.trackingUrl && (
                        <div style={{ marginTop: 18, textAlign: 'center' }}>
                          <a
                            href={activeOrder.trackingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ord-btn ord-btn--primary"
                          >
                            Open live courier tracking ↗
                          </a>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>

              {/* Horizontal Recent Orders Switcher Strip (Inspired by Image 2 bottom row) */}
              <section className="ord-recent-section" aria-label="Recent orders">
                <div className="ord-recent-head">
                  <h2 className="ord-preview-heading">Recent Orders</h2>
                  <div className="ord-recent-FormatArrows">
                    <button
                      type="button"
                      className="ord-recent-arrow"
                      aria-label="Scroll recent orders left"
                      onClick={() => scrollRecentStrip(-1)}
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      className="ord-recent-arrow"
                      aria-label="Scroll recent orders right"
                      onClick={() => scrollRecentStrip(1)}
                    >
                      ›
                    </button>
                  </div>
                </div>

                <div className="ord-recent-strip" ref={recentStripRef}>
                  {orders.map((ord) => {
                    const isSelected = ord.id === activeOrder.id;
                    const leadItem = ord.items[0];
                    const stageMeta =
                      STAGE_PROGRESS_MAP[ord.status] ?? STAGE_PROGRESS_MAP.confirmed;
                    const unread = ord.messages.some((m) => !m.readByCustomer);

                    return (
                      <article
                        key={ord.id}
                        className={`ord-recent-card${isSelected ? ' is-active' : ''}`}
                        onClick={() => setSelectedId(ord.id)}
                      >
                        <div className="ord-recent-card__top">
                          <span className="ord-recent-card__id">
                            ORDER ID: #{ord.orderNumber}
                          </span>
                          <span className="ord-recent-card__ext" aria-hidden="true">
                            {unread ? '●' : '↗'}
                          </span>
                        </div>

                        <div className="ord-recent-card__item">
                          {leadItem?.imageUrl ? (
                            <img
                              src={leadItem.imageUrl}
                              alt={leadItem.name}
                              className="ord-recent-card__thumb"
                              loading="lazy"
                            />
                          ) : leadItem && getRailSpriteStyle(leadItem.id) ? (
                            <div
                              className="ord-recent-card__thumb ord-recent-card__thumb--sprite"
                              style={getRailSpriteStyle(leadItem.id) ?? undefined}
                              role="img"
                              aria-label={leadItem.name}
                            />
                          ) : (
                            <div className="ord-recent-card__thumb" aria-hidden="true" />
                          )}
                          <div>
                            <h3 className="ord-recent-card__name">
                              {leadItem?.name ?? 'LINØX Order'}
                            </h3>
                            <span className="ord-recent-card__link">SHOW DETAILS</span>
                          </div>
                        </div>

                        <div className="ord-recent-card__meta">
                          <span className="ord-recent-card__label">ESTIMATED TIME</span>
                          <span className="ord-recent-card__val">
                            {stageMeta.dueCopy(formatShortDate(ord.estimatedDelivery))}
                          </span>
                        </div>

                        <div className="ord-recent-card__customer">
                          <span className="ord-recent-card__label">CUSTOMER</span>
                          <div className="ord-recent-card__person">
                            <span className="ord-recent-card__avatar" aria-hidden="true">
                              {getInitials(ord.customerName)}
                            </span>
                            <span className="ord-recent-card__person-name">
                              {ord.customerName}
                            </span>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>

              {/* Two-column Studio Updates & Pieces Breakdown */}
              <div className="ord-details-grid">
                <section className="ord-glass" aria-label="Updates from LINØX">
                  <div className="ord-section-head">
                    <h2>Messages from LINØX</h2>
                    <span className="ord-section-sub">
                      {activeOrder.messages.length}{' '}
                      {activeOrder.messages.length === 1 ? 'note' : 'notes'}
                    </span>
                  </div>

                  {activeOrder.messages.length === 0 ? (
                    <p className="ord-meta-sub">
                      No special alerts yet — your order is moving smoothly. If we ever need to
                      adjust your delivery date, our message will appear right here.
                    </p>
                  ) : (
                    <div className="ord-msg-list">
                      {activeOrder.messages.map((msg) => (
                        <article
                          key={msg.id}
                          className={`ord-msg-card${
                            msg.kind === 'delay' ? ' ord-msg-card--delay' : ''
                          }`}
                        >
                          <div className="ord-msg-top">
                            <span className="ord-msg-title">{msg.title}</span>
                            <span className="ord-msg-time">{formatDateTime(msg.createdAt)}</span>
                          </div>
                          <p className="ord-msg-body">{msg.body}</p>
                        </article>
                      ))}
                    </div>
                  )}

                  <div className="ord-timeline">
                    <span className="ord-label">Activity history</span>
                    {[...activeOrder.timeline].reverse().map((evt) => (
                      <div key={evt.id} className="ord-tl-row">
                        <span className="ord-tl-dot" aria-hidden="true" />
                        <div>
                          <div className="ord-tl-title">{evt.title}</div>
                          {evt.note && <div className="ord-tl-note">{evt.note}</div>}
                          <div className="ord-tl-date">{formatDateTime(evt.at)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="ord-glass" aria-label="Items in this order">
                  <div className="ord-section-head">
                    <h2>Pieces in order</h2>
                    <span className="ord-section-sub">
                      {activeOrder.items.reduce((sum, i) => sum + i.quantity, 0)} items
                    </span>
                  </div>

                  <div className="ord-items-list">
                    {activeOrder.items.map((item) => (
                      <div key={item.id} className="ord-item-row">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            className="ord-item-thumb"
                            loading="lazy"
                          />
                        ) : getRailSpriteStyle(item.id) ? (
                          <div
                            className="ord-item-thumb ord-item-thumb--sprite"
                            style={getRailSpriteStyle(item.id) ?? undefined}
                            role="img"
                            aria-label={item.name}
                          />
                        ) : (
                          <div className="ord-item-thumb" aria-hidden="true" />
                        )}
                        <div>
                          <div className="ord-item-name">{item.name}</div>
                          <div className="ord-item-meta">
                            {[
                              item.size ? `Size ${item.size}` : null,
                              `Qty ${item.quantity}`,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                        <span className="ord-item-price">
                          {formatMoney(item.price * item.quantity)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="ord-subtotal-row">
                    <span>Total paid</span>
                    <span>{formatMoney(activeOrder.subtotal)}</span>
                  </div>
                </section>
              </div>
            </>
          )
        )}
      </div>
    </div>
  );
}
