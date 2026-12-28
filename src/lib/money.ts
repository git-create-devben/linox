/** LINØX sells and charges in Nigerian naira (Paystack, NGN). Prices are stored as whole naira. */
export const STORE_CURRENCY = 'NGN' as const;
export type StoreCurrency = typeof STORE_CURRENCY;

const NGN_FORMAT = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: STORE_CURRENCY,
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** Format a naira amount for display, e.g. 149000 -> "₦149,000". */
export function formatMoney(amount: number): string {
  return NGN_FORMAT.format(Number.isFinite(amount) ? amount : 0);
}

/** Convert whole/decimal naira to integer kobo (Paystack's amount unit). */
export function nairaToKobo(amount: number): number {
  return Math.round(amount * 100);
}

/** Clamp a per-product discount percentage to an integer in 0..90. */
export function clampDiscountPct(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(90, Math.round(num));
}

/** Compute the effective unit price after applying a percentage discount. */
export function getDiscountedPrice(basePrice: number, discountPct?: number): number {
  if (!Number.isFinite(basePrice) || basePrice <= 0) return 0;
  const pct = clampDiscountPct(discountPct);
  if (pct <= 0) return basePrice;
  if (Number.isInteger(basePrice)) {
    return Math.max(0, Math.round((basePrice * (100 - pct)) / 100));
  }
  return Math.max(0, Number(((basePrice * (100 - pct)) / 100).toFixed(2)));
}

/** Highest price accepted for any single product (naira). */
export const MAX_PRODUCT_PRICE_NGN = 50_000_000;

/** Outfit Studio budget defaults (naira). */
export const STUDIO_BUDGET_CAP_NGN = 975_000;
export const STUDIO_BUDGET_CAP_MALE_NGN = 1_125_000;
export const STUDIO_PREBAKE_CAPS_NGN = [300_000, 525_000, 600_000, 675_000] as const;
