'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { AuthModal } from '@/components/auth/AuthModal';
import { useToast } from '@/context/ToastContext';
import { getFirebaseAuth, isFirebaseConfigured } from '@/lib/firebase';
import { syncUserProfile } from '@/lib/user-profile';
import type {
  AuthActionResult,
  AuthFieldName,
  AuthHandlers,
  AuthModalView,
  AuthProviderKind,
  AuthUser,
  SignInCredentials,
  SignUpCredentials,
} from '@/types/auth';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  isAdmin: boolean;
  adminChecked: boolean;
  adminDenialReason: string | null;
  isOpen: boolean;
  view: AuthModalView;
  handlers: AuthHandlers;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  refreshSession: () => Promise<void>;
  updateDeliveryProfile: (patch: {
    name?: string;
    phone?: string | null;
    shippingAddress?: string | null;
  }) => Promise<{ ok: boolean; message?: string }>;
  openAuthModal: (initialView?: AuthModalView) => void;
  closeAuthModal: () => void;
  setView: (next: AuthModalView) => void;
  completeAuth: (user: AuthUser, toastMessage: string, nextIsAdmin?: boolean) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Access the LINØX authentication state, modal controls, and HttpOnly session handlers. */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

function mapFirebaseAuthError(err: unknown, fallbackMessage: string): AuthActionResult {
  if (err instanceof Error && err.message.includes('Firebase Web SDK is not configured')) {
    console.error('[LINOX Auth] Missing client Firebase configuration.');
    return {
      ok: false,
      message: 'Sign-in is temporarily unavailable. Please try again later.',
    };
  }

  const code =
    err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
      ? err.code
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-login-credentials':
      return { ok: false, message: 'Incorrect email or password.' };
    case 'auth/invalid-email':
      return { ok: false, fieldErrors: { email: 'Enter a valid email address.' } };
    case 'auth/email-already-in-use':
      return {
        ok: false,
        fieldErrors: { email: 'An account with this email already exists.' },
      };
    case 'auth/weak-password':
      return {
        ok: false,
        fieldErrors: { password: 'Choose a stronger password (at least 8 characters).' },
      };
    case 'auth/user-disabled':
      return { ok: false, message: 'This account has been disabled.' };
    case 'auth/too-many-requests':
      return {
        ok: false,
        message: 'Too many attempts. Please wait a moment and try again.',
      };
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return { ok: false, message: 'Google sign-in was cancelled.' };
    case 'auth/popup-blocked':
      return {
        ok: false,
        message: 'Pop-up was blocked by your browser. Allow pop-ups and try again.',
      };
    case 'auth/unauthorized-domain':
    case 'auth/unauthorized-continue-uri':
      console.error(
        `[LINOX Auth] Host "${typeof window !== 'undefined' ? window.location.host : 'unknown'}" is not allowlisted in Firebase Authorized Domains.`
      );
      return {
        ok: false,
        message: 'Sign-in is currently unavailable from this address. Please try again shortly.',
      };
    case 'auth/account-exists-with-different-credential':
      return {
        ok: false,
        message: 'An account already exists with this email using a different sign-in method.',
      };
    case 'auth/operation-not-allowed':
      console.error('[LINOX Auth] Requested auth provider is not enabled.');
      return {
        ok: false,
        message: 'This sign-in method is currently unavailable. Try another option.',
      };
    case 'auth/network-request-failed':
      return {
        ok: false,
        message: 'Connection issue. Check your internet and try again.',
      };
    default:
      return { ok: false, message: fallbackMessage };
  }
}

async function clearClientMemoryAuth(): Promise<void> {
  if (!isFirebaseConfigured()) return;
  try {
    const auth = getFirebaseAuth();
    if (auth.currentUser) {
      await firebaseSignOut(auth);
    }
  } catch {
    // Ignore cleanup failures
  }
}

/**
 * Ask the server to send the verification link as a branded LINØX email (Resend).
 * `fallback` means it couldn't, so the caller can use Firebase's own email instead.
 * `throttled` means this account asked too often; falling back would dodge the limit.
 */
async function sendBrandedVerificationEmail(
  fbUser: User
): Promise<'sent' | 'throttled' | 'fallback'> {
  try {
    const idToken = await fbUser.getIdToken();
    const res = await fetch('/api/auth/verification-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
      cache: 'no-store',
    });
    if (res.status === 429) return 'throttled';
    if (!res.ok) return 'fallback';
    const body = (await res.json()) as { sent?: unknown };
    return body.sent === true ? 'sent' : 'fallback';
  } catch {
    return 'fallback';
  }
}

/**
 * Send a Firebase email verification link safely across local dev and production hosts.
 * Tries the branded Resend email first and falls back to Firebase's built-in one.
 * Normalizes raw `127.0.0.1` origins to `localhost` (which Firebase allowlists by default)
 * and falls back to Firebase's default hosted verification handler if a custom domain isn't
 * allowlisted yet.
 */
