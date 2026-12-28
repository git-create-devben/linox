import type { Metadata } from 'next';
import { ProfileClient } from '@/components/profile/ProfileClient';
import { SiteHeader } from '@/components/SiteHeader';
import { StylingBagProvider } from '@/context/StylingBagContext';
import { getStoreCatalog } from '@/lib/catalog';
import { getUserProfileServer } from '@/lib/firebase-admin';
import { getServerSession, sessionToAuthUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'LINØX — Profile & Delivery Settings',
  description: 'Manage your default LINØX delivery address and courier phone number.',
};

export default async function ProfilePage() {
  const [catalog, session] = await Promise.all([getStoreCatalog(), getServerSession()]);

  let initialProfile: {
    name: string;
    email: string;
    phone: string | null;
    shippingAddress: string | null;
  } | null = null;

  if (session) {
    const baseUser = sessionToAuthUser(session);
    try {
      const profile = await getUserProfileServer({
        uid: session.uid,
        fallbackName: baseUser.name,
        fallbackEmail: baseUser.email,
        fallbackProvider: baseUser.provider,
        fallbackPhotoURL: baseUser.photoURL,
      });
      initialProfile = {
        name: profile.name,
        email: profile.email,
        phone: profile.phone,
        shippingAddress: profile.shippingAddress,
      };
    } catch {
      initialProfile = {
        name: baseUser.name,
        email: baseUser.email,
        phone: null,
        shippingAddress: null,
      };
    }
  }

  return (
    <StylingBagProvider products={catalog.products}>
      <SiteHeader variant="account" />
      <main>
        <ProfileClient initialProfile={initialProfile} />
      </main>
    </StylingBagProvider>
  );
}
