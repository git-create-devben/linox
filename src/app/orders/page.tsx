import type { Metadata } from 'next';
import { OrdersClient } from '@/components/orders/OrdersClient';
import { SiteHeader } from '@/components/SiteHeader';
import { StylingBagProvider } from '@/context/StylingBagContext';
import { getStoreCatalog } from '@/lib/catalog';
import { listOrdersForUser } from '@/lib/orders-store';
import { getServerSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'LINØX — Track Your Order',
  description: 'Follow your LINØX order from studio confirmation to delivery.',
};

export default async function OrdersPage() {
  const [catalog, session] = await Promise.all([getStoreCatalog(), getServerSession()]);

  const initialOrders = session
    ? await listOrdersForUser(session.uid, session.email)
    : [];

  return (
    <StylingBagProvider products={catalog.products}>
      <SiteHeader variant="account" />
      <main>
        <OrdersClient initialOrders={initialOrders} initiallySignedIn={Boolean(session)} />
      </main>
    </StylingBagProvider>
  );
}
