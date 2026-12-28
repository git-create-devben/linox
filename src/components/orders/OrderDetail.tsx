import { useMemo, useState, type CSSProperties } from 'react';
import { formatMoney } from '@/lib/money';
import {
  ORDER_STAGE_INDEX,
  ORDER_STAGES,
  type LinoxOrder,
  type OrderStatus,
} from '@/types/orders';
import { DeliveryVan } from './DeliveryVan';
import { OrderThumb, formatDateTime, formatShortDate, piecesLabel } from './order-ui';

/** Everything about one order: progress, delivery facts, messages and pieces. */
export function OrderDetail({ order }: { order: LinoxOrder }) {
  const [visual, setVisual] = useState<'route' | 'steps'>('route');

  const stageIdx = ORDER_STAGE_INDEX[order.status];
  const stage = ORDER_STAGES[stageIdx];
  const isDelivered = order.status === 'delivered';

  const stageTimes = useMemo(() => {
    const map: Partial<Record<OrderStatus, string>> = {};
    for (const evt of order.timeline) map[evt.status] ??= evt.at;
    return map;
  }, [order.timeline]);

  return (
    <>
      <section className="ord-preview-card" aria-label="Delivery progress">
        <dl className="ord-preview-specs">
          <div className="ord-spec-block">
            <dt className="ord-spec-label">{isDelivered ? 'Delivered' : 'Expected delivery'}</dt>
            <dd className="ord-spec-lead">
              {formatShortDate(
                isDelivered && stageTimes.delivered ? stageTimes.delivered : order.estimatedDelivery
              )}
            </dd>
            {order.deliveryExtended && !isDelivered && (
              <dd className="ord-spec-sub is-delayed">
                {order.previousEstimatedDelivery
                  ? `Moved from ${formatShortDate(order.previousEstimatedDelivery)}`
                  : 'We moved your delivery date'}
              </dd>
            )}
          </div>

          <div className="ord-spec-block">
            <dt className="ord-spec-label">Delivery address</dt>
            <dd className="ord-spec-value">{order.shippingAddress}</dd>
            {order.customerPhone && <dd className="ord-spec-sub">{order.customerPhone}</dd>}
          </div>

          <div className="ord-spec-block">
            <dt className="ord-spec-label">Courier</dt>
            <dd className="ord-spec-value">{order.carrier || 'LINØX Studio'}</dd>
            {order.trackingNumber && (
              <dd className="ord-spec-sub">Tracking number {order.trackingNumber}</dd>
            )}
            {order.trackingUrl && (
              <dd>
                <a
                  href={order.trackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ord-spec-link"
                >
                  Track with the courier
                </a>
              </dd>
            )}
          </div>

          <div className="ord-spec-pair">
            <div className="ord-spec-block">
              <dt className="ord-spec-label">Pieces</dt>
              <dd className="ord-spec-value">{piecesLabel(order)}</dd>
            </div>
            <div className="ord-spec-block">
              <dt className="ord-spec-label">Total paid</dt>
              <dd className="ord-spec-value">{formatMoney(order.subtotal)}</dd>
            </div>
          </div>
        </dl>

        <div className="ord-preview-visual-col">
          <div className="ord-preview-tabs-row">
            <div>
              <h2 className="ord-preview-heading">{stage.label}</h2>
              <p className="ord-meta-sub">
                Step {stageIdx + 1} of {ORDER_STAGES.length}. {stage.description}
              </p>
            </div>
            <div className="ord-view-toggle" role="group" aria-label="Show progress as">
              <button
                type="button"
                aria-pressed={visual === 'route'}
                className={`ord-view-toggle__btn${visual === 'route' ? ' is-active' : ''}`}
                onClick={() => setVisual('route')}
              >
                Route
              </button>
              <button
                type="button"
                aria-pressed={visual === 'steps'}
                className={`ord-view-toggle__btn${visual === 'steps' ? ' is-active' : ''}`}
                onClick={() => setVisual('steps')}
              >
                Steps
              </button>
            </div>
          </div>

          {visual === 'route' ? (
            <div className="ord-route-stage">
              <div
                className="ord-road-scene"
                style={{ '--ord-progress': stageIdx / (ORDER_STAGES.length - 1) } as CSSProperties}
              >
                <div className="ord-road-pole ord-road-pole--origin">
                  <span className="ord-road-pole__head" />
                  <span className="ord-road-pole__stem" />
                  <span className="ord-road-pole__caption">LINØX Studio</span>
                </div>
                <div className="ord-road-pole ord-road-pole--dest">
                  <span className="ord-road-pole__head ord-road-pole__head--dest" />
                  <span className="ord-road-pole__stem" />
                  <span className="ord-road-pole__caption">Your address</span>
                </div>
                <div className="ord-van-actor">
                  <DeliveryVan />
                </div>
                <div className="ord-road-track">
                  <div className="ord-road-track__fill" />
                </div>
              </div>
            </div>
          ) : (
            <div className="ord-route-stage ord-route-stage--stepper">
              <ol className="ord-stepper" aria-label="Order progress">
                {ORDER_STAGES.map((step, idx) => {
                  const isDone = idx < stageIdx || (idx === stageIdx && isDelivered);
                  const isCurrent = idx === stageIdx;
                  const at = stageTimes[step.key];
                  return (
                    <li
                      key={step.key}
                      className={`ord-step${isDone ? ' is-done' : ''}${isCurrent ? ' is-current' : ''}`}
                      aria-current={isCurrent ? 'step' : undefined}
                    >
                      <span className="ord-step-dot" aria-hidden="true">
                        {isDone ? '✓' : idx + 1}
                      </span>
                      <div>
                        <div className="ord-step-title">{step.shortLabel}</div>
                        <div className="ord-step-time">
                          {at && idx <= stageIdx
                            ? formatShortDate(at)
                            : isCurrent
                              ? 'In progress'
                              : isDone
                                ? 'Done'
                                : 'Not yet'}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </div>
      </section>

      <div className="ord-details-grid">
        <section className="ord-glass" aria-label="Pieces in this order">
          <div className="ord-section-head">
            <h2>Pieces</h2>
            <span className="ord-section-sub">{piecesLabel(order)}</span>
          </div>
          <div className="ord-items-list">
            {order.items.map((item, idx) => (
              <div key={`${item.id}-${item.size ?? ''}-${idx}`} className="ord-item-row">
                <OrderThumb item={item} className="ord-item-thumb" />
                <div>
                  <div className="ord-item-name">{item.name}</div>
                  <div className="ord-item-meta">
                    {item.size ? `Size ${item.size}, ` : ''}qty {item.quantity}
                  </div>
                </div>
                <span className="ord-item-price">{formatMoney(item.price * item.quantity)}</span>
              </div>
            ))}
          </div>
          <div className="ord-subtotal-row">
            <span>Total paid</span>
            <span>{formatMoney(order.subtotal)}</span>
          </div>
        </section>

        <section className="ord-glass" aria-label="Updates from LINØX">
          <div className="ord-section-head">
            <h2>Updates</h2>
          </div>
          {order.messages.length === 0 ? (
            <p className="ord-meta-sub">
              No messages yet. If your delivery date changes, we will tell you here.
            </p>
          ) : (
            <div className="ord-msg-list">
              {order.messages.map((msg) => (
                <article
                  key={msg.id}
                  className={`ord-msg-card${msg.kind === 'delay' ? ' ord-msg-card--delay' : ''}`}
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
            <h3 className="ord-timeline__title">History</h3>
            {[...order.timeline].reverse().map((evt) => (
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
      </div>
    </>
  );
}
