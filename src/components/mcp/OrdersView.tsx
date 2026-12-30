import React from 'react';
import { count, deliveryWords, showTime, stageLabel } from '@/components/mcp/view-words';
import { AsOf, Customer, Tag } from '@/components/mcp/ViewParts';
import type { OrderSummary } from '@/lib/admin-actions/orders';
import { formatMoney } from '@/lib/money';

export function OrdersView({
  orders,
  total,
  partial,
  asOf,
}: {
  orders: OrderSummary[];
  total: number;
  partial: boolean;
  asOf?: string;
}) {
  return (
    <>
      <h1 tabIndex={-1}>Orders</h1>
      <AsOf time={asOf} />
      <p>
        {orders.length === 0
          ? 'No orders to show.'
          : orders.length < total
            ? `Showing ${orders.length} of ${total} orders.`
            : count(total, 'order')}
      </p>
      {partial && (
        <p className="mcpv-banner mcpv-banner--warn">
          Only the most recent orders were read, so older orders are not counted.
        </p>
      )}
      <ul className="mcpv-list">
        {orders.map((order) => (
          <li key={order.id}>
            <h2>{order.orderNumber}</h2>
            <p className="mcpv-tags">
              <Tag tone={order.status === 'delivered' ? 'ok' : 'plain'}>
                {stageLabel(order.status)}
              </Tag>
              {order.late && <Tag tone="bad">Late</Tag>}
            </p>
            <Customer name={order.customerName} />
            <p>
              <strong>{formatMoney(order.total)}</strong>, {count(order.itemCount, 'piece')}
            </p>
            <p className="mcpv-mute">
              Ordered {showTime(order.createdAt)}. {deliveryWords(order)}.
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
