import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CheckoutCallbackClient } from '@/components/checkout/CheckoutCallbackClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'LINØX — Confirming Payment',
  robots: { index: false },
};

export default function CheckoutCallbackPage() {
  return (
    <main className="ck-page">
      <Suspense fallback={null}>
        <CheckoutCallbackClient />
      </Suspense>
    </main>
  );
}
