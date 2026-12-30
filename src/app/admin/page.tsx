import type { Metadata } from 'next';
import { AdminGate } from '@/components/admin/AdminGate';
import { SiteHeader } from '@/components/SiteHeader';
import { StylingBagProvider } from '@/context/StylingBagContext';
import { getStoreCatalog } from '@/lib/catalog';
import { isMcpEnabled } from '@/lib/mcp/config';
import { getServerSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'LINØX Admin — Catalog & Home Page Manager',
  description: 'Private administrator workspace for LINØX catalog items and Home Page edits.',
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminPage() {
  // Server-side HttpOnly cookie verification (no admin payload is ever serialized for non-admins)
  const [catalog, serverSession] = await Promise.all([
    getStoreCatalog(),
    getServerSession(),
  ]);

  return (
    <StylingBagProvider products={catalog.products}>
      <SiteHeader variant="admin" />
      <main>
        <AdminGate
          serverVerifiedAdmin={Boolean(serverSession?.isAdmin)}
          hasAiAccess={isMcpEnabled()}
        />
      </main>
    </StylingBagProvider>
  );
}
