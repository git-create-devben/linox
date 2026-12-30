import type { StoreCurrency } from '@/lib/money';

export type OrderStatus =
  | 'confirmed'
  | 'preparing'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered';

export type OrderTrackingMode = 'manual' | 'carrier';

export type OrderMessageKind = 'update' | 'delay' | 'note';

export interface OrderStageMeta {
  key: OrderStatus;
  label: string;
  shortLabel: string;
  description: string;
}

export const ORDER_STAGES: readonly OrderStageMeta[] = [
  {
    key: 'confirmed',
    label: 'Order Confirmed',
    shortLabel: 'Confirmed',
    description: 'Payment confirmed and order logged with LINØX.',
  },
  {
    key: 'preparing',
    label: 'Preparing Order',
    shortLabel: 'Preparing',
    description: 'Pieces are being inspected, pressed, and packed at the studio.',
  },
  {
    key: 'shipped',
    label: 'Shipped',
    shortLabel: 'Shipped',
    description: 'Handed to the courier and in transit.',
  },
  {
    key: 'out_for_delivery',
    label: 'Out for Delivery',
    shortLabel: 'Out for Delivery',
    description: 'With your local courier and arriving soon.',
  },
  {
    key: 'delivered',
    label: 'Delivered',
    shortLabel: 'Delivered',
    description: 'Order has been delivered.',
  },
] as const;

export const ORDER_STAGE_INDEX: Record<OrderStatus, number> = {
  confirmed: 0,
  preparing: 1,
  shipped: 2,
  out_for_delivery: 3,
  delivered: 4,
};

export interface OrderItem {
  id: string;
  name: string;
  size?: string;
  category?: string;
  quantity: number;
  price: number;
  imageUrl?: string;
}

export interface OrderTimelineEvent {
  id: string;
  status: OrderStatus;
  title: string;
  note?: string;
  at: string;
  /** Always written. Optional for those who read it, since an old order may lack it. */
  actor?: 'system' | 'admin' | 'carrier';
}

export interface OrderMessage {
  id: string;
  sender: 'admin' | 'system';
  kind: OrderMessageKind;
  title: string;
  body: string;
  createdAt: string;
  readByCustomer: boolean;
}

export interface StockShortage {
  name: string;
  pieces: number;
}

export interface LinoxOrder {
  id: string;
  orderNumber: string;
  userId: string | null;
  customerName: string;
  customerEmail: string;
  /** Customer delivery phone / call number for courier handover. */
  customerPhone?: string;
  shippingAddress: string;
  items: OrderItem[];
  subtotal: number;
  currency: StoreCurrency;
  paymentStatus: OrderPaymentStatus;
  /** ISO time payment was confirmed; null until Paystack confirms. */
  paidAt: string | null;
  payment?: OrderPaymentInfo;
  /** 'held' until the paid pieces are taken out of stock, then 'settled'. Unset on older orders. */
  stockState?: 'held' | 'settled';
  /** Pieces this customer paid for that were already gone. The admin must restock or refund. */
  stockShortage?: StockShortage[];
  status: OrderStatus;
  estimatedDelivery: string;
  previousEstimatedDelivery?: string;
  deliveryExtended: boolean;
  trackingMode: OrderTrackingMode;
  carrier?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  timeline: OrderTimelineEvent[];
  messages: OrderMessage[];
  createdAt: string;
  updatedAt: string;
}

export type OrderPaymentStatus = 'pending' | 'paid' | 'failed';

/** Server-only payment record. Never trust client input for any of these fields. */
export interface OrderPaymentInfo {
  provider: 'paystack' | 'manual';
  /** Paystack transaction reference (equals the order id for Paystack orders). */
  reference: string;
  /** Amount we expect Paystack to collect, in kobo. */
  amountKobo: number;
  transactionId?: number;
  channel?: string;
  confirmedVia?: 'webhook' | 'verify';
  /** Set when Paystack reported a charge that did not match this order. */
  mismatchReason?: string;
}
