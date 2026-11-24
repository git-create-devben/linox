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

interface OrdersPageProps {
  searchParams?: Promise<{ code?: string }>;
}

export default async function OrdersPage({ searchParams }: OrdersPageProps) {
  const [catalog, session, resolvedParams] = await Promise.all([
    getStoreCatalog(),
    getServerSession(),
    searchParams ?? Promise.resolve({} as { code?: string }),
  ]);

  const initialOrders = session
    ? await listOrdersForUser(session.uid, session.email)
    : [];

  return (
    <StylingBagProvider products={catalog.products}>
      <SiteHeader variant="studio" />
      <main>
        <OrdersClient
          initialOrders={initialOrders}
          initialSelectedCode={typeof resolvedParams.code === 'string' ? resolvedParams.code : undefined}
        />
      </main>
    </StylingBagProvider>
  );
}
