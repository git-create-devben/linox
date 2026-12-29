'use client';

import React, { useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import type { AccessProblem } from '@/lib/mcp/page-access';
import '@/styles/admin-portal.css';

/**
 * Keep a page in step with sign-in: ask the server again once the visitor signs in. When the page
 * then shows something else, the focused button is gone, so focus moves to the new heading.
 */
export function useAccessChanges(kind: string, onChange?: () => void): void {
  const router = useRouter();
  const { user } = useAuth();
  const shownKind = useRef(kind);

  useEffect(() => {
    if (kind === 'signed-out' && user) router.refresh();
  }, [kind, user, router]);

  useEffect(() => {
    if (shownKind.current === kind) return;
    shownKind.current = kind;
    onChange?.();
    document.querySelector<HTMLElement>('main h1')?.focus();
  }, [kind, onChange]);
}

/** Shown instead of a page that only an admin may see. */
export function AccessGate({
  problem,
  signInTitle,
  notAdminTitle,
}: {
  problem: AccessProblem;
  signInTitle: string;
  notAdminTitle: string;
}) {
  const router = useRouter();
  const { openAuthModal, signOut } = useAuth();

  if (problem.kind === 'signed-out') {
    return (
      <div className="adm-gate">
        <h1 tabIndex={-1}>{signInTitle}</h1>
        <p>Use the account that runs LINØX. You will come back to this page.</p>
        <div className="adm-gate-actions">
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            onClick={() => openAuthModal('signin')}
          >
            Sign in
          </button>
        </div>
      </div>
    );
  }

  const leave = async () => {
    await signOut();
    router.refresh();
  };
  return (
    <div className="adm-gate adm-consent-text">
      <h1 tabIndex={-1}>{notAdminTitle}</h1>
      <p>
        Signed in as <strong>{problem.email}</strong>.{' '}
        {problem.hint ?? 'Sign out, then sign in with the account that runs the store.'}
      </p>
      <div className="adm-gate-actions">
        <Link href="/" className="adm-btn adm-btn--primary">
          Back to the store
        </Link>
        <button type="button" className="adm-btn" onClick={() => void leave()}>
          Sign out
        </button>
      </div>
    </div>
  );
}
