import { formatMoney } from '@/lib/money';
import { ORDER_STAGES, type LinoxOrder, type OrderStatus } from '@/types/orders';

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escape customer- or admin-entered text before putting it in HTML. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

function firstName(order: LinoxOrder): string {
  return order.customerName.trim().split(/\s+/)[0] || 'there';
}

function trackingLink(origin: string): string {
  return `${origin}/orders`;
}

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f4f2ee;font-family:Helvetica,Arial,sans-serif;color:#111">
<div style="max-width:560px;margin:0 auto;padding:32px 24px;background:#fff">
<p style="letter-spacing:4px;font-weight:700;margin:0 0 24px">LINØX</p>
<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(title)}</h1>
${bodyHtml}
<p style="font-size:12px;color:#777;margin-top:32px">You are receiving this because you placed an order with LINØX.</p>
</div></body></html>`;
}

function button(href: string, label: string): string {
  return `<p style="margin:24px 0"><a href="${escapeHtml(href)}" style="background:#111;color:#fff;padding:12px 20px;text-decoration:none;display:inline-block">${escapeHtml(label)}</a></p>`;
}

/** Receipt sent once Paystack confirms payment. */
export function orderConfirmedEmail(order: LinoxOrder, origin: string): RenderedEmail {
  const rows = order.items
    .map((item) => {
      const size = item.size ? ` (${item.size})` : '';
      return `<tr><td style="padding:6px 0">${escapeHtml(item.name)}${escapeHtml(size)} × ${item.quantity}</td><td style="padding:6px 0;text-align:right">${formatMoney(item.price * item.quantity)}</td></tr>`;
    })
    .join('');
  const html = layout(
    `Thank you, ${firstName(order)}. Your order is confirmed.`,
    `<p>Order <strong>${escapeHtml(order.orderNumber)}</strong> is paid and queued for studio preparation.</p>
<table style="width:100%;border-collapse:collapse;font-size:14px">${rows}
<tr><td style="padding:12px 0;border-top:1px solid #ddd"><strong>Total</strong></td><td style="padding:12px 0;border-top:1px solid #ddd;text-align:right"><strong>${formatMoney(order.subtotal)}</strong></td></tr></table>
<p style="font-size:14px">Delivering to: ${escapeHtml(order.shippingAddress)}<br>Estimated delivery: ${escapeHtml(order.estimatedDelivery)}</p>
${button(trackingLink(origin), 'Track your order')}`
  );
  const lines = order.items.map(
    (i) => `- ${i.name}${i.size ? ` (${i.size})` : ''} x ${i.quantity}: ${formatMoney(i.price * i.quantity)}`
  );
  const text = [
    `Thank you, ${firstName(order)}. Your LINØX order ${order.orderNumber} is confirmed.`,
    '',
    ...lines,
    `Total: ${formatMoney(order.subtotal)}`,
    '',
    `Delivering to: ${order.shippingAddress}`,
    `Estimated delivery: ${order.estimatedDelivery}`,
    `Track your order: ${trackingLink(origin)} (use your order number and email)`,
  ].join('\n');
  return { subject: `Order ${order.orderNumber} confirmed`, html, text };
}

function stageCopy(status: OrderStatus): { label: string; description: string } {
  const stage = ORDER_STAGES.find((s) => s.key === status);
  return { label: stage?.label ?? 'Order Updated', description: stage?.description ?? '' };
}

type DeliveryFacts = Pick<
  LinoxOrder,
  'status' | 'carrier' | 'trackingNumber' | 'trackingUrl' | 'estimatedDelivery'
>;

const isWebLink = (url: string) => /^https?:\/\//i.test(url);

function carrierLine({ carrier, trackingNumber }: DeliveryFacts): string {
  if (trackingNumber) return `${carrier ? `${carrier} ` : ''}tracking number: ${trackingNumber}`;
  return carrier ? `Courier: ${carrier}` : '';
}

/**
 * The courier and date lines of a stage email. Empty when the email leaves one out. Both parts of
 * the email show every other line, and the approval page shows the same ones.
 */
export function statusEmailLines(order: DeliveryFacts) {
  const { trackingUrl } = order;
  return {
    carrier: carrierLine(order),
    link: trackingUrl && isWebLink(trackingUrl) ? `Carrier tracking: ${trackingUrl}` : '',
    delivery:
      order.status === 'delivered' || !order.estimatedDelivery
        ? ''
        : `Estimated delivery: ${order.estimatedDelivery}`,
  };
}

/** Update sent when an order moves to a new delivery stage. */
export function orderStatusEmail(order: LinoxOrder, origin: string): RenderedEmail {
  const { label, description } = stageCopy(order.status);
  const { carrier, link, delivery } = statusEmailLines(order);
  const url = escapeHtml(order.trackingUrl ?? '');
  const facts = [
    escapeHtml(carrier),
    link && escapeHtml(link).replace(url, () => `<a href="${url}">${url}</a>`),
    escapeHtml(delivery),
  ]
    .filter(Boolean)
    .map((line) => `<p style="font-size:14px">${line}</p>`);
  const html = layout(
    `${label}: order ${order.orderNumber}`,
    [
      `<p>Hi ${escapeHtml(firstName(order))}, ${escapeHtml(description)}</p>`,
      ...facts,
      button(trackingLink(origin), 'View order status'),
    ].join('\n')
  );
  const text = [
    `Hi ${firstName(order)}, your LINØX order ${order.orderNumber}: ${label}.`,
    description,
    carrier,
    link,
    delivery,
    `View order status: ${trackingLink(origin)}`,
  ]
    .filter(Boolean)
    .join('\n');
  return { subject: `Your LINØX order ${order.orderNumber}: ${label}`, html, text };
}
