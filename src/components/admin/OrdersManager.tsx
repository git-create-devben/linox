'use client';

import React, { useMemo, useState } from 'react';
import { formatMoney } from '@/lib/money';
import { useAuth } from '@/context/AuthContext';
import { adminFetch } from '@/lib/admin-client';
import {
  ORDER_STAGES,
  type LinoxOrder,
  type OrderMessageKind,
  type OrderStatus,
} from '@/types/orders';

interface OrdersManagerProps {
  initialOrders: LinoxOrder[];
  onUpdated: (orders: LinoxOrder[]) => void;
  onNotify: (msg: string) => void;
}

type OrderFilter = 'all' | 'active' | 'delayed' | 'delivered';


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

function stageLabel(status: OrderStatus): string {
  return ORDER_STAGES.find((s) => s.key === status)?.label ?? status;
}

/**
 * Admin Order Tracking & Customer Messaging workspace inside `/admin`.
 * Supports manual stage updates today and optional carrier tracking fields for future automation.
 */
export function OrdersManager({ initialOrders, onUpdated, onNotify }: OrdersManagerProps) {
  const { getIdToken } = useAuth();

  const [orders, setOrders] = useState<LinoxOrder[]>(initialOrders);
  const [filter, setFilter] = useState<OrderFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>(initialOrders[0]?.id ?? '');
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Tracking form state synced when selecting an order
  const [draftStatus, setDraftStatus] = useState<OrderStatus>(
    initialOrders[0]?.status ?? 'confirmed'
  );
  const [draftEta, setDraftEta] = useState<string>(initialOrders[0]?.estimatedDelivery ?? '');
  const [draftCarrier, setDraftCarrier] = useState<string>(initialOrders[0]?.carrier ?? '');
  const [draftTrackingNo, setDraftTrackingNo] = useState<string>(
    initialOrders[0]?.trackingNumber ?? ''
  );
  const [draftTrackingUrl, setDraftTrackingUrl] = useState<string>(
    initialOrders[0]?.trackingUrl ?? ''
  );
  const [statusNote, setStatusNote] = useState('');
  const [notifyOnExtend, setNotifyOnExtend] = useState(true);
  const [savingTracking, setSavingTracking] = useState(false);

  // Customer message form
  const [msgKind, setMsgKind] = useState<OrderMessageKind>('delay');
  const [msgTitle, setMsgTitle] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [msgNewEta, setMsgNewEta] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // Manual order creation drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerEmail, setNewCustomerEmail] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newItemName, setNewItemName] = useState('');
  const [newItemSize, setNewItemSize] = useState('M');
  const [newItemPrice, setNewItemPrice] = useState('199');
  const [creatingOrder, setCreatingOrder] = useState(false);

  const syncSelection = (ord: LinoxOrder | null, openDetail = false) => {
    if (!ord) {
      setSelectedId('');
      setMobileDetailOpen(false);
      return;
    }
    setSelectedId(ord.id);
    if (openDetail) setMobileDetailOpen(true);
    setDraftStatus(ord.status);
    setDraftEta(ord.estimatedDelivery);
    setDraftCarrier(ord.carrier ?? '');
    setDraftTrackingNo(ord.trackingNumber ?? '');
    setDraftTrackingUrl(ord.trackingUrl ?? '');
    setStatusNote('');
    setMsgNewEta('');
  };

  const replaceOrders = (next: LinoxOrder[]) => {
    setOrders(next);
    onUpdated(next);
  };

  const refreshOrders = async () => {
    setRefreshing(true);
    try {
      const res = await adminFetch(getIdToken, '/api/admin/orders', { cache: 'no-store' });
      if (!res.ok) throw new Error('Unable to refresh orders.');
      const data = (await res.json()) as { orders?: LinoxOrder[] };
      const list = data.orders ?? [];
      replaceOrders(list);
      const stillSelected = list.find((o) => o.id === selectedId) ?? list[0] ?? null;
      syncSelection(stillSelected);
      onNotify('Orders list refreshed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to refresh orders.');
    } finally {
      setRefreshing(false);
    }
  };

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((ord) => {
      if (filter === 'active' && ord.status === 'delivered') return false;
      if (filter === 'delivered' && ord.status !== 'delivered') return false;
      if (filter === 'delayed' && (!ord.deliveryExtended || ord.status === 'delivered')) {
        return false;
      }
      if (q) {
        const hay = `${ord.orderNumber} ${ord.customerName} ${ord.customerEmail} ${ord.items
          .map((i) => i.name)
          .join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, filter, search]);

  const activeOrder = useMemo(
    () => orders.find((o) => o.id === selectedId) ?? filteredOrders[0] ?? null,
    [orders, filteredOrders, selectedId]
  );

  const handleSaveTracking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder) return;
    setSavingTracking(true);
    try {
      const res = await adminFetch(
        getIdToken,
        `/api/admin/orders/${encodeURIComponent(activeOrder.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: draftStatus,
            statusNote: statusNote.trim() || undefined,
            estimatedDelivery: draftEta || undefined,
            carrier: draftCarrier.trim() ? draftCarrier.trim() : null,
            trackingNumber: draftTrackingNo.trim() ? draftTrackingNo.trim() : null,
            trackingUrl: draftTrackingUrl.trim() ? draftTrackingUrl.trim() : null,
            notifyCustomerOnExtend: notifyOnExtend,
          }),
        }
      );
      const data = (await res.json()) as { order?: LinoxOrder; message?: string };
      if (!res.ok || !data.order) {
        throw new Error(data.message ?? 'Unable to update tracking.');
      }
      const next = orders.map((o) => (o.id === data.order!.id ? data.order! : o));
      replaceOrders(next);
      syncSelection(data.order);
      onNotify(`Updated ${data.order.orderNumber} to ${stageLabel(data.order.status)}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save tracking update.');
    } finally {
      setSavingTracking(false);
    }
  };

  const applyTemplate = (preset: 'delay' | 'shipped' | 'address') => {
    if (!activeOrder) return;
    if (preset === 'delay') {
      const bumped = new Date(
        new Date(`${activeOrder.estimatedDelivery}T12:00:00Z`).getTime() +
          3 * 24 * 60 * 60 * 1000
      )
        .toISOString()
        .slice(0, 10);
      setMsgKind('delay');
      setMsgTitle('Delivery Date Extended');
      setMsgNewEta(bumped);
      setMsgBody(
        `Hi ${activeOrder.customerName.split(' ')[0]}, your order ${activeOrder.orderNumber} needs a little extra studio time before dispatch. Your updated estimated delivery is ${bumped}. Thank you for your patience.`
      );
      return;
    }
    if (preset === 'shipped') {
      setMsgKind('update');
      setMsgTitle('Your Order Is On Its Way');
      setMsgNewEta('');
      setMsgBody(
        `Hi ${activeOrder.customerName.split(' ')[0]}, your LINØX pieces have left our studio and are now with our courier.${
          activeOrder.trackingNumber ? ` Tracking code: ${activeOrder.trackingNumber}.` : ''
        }`
      );
      return;
    }
    setMsgKind('note');
    setMsgTitle('Quick Delivery Address Check');
    setMsgNewEta('');
    setMsgBody(
      `Hi ${activeOrder.customerName.split(' ')[0]}, please double-check your delivery address (${activeOrder.shippingAddress}) so our courier can reach you smoothly.`
    );
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder) return;
    if (!msgBody.trim()) {
      onNotify('Enter a message before sending.');
      return;
    }
    setSendingMsg(true);
    try {
      const res = await adminFetch(
        getIdToken,
        `/api/admin/orders/${encodeURIComponent(activeOrder.id)}/message`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kind: msgKind,
            title: msgTitle.trim() || undefined,
            body: msgBody.trim(),
            newEstimatedDelivery: msgNewEta.trim() || undefined,
          }),
        }
      );
      const data = (await res.json()) as { order?: LinoxOrder; message?: string };
      if (!res.ok || !data.order) {
        throw new Error(data.message ?? 'Unable to send message.');
      }
      const next = orders.map((o) => (o.id === data.order!.id ? data.order! : o));
      replaceOrders(next);
      syncSelection(data.order);
      setMsgTitle('');
      setMsgBody('');
      setMsgNewEta('');
      onNotify(`Message sent to ${data.order.customerName} on ${data.order.orderNumber}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleCreateManualOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(newItemPrice);
    if (!newCustomerName.trim() || !newCustomerEmail.trim() || !newAddress.trim() || !newItemName.trim()) {
      onNotify('Enter customer name, email, delivery address, and item name.');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      onNotify('Enter a valid item price.');
      return;
    }

    setCreatingOrder(true);
    try {
      const res = await adminFetch(getIdToken, '/api/admin/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: newCustomerName.trim(),
          customerEmail: newCustomerEmail.trim(),
          customerPhone: newCustomerPhone.trim() || undefined,
          shippingAddress: newAddress.trim(),
          items: [
            {
              id: `manual-${Date.now().toString(36)}`,
              name: newItemName.trim(),
              size: newItemSize.trim() || undefined,
              quantity: 1,
              price,
            },
          ],
        }),
      });
      const data = (await res.json()) as { order?: LinoxOrder; message?: string };
      if (!res.ok || !data.order) {
        throw new Error(data.message ?? 'Unable to create order.');
      }
      const next = [data.order, ...orders];
      replaceOrders(next);
      syncSelection(data.order);
      setCreateOpen(false);
      setNewCustomerName('');
      setNewCustomerEmail('');
      setNewCustomerPhone('');
      setNewAddress('');
      setNewItemName('');
      onNotify(`Logged order ${data.order.orderNumber} for ${data.order.customerName}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to log order.');
    } finally {
      setCreatingOrder(false);
    }
  };

  const counts = useMemo(() => {
    let active = 0;
    let delayed = 0;
    let delivered = 0;
    for (const o of orders) {
      if (o.status === 'delivered') delivered += 1;
      else {
        active += 1;
        if (o.deliveryExtended) delayed += 1;
      }
    }
    return { total: orders.length, active, delayed, delivered };
  }, [orders]);

  return (
    <div className="adm-home-wrap">
      <div className="adm-panel adm-home-bar">
        <div className="adm-home-bar-meta">
          <span className="adm-badge adm-badge--ready">Manual &amp; Carrier Ready</span>
          <span className="adm-meta-line">
            {counts.active} active · {counts.delayed} delayed · {counts.delivered} delivered
          </span>
        </div>
        <div className="adm-banner-actions">
          <button
            type="button"
            className="adm-btn"
            disabled={refreshing}
            onClick={() => void refreshOrders()}
          >
            {refreshing ? 'Refreshing…' : 'Refresh Orders'}
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            onClick={() => setCreateOpen((open) => !open)}
          >
            {createOpen ? 'Close Form' : '+ Log Paid Order'}
          </button>
        </div>
      </div>

      {createOpen && (
        <section className="adm-panel">
          <div className="adm-panel-head">
            <div>
              <h2>Log Paid Order Manually</h2>
              <span className="adm-panel-sub">
                Record an offline or direct-payment order so the customer can track it on /orders
              </span>
            </div>
          </div>
          <form className="adm-form" onSubmit={handleCreateManualOrder}>
            <div className="adm-field-row">
              <label className="adm-field">
                <span className="adm-field-label">Customer Name</span>
                <input
                  className="adm-input"
                  type="text"
                  placeholder="Alex Rivera"
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                />
              </label>
              <label className="adm-field">
                <span className="adm-field-label">Customer Email</span>
                <input
                  className="adm-input"
                  type="email"
                  placeholder="alex@example.com"
                  value={newCustomerEmail}
                  onChange={(e) => setNewCustomerEmail(e.target.value)}
                />
              </label>
            </div>
            <div className="adm-field-row">
              <label className="adm-field">
                <span className="adm-field-label">Delivery Phone / Call Number</span>
                <input
                  className="adm-input"
                  type="tel"
                  placeholder="+234 800 000 0000"
                  value={newCustomerPhone}
                  onChange={(e) => setNewCustomerPhone(e.target.value)}
                />
              </label>
              <label className="adm-field">
                <span className="adm-field-label">Delivery Address</span>
                <input
                  className="adm-input"
                  type="text"
                  placeholder="142 Mercer St, Apt 4B, Lagos"
                  value={newAddress}
                  onChange={(e) => setNewAddress(e.target.value)}
                />
              </label>
            </div>
            <div className="adm-field-row">
              <label className="adm-field">
                <span className="adm-field-label">Piece Name</span>
                <input
                  className="adm-input"
                  type="text"
                  placeholder="LINØX Red Varsity Zip"
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                />
              </label>
              <div className="adm-field-row">
                <label className="adm-field">
                  <span className="adm-field-label">Size</span>
                  <input
                    className="adm-input"
                    type="text"
                    value={newItemSize}
                    onChange={(e) => setNewItemSize(e.target.value)}
                  />
                </label>
                <label className="adm-field">
                  <span className="adm-field-label">Price (NGN)</span>
                  <input
                    className="adm-input"
                    type="number"
                    min={0}
                    step="0.01"
                    value={newItemPrice}
                    onChange={(e) => setNewItemPrice(e.target.value)}
                  />
                </label>
              </div>
            </div>
            <div>
              <button type="submit" className="adm-btn adm-btn--primary" disabled={creatingOrder}>
                {creatingOrder ? 'Creating…' : 'Create Trackable Order'}
              </button>
            </div>
          </form>
        </section>
      )}

      <div className={`adm-orders-split${mobileDetailOpen && activeOrder ? ' is-mobile-detail' : ''}`}>
        <section className="adm-panel adm-orders-list-panel">
          <div className="adm-panel-head">
            <div>
              <h2>Customer Orders ({filteredOrders.length})</h2>
              <span className="adm-panel-sub">Select an order to update stage or message customer</span>
            </div>
            <input
              className="adm-search"
              type="search"
              placeholder="Search LNX-#, email…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="adm-scroll-pills" style={{ marginBottom: 12 }}>
            {(
              [
                { key: 'all', label: `All (${counts.total})` },
                { key: 'active', label: `Active (${counts.active})` },
                { key: 'delayed', label: `Extended (${counts.delayed})` },
                { key: 'delivered', label: `Delivered (${counts.delivered})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`adm-pill-btn${filter === tab.key ? ' is-on' : ''}`}
                onClick={() => setFilter(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {filteredOrders.length === 0 ? (
            <p className="adm-meta-line" style={{ padding: '16px 4px' }}>
              No orders match this filter yet. Customers placing orders from the styling bag or
              orders logged via “+ Log Paid Order” appear here instantly.
            </p>
          ) : (
            <div className="adm-list">
              {filteredOrders.map((ord) => {
                const isSelected = activeOrder?.id === ord.id;
                return (
                  <button
                    key={ord.id}
                    type="button"
                    className={`adm-look-row adm-order-card${isSelected ? ' is-selected' : ''}`}
                    onClick={() => syncSelection(ord, true)}
                  >
                    <div className="adm-order-card-top">
                      <strong>{ord.orderNumber}</strong>
                      <span
                        className={`adm-badge${
                          ord.status === 'delivered'
                            ? ' adm-badge--ready'
                            : ord.deliveryExtended
                              ? ' adm-badge--failed'
                              : ' adm-badge--processing'
                        }`}
                      >
                        {stageLabel(ord.status)}
                      </span>
                    </div>
                    <div className="adm-meta-line">
                      {ord.customerName} · {ord.customerEmail}
                      {ord.customerPhone ? ` · ${ord.customerPhone}` : ''}
                    </div>
                    <div className="adm-order-card-foot">
                      <span>
                        {ord.items.reduce((s, i) => s + i.quantity, 0)} items ·{' '}
                        {formatMoney(ord.subtotal)}
                      </span>
                      <span>ETA {ord.estimatedDelivery}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="adm-panel adm-orders-detail-panel">
          {!activeOrder ? (
            <div style={{ padding: '24px 8px' }}>
              <h2 style={{ margin: '0 0 6px' }}>Select an order</h2>
              <p className="adm-panel-sub">
                Choose a customer order on the left to update tracking progress, extend delivery
                dates, or send a direct update message.
              </p>
            </div>
          ) : (
            <div className="adm-form">
              <button
                type="button"
                className="adm-btn adm-btn--sm adm-orders-back-btn"
                onClick={() => setMobileDetailOpen(false)}
              >
                ← Back to Orders ({filteredOrders.length})
              </button>
              <div className="adm-panel-head" style={{ marginBottom: 4 }}>
                <div>
                  <h2>
                    {activeOrder.orderNumber} · {activeOrder.customerName}
                  </h2>
                  <span className="adm-panel-sub">
                    Placed {formatDateTime(activeOrder.paidAt ?? activeOrder.createdAt)} · {activeOrder.customerEmail}
                  </span>
                </div>
                <span className="adm-badge adm-badge--ready">
                  Paid {formatMoney(activeOrder.subtotal)}
                </span>
              </div>

              <div className="adm-subcard">
                <div className="adm-meta-line" style={{ marginBottom: 6 }}>
                  <strong>Shipping to:</strong> {activeOrder.shippingAddress}
                </div>
                {activeOrder.customerPhone && (
                  <div className="adm-meta-line" style={{ marginBottom: 6 }}>
                    <strong>Delivery call number:</strong> {activeOrder.customerPhone}
                  </div>
                )}
                <div className="adm-meta-line">
                  <strong>Items:</strong>{' '}
                  {activeOrder.items
                    .map(
                      (i) =>
                        `${i.name}${i.size ? ` (${i.size})` : ''} ×${i.quantity} (${formatMoney(i.price)})`
                    )
                    .join(' · ')}
                </div>
              </div>

              <form className="adm-form" onSubmit={handleSaveTracking}>
                <div className="adm-field">
                  <span className="adm-field-label">Tracking Stage (Manual or Carrier)</span>
                  <div className="adm-pills">
                    {ORDER_STAGES.map((stage) => (
                      <button
                        key={stage.key}
                        type="button"
                        className={`adm-pill-btn${draftStatus === stage.key ? ' is-on' : ''}`}
                        onClick={() => setDraftStatus(stage.key)}
                      >
                        {stage.shortLabel}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="adm-field-row">
                  <label className="adm-field">
                    <span className="adm-field-label">Estimated Delivery Date</span>
                    <input
                      className="adm-input"
                      type="date"
                      value={draftEta}
                      onChange={(e) => setDraftEta(e.target.value)}
                    />
                  </label>
                  <label className="adm-field">
                    <span className="adm-field-label">Timeline Note (optional)</span>
                    <input
                      className="adm-input"
                      type="text"
                      placeholder="e.g. Handed to DHL courier"
                      value={statusNote}
                      onChange={(e) => setStatusNote(e.target.value)}
                    />
                  </label>
                </div>

                <label className="adm-check">
                  <input
                    type="checkbox"
                    checked={notifyOnExtend}
                    onChange={(e) => setNotifyOnExtend(e.target.checked)}
                  />
                  <span>Automatically post a customer notice if I extend the delivery date</span>
                </label>

                <details className="adm-advanced">
                  <summary>Optional Courier / Auto-Tracking Fields (for when you ship via carrier)</summary>
                  <div className="adm-field-row">
                    <label className="adm-field">
                      <span className="adm-field-label">Courier Name</span>
                      <input
                        className="adm-input"
                        type="text"
                        placeholder="DHL / FedEx / UPS / Local Rider"
                        value={draftCarrier}
                        onChange={(e) => setDraftCarrier(e.target.value)}
                      />
                    </label>
                    <label className="adm-field">
                      <span className="adm-field-label">Tracking Code</span>
                      <input
                        className="adm-input"
                        type="text"
                        placeholder="e.g. 1Z999AA10123456784"
                        value={draftTrackingNo}
                        onChange={(e) => setDraftTrackingNo(e.target.value)}
                      />
                    </label>
                  </div>
                  <label className="adm-field">
                    <span className="adm-field-label">Carrier Tracking Link (https://…)</span>
                    <input
                      className="adm-input"
                      type="url"
                      placeholder="https://www.dhl.com/en/express/tracking.html?AWB=…"
                      value={draftTrackingUrl}
                      onChange={(e) => setDraftTrackingUrl(e.target.value)}
                    />
                  </label>
                </details>

                <div>
                  <button
                    type="submit"
                    className="adm-btn adm-btn--primary"
                    disabled={savingTracking}
                  >
                    {savingTracking ? 'Saving…' : 'Save Tracking Update'}
                  </button>
                </div>
              </form>

              <hr className="adm-divider" />

              <form className="adm-form" onSubmit={handleSendMessage}>
                <div className="adm-panel-head" style={{ marginBottom: 2 }}>
                  <div>
                    <h2>Message Customer</h2>
                    <span className="adm-panel-sub">
                      Shown directly on their /orders tracking page (great for delivery extensions)
                    </span>
                  </div>
                </div>

                <div className="adm-pills">
                  <button
                    type="button"
                    className="adm-pill-btn"
                    onClick={() => applyTemplate('delay')}
                  >
                    Template: Extend delivery (+3d)
                  </button>
                  <button
                    type="button"
                    className="adm-pill-btn"
                    onClick={() => applyTemplate('shipped')}
                  >
                    Template: Order dispatched
                  </button>
                  <button
                    type="button"
                    className="adm-pill-btn"
                    onClick={() => applyTemplate('address')}
                  >
                    Template: Confirm address
                  </button>
                </div>

                <div className="adm-field-row">
                  <label className="adm-field">
                    <span className="adm-field-label">Message Type</span>
                    <select
                      className="adm-select"
                      value={msgKind}
                      onChange={(e) => setMsgKind(e.target.value as OrderMessageKind)}
                    >
                      <option value="delay">Delivery Extension / Delay</option>
                      <option value="update">Order Update</option>
                      <option value="note">Studio Note</option>
                    </select>
                  </label>
                  <label className="adm-field">
                    <span className="adm-field-label">New Estimated Delivery (optional)</span>
                    <input
                      className="adm-input"
                      type="date"
                      value={msgNewEta}
                      onChange={(e) => setMsgNewEta(e.target.value)}
                    />
                  </label>
                </div>

                <label className="adm-field">
                  <span className="adm-field-label">Message Subject</span>
                  <input
                    className="adm-input"
                    type="text"
                    placeholder="e.g. Delivery Date Extended"
                    value={msgTitle}
                    onChange={(e) => setMsgTitle(e.target.value)}
                  />
                </label>

                <label className="adm-field">
                  <span className="adm-field-label">Message to {activeOrder.customerName}</span>
                  <textarea
                    className="adm-textarea"
                    rows={3}
                    placeholder="Explain what happened and the new expected delivery window…"
                    value={msgBody}
                    onChange={(e) => setMsgBody(e.target.value)}
                  />
                </label>

                <div>
                  <button type="submit" className="adm-btn adm-btn--primary" disabled={sendingMsg}>
                    {sendingMsg ? 'Sending…' : 'Send Message to Customer'}
                  </button>
                </div>
              </form>

              {activeOrder.messages.length > 0 && (
                <div className="adm-subcard">
                  <div className="adm-field-label" style={{ marginBottom: 8 }}>
                    Sent Messages ({activeOrder.messages.length})
                  </div>
                  <div className="adm-list">
                    {activeOrder.messages.map((m) => (
                      <div key={m.id} className="adm-job-row">
                        <div className="adm-job-head">
                          <span>{m.title}</span>
                          <span className="adm-meta-line">
                            {m.readByCustomer ? 'Seen by customer' : 'Unread'} ·{' '}
                            {formatDateTime(m.createdAt)}
                          </span>
                        </div>
                        <div className="adm-meta-line" style={{ color: '#3c454a' }}>
                          {m.body}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