async function sendVerificationLinkSafely(fbUser: User): Promise<void> {
  const branded = await sendBrandedVerificationEmail(fbUser);
  if (branded === 'sent') return;
  if (branded === 'throttled') {
    // Shown as "Too many attempts" by mapFirebaseAuthError.
    throw Object.assign(new Error('Verification email rate limited'), {
      code: 'auth/too-many-requests',
    });
  }
  const origin = window.location.origin;
  const continueUrl =
    window.location.hostname === '127.0.0.1'
      ? origin.replace('://127.0.0.1', '://localhost')
      : origin;
  try {
    await sendEmailVerification(fbUser, { url: continueUrl });
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
        ? err.code
        : '';
    if (
      code === 'auth/unauthorized-continue-uri' ||
      code === 'auth/unauthorized-domain' ||
      code === 'auth/invalid-continue-uri'
    ) {
      await sendEmailVerification(fbUser);
      return;
    }
    throw err;
  }
}

/**
 * Exchange a verified Firebase user's ID token for a server-set HttpOnly session cookie,
 * sync the Firestore profile if the server doesn't have Firebase Admin credentials yet,
 * and immediately wipe Firebase client in-memory state so zero tokens live in browser storage.
 */
async function exchangeForHttpOnlySession(
  fbUser: User,
  opts: { fullName?: string; provider: AuthProviderKind }
): Promise<AuthActionResult> {
  const idToken = await fbUser.getIdToken(true);
  const res = await fetch('/api/auth/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({
      idToken,
      fullName: opts.fullName?.trim() || undefined,
      provider: opts.provider,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    user?: AuthUser;
    isAdmin?: boolean;
    syncedProfile?: boolean;
    error?: string;
    message?: string;
  };

  if (!res.ok || !data.ok || !data.user) {
    if (data.error === 'EMAIL_NOT_VERIFIED') {
      return {
        ok: true,
        needsVerification: true,
        pendingEmail: fbUser.email ?? '',
        message: data.message ?? 'Please verify your email address before signing in.',
      };
    }
    await clearClientMemoryAuth();
    return {
      ok: false,
      message: data.message ?? 'Could not establish a secure session. Please try again.',
    };
  }

  // If the server is running without Firebase Admin SDK credentials yet, sync Firestore while in-memory auth is active
  if (!data.syncedProfile) {
    await syncUserProfile(fbUser, {
      fullName: opts.fullName,
      provider: opts.provider,
    }).catch((syncErr) => {
      console.warn('Firestore profile sync skipped:', syncErr);
    });
  }

  // Wipe Firebase in-memory auth state now that the HttpOnly cookie holds the session
  await clearClientMemoryAuth();

  return {
    ok: true,
    user: data.user,
    isAdmin: data.isAdmin === true,
  };
}

