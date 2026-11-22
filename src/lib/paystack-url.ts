/** Only allow redirects to Paystack's own hosted checkout. Safe to import in client code. */
export function isPaystackCheckoutUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname === 'checkout.paystack.com';
  } catch {
    return false;
  }
}
