'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';

const STORAGE_KEY = 'linox:studio-waitlist';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readCachedWaitlistEmail(): string | null {
  try {
    const val = window.localStorage.getItem(STORAGE_KEY);
    return val && EMAIL_RE.test(val) ? val : null;
  } catch {
    return null;
  }
}

function writeCachedWaitlistEmail(email: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, email);
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function StudioComingSoonOverlay() {
  const { user, loading: authLoading, openAuthModal } = useAuth();
  const toast = useToast();

  const [emailInput, setEmailInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [joinedEmail, setJoinedEmail] = useState<string | null>(null);

  const accountEmail = user?.email ? user.email.trim().toLowerCase() : null;

  // Hydrate quick cache + live account waitlist status on load or account change.
  useEffect(() => {
    const cached = readCachedWaitlistEmail();
    if (!accountEmail) {
      setJoinedEmail(cached);
      return;
    }

    if (cached && cached === accountEmail) {
      setJoinedEmail(accountEmail);
    } else {
      setJoinedEmail(null);
    }

    let cancelled = false;
    fetch('/api/studio/waitlist', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { joined?: boolean; email?: string } | null) => {
        if (cancelled || !data) return;
        if (data.joined && data.email) {
          setJoinedEmail(data.email);
          writeCachedWaitlistEmail(data.email);
        }
      })
      .catch(() => {
        // Ignore silent status check failures.
      });

    return () => {
      cancelled = true;
    };
  }, [accountEmail]);

  const handleJoinWaitlist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg('');

    const targetEmail = accountEmail ?? emailInput.trim().toLowerCase();
    if (!accountEmail && !EMAIL_RE.test(targetEmail)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/studio/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(accountEmail ? {} : { email: targetEmail }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        email?: string;
        alreadyJoined?: boolean;
        message?: string;
      };

      if (!res.ok || !data.ok || !data.email) {
        setErrorMsg(data.message || 'Unable to join the waitlist right now.');
        return;
      }

      setJoinedEmail(data.email);
      writeCachedWaitlistEmail(data.email);
      toast.success(
        data.alreadyJoined
          ? "You're already on the Studio waitlist."
          : "You're on the waitlist — we'll notify you on launch."
      );
    } catch {
      setErrorMsg('Connection interrupted. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="studio-cs-overlay" aria-label="LINØX Studio Coming Soon">
      <div className="studio-cs-card">
        <span className="studio-cs-eyebrow">LINØX STUDIO · COMING SOON</span>
        <h1 className="studio-cs-title">LINØX Studio is coming soon.</h1>
        <p className="studio-cs-subtitle">
          Live 360° styling, outfit budgeting, and AR try-on are in final atelier prep. We&apos;ll
          let you know the moment it launches.
        </p>

        {joinedEmail ? (
          <div className="studio-cs-confirmed" role="status">
            <div className="studio-cs-check" aria-hidden="true">
              <svg
                width={16}
                height={16}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20 6L9 17l-5-5" />
              </svg>
            </div>
            <p className="studio-cs-confirmed-title">You&apos;re on the waitlist</p>
            <p className="studio-cs-confirmed-copy">
              We&apos;ll notify <strong>{joinedEmail}</strong> as soon as LINØX Studio is
              available.
            </p>
            <Link href="/#store-clothing" className="studio-cs-store-link">
              Explore Virtual Store →
            </Link>
          </div>
        ) : (
          <form className="studio-cs-form" onSubmit={handleJoinWaitlist} noValidate>
            {!authLoading && accountEmail ? (
              <div className="studio-cs-account-pill">
                <span className="studio-cs-account-dot" aria-hidden="true" />
                <span>Using your account email · {accountEmail}</span>
              </div>
            ) : (
              <label className="studio-cs-input-wrap">
                <span className="studio-cs-sr">Email address</span>
                <input
                  type="email"
                  className="studio-cs-input"
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="Enter your email address"
                  autoComplete="email"
                  required
                  disabled={submitting}
                />
              </label>
            )}

            {errorMsg && (
              <p className="studio-cs-error" role="alert">
                {errorMsg}
              </p>
            )}

            <button type="submit" className="studio-cs-submit" disabled={submitting}>
              {submitting ? 'Joining waitlist…' : 'Join waitlist'}
            </button>

            {!authLoading && !accountEmail && (
              <p className="studio-cs-signin-row">
                Already have an account?{' '}
                <button
                  type="button"
                  className="studio-cs-signin-btn"
                  onClick={() => openAuthModal('signin')}
                >
                  Sign in
                </button>{' '}
                to join in one tap.
              </p>
            )}
          </form>
        )}
      </div>
    </section>
  );
}
