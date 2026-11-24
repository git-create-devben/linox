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

/** Highest price accepted for any single product (naira). */
export const MAX_PRODUCT_PRICE_NGN = 50_000_000;

/** Outfit Studio budget defaults (naira). */
export const STUDIO_BUDGET_CAP_NGN = 975_000;
export const STUDIO_BUDGET_CAP_MALE_NGN = 1_125_000;
export const STUDIO_PREBAKE_CAPS_NGN = [300_000, 525_000, 600_000, 675_000] as const;
