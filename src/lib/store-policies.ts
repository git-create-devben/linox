import type { HomePoliciesConfig } from '@/types/homepage';

const DELIVERY_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

function addDays(base: Date, days: number): Date {
  const next = new Date(base.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

/**
 * Formats the delivery estimate line for product detail pages and admin previews.
 * Pass `now` only on the client (or deterministic tests) to avoid SSR hydration mismatches.
 */
export function formatDeliveryWindowText(
  policies: HomePoliciesConfig,
  now?: Date
): string {
  if (policies.deliveryMode === 'custom') {
    return policies.deliveryCustomText.trim();
  }

  const prefix = (policies.deliveryPrefix.trim() || 'Order now for delivery between').replace(
    /[.,\s]+$/,
    ''
  );
  const minDays = Math.max(1, Math.min(60, Math.round(policies.deliveryMinDays || 3)));
  const maxDays = Math.max(minDays, Math.min(90, Math.round(policies.deliveryMaxDays || minDays)));

  if (!now) {
    return minDays === maxDays
      ? `${prefix} ${minDays} ${minDays === 1 ? 'day' : 'days'}.`
      : `${prefix} ${minDays}–${maxDays} days.`;
  }

  const startStr = DELIVERY_DATE_FORMATTER.format(addDays(now, minDays));
  const endStr = DELIVERY_DATE_FORMATTER.format(addDays(now, maxDays));
  return `${prefix} ${startStr} and ${endStr}.`;
}
