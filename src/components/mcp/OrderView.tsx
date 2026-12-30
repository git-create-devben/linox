import React from 'react';
import { count, deliveryWords, showDay, showTime, stageLabel } from '@/components/mcp/view-words';
import { AsOf, ContactDetails, Customer, Items, Notes, Said, Tag, Timeline } from '@/components/mcp/ViewParts';
import type { OrderDetail } from '@/lib/admin-actions/orders';
import type { ShownOrder } from '@/lib/mcp/view-data';
import { formatMoney } from '@/lib/money';
import { ORDER_STAGE_INDEX, ORDER_STAGES } from '@/types/orders';

/** Paid for, but no longer in stock. Someone has to restock or refund. */
export function Shortage({ shortage = [] }: { shortage?: OrderDetail['stockShortage'] }) {
  if (shortage.length === 0) return null;
  return (
    <div className="mcpv-banner mcpv-banner--warn">
      <strong>Paid for but out of stock: restock or refund</strong>
      <ul>
        {shortage.map(({ name, pieces }, i) => (
          <li key={i}>
            <Said>{name}</Said>: {count(pieces, 'piece')}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Courier({ order }: { order: ShownOrder }) {
  const { carrier, trackingNumber, trackingUrl } = order;
  const facts = [
    ['Courier', carrier],
    ['Tracking number', trackingNumber],
    ['Tracking link', trackingUrl],
  ].filter((fact): fact is [string, string] => Boolean(fact[1]));
  if (facts.length === 0) return <p>No courier details yet.</p>;
  return (
    <dl className="mcpv-facts">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            <Said>{value}</Said>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function OrderView({ order, asOf }: { order: ShownOrder; asOf?: string }) {
  const step = ORDER_STAGE_INDEX[order.status];
  return (
    <>
      <h1 tabIndex={-1}>Order {order.orderNumber}</h1>
      <AsOf time={asOf} />
      <Customer name={order.customerName} />
      <p>
        <strong>{formatMoney(order.total)}</strong>,{' '}
        {count(order.itemCount, 'piece')}, ordered {showTime(order.createdAt)}
      </p>
      <section>
        <h2>
          {stageLabel(order.status)} {order.late && <Tag tone="bad">Late</Tag>}{' '}
          {order.deliveryExtended && <Tag tone="warn">Delayed</Tag>}
        </h2>
        <div className="mcpv-track" aria-hidden="true">
          {ORDER_STAGES.map(({ key }, i) => (
            <span key={key} className={i <= step ? 'is-done' : undefined} />
          ))}
        </div>
        <p>
          Stage {step + 1} of {ORDER_STAGES.length}. {deliveryWords(order)}
          {order.previousEstimatedDelivery &&
            `, moved from ${showDay(order.previousEstimatedDelivery)}`}
          .
        </p>
      </section>
      <Shortage shortage={order.stockShortage} />
      <section>
        <h2>Items</h2>
        <Items items={order.items} />
      </section>
      <section>
        <h2>Deliver to</h2>
        <ContactDetails contact={order} />
      </section>
      <section>
        <h2>Courier</h2>
        <Courier order={order} />
      </section>
      <section>
        <h2>Messages to the customer</h2>
        {order.messages.length === 0 ? (
          <p>None yet.</p>
        ) : (
          <ul className="mcpv-list">
            {order.messages.map((message) => (
              <li key={message.id}>
                <strong>
                  <Said>{message.title}</Said>
                </strong>
                <p className="mcpv-text">
                  <Said>{message.body}</Said>
                </p>
                <p className="mcpv-mute">
                  {showTime(message.createdAt)}, {message.readByCustomer ? 'read' : 'not read yet'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2>History</h2>
        <Timeline events={order.timeline} />
      </section>
      <Notes notes={order.leftOut} />
      <p className="mcpv-mute">Last changed {showTime(order.updatedAt)}, Lagos time.</p>
    </>
  );
}