function createFirebaseAuthHandlers(): AuthHandlers {
  return {
    async signInWithEmail(creds: SignInCredentials) {
      const email = creds.email.trim();
      const fieldErrors: Partial<Record<AuthFieldName, string>> = {};
      if (!EMAIL_RE.test(email)) {
        fieldErrors.email = 'Enter a valid email address.';
      }
      if (!creds.password) {
        fieldErrors.password = 'Enter your password.';
      } else if (creds.password.length < 8) {
        fieldErrors.password = 'Password must be at least 8 characters.';
      }
      if (Object.keys(fieldErrors).length > 0) {
        return { ok: false, fieldErrors };
      }

      try {
        const auth = getFirebaseAuth();
        const cred = await signInWithEmailAndPassword(auth, email, creds.password);

        if (!cred.user.emailVerified) {
          return {
            ok: true,
            needsVerification: true,
            pendingEmail: cred.user.email ?? email,
            message:
              'Verify your email address to activate your account. Check your inbox or resend the link below.',
          };
        }

        return await exchangeForHttpOnlySession(cred.user, { provider: 'password' });
      } catch (err) {
        return mapFirebaseAuthError(err, 'Could not sign in. Please try again.');
      }
    },

    async signUpWithEmail(creds: SignUpCredentials) {
      const fullName = creds.fullName.trim();
      const email = creds.email.trim();
      const fieldErrors: Partial<Record<AuthFieldName, string>> = {};
      if (fullName.length < 2) {
        fieldErrors.fullName = 'Enter your full name (at least 2 characters).';
      }
      if (!EMAIL_RE.test(email)) {
        fieldErrors.email = 'Enter a valid email address.';
      }
      if (creds.password.length < 8) {
        fieldErrors.password = 'Password must be at least 8 characters.';
      }
      if (Object.keys(fieldErrors).length > 0) {
        return { ok: false, fieldErrors };
      }

      try {
        const auth = getFirebaseAuth();
        const cred = await createUserWithEmailAndPassword(auth, email, creds.password);
        await updateProfile(cred.user, { displayName: fullName });
        await sendVerificationLinkSafely(cred.user);

        // Strict verification gate: do NOT mint a session cookie until email is verified
        return {
          ok: true,
          needsVerification: true,
          pendingEmail: cred.user.email ?? email,
          message: 'Verification link sent. Click the link in your email, then tap continue below.',
        };
      } catch (err) {
        return mapFirebaseAuthError(err, 'Could not create your account. Please try again.');
      }
    },

    async continueWithGoogle() {
      try {
        const auth = getFirebaseAuth();
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const cred = await signInWithPopup(auth, provider);

        if (!cred.user.emailVerified) {
          await sendVerificationLinkSafely(cred.user).catch(() => {});
          return {
            ok: true,
            needsVerification: true,
            pendingEmail: cred.user.email ?? '',
            message: 'Please verify your email address before continuing.',
          };
        }

        return await exchangeForHttpOnlySession(cred.user, { provider: 'google' });
      } catch (err) {
        return mapFirebaseAuthError(err, 'Could not sign in with Google. Please try again.');
      }
    },

    async requestPasswordReset(emailInput: string) {
      const email = emailInput.trim();
      if (!EMAIL_RE.test(email)) {
        return {
          ok: false,
          fieldErrors: { email: 'Enter a valid email address.' },
        };
      }
      const successMessage =
        'If an account matches that email, a password reset link is on its way.';
      try {
        const auth = getFirebaseAuth();
        await sendPasswordResetEmail(auth, email);
        return { ok: true, message: successMessage };
      } catch (err) {
        const code =
          err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
            ? err.code
            : '';
        if (code === 'auth/user-not-found') {
          return { ok: true, message: successMessage };
        }
        return mapFirebaseAuthError(err, 'Could not send reset link. Please try again.');
      }
    },

    async resendVerificationEmail() {
      try {
        const auth = getFirebaseAuth();
        const current = auth.currentUser;
        if (!current) {
          return {
            ok: false,
            message: 'Sign in again with your email and password to resend the verification link.',
          };
        }
        await reload(current);
        if (current.emailVerified) {
          return await exchangeForHttpOnlySession(current, {
            fullName: current.displayName ?? undefined,
            provider: 'password',
          });
        }
        await sendVerificationLinkSafely(current);
        return {
          ok: true,
          message: `New verification link sent to ${current.email ?? 'your inbox'}.`,
        };
      } catch (err) {
        return mapFirebaseAuthError(err, 'Could not resend verification email. Please try again.');
      }
    },

    async checkEmailVerified(pendingFullName?: string) {
      try {
        const auth = getFirebaseAuth();
        const current = auth.currentUser;
        if (!current) {
          return {
            ok: false,
            message: 'Session timed out — please sign in again with your email and password.',
          };
        }
        await reload(current);
        if (!current.emailVerified) {
          return {
            ok: false,
            message:
              'Not verified yet. Click the verification link in your inbox (check spam), then tap again.',
          };
        }
        return await exchangeForHttpOnlySession(current, {
          fullName: pendingFullName?.trim() || current.displayName || undefined,
          provider: 'password',
        });
      } catch (err) {
        return mapFirebaseAuthError(err, 'Could not verify status. Please try again.');
      }
    },

    async cancelPendingVerification() {
      await clearClientMemoryAuth();
    },

    async signOut() {
      await clearClientMemoryAuth();
      await fetch('/api/auth/session', {
        method: 'DELETE',
        credentials: 'same-origin',
      }).catch(() => {});
    },
  };
}

interface AuthProviderProps {
  children: React.ReactNode;
  handlers?: Partial<AuthHandlers>;
}

/**
 * Provides global authentication state hydrated exclusively from the server's HttpOnly
 * `linox_session` cookie (zero auth tokens in localStorage, sessionStorage, or IndexedDB).
 */
