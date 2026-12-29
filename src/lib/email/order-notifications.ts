import type { LinoxOrder, OrderMessage, OrderStatus } from '@/types/orders';
import { orderConfirmedEmail, orderStatusEmail } from './order-email-templates';
import { orderMessageEmail } from './order-message-email-template';
import { sendEmail, type SendEmailResult } from './send-email';

/** Stages worth an email; 'preparing' happens too soon after confirmation to need one. */
const EMAILED_STAGES: ReadonlySet<OrderStatus> = new Set(['shipped', 'out_for_delivery', 'delivered']);

/** Whether moving a paid order from `previous` to its current stage should email the customer. */
export function shouldEmailStatusChange(previous: OrderStatus, order: LinoxOrder): boolean {
  return (
    order.paymentStatus === 'paid' &&
    Boolean(order.customerEmail) &&
    previous !== order.status &&
    EMAILED_STAGES.has(order.status)
  );
}

/** Email the receipt for a newly paid order. */
export async function notifyOrderConfirmed(
  order: LinoxOrder,
  origin: string
): Promise<SendEmailResult> {
  return sendEmail({
    to: order.customerEmail,
    ...orderConfirmedEmail(order, origin),
    idempotencyKey: `order-confirmed/${order.id}`,
  });
}

/** Email a delivery-stage update when the stage changed to one customers care about. */
export async function notifyOrderStatusChange(
  previous: OrderStatus,
  order: LinoxOrder,
  origin: string
): Promise<SendEmailResult> {
  if (!shouldEmailStatusChange(previous, order)) {
    return { sent: false, reason: 'not_notifiable' };
  }
  return sendEmail({
    to: order.customerEmail,
    ...orderStatusEmail(order, origin),
    // The save time, so a stage reached a second time emails again.
    idempotencyKey: `order-status/${order.id}/${order.status}/${order.updatedAt}`,
  });
}

/** Email the customer when an admin sends them a message about their order. */
export async function notifyOrderMessage(
  order: LinoxOrder,
  message: OrderMessage,
  origin: string
): Promise<SendEmailResult> {
  if (message.sender !== 'admin' || !order.customerEmail) {
    return { sent: false, reason: 'not_notifiable' };
  }
  return sendEmail({
    to: order.customerEmail,
    ...orderMessageEmail(order, message, origin),
    idempotencyKey: `order-message/${order.id}/${message.id}`,
  });
}
