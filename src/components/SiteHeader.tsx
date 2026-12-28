'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { StoreDepartmentKey } from '@/components/rail/rail-store-data';
import { useAuth } from '@/context/AuthContext';
import { useStylingBag } from '@/context/StylingBagContext';

export interface SiteHeaderProps {
  variant?: 'home' | 'lookbook' | 'studio' | 'admin' | 'account';
}

export function SiteHeader({ variant = 'home' }: SiteHeaderProps) {
  const { totalCount, openBag } = useStylingBag();
  const { user, loading, isAdmin: isAuthorizedAdmin, openAuthModal, signOut } = useAuth();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountWrapRef = useRef<HTMLDivElement | null>(null);
  const isStudio = variant === 'studio' || variant === 'admin';
  // Section links scroll in place on the home page and navigate back to it from anywhere else.
  const isAwayFromHome = variant !== 'home';
  const isAdminRoute = variant === 'admin';

  const navigateHomeRunway = useCallback((e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    if (window.location.hash !== '#runway') {
      window.history.replaceState(null, '', '#runway');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateHomeDepartment = useCallback(
    (dept: StoreDepartmentKey) => (e: React.MouseEvent<HTMLAnchorElement>) => {
      e.preventDefault();
      const targetHash = `#store-${dept}`;
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, '', targetHash);
      }
      window.dispatchEvent(
        new CustomEvent<{ dept: StoreDepartmentKey }>('linox:navigate-store', {
          detail: { dept },
        })
      );
      document.getElementById('rail-shirts')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    },
    []
  );

  useEffect(() => {
    if (!user) {
      setAccountMenuOpen(false);
      return;
    }
    if (!accountMenuOpen) return;

    const onPointerDown = (e: PointerEvent) => {
      if (accountWrapRef.current && !accountWrapRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [accountMenuOpen, user]);

  const firstName = user?.name.trim().split(/\s+/)[0] ?? 'Account';

  return (
    <header className="site-header">
      <nav className="nav-left" aria-label="Primary categories">
        {isAwayFromHome ? (
          <Link href="/" className="nav-hide-sm">
            Runway
          </Link>
        ) : (
          <a href="#runway" className="nav-hide-sm" onClick={navigateHomeRunway}>
            Runway
          </a>
        )}
        {isAwayFromHome ? <Link href="/#new-arrivals" className="nav-arrivals">New Arrivals</Link> : <a href="#new-arrivals" className="nav-arrivals">New Arrivals</a>}
        {isAwayFromHome ? (
          <Link href="/#store-clothing">Clothing</Link>
        ) : (
          <a href="#store-clothing" onClick={navigateHomeDepartment('clothing')}>
            Clothing
          </a>
        )}
        {isAwayFromHome ? (
          <Link href="/#store-caps" className="nav-hide-sm">
            Caps
          </Link>
        ) : (
          <a
            href="#store-caps"
            className="nav-hide-sm"
            onClick={navigateHomeDepartment('caps')}
          >
            Caps
          </a>
        )}
        {/* Bags hidden for now
        {isAwayFromHome ? (
          <Link href="/#store-bags" className="nav-hide-md">
            Bags
          </Link>
        ) : (
          <a
            href="#store-bags"
            className="nav-hide-md"
            onClick={navigateHomeDepartment('bags')}
          >
            Bags
          </a>
        )}
        */}
        <Link
          href="/builder"
          className="nav-only-sm"
          aria-current={variant === 'studio' ? 'page' : undefined}
        >
          Studio
        </Link>
      </nav>

      <div className="brand-notch">
        <svg
          className="brand-notch-bg"
          viewBox="0 0 420 58"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d="M0,0 L420,0 C392,0 382,4 370,22 L349,47 C342,55 335,58 320,58 L100,58 C85,58 78,55 71,47 L50,22 C38,4 28,0 0,0 Z" />
        </svg>
        {isStudio ? (
          <Link
            href="/"
            className="brand brand--studio"
            aria-label={isAdminRoute ? 'LINØX Admin — back to home' : 'LINØX Studio — back to home'}
          >
            <img src="/assets/linox-wordmark.svg" width={80} height={22} alt="LINØX" />
            <span className="brand-studio-sub">{isAdminRoute ? 'ADMIN' : 'STUDIO'}</span>
          </Link>
        ) : (
          <Link href="/" className="brand" aria-label="LINØX home">
            <img src="/assets/linox-wordmark.svg" width={92} height={30} alt="LINØX" />
          </Link>
        )}
      </div>

      <div className="nav-right">
        <nav aria-label="Collections">
          <Link
            href="/lookbook"
            className="nav-lookbook"
            aria-current={variant === 'lookbook' ? 'page' : undefined}
          >
            Lookbook
          </Link>
          {/* Shoes hidden for now
          {isStudio ? (
            <Link href="/#store-shoes" className="nav-hide-md">
              Shoes
            </Link>
          ) : (
            <a
              href="#store-shoes"
              className="nav-hide-md"
              onClick={navigateHomeDepartment('shoes')}
            >
              Shoes
            </a>
          )}
          */}
          <Link
            href="/builder"
            className="nav-hide-sm"
            aria-current={variant === 'studio' ? 'page' : undefined}
          >
            Studio
          </Link>
        </nav>

        {user ? (
          <div className="nav-account-wrap" ref={accountWrapRef}>
            <button
              type="button"
              className="nav-account-btn"
              aria-expanded={accountMenuOpen}
              aria-haspopup="menu"
              aria-label={`Account menu for ${user.name}`}
              onClick={() => setAccountMenuOpen((open) => !open)}
            >
              <span className="nav-account-avatar" aria-hidden="true">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="nav-account-avatar-img"
                  />
                ) : (
                  user.avatarInitials
                )}
              </span>
              <span className="nav-account-name">{firstName}</span>
            </button>

            {accountMenuOpen && (
              <div className="nav-account-menu" role="menu" aria-label="Account options">
                <div className="nav-account-info">
                  <span className="nav-account-full">{user.name}</span>
                  <span className="nav-account-email">{user.email}</span>
                  <span className="nav-account-provider">
                    {user.provider === 'google' ? 'Google' : 'Email'}
                  </span>
                </div>
                <Link
                  href="/profile"
                  role="menuitem"
                  className="nav-account-admin"
                  onClick={() => setAccountMenuOpen(false)}
                >
                  Profile &amp; Delivery
                </Link>
                <Link
                  href="/orders"
                  role="menuitem"
                  className="nav-account-admin"
                  onClick={() => setAccountMenuOpen(false)}
                >
                  My Orders &amp; Tracking
                </Link>
                {isAuthorizedAdmin && (
                  <Link
                    href="/admin"
                    role="menuitem"
                    className="nav-account-admin"
                    onClick={() => setAccountMenuOpen(false)}
                  >
                    Admin Panel ↗
                  </Link>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="nav-account-signout"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    void signOut();
                  }}
                >
                  Sign out
                </button>
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            className={`nav-signin${loading ? ' is-checking' : ''}`}
            onClick={() => openAuthModal('signin')}
          >
            Sign in / up
          </button>
        )}

        <button
          id="open-bag"
          type="button"
          aria-label="Open styling bag"
          onClick={openBag}
        >
          <svg
            width={16}
            height={17}
            viewBox="0 0 24 26"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.7}
            aria-hidden="true"
          >
            <path d="M4 8h16l1 16H3L4 8zM8 8V6a4 4 0 0 1 8 0v2" />
          </svg>
          <span data-cart-count>{totalCount}</span>
        </button>
      </div>
    </header>
  );
}