export function AuthProvider({ children, handlers: customHandlers }: AuthProviderProps) {
  const toast = useToast();
  const usesCookieSession = !customHandlers;
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(usesCookieSession);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminChecked, setAdminChecked] = useState<boolean>(!usesCookieSession);
  const [adminDenialReason, setAdminDenialReason] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [view, setView] = useState<AuthModalView>('signin');

  const mergedHandlers = useMemo<AuthHandlers>(() => {
    const defaults = createFirebaseAuthHandlers();
    return {
      signInWithEmail: customHandlers?.signInWithEmail ?? defaults.signInWithEmail,
      signUpWithEmail: customHandlers?.signUpWithEmail ?? defaults.signUpWithEmail,
      continueWithGoogle: customHandlers?.continueWithGoogle ?? defaults.continueWithGoogle,
      requestPasswordReset:
        customHandlers?.requestPasswordReset ?? defaults.requestPasswordReset,
      resendVerificationEmail:
        customHandlers?.resendVerificationEmail ?? defaults.resendVerificationEmail,
      checkEmailVerified:
        customHandlers?.checkEmailVerified ?? defaults.checkEmailVerified,
      cancelPendingVerification:
        customHandlers?.cancelPendingVerification ?? defaults.cancelPendingVerification,
      signOut: customHandlers?.signOut ?? defaults.signOut,
    };
  }, [customHandlers]);

  const refreshSession = useCallback(async () => {
    if (!usesCookieSession) {
      setLoading(false);
      setAdminChecked(true);
      return;
    }
    try {
      const res = await fetch('/api/auth/session', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) {
        setUser(null);
        setIsAdmin(false);
        setAdminDenialReason(null);
        return;
      }
      const data = (await res.json()) as {
        authenticated?: boolean;
        user?: AuthUser | null;
        isAdmin?: boolean;
      };
      if (data.authenticated && data.user) {
        setUser(data.user);
        setIsAdmin(data.isAdmin === true);
        setAdminDenialReason(
          data.isAdmin === true
            ? null
            : data.user.adminHint || 'This account does not have administrator permissions.'
        );
      } else {
        setUser(null);
        setIsAdmin(false);
        setAdminDenialReason(null);
      }
    } catch {
      setUser(null);
      setIsAdmin(false);
      setAdminDenialReason(null);
    } finally {
      setLoading(false);
      setAdminChecked(true);
    }
  }, [usesCookieSession]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const openAuthModal = useCallback((initialView?: AuthModalView) => {
    if (initialView) setView(initialView);
    setIsOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setIsOpen(false);
  }, []);

  const completeAuth = useCallback(
    (nextUser: AuthUser, toastMessage: string, nextIsAdmin = false) => {
      setUser(nextUser);
      setIsAdmin(nextIsAdmin);
      setAdminChecked(true);
      setAdminDenialReason(
        nextIsAdmin
          ? null
          : nextUser.adminHint || 'This account does not have administrator permissions.'
      );
      setIsOpen(false);
      toast.success({
        eyebrow: 'LINØX ACCOUNT',
        title: 'Welcome back',
        message: toastMessage,
      });
    },
    [toast]
  );

  // Kept for backward compatibility; all authenticated API calls now use the HttpOnly cookie
  const getIdToken = useCallback(async () => null, []);

  const updateDeliveryProfile = useCallback(
    async (patch: {
      name?: string;
      phone?: string | null;
      shippingAddress?: string | null;
    }): Promise<{ ok: boolean; message?: string }> => {
      try {
        const res = await fetch('/api/profile', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(patch),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          message?: string;
          profile?: {
            name: string;
            email: string;
            phone: string | null;
            shippingAddress: string | null;
          };
        };
        if (!res.ok || !data.ok || !data.profile) {
          return {
            ok: false,
            message: data.message ?? 'Unable to save your delivery details right now.',
          };
        }
        setUser((prev) => {
          if (!prev) return prev;
          const nextName = data.profile!.name || prev.name;
          const parts = nextName.trim().split(/\s+/).filter(Boolean);
          const initials =
            parts.length === 0
              ? 'LX'
              : parts.length === 1
                ? parts[0].slice(0, 2).toUpperCase()
                : `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
          return {
            ...prev,
            name: nextName,
            avatarInitials: initials,
            phone: data.profile!.phone,
            shippingAddress: data.profile!.shippingAddress,
          };
        });
        return { ok: true };
      } catch {
        return { ok: false, message: 'Connection error while saving your delivery details.' };
      }
    },
    []
  );

  const signOut = useCallback(async () => {
    try {
      await mergedHandlers.signOut();
    } finally {
      setUser(null);
      setIsAdmin(false);
      setAdminChecked(true);
      setAdminDenialReason(null);
      toast.info({
        eyebrow: 'LINØX ACCOUNT',
        title: 'Signed out',
        message: 'Your LINØX session has been securely closed.',
      });
    }
  }, [mergedHandlers, toast]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      isAdmin,
      adminChecked,
      adminDenialReason,
      isOpen,
      view,
      handlers: mergedHandlers,
      getIdToken,
      refreshSession,
      updateDeliveryProfile,
      openAuthModal,
      closeAuthModal,
      setView,
      completeAuth,
      signOut,
    }),
    [
      user,
      loading,
      isAdmin,
      adminChecked,
      adminDenialReason,
      isOpen,
      view,
      mergedHandlers,
      getIdToken,
      refreshSession,
      updateDeliveryProfile,
      openAuthModal,
      closeAuthModal,
      completeAuth,
      signOut,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      <AuthModal />
    </AuthContext.Provider>
  );
}
