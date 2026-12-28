import crypto from 'node:crypto';
import type { PaystackChargeSummary } from '@/lib/order-payment';
import { STORE_CURRENCY } from '@/lib/money';

/** Server-only Paystack API client. Never import this from client components. */
const PAYSTACK_API = 'https://api.paystack.co';
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * The secret key, or null when payments must stay off.
 *
 * With a test key anyone can "pay" using Paystack's published test cards and receive a real
 * order for free, so production only accepts a live key. To rehearse checkout on a deployed
 * site, set PAYSTACK_ALLOW_TEST_MODE=true there and remove it before selling.
 */
export function resolvePaystackSecretKey(
  env: Record<string, string | undefined> = process.env
): string | null {
  const key = (env.PAYSTACK_SECRET_KEY ?? '').trim();
  if (!key) return null;
  if (env.NODE_ENV !== 'production' || key.startsWith('sk_live_')) return key;
  return (env.PAYSTACK_ALLOW_TEST_MODE ?? '').trim().toLowerCase() === 'true' ? key : null;
}

function getSecretKey(): string {
  const key = resolvePaystackSecretKey();
  if (!key) {
    throw new Error('PAYSTACK_SECRET_KEY is missing, or is a test key in production.');
  }
  return key;
}

export function isPaystackConfigured(): boolean {
  return resolvePaystackSecretKey() !== null;
}

interface PaystackEnvelope<T> {
  status: boolean;
  message: string;
  data: T;
}

async function paystackRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${PAYSTACK_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${getSecretKey()}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  let body: PaystackEnvelope<T> | null = null;
  try {
    body = (await res.json()) as PaystackEnvelope<T>;
  } catch {
    body = null;
  }
  if (!res.ok || !body?.status) {
    // Paystack's message is safe to log but is not shown to customers verbatim.
    throw new Error(`Paystack ${path.split('?')[0]} failed (${res.status}): ${body?.message ?? 'no body'}`);
  }
  return body.data;
}

export interface InitializeTransactionInput {
  email: string;
  amountKobo: number;
  reference: string;
  callbackUrl: string;
  metadata: Record<string, unknown>;
}

export interface InitializedTransaction {
  authorizationUrl: string;
  accessCode: string;
  reference: string;
}

/** Start a Paystack transaction. The amount is computed on our server, never taken from the client. */
export async function initializeTransaction(
  input: InitializeTransactionInput
): Promise<InitializedTransaction> {
  if (!Number.isSafeInteger(input.amountKobo) || input.amountKobo <= 0) {
    throw new Error('Invalid transaction amount.');
  }
  const data = await paystackRequest<{
    authorization_url: string;
    access_code: string;
    reference: string;
  }>('/transaction/initialize', {
    method: 'POST',
    body: JSON.stringify({
      email: input.email,
      amount: input.amountKobo,
      currency: STORE_CURRENCY,
      reference: input.reference,
      callback_url: input.callbackUrl,
      metadata: input.metadata,
    }),
  });
  return {
    authorizationUrl: data.authorization_url,
    accessCode: data.access_code,
    reference: data.reference,
  };
}

/** Fetch the authoritative state of a transaction from Paystack. */
export async function verifyTransaction(reference: string): Promise<PaystackChargeSummary> {
  const data = await paystackRequest<{
    id: number;
    status: string;
    reference: string;
    amount: number;
    currency: string;
    channel?: string;
    paid_at?: string | null;
  }>(`/transaction/verify/${encodeURIComponent(reference)}`, { method: 'GET' });
  return {
    id: data.id,
    status: data.status,
    reference: data.reference,
    amount: data.amount,
    currency: data.currency,
    channel: data.channel,
    paidAt: data.paid_at ?? null,
  };
}

/**
 * Check the `x-paystack-signature` header: HMAC-SHA512 of the raw request body,
 * keyed with the secret key. Compared in constant time.
 */
export function isValidPaystackSignature(
  rawBody: string,
  signature: string | null | undefined,
  secretKey: string
): boolean {
  if (!signature || !secretKey) return false;
  const expected = crypto.createHmac('sha512', secretKey).update(rawBody, 'utf8').digest('hex');
  const given = signature.trim().toLowerCase();
  if (given.length !== expected.length || !/^[a-f0-9]+$/.test(given)) return false;
  return crypto.timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(expected, 'hex'));
}

export function verifyWebhookSignature(rawBody: string, signature: string | null): boolean {
  return isValidPaystackSignature(rawBody, signature, getSecretKey());
}

export { isPaystackCheckoutUrl } from '@/lib/paystack-url';
