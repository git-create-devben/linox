'use client';

import React, { useMemo, useState } from 'react';
import { formatMoney } from '@/lib/money';
import { useAuth } from '@/context/AuthContext';
import { adminFetch } from '@/lib/admin-client';
import { isOrderLate, localDay, nextOrderStage } from '@/lib/admin-products';
import {
  ORDER_STAGE_INDEX,
  ORDER_STAGES,
  type LinoxOrder,
  type OrderMessageKind,
  type OrderStatus,
} from '@/types/orders';
import { TextField } from './fields';

interface OrdersManagerProps {
  initialOrders: LinoxOrder[];
  initialFilter: OrderFilter;
  /** Order to open straight away, when the admin came from the Home screen. */
  initialOrderId?: string;
  onUpdated: (orders: LinoxOrder[]) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

function HangerIcon() {
  return (
    <svg width={30} height={26} viewBox="0 0 30 26" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 6a3 3 0 1 1 4.6 2.5c-1 .7-1.6 1.3-1.6 2.5v1" />
      <path d="M15 12 3.5 20.2c-1 .8-.5 2.3.8 2.300h21.4c1.3 0 1.8-1.5.8-2.3z" />
    </svg>
  );
}

export type OrderFilter = 'all' | 'new' | 'late' | 'active' | 'delivered';

const ORDER_FILTERS: readonly { key: OrderFilter; label: string }[] = [
  { key: 'active', label: 'Open' },
  { key: 'new', label: 'To prepare' },
  { key: 'late', label: 'Late' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'all', label: 'All' },
];

function matchesFilter(order: LinoxOrder, filter: OrderFilter, today: string): boolean {
  if (filter === 'new') return order.status === 'confirmed';
  if (filter === 'late') return isOrderLate(order, today);
  if (filter === 'active') return order.status !== 'delivered';
  if (filter === 'delivered') return order.status === 'delivered';
  return true;
}

/** "21 Dec" from a stored YYYY-MM-DD day. */
function formatDay(day: string): string {
  const date = new Date(`${day}T12:00:00`);
  if (Number.isNaN(date.getTime())) return day || 'not set';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(date);
}

/** Stages that email the customer when an order reaches them. */
const EMAILED_STAGES: readonly OrderStatus[] = ['shipped', 'out_for_delivery', 'delivered'];


function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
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

/** Paid orders: move each one along, change its delivery date, or message the customer. */
export function OrdersManager({
  initialOrders,
  initialFilter,
  initialOrderId,
  onUpdated,
  onNotify,
}: OrdersManagerProps) {
  const { getIdToken } = useAuth();

  const [orders, setOrders] = useState<LinoxOrder[]>(initialOrders);
  const [filter, setFilter] = useState<OrderFilter>(initialFilter);
  const [search, setSearch] = useState('');
  const today = localDay(new Date());
  const firstOrder =
    initialOrders.find((o) => o.id === initialOrderId) ??
    initialOrders.find((o) => matchesFilter(o, initialFilter, today));
  const [selectedId, setSelectedId] = useState<string>(firstOrder?.id ?? '');
  const [mobileDetailOpen, setMobileDetailOpen] = useState(Boolean(initialOrderId));
  const [refreshing, setRefreshing] = useState(false);

  // Tracking form state synced when selecting an order
  const [draftStatus, setDraftStatus] = useState<OrderStatus>(
    firstOrder?.status ?? 'confirmed'
  );
  const [draftEta, setDraftEta] = useState<string>(firstOrder?.estimatedDelivery ?? '');
  const [draftCarrier, setDraftCarrier] = useState<string>(firstOrder?.carrier ?? '');
  const [draftTrackingNo, setDraftTrackingNo] = useState<string>(
    firstOrder?.trackingNumber ?? ''
  );
  const [draftTrackingUrl, setDraftTrackingUrl] = useState<string>(
    firstOrder?.trackingUrl ?? ''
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
  const [newItemPrice, setNewItemPrice] = useState('');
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
      onNotify('Orders are up to date.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to refresh orders.', 'error');
    } finally {
      setRefreshing(false);
    }
  };

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((ord) => {
      if (!matchesFilter(ord, filter, today)) return false;
      if (q) {
        const hay = `${ord.orderNumber} ${ord.customerName} ${ord.customerEmail} ${ord.customerPhone ?? ''} ${ord.items
          .map((i) => i.name)
          .join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, filter, search, today]);

  const activeOrder = orders.find((o) => o.id === selectedId) ?? null;

  const saveTracking = async (status: OrderStatus) => {
    if (!activeOrder || savingTracking) return;
    if (
      status !== activeOrder.status &&
      EMAILED_STAGES.includes(status) &&
      !window.confirm(
        `Mark this order as ${stageLabel(status)}?\n\n${activeOrder.customerName} will get an email.`
      )
    ) {
      return;
    }
    setSavingTracking(true);
    try {
      const res = await adminFetch(
        getIdToken,
        `/api/admin/orders/${encodeURIComponent(activeOrder.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status,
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
      onNotify(`${data.order.customerName}’s order is saved as ${stageLabel(data.order.status)}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save tracking update.', 'error');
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
      onNotify('Write a message first.', 'error');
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
      onNotify(err instanceof Error ? err.message : 'Unable to send message.', 'error');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleCreateManualOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = newItemPrice.trim() === '' ? Number.NaN : Number(newItemPrice);
    if (!newCustomerName.trim() || !newCustomerEmail.trim() || !newAddress.trim() || !newItemName.trim()) {
      onNotify('Fill in the name, email, address and product.', 'error');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      onNotify('Enter the price they paid.', 'error');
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
      setNewItemPrice('');
      onNotify(`Added order ${data.order.orderNumber} for ${data.order.customerName}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to log order.', 'error');
    } finally {
      setCreatingOrder(false);
    }
  };

  const lateActive = activeOrder ? isOrderLate(activeOrder, today) : false;
  const nextStage = activeOrder ? nextOrderStage(activeOrder.status) : null;
  const detailsChanged =
    activeOrder !== null &&
    (draftStatus !== activeOrder.status ||
      draftEta !== activeOrder.estimatedDelivery ||
      draftCarrier !== (activeOrder.carrier ?? '') ||
      draftTrackingNo !== (activeOrder.trackingNumber ?? '') ||
      draftTrackingUrl !== (activeOrder.trackingUrl ?? '') ||
      statusNote.trim() !== '');

  return (
    <div className="adm-section-stack">
      <div className="adm-orders-bar">
        <div className="adm-scroll-pills" role="group" aria-label="Filter orders">
          {ORDER_FILTERS.map((option) => {
            const count = orders.filter((o) => matchesFilter(o, option.key, today)).length;
            return (
              <button
                key={option.key}
                type="button"
                className={`adm-pill-btn${filter === option.key ? ' is-on' : ''}`}
                aria-pressed={filter === option.key}
                onClick={() => setFilter(option.key)}
              >
                {option.label} <span className="adm-pill-count">{count}</span>
              </button>
            );
          })}
        </div>
        <div className="adm-orders-actions">
          <button
            type="button"
            className="adm-btn"
            disabled={refreshing}
            onClick={() => void refreshOrders()}
          >
            {refreshing ? 'Checking…' : 'Check for new'}
          </button>
          <button
            type="button"
            className="adm-btn"
            aria-expanded={createOpen}
            onClick={() => setCreateOpen((open) => !open)}
          >
            {createOpen ? 'Close form' : 'Add an order'}
          </button>
        </div>
      </div>

      {createOpen && (
        <form className="adm-panel adm-form" onSubmit={handleCreateManualOrder}>
          <h2>Add an order paid outside the store</h2>
          <p className="adm-panel-sub">
            For cash, transfer or DM sales. The customer can then follow it on the Track Orders page.
          </p>
          <div className="adm-field-row">
            <TextField label="Customer name" value={newCustomerName} onChange={setNewCustomerName} />
            <TextField label="Email" value={newCustomerEmail} onChange={setNewCustomerEmail} />
          </div>
          <div className="adm-field-row">
            <TextField
              label="Phone (optional)"
              value={newCustomerPhone}
              onChange={setNewCustomerPhone}
            />
            <TextField label="Delivery address" value={newAddress} onChange={setNewAddress} />
          </div>
          <TextField label="Product" value={newItemName} onChange={setNewItemName} />
          <div className="adm-field-row">
            <TextField label="Size" value={newItemSize} onChange={setNewItemSize} />
            <TextField
              label="Price in naira"
              value={newItemPrice}
              onChange={(value) => setNewItemPrice(value.replace(/[^0-9.]/g, ''))}
            />
          </div>
          <div>
            <button type="submit" className="adm-btn adm-btn--primary" disabled={creatingOrder}>
              {creatingOrder ? 'Adding…' : 'Add order'}
            </button>
          </div>
        </form>
      )}

      <div className={`adm-orders-split${mobileDetailOpen && activeOrder ? ' is-mobile-detail' : ''}`}>
        <section className="adm-orders-list-panel" aria-label="Orders">
          <input
            className="adm-input"
            type="search"
            placeholder="Search name, phone or order number"
            aria-label="Search orders"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {filteredOrders.length === 0 ? (
            <p className="adm-all-clear">
              {orders.length === 0
                ? 'No orders yet. Paid orders show up here.'
                : 'No orders here. Choose All to see every order.'}
            </p>
          ) : (
            <ul className="adm-orders">
              {filteredOrders.map((ord) => {
                const late = isOrderLate(ord, today);
                return (
                  <li key={ord.id}>
                    <button
                      type="button"
                      className={activeOrder?.id === ord.id ? 'is-on' : undefined}
                      aria-pressed={activeOrder?.id === ord.id}
                      onClick={() => syncSelection(ord, true)}
                    >
                      <span className="adm-order-line">
                        <strong>{ord.customerName}</strong>
                        <b>{formatMoney(ord.subtotal)}</b>
                      </span>
                      <span className="adm-order-line">
                        <span>
                          {ORDER_STAGES[ORDER_STAGE_INDEX[ord.status]].shortLabel}, {ord.orderNumber}
                        </span>
                        {ord.status !== 'delivered' && (
                          <span className={late ? 'adm-late' : undefined}>
                            {late ? 'Was due' : 'Due'} {formatDay(ord.estimatedDelivery)}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="adm-panel adm-orders-detail-panel" aria-label="Order details">
          {!activeOrder ? (
            <p className="adm-all-clear">Choose an order to see it here.</p>
          ) : (
            <div className="adm-form">
              <button
                type="button"
                className="adm-btn adm-orders-back-btn"
                onClick={() => setMobileDetailOpen(false)}
              >
                Back to all orders
              </button>

              <div className="adm-order-head">
                <div>
                  <h2>{activeOrder.customerName}</h2>
                  <p>
                    {activeOrder.orderNumber}, paid{' '}
                    {formatDateTime(activeOrder.paidAt ?? activeOrder.createdAt)}
                  </p>
                </div>
                <strong>{formatMoney(activeOrder.subtotal)}</strong>
              </div>

              <ol className="adm-stage-rail" aria-label="Order progress">
                {ORDER_STAGES.map((stage, i) => {
                  const at = ORDER_STAGE_INDEX[activeOrder.status];
                  return (
                    <li
                      key={stage.key}
                      className={i < at ? 'is-done' : i === at ? 'is-now' : undefined}
                      aria-current={i === at ? 'step' : undefined}
                    >
                      {i === at ? <HangerIcon /> : <i aria-hidden="true" />}
                      <span>{stage.shortLabel}</span>
                    </li>
                  );
                })}
              </ol>

              {activeOrder.stockShortage && (
                <p className="adm-order-late" role="alert">
                  Paid for after it sold out:{' '}
                  {activeOrder.stockShortage.map((s) => `${s.pieces} × ${s.name}`).join(', ')}. Restock
                  it, or refund the customer in Paystack.
                </p>
              )}

              {lateActive && (
                <p className="adm-order-late">
                  This was due {formatDay(activeOrder.estimatedDelivery)}. Move it along, or set a
                  new date under Change delivery details.
                </p>
              )}

              {nextStage && (
                <div className="adm-next">
                  <button
                    type="button"
                    className="adm-btn adm-btn--primary"
                    disabled={savingTracking}
                    onClick={() => void saveTracking(nextStage)}
                  >
                    {savingTracking
                      ? 'Saving…'
                      : `Mark as ${ORDER_STAGES[ORDER_STAGE_INDEX[nextStage]].shortLabel}`}
                  </button>
                  <span>
                    {EMAILED_STAGES.includes(nextStage)
                      ? 'The customer gets an email.'
                      : 'No email is sent for this step.'}
                  </span>
                </div>
              )}

              <ul className="adm-order-items" aria-label="What they bought">
                {activeOrder.items.map((item, i) => (
                  <li key={`${item.id}-${i}`}>
                    <span className="adm-product-photo">
                      {item.imageUrl && <img src={item.imageUrl} alt="" loading="lazy" />}
                    </span>
                    <span>
                      <strong>{item.name}</strong>
                      <span>
                        {item.size ? `Size ${item.size}, ` : ''}quantity {item.quantity}
                      </span>
                    </span>
                    <b>{formatMoney(item.price * item.quantity)}</b>
                  </li>
                ))}
              </ul>

              <dl className="adm-order-contact">
                <div>
                  <dt>Deliver to</dt>
                  <dd>{activeOrder.shippingAddress}</dd>
                </div>
                {activeOrder.customerPhone && (
                  <div>
                    <dt>Phone</dt>
                    <dd>
                      <a href={`tel:${activeOrder.customerPhone}`}>{activeOrder.customerPhone}</a>
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Email</dt>
                  <dd>
                    <a href={`mailto:${activeOrder.customerEmail}`}>{activeOrder.customerEmail}</a>
                  </dd>
                </div>
              </dl>

              <details className="adm-more">
                <summary>Change delivery details</summary>
                <form
                  className="adm-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void saveTracking(draftStatus);
                  }}
                >
                  <div className="adm-field-row">
                    <label className="adm-field">
                      <span className="adm-field-label">Order step</span>
                      <select
                        className="adm-select"
                        value={draftStatus}
                        onChange={(e) => setDraftStatus(e.target.value as OrderStatus)}
                      >
                        {ORDER_STAGES.map((stage) => (
                          <option key={stage.key} value={stage.key}>
                            {stage.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="adm-field">
                      <span className="adm-field-label">Delivery date</span>
                      <input
                        className="adm-input"
                        type="date"
                        value={draftEta}
                        onChange={(e) => setDraftEta(e.target.value)}
                      />
                    </label>
                  </div>
                  <label className="adm-switch">
                    <input
                      type="checkbox"
                      checked={notifyOnExtend}
                      onChange={(e) => setNotifyOnExtend(e.target.checked)}
                    />
                    <span>
                      <strong>Tell the customer if I move the date later</strong>
                    </span>
                  </label>
                  <TextField
                    label="Note on their tracking page (optional)"
                    placeholder="Handed to DHL"
                    value={statusNote}
                    onChange={setStatusNote}
                  />
                  <div className="adm-field-row">
                    <TextField
                      label="Courier (optional)"
                      placeholder="DHL, GIG, local rider"
                      value={draftCarrier}
                      onChange={setDraftCarrier}
                    />
                    <TextField
                      label="Tracking number (optional)"
                      value={draftTrackingNo}
                      onChange={setDraftTrackingNo}
                    />
                  </div>
                  <TextField
                    label="Courier’s tracking link (optional)"
                    placeholder="https://"
                    value={draftTrackingUrl}
                    onChange={setDraftTrackingUrl}
                  />
                  <div>
                    <button
                      type="submit"
                      className="adm-btn adm-btn--primary"
                      disabled={savingTracking || !detailsChanged}
                    >
                      {savingTracking ? 'Saving…' : 'Save delivery details'}
                    </button>
                  </div>
                </form>
              </details>

              <details className="adm-more">
                <summary>Message the customer</summary>
                <form className="adm-form" onSubmit={handleSendMessage}>
                  <p>They get this by email and on their tracking page.</p>
                  <div className="adm-chips" role="group" aria-label="Start from a ready-made message">
                    <button type="button" className="adm-chip" onClick={() => applyTemplate('delay')}>
                      Delivery is late
                    </button>
                    <button
                      type="button"
                      className="adm-chip"
                      onClick={() => applyTemplate('shipped')}
                    >
                      It’s on the way
                    </button>
                    <button
                      type="button"
                      className="adm-chip"
                      onClick={() => applyTemplate('address')}
                    >
                      Check the address
                    </button>
                  </div>
                  <TextField label="Subject" value={msgTitle} onChange={setMsgTitle} />
                  <TextField label="Message" rows={4} value={msgBody} onChange={setMsgBody} />
                  <div className="adm-field-row">
                    <label className="adm-field">
                      <span className="adm-field-label">Type</span>
                      <select
                        className="adm-select"
                        value={msgKind}
                        onChange={(e) => setMsgKind(e.target.value as OrderMessageKind)}
                      >
                        <option value="delay">Delay</option>
                        <option value="update">Update</option>
                        <option value="note">Note</option>
                      </select>
                    </label>
                    <label className="adm-field">
                      <span className="adm-field-label">New delivery date (optional)</span>
                      <input
                        className="adm-input"
                        type="date"
                        value={msgNewEta}
                        onChange={(e) => setMsgNewEta(e.target.value)}
                      />
                    </label>
                  </div>
                  <div>
                    <button type="submit" className="adm-btn adm-btn--primary" disabled={sendingMsg}>
                      {sendingMsg ? 'Sending…' : 'Send message'}
                    </button>
                  </div>
                </form>
              </details>

              {activeOrder.messages.length > 0 && (
                <details className="adm-more">
                  <summary>Messages sent ({activeOrder.messages.length})</summary>
                  <ul className="adm-messages">
                    {activeOrder.messages.map((m) => (
                      <li key={m.id}>
                        <strong>{m.title}</strong>
                        <p>{m.body}</p>
                        <span>
                          {formatDateTime(m.createdAt)}, {m.readByCustomer ? 'seen' : 'not seen yet'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
