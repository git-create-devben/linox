import type { LinoxOrder, OrderMessage, OrderMessageKind } from '@/types/orders';
import { escapeHtml, type RenderedEmail } from './order-email-templates';

function firstName(order: LinoxOrder): string {
  return order.customerName.trim().split(/\s+/)[0] || 'there';
}

/** Escape admin-written text and keep its line breaks. */
function paragraphHtml(text: string): string {
  return escapeHtml(text).replace(/\r?\n/g, '<br>');
}

/** The delivery line of a message email. Empty when the email leaves it out. */
export const messageEmailDelivery = (kind: OrderMessageKind, estimatedDelivery: string) =>
  kind === 'delay' ? `New estimated delivery: ${estimatedDelivery}` : '';

/** Email telling a customer that LINØX sent a message about their order. */
export function orderMessageEmail(
  order: LinoxOrder,
  message: OrderMessage,
  origin: string
): RenderedEmail {
  const ordersUrl = `${origin}/orders`;
  const etaLine = messageEmailDelivery(message.kind, order.estimatedDelivery);
  const html = `<!doctype html><html><body style="margin:0;background:#f4f2ee;font-family:Helvetica,Arial,sans-serif;color:#111">
<div style="max-width:560px;margin:0 auto;padding:32px 24px;background:#fff">
<p style="letter-spacing:4px;font-weight:700;margin:0 0 24px">LINØX</p>
<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(message.title)}</h1>
<p>Hi ${escapeHtml(firstName(order))}, we sent you a message about order <strong>${escapeHtml(order.orderNumber)}</strong>:</p>
<div style="border-left:3px solid #111;padding:8px 16px;margin:16px 0;font-size:15px;line-height:1.5">${paragraphHtml(message.body)}</div>
${etaLine ? `<p style="font-size:14px">${escapeHtml(etaLine)}</p>` : ''}
<p style="margin:24px 0"><a href="${escapeHtml(ordersUrl)}" style="background:#111;color:#fff;padding:12px 20px;text-decoration:none;display:inline-block">View your order</a></p>
<p style="font-size:12px;color:#777;margin-top:32px">You are receiving this because you placed an order with LINØX.</p>
</div></body></html>`;
  const text = [
    `Hi ${firstName(order)}, we sent you a message about your LINØX order ${order.orderNumber}:`,
    '',
    message.title,
    message.body,
    etaLine,
    '',
    `View your order: ${ordersUrl}`,
  ]
    .filter((line, i, all) => line !== '' || all[i - 1] !== '')
    .join('\n');
  return {
    // Collapse whitespace so admin text can never add lines to the subject header.
    subject: `${message.title.replace(/\s+/g, ' ').trim()}: LINØX order ${order.orderNumber}`,
    html,
    text,
  };
}
