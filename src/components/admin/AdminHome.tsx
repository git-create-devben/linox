'use client';

import React, { useMemo } from 'react';
import {
  inSpot,
  isOrderLate,
  listAdminProducts,
  localDay,
  matchesStatus,
  type ProductStatusFilter,
} from '@/lib/admin-products';
import { formatMoney } from '@/lib/money';
import type { HomePageConfig } from '@/types/homepage';
import type { LinoxOrder } from '@/types/orders';
import type { OrderFilter } from './OrdersManager';

interface AdminHomeProps {
  draft: HomePageConfig;
  orders: LinoxOrder[];
  onOpenOrders: (filter: OrderFilter, orderId?: string) => void;
  onOpenProducts: (status: ProductStatusFilter) => void;
  onAddProduct: () => void;
  onEditBanner: () => void;
}

/** First screen: what needs doing today, then shortcuts to the common jobs. */
export function AdminHome({
  draft,
  orders,
  onOpenOrders,
  onOpenProducts,
  onAddProduct,
  onEditBanner,
}: AdminHomeProps) {
  const tasks = useMemo(() => {
    const today = localDay(new Date());
    const late = orders.filter((order) => isOrderLate(order, today)).length;
    const fresh = orders.filter((order) => order.status === 'confirmed').length;
    const rows = listAdminProducts(draft).filter((row) => inSpot(row, 'all'));
    const count = (status: ProductStatusFilter) =>
      rows.filter((row) => matchesStatus(row, status)).length;
    const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
    const unpriced = count('unpriced');
    const soldOut = count('soldout');
    const low = count('low');

    return [
      late > 0 && {
        title: plural(late, 'order is late', 'orders are late'),
        text: 'The delivery date has passed. Update the order or give the customer a new date.',
        action: 'See late orders',
        urgent: true,
        open: () => onOpenOrders('late'),
      },
      fresh > 0 && {
        title: plural(fresh, 'order to prepare', 'orders to prepare'),
        text: 'Paid and waiting for you to start packing.',
        action: 'See orders',
        urgent: false,
        open: () => onOpenOrders('new'),
      },
      unpriced > 0 && {
        title: plural(unpriced, 'product has no price', 'products have no price'),
        text: 'Shoppers can see these but cannot buy them.',
        action: 'Add prices',
        urgent: false,
        open: () => onOpenProducts('unpriced'),
      },
      soldOut > 0 && {
        title: plural(soldOut, 'product is sold out', 'products are sold out'),
        text: 'Restock them, or hide them from the store.',
        action: 'See sold out',
        urgent: false,
        open: () => onOpenProducts('soldout'),
      },
      low > 0 && {
        title: plural(low, 'product is running low', 'products are running low'),
        text: 'Five pieces or fewer left.',
        action: 'Check stock',
        urgent: false,
        open: () => onOpenProducts('low'),
      },
    ].filter((task) => task !== false);
  }, [draft, orders, onOpenOrders, onOpenProducts]);

  return (
    <div className="adm-section-stack">
      <section aria-labelledby="adm-todo-title">
        <h2 id="adm-todo-title" className="adm-block-title">
          To do
        </h2>
        {tasks.length === 0 ? (
          <p className="adm-all-clear">
            Nothing needs your attention. New orders show up here as soon as they are paid.
          </p>
        ) : (
          <ul className="adm-tasks">
            {tasks.map((task) => (
              <li key={task.action} className={task.urgent ? 'is-urgent' : undefined}>
                <div>
                  <strong>{task.title}</strong>
                  <p>{task.text}</p>
                </div>
                <button type="button" className="adm-btn" onClick={task.open}>
                  {task.action}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="adm-jobs-title">
        <h2 id="adm-jobs-title" className="adm-block-title">
          Quick jobs
        </h2>
        <div className="adm-quick">
          <button type="button" className="adm-btn adm-btn--primary" onClick={onAddProduct}>
            Add a product
          </button>
          <button type="button" className="adm-btn" onClick={() => onOpenProducts('all')}>
            Change a price
          </button>
          <button type="button" className="adm-btn" onClick={onEditBanner}>
            Edit the announcement
          </button>
        </div>
      </section>

      {orders.length > 0 && (
        <section aria-labelledby="adm-latest-title">
          <h2 id="adm-latest-title" className="adm-block-title">
            Latest orders
          </h2>
          <ul className="adm-latest">
            {orders.slice(0, 5).map((order) => (
              <li key={order.id}>
                <button type="button" onClick={() => onOpenOrders('all', order.id)}>
                  <strong>{order.customerName}</strong>
                  <span>{order.items.map((item) => item.name).join(', ')}</span>
                  <b>{formatMoney(order.subtotal)}</b>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
