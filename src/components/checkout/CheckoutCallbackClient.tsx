'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { clearStoredBag } from '@/context/StylingBagContext';
import '@/styles/checkout.css';

type PaymentState = 'checking' | 'paid' | 'pending' | 'failed' | 'error';

const MAX_PENDING_CHECKS = 6;
const PENDING_RETRY_MS = 3000;

/** Shown after Paystack redirects back. Asks our server (which asks Paystack) whether the order is paid. */
export function CheckoutCallbackClient() {
  const params = useSearchParams();
  const router = useRouter();
  const reference = params.get('reference') ?? params.get('trxref') ?? '';
  const [state, setState] = useState<PaymentState>(reference ? 'checking' : 'error');
  const [orderNumber, setOrderNumber] = useState<string | null>(null);
  const attempts = useRef(0);

  const check = useCallback(async () => {
    attempts.current += 1;
    try {
      const res = await fetch(`/api/checkout/verify?reference=${encodeURIComponent(reference)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data = (await res.json()) as { status?: PaymentState; orderNumber?: string };
      if (!res.ok || !data.status) {
        setState('error');
        return;
      }
      if (data.orderNumber) setOrderNumber(data.orderNumber);
      if (data.status === 'pending' && attempts.current < MAX_PENDING_CHECKS) {
        setState('checking');
        window.setTimeout(() => void check(), PENDING_RETRY_MS);
        return;
      }
      setState(data.status);
    } catch {
      setState('error');
    }
  }, [reference]);

  useEffect(() => {
    if (reference) void check();
  }, [reference, check]);

  useEffect(() => {
    if (state !== 'paid' || !orderNumber) return;
    clearStoredBag();
    const t = window.setTimeout(() => {
      router.replace(`/orders?code=${encodeURIComponent(orderNumber)}`);
    }, 1800);
    return () => window.clearTimeout(t);
  }, [state, orderNumber, router]);

  const copy: Record<PaymentState, { title: string; body: string }> = {
    checking: {
      title: 'Confirming your payment…',
      body: 'This takes a few seconds. Please keep this page open.',
    },
    paid: {
      title: 'Payment received',
      body: `Order ${orderNumber ?? ''} is confirmed. Opening live tracking…`,
    },
    pending: {
      title: 'Payment still processing',
      body: 'Paystack has not confirmed this payment yet. Bank transfers and USSD can take a few minutes. Your order will appear in My Orders as soon as it is confirmed.',
    },
    failed: {
      title: 'Payment not completed',
      body: 'You were not charged for this order. Your bag is saved, so you can try again.',
    },
    error: {
      title: 'We could not confirm this payment',
      body: 'If you were charged, your order will still appear in My Orders once Paystack confirms it. Otherwise, please try again.',
    },
  };

  return (
    <section className={`ck-card ck-card--${state}`} aria-live="polite">
      <span className="ck-kicker">LINØX Checkout</span>
      <h1 className="ck-title">{copy[state].title}</h1>
      <p className="ck-body">{copy[state].body}</p>
      {state !== 'checking' && state !== 'paid' ? (
        <div className="ck-actions">
          <Link className="ck-btn ck-btn--primary" href="/orders">
            My orders
          </Link>
          <Link className="ck-btn" href="/">
            Back to the store
          </Link>
        </div>
      ) : null}
    </section>
  );
}
