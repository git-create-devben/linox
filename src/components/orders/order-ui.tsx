import type { CSSProperties } from 'react';
import { ORDER_STAGES, type LinoxOrder, type OrderItem } from '@/types/orders';

/** Store time, so the server and the customer's browser print the same date. */
const STORE_TIME_ZONE = 'Africa/Lagos';

export function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: STORE_TIME_ZONE,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatShortDate(dateStr: string): string {
  try {
    const parsed = dateStr.length === 10 ? new Date(`${dateStr}T12:00:00Z`) : new Date(dateStr);
    return new Intl.DateTimeFormat('en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: STORE_TIME_ZONE,
    }).format(parsed);
  } catch {
    return dateStr;
  }
}

export function countPieces(order: LinoxOrder): number {
  return order.items.reduce((sum, item) => sum + item.quantity, 0);
}

export function piecesLabel(order: LinoxOrder): string {
  const count = countPieces(order);
  return `${count} ${count === 1 ? 'piece' : 'pieces'}`;
}

export function countUnread(order: LinoxOrder): number {
  return order.messages.filter((message) => !message.readByCustomer).length;
}

/** One line that says when the order arrives, or that it already has. */
export function deliveryLine(order: LinoxOrder): string {
  if (order.status === 'delivered') return 'Delivered';
  const date = formatShortDate(order.estimatedDelivery);
  return order.deliveryExtended ? `New delivery date ${date}` : `Expected ${date}`;
}

export function StatusPill({ order }: { order: LinoxOrder }) {
  const label = ORDER_STAGES.find((stage) => stage.key === order.status)?.shortLabel ?? 'Confirmed';
  return (
    <span className={`ord-pill${order.status === 'delivered' ? ' ord-pill--delivered' : ''}`}>
      {label}
    </span>
  );
}

function getRailSpriteStyle(itemId: string): CSSProperties | null {
  const match = itemId.match(/^rail-[a-z]+-(\d+)-/i);
  if (!match) return null;
  const spriteIndex = Number(match[1]);
  if (!Number.isFinite(spriteIndex)) return null;
  const col = ((spriteIndex % 5) + 5) % 5;
  const row = Math.floor(spriteIndex / 5) === 1 ? 1 : 0;
  return {
    backgroundImage: 'url("/assets/offcut-sheet.webp")',
    backgroundSize: '500% 256.6%',
    backgroundPosition: `${col * 25}% ${row === 0 ? 9.64 : 84.34}%`,
    backgroundRepeat: 'no-repeat',
  };
}

interface OrderThumbProps {
  item: OrderItem | undefined;
  className: string;
}

/** Piece photo, falling back to the rail artwork and then to a plain LX tile. */
export function OrderThumb({ item, className }: OrderThumbProps) {
  if (item?.imageUrl) {
    return <img src={item.imageUrl} alt="" className={className} loading="lazy" />;
  }
  const sprite = item ? getRailSpriteStyle(item.id) : null;
  if (sprite) return <span className={className} style={sprite} aria-hidden="true" />;
  return (
    <span className={`${className} ord-thumb-fallback`} aria-hidden="true">
      LX
    </span>
  );
}
