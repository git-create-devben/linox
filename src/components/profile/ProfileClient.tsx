'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import '@/styles/orders.css';

interface ProfileClientProps {
  initialProfile: {
    name: string;
    email: string;
    phone: string | null;
    shippingAddress: string | null;
  } | null;
}

/** Customer Profile & Delivery Settings page (`/profile`). */
export function ProfileClient({ initialProfile }: ProfileClientProps) {
  const { user, loading, openAuthModal, updateDeliveryProfile } = useAuth();
  const toast = useToast();

  const [fullName, setFullName] = useState(initialProfile?.name ?? user?.name ?? '');
  const [phone, setPhone] = useState(initialProfile?.phone ?? user?.phone ?? '');
  const [shippingAddress, setShippingAddress] = useState(
    initialProfile?.shippingAddress ?? user?.shippingAddress ?? ''
  );
  const [saving, setSaving] = useState(false);

  // Sync fields when client AuthContext hydrates or updates
  useEffect(() => {
    if (!user) return;
    setFullName((prev) => (prev.trim() ? prev : user.name));
    if (user.phone) {
      setPhone((prev) => (prev.trim() ? prev : user.phone ?? ''));
    }
    if (user.shippingAddress) {
      setShippingAddress((prev) => (prev.trim() ? prev : user.shippingAddress ?? ''));
    }
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('signin');
      return;
    }

    const cleanName = fullName.trim();
    const cleanPhone = phone.trim();
    const cleanAddress = shippingAddress.trim();

    if (cleanName.length < 2) {
      toast.error({
        title: 'Full name required',
        message: 'Enter your full name (at least 2 characters).',
      });
      return;
    }

    if (cleanPhone && cleanPhone.replace(/\D/g, '').length < 7) {
      toast.error({
        title: 'Check phone number',
        message: 'Enter a valid phone / call number for delivery (at least 7 digits).',
      });
      return;
    }

    if (cleanAddress && cleanAddress.length < 5) {
      toast.error({
        title: 'Check delivery address',
        message: 'Enter your street, area, and city so our courier can find you.',
      });
      return;
    }

    setSaving(true);
    try {
      const res = await updateDeliveryProfile({
        name: cleanName,
        phone: cleanPhone || null,
        shippingAddress: cleanAddress || null,
      });
      if (!res.ok) {
        toast.error({
          title: 'Could not save',
          message: res.message ?? 'Unable to save your delivery details right now.',
        });
        return;
      }

      toast.success({
        title: 'Delivery details saved',
        message: 'Your address and phone number are ready for one-click checkout.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ord-page">
      <div className="ord-shell" style={{ maxWidth: 760 }}>
        <header className="ord-hero">
          <div>
            <span className="ord-kicker">LINØX MEMBER PROFILE</span>
            <h1>Profile &amp; delivery</h1>
            <p>
              Save your delivery address and call number once so checkout asks to confirm your saved
              address instead of making you re-type it every time.
            </p>
          </div>
          <div className="ord-hero-actions">
            <Link href="/orders" className="ord-btn">
              My Orders &amp; Tracking
            </Link>
            <Link href="/" className="ord-btn ord-btn--primary">
              Back to Runway
            </Link>
          </div>
        </header>

        {!loading && !user ? (
          <section className="ord-glass ord-empty">
            <h2>Sign in to manage your delivery details</h2>
            <p>
              Sign in with your LINØX account to save your default delivery address and courier
              call number across all your orders.
            </p>
            <div className="ord-hero-actions" style={{ marginTop: 8 }}>
              <button
                type="button"
                className="ord-btn ord-btn--primary"
                onClick={() => openAuthModal('signin')}
              >
                Sign in
              </button>
              <Link href="/" className="ord-btn">
                Explore Collection
              </Link>
            </div>
          </section>
        ) : (
          <section className="ord-glass" aria-label="Delivery and contact preferences">
            <div className="ord-summary-head">
              <div>
                <span className="ord-kicker">DEFAULT DELIVERY DETAILS</span>
                <h2 className="ord-code">{user?.name ?? initialProfile?.name ?? 'LINØX Member'}</h2>
                <p className="ord-placed-at">
                  {user?.email ?? initialProfile?.email ?? ''} · Used automatically at checkout
                </p>
              </div>
              <div className="ord-badges">
                <span
                  className={`ord-pill${
                    (user?.shippingAddress || shippingAddress.trim()) &&
                    (user?.phone || phone.trim())
                      ? ' ord-pill--delivered'
                      : ''
                  }`}
                >
                  {(user?.shippingAddress || shippingAddress.trim()) &&
                  (user?.phone || phone.trim())
                    ? 'Ready for 1-click checkout'
                    : 'Add phone & address'}
                </span>
              </div>
            </div>

            <form
              onSubmit={handleSave}
              style={{
                marginTop: 20,
                display: 'flex',
                flexDirection: 'column',
                gap: 16,
              }}
            >
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                  gap: 14,
                }}
              >
                <label className="ord-field">
                  <span className="ord-label">Full name (recipient)</span>
                  <input
                    id="profile-full-name"
                    className="ord-input"
                    type="text"
                    placeholder="Your full name"
                    value={fullName}
                    disabled={saving}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </label>

                <label className="ord-field">
                  <span className="ord-label">Phone / call number for delivery</span>
                  <input
                    id="profile-delivery-phone"
                    className="ord-input"
                    type="tel"
                    placeholder="+234 800 000 0000"
                    value={phone}
                    disabled={saving}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </label>
              </div>

              <label className="ord-field">
                <span className="ord-label">Default delivery address</span>
                <input
                  id="profile-shipping-address"
                  className="ord-input"
                  type="text"
                  placeholder="Street, apartment, area, city, state"
                  value={shippingAddress}
                  disabled={saving}
                  onChange={(e) => setShippingAddress(e.target.value)}
                />
              </label>

              <p className="ord-meta-sub" style={{ margin: 0 }}>
                Our dispatch rider will call this phone number when arriving at your delivery
                address. Whenever you open your styling bag to pay, we will show this saved address
                and ask if you are still delivering to the same place.
              </p>

              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  paddingTop: 6,
                }}
              >
                <button
                  id="profile-save-btn"
                  type="submit"
                  className="ord-btn ord-btn--primary"
                  disabled={saving}
                >
                  {saving ? 'Saving changes…' : 'Save delivery details'}
                </button>
                <Link href="/orders" className="ord-btn">
                  View my orders →
                </Link>
              </div>
            </form>
          </section>
        )}
      </div>
    </div>
  );
}
