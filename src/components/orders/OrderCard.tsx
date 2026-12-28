import { formatMoney } from '@/lib/money';
import type { LinoxOrder } from '@/types/orders';
import { OrderThumb, StatusPill, countUnread, deliveryLine, piecesLabel } from './order-ui';

interface OrderCardProps {
  order: LinoxOrder;
  onOpen: (order: LinoxOrder) => void;
}

/** One order in the list. The whole card opens it; the button carries keyboard access. */
export function OrderCard({ order, onOpen }: OrderCardProps) {
  const leadItem = order.items[0];
  const unread = countUnread(order);
  const isLate = order.deliveryExtended && order.status !== 'delivered';

  return (
    <article className="ord-grid-card" onClick={() => onOpen(order)}>
      <div className="ord-grid-card__top">
        <div>
          <h2 className="ord-grid-card__id">{order.orderNumber}</h2>
          <p className={`ord-grid-card__eta${isLate ? ' is-delayed' : ''}`}>
            {deliveryLine(order)}
          </p>
        </div>
        <StatusPill order={order} />
      </div>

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
        <span className="ord-route-chip ord-route-chip--dest" title={order.shippingAddress}>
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
          <span>{order.shippingAddress || 'Your address'}</span>
        </span>
      </div>

      {leadItem && (
        <div className="ord-grid-card__product">
          <div className="ord-grid-card__thumb-wrap">
            <OrderThumb item={leadItem} className="ord-grid-card__thumb" />
          </div>
          <div className="ord-grid-card__prod-info">
            <h3 className="ord-grid-card__prod-name">{leadItem.name}</h3>
            <p className="ord-grid-card__prod-meta">
              {leadItem.size ? `Size ${leadItem.size}, ` : ''}qty {leadItem.quantity}
            </p>
            {order.items.length > 1 && (
              <p className="ord-grid-card__prod-meta">and {order.items.length - 1} more</p>
            )}
          </div>
        </div>
      )}

      <div className="ord-grid-card__foot">
        <div>
          <span className="ord-grid-card__total">{formatMoney(order.subtotal)}</span>
          <span className="ord-grid-card__count">
            {piecesLabel(order)}
            {unread > 0 && (
              <strong className="ord-grid-card__unread">
                {unread} new message{unread > 1 ? 's' : ''}
              </strong>
            )}
          </span>
        </div>
        <button
          type="button"
          className="ord-grid-card__details-btn"
          aria-label={`View order ${order.orderNumber}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpen(order);
          }}
        >
          View order
        </button>
      </div>
    </article>
  );
}
