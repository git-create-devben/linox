'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { adminFetch } from '@/lib/admin-client';
import type { LookCacheStats, StudioJob, StudioProduct } from '@/lib/studio-types';
import type { HomePageConfig } from '@/types/homepage';
import type { LinoxOrder } from '@/types/orders';
import { AdminPortal } from './AdminPortal';
import '@/styles/admin-portal.css';

interface LoadedAdminData {
  products: StudioProduct[];
  jobs: StudioJob[];
  lookCacheStats: LookCacheStats;
  homepageConfig: HomePageConfig;
  orders: LinoxOrder[];
}

interface AdminGateProps {
  serverVerifiedAdmin?: boolean;
  /** AI apps can be connected to this store. */
  hasAiAccess?: boolean;
}

/**
 * Admin guard backed by server-verified HttpOnly session cookies (`linox_session`).
 * Keeps `/admin` locked for unauthenticated or non-admin accounts.
 */
export function AdminGate({ serverVerifiedAdmin = false, hasAiAccess = false }: AdminGateProps) {
  const {
    user,
    loading,
    isAdmin,
    adminChecked,
    adminDenialReason,
    openAuthModal,
    signOut,
    getIdToken,
  } = useAuth();
  const isEffectiveAdmin = isAdmin || (loading && serverVerifiedAdmin);

  const [payload, setPayload] = useState<LoadedAdminData | null>(null);
  const [fetchError, setFetchError] = useState('');
  const [fetching, setFetching] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setFetching(true);
    setFetchError('');
    try {
      const [prodRes, homeRes, ordersRes] = await Promise.all([
        adminFetch(getIdToken, '/api/admin/products', { cache: 'no-store' }),
        adminFetch(getIdToken, '/api/admin/homepage', { cache: 'no-store' }),
        adminFetch(getIdToken, '/api/admin/orders', { cache: 'no-store' }),
      ]);

      if (!prodRes.ok) {
        const err = (await prodRes.json().catch(() => ({}))) as { message?: string };
        throw new Error(err.message ?? 'The studio clothes did not load.');
      }
      if (!homeRes.ok) {
        const err = (await homeRes.json().catch(() => ({}))) as { message?: string };
        throw new Error(err.message ?? 'Your products did not load.');
      }

      const prodData = (await prodRes.json()) as {
        products: StudioProduct[];
        jobs: StudioJob[];
        lookCacheStats: LookCacheStats;
      };
      const homeData = (await homeRes.json()) as { config: HomePageConfig };
      const ordersData = ordersRes.ok
        ? ((await ordersRes.json()) as { orders?: LinoxOrder[] })
        : { orders: [] };

      setPayload({
        products: prodData.products ?? [],
        jobs: prodData.jobs ?? [],
        lookCacheStats: prodData.lookCacheStats,
        homepageConfig: homeData.config,
        orders: ordersData.orders ?? [],
      });
    } catch (err) {
      setFetchError(
        err instanceof Error ? err.message : 'Check your connection and try again.'
      );
    } finally {
      setFetching(false);
    }
  }, [getIdToken]);

  useEffect(() => {
    if (!user || !adminChecked || !isAdmin) {
      setPayload(null);
      return;
    }
    void loadWorkspace();
  }, [adminChecked, isAdmin, loadWorkspace, user]);

  if (loading || (user && !adminChecked)) {
    return (
      <div className="adm-page">
        <div className="adm-gate">
          <h1>{isEffectiveAdmin ? 'Opening your admin…' : 'Checking your account…'}</h1>
          <p>This takes a few seconds.</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="adm-page">
        <div className="adm-gate">
          <h1>Sign in to manage the store</h1>
          <p>Use the account that runs LINØX.</p>
          <div className="adm-gate-actions">
            <button
              type="button"
              className="adm-btn adm-btn--primary"
              onClick={() => openAuthModal('signin')}
            >
              Sign in
            </button>
            <Link href="/" className="adm-btn">
              Back to the store
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="adm-page">
        <div className="adm-gate">
          <h1>This account can’t manage the store</h1>
          <p>
            Signed in as <strong>{user.email}</strong>.{' '}
            {adminDenialReason ||
              'Sign out, then sign in with the account that runs the store.'}
          </p>
          <div className="adm-gate-actions">
            <Link href="/" className="adm-btn adm-btn--primary">
              Back to the store
            </Link>
            <button type="button" className="adm-btn" onClick={() => void signOut()}>
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (fetchError) {
    return (
      <div className="adm-page">
        <div className="adm-gate">
          <h1>Your admin didn’t open</h1>
          <p>{fetchError}</p>
          <div className="adm-gate-actions">
            <button
              type="button"
              className="adm-btn adm-btn--primary"
              onClick={() => void loadWorkspace()}
            >
              Try again
            </button>
            <Link href="/" className="adm-btn">
              Back to the store
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (fetching || !payload) {
    return (
      <div className="adm-page">
        <div className="adm-gate">
          <h1>Opening your admin…</h1>
          <p>This takes a few seconds.</p>
        </div>
      </div>
    );
  }

  return (
    <AdminPortal
      initialProducts={payload.products}
      initialJobs={payload.jobs}
      initialStats={payload.lookCacheStats}
      initialHomepage={payload.homepageConfig}
      initialOrders={payload.orders}
      adminEmail={user.email}
      hasAiAccess={hasAiAccess}
    />
  );
}
