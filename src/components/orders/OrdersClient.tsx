'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import type { LinoxOrder } from '@/types/orders';
import { AccountTabs } from './AccountTabs';
import { OrderCard } from './OrderCard';
import { OrderDetail } from './OrderDetail';
import { OrderThumb, StatusPill, deliveryLine, formatShortDate } from './order-ui';
import '@/styles/orders.css';

interface OrdersClientProps {
  initialOrders: LinoxOrder[];
  /** Whether the server saw a session, so the page does not flash its signed-out state. */
  initiallySignedIn: boolean;
}

/** Below this many orders the whole list is on screen, so a search box only gets in the way. */
const SEARCH_THRESHOLD = 5;

function orderHref(orderNumber: string): string {
  return `/orders?code=${encodeURIComponent(orderNumber)}`;
}

/**
 * Customer order pages. The address decides what shows: `/orders` is the list and
 * `/orders?code=LNX-…` is one order, so the browser's Back button and shared links work.
 */
export function OrdersClient({ initialOrders, initiallySignedIn }: OrdersClientProps) {
  const { user, loading, openAuthModal } = useAuth();
  const toast = useToast();
  const code = useSearchParams().get('code')?.trim() ?? '';

  const [orders, setOrders] = useState<LinoxOrder[]>(initialOrders);
  const [searchQuery, setSearchQuery] = useState('');
  const [fetching, setFetching] = useState(false);
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupCode, setLookupCode] = useState(code);
  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);

  /** Orders opened by number and email, which `/api/orders` does not return. */
  const lookedUpIds = useRef(new Set<string>());
  const wasSignedIn = useRef(false);

  const isSignedIn = Boolean(user) || (loading && initiallySignedIn);
  const activeOrder = code
    ? orders.find((o) => o.orderNumber.toUpperCase() === code.toUpperCase()) ?? null
    : null;
  const isCodeUnknown = Boolean(code) && !activeOrder;
  const isLookupRequired = isCodeUnknown || (!isSignedIn && orders.length === 0);
  const isLookupVisible = !activeOrder && (lookupOpen || isLookupRequired);

  const loadMyOrders = useCallback(async (): Promise<boolean> => {
    setFetching(true);
    try {
      const res = await fetch('/api/orders', { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) return false;
      const data = (await res.json()) as { orders?: LinoxOrder[] };
      const mine = data.orders ?? [];
      setOrders((prev) => [
        ...mine,
        ...prev.filter((o) => lookedUpIds.current.has(o.id) && !mine.some((m) => m.id === o.id)),
      ]);
      return true;
    } catch {
      return false;
    } finally {
      setFetching(false);
    }
  }, []);

  const userId = user?.email ?? null;
  useEffect(() => {
    if (loading) return;
    if (userId) {
      wasSignedIn.current = true;
      void loadMyOrders();
    } else if (wasSignedIn.current) {
      // Signed out on this page: take the previous customer's orders off the screen.
      wasSignedIn.current = false;
      lookedUpIds.current.clear();
      setOrders([]);
      setLookupCode('');
      window.history.replaceState(null, '', '/orders');
    }
  }, [loading, userId, loadMyOrders]);

  // Opening an order counts as reading its messages.
  const unreadOrderId =
    userId && activeOrder?.messages.some((m) => !m.readByCustomer) ? activeOrder.id : null;
  useEffect(() => {
    if (!unreadOrderId) return;
    fetch(`/api/orders/${encodeURIComponent(unreadOrderId)}/read`, {
      method: 'POST',
      credentials: 'same-origin',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { order?: LinoxOrder } | null) => {
        const updated = data?.order;
        if (updated) setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      })
      .catch(() => {});
  }, [unreadOrderId]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter((o) =>
      `${o.orderNumber} ${o.shippingAddress} ${o.items.map((i) => i.name).join(' ')}`
        .toLowerCase()
        .includes(q)
    );
  }, [orders, searchQuery]);

  const openOrder = (order: LinoxOrder) => {
    window.history.pushState(null, '', orderHref(order.orderNumber));
    window.scrollTo({ top: 0 });
  };

  const openList = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    window.history.pushState(null, '', '/orders');
    window.scrollTo({ top: 0 });
  };

  const handleRefresh = async () => {
    if (!(await loadMyOrders())) {
      toast.error({
        title: 'Could not refresh',
        message: 'Check your connection and try again.',
      });
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const orderNumber = lookupCode.trim();
    const email = lookupEmail.trim();
    if (!orderNumber || !email) {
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
        body: JSON.stringify({ orderNumber, email }),
      });
      const data = (await res.json()) as { order?: LinoxOrder; message?: string };
      const found = data.order;
      if (!res.ok || !found) {
        toast.error({
          title: 'Order not found',
          message: data.message ?? 'Check your order number and email and try again.',
        });
        return;
      }
      if (!orders.some((o) => o.id === found.id)) lookedUpIds.current.add(found.id);
      setOrders((prev) => [found, ...prev.filter((o) => o.id !== found.id)]);
      setLookupOpen(false);
      openOrder(found);
    } catch {
      toast.error({
        title: 'Connection error',
        message: 'Unable to look up that order right now.',
      });
    } finally {
      setLookupBusy(false);
    }
  };

  const refreshButton = user && (
    <button
      type="button"
      className="ord-btn"
      disabled={fetching}
      onClick={() => void handleRefresh()}
    >
      {fetching ? 'Refreshing…' : 'Refresh'}
    </button>
  );

  if (activeOrder) {
    const otherOrders = orders.filter((o) => o.id !== activeOrder.id);
    return (
      <div className="ord-page">
        <div className="ord-shell">
          <header className="ord-topbar">
            <div className="ord-topbar__title">
              <a href="/orders" className="ord-back" onClick={openList}>
                <span aria-hidden="true">←</span>
                {isSignedIn || otherOrders.length > 0 ? 'All orders' : 'Track another order'}
              </a>
              <h1>{activeOrder.orderNumber}</h1>
              <p>Placed {formatShortDate(activeOrder.createdAt)}</p>
            </div>
            <div className="ord-topbar__controls">{refreshButton}</div>
          </header>

          <OrderDetail key={activeOrder.id} order={activeOrder} />

          {otherOrders.length > 0 && (
            <section className="ord-recent-section" aria-label="Your other orders">
              <h2 className="ord-preview-heading">Your other orders</h2>
              <div className="ord-recent-strip">
                {otherOrders.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className="ord-recent-card"
                    onClick={() => openOrder(o)}
                  >
                    <OrderThumb item={o.items[0]} className="ord-recent-card__thumb" />
                    <span className="ord-recent-card__text">
                      <span className="ord-recent-card__name">{o.orderNumber}</span>
                      <span className="ord-recent-card__val">{deliveryLine(o)}</span>
                    </span>
                    <StatusPill order={o} />
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="ord-page">
      <div className="ord-shell">
        <header className="ord-topbar">
          <div className="ord-topbar__title">
            <span className="ord-kicker">LINØX Client Care</span>
            <h1>{isSignedIn ? 'Your Orders' : 'Track Your Order'}</h1>
            <p>
              {isSignedIn
                ? 'Open an order to follow it from our studio to your door.'
                : 'Use your order number and email, or sign in to see all your orders.'}
            </p>
          </div>
        </header>

        {(isSignedIn || orders.length > 0) && (
          <div className="ord-toolbar">
            {isSignedIn && <AccountTabs current="orders" />}
            <div className="ord-topbar__controls">
              {orders.length >= SEARCH_THRESHOLD && (
                <label className="ord-search-wrap">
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
                    aria-label="Search your orders"
                    placeholder="Search your orders"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </label>
              )}
              {!isLookupRequired && (
                <button
                  type="button"
                  className="ord-btn"
                  aria-expanded={lookupOpen}
                  onClick={() => setLookupOpen((open) => !open)}
                >
                  {lookupOpen ? 'Close' : 'Track another order'}
                </button>
              )}
              {refreshButton}
            </div>
          </div>
        )}

        {isLookupVisible && (
          <section className="ord-glass" aria-label="Track an order">
            {isCodeUnknown && (
              <p className="ord-lookup-note">
                To open {code}, enter the email used at checkout
                {isSignedIn ? '. It is not on this account.' : '.'}
              </p>
            )}
            <form className="ord-lookup" onSubmit={handleLookup}>
              <label className="ord-field">
                <span className="ord-label">Order number</span>
                <input
                  className="ord-input"
                  type="text"
                  autoCapitalize="characters"
                  placeholder="LNX-2611-482100"
                  value={lookupCode}
                  onChange={(e) => setLookupCode(e.target.value)}
                />
              </label>
              <label className="ord-field">
                <span className="ord-label">Email used at checkout</span>
                <input
                  className="ord-input"
                  type="email"
                  autoComplete="email"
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

        {orders.length === 0 ? (
          <section className="ord-glass ord-empty">
            <h2>{isSignedIn ? 'No orders yet' : 'Have an account?'}</h2>
            <p>
              {isSignedIn
                ? 'When you place an order, you can follow it here.'
                : 'Sign in with the account you used at checkout to see all your orders.'}
            </p>
            <div className="ord-hero-actions">
              {!isSignedIn && (
                <button
                  type="button"
                  className="ord-btn ord-btn--primary"
                  onClick={() => openAuthModal('signin')}
                >
                  Sign in
                </button>
              )}
              <Link href="/" className={`ord-btn${isSignedIn ? ' ord-btn--primary' : ''}`}>
                Shop the collection
              </Link>
            </div>
          </section>
        ) : filteredOrders.length === 0 ? (
          <section className="ord-glass ord-empty">
            <h2>No matching orders</h2>
            <p>Try an order number, a piece or an address.</p>
            <button type="button" className="ord-btn" onClick={() => setSearchQuery('')}>
              Clear search
            </button>
          </section>
        ) : (
          <section
            className={`ord-cards-grid${orders.length < 3 ? ' ord-cards-grid--few' : ''}`}
            aria-label="Your orders"
          >
            {filteredOrders.map((order) => (
              <OrderCard key={order.id} order={order} onOpen={openOrder} />
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
