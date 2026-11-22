'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import type { AuthFieldName, AuthModalView } from '@/types/auth';

const VIEW_COPY: Record<AuthModalView, { title: string; subtitle: string }> = {
  signin: {
    title: 'Welcome back',
    subtitle: 'Sign in to sync your styling bag and saved Studio looks.',
  },
  signup: {
    title: 'Create your account',
    subtitle: 'Save runway edits, studio looks, and custom try-on sessions.',
  },
  forgot: {
    title: 'Reset your password',
    subtitle: 'Enter your account email and we’ll send a reset link.',
  },
  verify: {
    title: 'Verify your email',
    subtitle: 'Click the verification link sent to your inbox to activate your account.',
  },
};

const MEMBER_PERKS = [
  'Save looks across Runway & 3D Studio',
  'Sync your styling bag everywhere',
  'Keep custom try-on photos & sizes',
] as const;

function GoogleMark() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3.02h3.88c2.27-2.09 3.54-5.17 3.54-8.89Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.88-3.02c-1.07.72-2.44 1.15-4.05 1.15-3.12 0-5.76-2.1-6.7-4.93H1.3v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.3 14.29A7.2 7.2 0 0 1 4.92 12c0-.8.14-1.57.38-2.29V6.61H1.3A12 12 0 0 0 0 12c0 1.94.46 3.77 1.3 5.39l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.78c1.76 0 3.34.61 4.58 1.8l3.43-3.43C17.94 1.19 15.23 0 12 0A12 12 0 0 0 1.3 6.61l4 3.1C6.24 6.88 8.88 4.78 12 4.78Z"
      />
    </svg>
  );
}

function EyeIcon({ open }: { open: boolean }) {
  if (open) {
    return (
      <svg
        width={17}
        height={17}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.77 21.77 0 0 1 5.06-5.94" />
        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.74 21.74 0 0 1-2.16 3.19" />
        <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
        <path d="M1 1l22 22" />
      </svg>
    );
  }
  return (
    <svg
      width={17}
      height={17}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** Editorial split Sign-In / Sign-Up / Forgot-Password modal using LINOX Liquid Glass. */
export function AuthModal() {
  const { isOpen, view, handlers, closeAuthModal, setView, completeAuth } = useAuth();
  const toast = useToast();

  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busyAction, setBusyAction] = useState<
    'google' | 'submit' | 'verify-check' | 'verify-resend' | null
  >(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<AuthFieldName, string>>>({});
  const [resetSent, setResetSent] = useState(false);
  const [pendingEmail, setPendingEmail] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (isOpen && !dlg.open) {
      dlg.showModal();
    } else if (!isOpen && dlg.open) {
      dlg.close();
    }
  }, [isOpen]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = setTimeout(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearTimeout(id);
  }, [resendCooldown]);

  useEffect(() => {
    setFieldErrors({});
    setResetSent(false);
    setShowPassword(false);
    if (!isOpen) {
      setPassword('');
      setBusyAction(null);
      setResendCooldown(0);
      if (view === 'verify') {
        void handlers.cancelPendingVerification();
        setView('signin');
      }
    }
  }, [view, isOpen, handlers, setView]);

  const clearFieldError = (field: AuthFieldName) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleDialogClose = () => {
    if (view === 'verify') {
      void handlers.cancelPendingVerification();
      setView('signin');
    }
    closeAuthModal();
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (busyAction !== null) return;
    const dlg = dialogRef.current;
    if (e.target === dlg && dlg) {
      const r = dlg.getBoundingClientRect();
      if (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      ) {
        handleDialogClose();
      }
    }
  };

  const enterVerifyView = (targetEmail: string, message: string, cooldownSec: number) => {
    setPendingEmail(targetEmail);
    setResendCooldown(cooldownSec);
    setView('verify');
    toast.info({
      eyebrow: 'EMAIL VERIFICATION',
      title: 'Check your inbox',
      message,
    });
  };

  const handleGoogle = async () => {
    if (busyAction !== null) return;
    const mode = view === 'signup' ? 'signup' : 'signin';
    setBusyAction('google');
    setFieldErrors({});
    try {
      const result = await handlers.continueWithGoogle(mode);
      if (result.ok && result.needsVerification) {
        enterVerifyView(
          result.pendingEmail || email,
          result.message ?? 'Please verify your email address before continuing.',
          30
        );
      } else if (result.ok && result.user) {
        completeAuth(result.user, `Signed in with Google as ${result.user.name}`, result.isAdmin);
      } else {
        toast.error({
          eyebrow: 'LINOX ACCOUNT',
          title: 'Google sign-in failed',
          message: result.message ?? 'Could not sign in with Google. Please try again.',
        });
      }
    } catch {
      toast.error({
        eyebrow: 'LINOX ACCOUNT',
        title: 'Connection error',
        message: 'Could not connect to Google. Please try again.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyCheck = async () => {
    if (busyAction !== null) return;
    setBusyAction('verify-check');
    try {
      const result = await handlers.checkEmailVerified(fullName);
      if (result.ok && result.user) {
        completeAuth(result.user, `Email verified — welcome, ${result.user.name}`, result.isAdmin);
      } else {
        toast.error({
          eyebrow: 'EMAIL VERIFICATION',
          title: 'Not verified yet',
          message:
            result.message ??
            'Email is not verified yet. Open the link in your inbox, then try again.',
        });
      }
    } catch {
      toast.error({
        eyebrow: 'EMAIL VERIFICATION',
        title: 'Verification error',
        message: 'Could not check verification status. Please try again.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyResend = async () => {
    if (busyAction !== null || resendCooldown > 0) return;
    setBusyAction('verify-resend');
    try {
      const result = await handlers.resendVerificationEmail();
      if (result.ok && result.user) {
        completeAuth(result.user, `Email verified — welcome, ${result.user.name}`, result.isAdmin);
      } else if (result.ok) {
        setResendCooldown(30);
        toast.success({
          eyebrow: 'EMAIL VERIFICATION',
          title: 'Link resent',
          message: result.message ?? 'A fresh verification email has been sent.',
        });
      } else {
        toast.error({
          eyebrow: 'EMAIL VERIFICATION',
          title: 'Unable to resend',
          message: result.message ?? 'Could not resend verification email. Please try again.',
        });
      }
    } catch {
      toast.error({
        eyebrow: 'EMAIL VERIFICATION',
        title: 'Unable to resend',
        message: 'Could not resend verification email. Please try again.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busyAction !== null) return;
    setBusyAction('submit');
    setFieldErrors({});
    if (view === 'forgot') {
      setResetSent(false);
    }

    try {
      if (view === 'forgot') {
        const result = await handlers.requestPasswordReset(email);
        if (result.ok) {
          setResetSent(true);
          toast.success({
            eyebrow: 'LINOX ACCOUNT',
            title: 'Reset link sent',
            message:
              result.message ??
              'If an account matches that email, a password reset link is on its way.',
          });
        } else {
          setFieldErrors(result.fieldErrors ?? {});
          if (result.message || !result.fieldErrors) {
            toast.error({
              eyebrow: 'LINOX ACCOUNT',
              title: 'Reset failed',
              message: result.message ?? 'Could not send reset link. Please try again.',
            });
          }
        }
        return;
      }

      if (view === 'signup') {
        const result = await handlers.signUpWithEmail({ fullName, email, password });
        if (result.ok && result.needsVerification) {
          enterVerifyView(
            result.pendingEmail || email,
            result.message ??
              'We sent a verification link to your inbox. Click it, then tap continue below.',
            30
          );
        } else if (result.ok && result.user) {
          completeAuth(result.user, `Welcome to LINOX, ${result.user.name}`, result.isAdmin);
        } else {
          setFieldErrors(result.fieldErrors ?? {});
          if (result.message || !result.fieldErrors) {
            toast.error({
              eyebrow: 'LINOX ACCOUNT',
              title: 'Registration failed',
              message: result.message ?? 'Could not create your account. Please try again.',
            });
          }
        }
        return;
      }

      const result = await handlers.signInWithEmail({ email, password });
      if (result.ok && result.needsVerification) {
        enterVerifyView(
          result.pendingEmail || email,
          result.message ??
            'Verify your email address before signing in. You can resend the link below.',
          0
        );
      } else if (result.ok && result.user) {
        completeAuth(result.user, `Signed in as ${result.user.name}`, result.isAdmin);
      } else {
        setFieldErrors(result.fieldErrors ?? {});
        if (result.message || !result.fieldErrors) {
          toast.error({
            eyebrow: 'LINOX ACCOUNT',
            title: 'Sign-in failed',
            message: result.message ?? 'Invalid email or password. Please try again.',
          });
        }
      }
    } catch {
      toast.error({
        eyebrow: 'LINOX ACCOUNT',
        title: 'Unexpected error',
        message: 'Something went wrong. Please try again.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const headingCopy = VIEW_COPY[view];
  const isBusy = busyAction !== null;
  const passwordHintId =
    fieldErrors.password
      ? 'auth-password-err'
      : view === 'signup'
        ? 'auth-password-hint'
        : undefined;

  const submitLabel =
    view === 'forgot'
      ? busyAction === 'submit'
        ? 'Sending link…'
        : resetSent
          ? 'Resend reset link'
          : 'Send reset link'
      : view === 'signup'
        ? busyAction === 'submit'
          ? 'Creating account…'
          : 'Create account'
        : busyAction === 'submit'
          ? 'Signing in…'
          : 'Sign in';

  return (
    <dialog
      id="auth-dialog"
      ref={dialogRef}
      className="auth-dialog"
      aria-labelledby="auth-modal-title"
      onClose={handleDialogClose}
      onCancel={(e) => {
        if (isBusy) e.preventDefault();
      }}
      onClick={handleBackdropClick}
    >
      <div className="auth-shell">
        <aside className="auth-editorial" aria-hidden="true">
          <div className="auth-editorial-top">
            <img
              src="/assets/linox-wordmark.svg"
              alt=""
              width={82}
              height={26}
              className="auth-editorial-logo"
            />
            <span className="auth-editorial-tag">Member Access</span>
          </div>

          <img
            src="/assets/model-1-640.webp"
            alt=""
            className="auth-editorial-model"
          />

          <div className="auth-editorial-foot">
            <p className="auth-editorial-tagline">
              Dress the look,
              <br />
              <em>keep the edit.</em>
            </p>
            <ul className="auth-editorial-perks">
              {MEMBER_PERKS.map((perk) => (
                <li key={perk}>{perk}</li>
              ))}
            </ul>
          </div>
        </aside>

        <div className="auth-pane">
          <span className="auth-sheet-handle" aria-hidden="true" />

          <div className="auth-topbar">
            <span className="auth-eyebrow">LINOX ACCOUNT</span>
            <img
              src="/assets/linox-wordmark.svg"
              alt="LINOX"
              width={72}
              height={22}
              className="auth-mobile-logo"
            />
            <button
              type="button"
              className="auth-close"
              aria-label="Close sign in dialog"
              disabled={isBusy}
              onClick={handleDialogClose}
            >
              <svg
                width={16}
                height={16}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.7}
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M5 5l14 14M19 5L5 19" />
              </svg>
            </button>
          </div>

          {view === 'forgot' || view === 'verify' ? (
            <button
              type="button"
              className="auth-back-btn"
              disabled={isBusy}
              onClick={() => {
                if (view === 'verify') {
                  void handlers.cancelPendingVerification();
                }
                setView('signin');
              }}
            >
              ← Back to sign in
            </button>
          ) : (
            <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
              <button
                type="button"
                role="tab"
                aria-selected={view === 'signin'}
                className={view === 'signin' ? 'is-active' : ''}
                disabled={isBusy}
                onClick={() => setView('signin')}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === 'signup'}
                className={view === 'signup' ? 'is-active' : ''}
                disabled={isBusy}
                onClick={() => setView('signup')}
              >
                Create account
              </button>
            </div>
          )}

          <div className="auth-head">
            <h2 id="auth-modal-title" className="auth-title">
              {headingCopy.title}
            </h2>
            <p className="auth-subtitle">{headingCopy.subtitle}</p>
          </div>

          {view === 'verify' ? (
            <div className="auth-verify-card">
              <div className="auth-verify-pill">
                <svg
                  width={18}
                  height={18}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.7}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="2" y="4" width="20" height="16" rx="2" />
                  <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                </svg>
                <span>{pendingEmail || email}</span>
              </div>

              <p className="auth-verify-tip">
                Open the verification link we sent to your inbox (check spam or promotions if
                you don’t see it), then click below to finish signing in.
              </p>

              <div className="auth-verify-actions">
                <button
                  type="button"
                  className="auth-submit"
                  disabled={isBusy}
                  onClick={() => void handleVerifyCheck()}
                >
                  {busyAction === 'verify-check' && (
                    <span className="auth-spinner auth-spinner--light" aria-hidden="true" />
                  )}
                  <span>
                    {busyAction === 'verify-check'
                      ? 'Checking verification…'
                      : 'I’ve verified my email'}
                  </span>
                </button>

                <button
                  type="button"
                  className="auth-secondary-btn"
                  disabled={isBusy || resendCooldown > 0}
                  onClick={() => void handleVerifyResend()}
                >
                  {busyAction === 'verify-resend' && (
                    <span className="auth-spinner auth-spinner--dark" aria-hidden="true" />
                  )}
                  <span>
                    {busyAction === 'verify-resend'
                      ? 'Sending link…'
                      : resendCooldown > 0
                        ? `Resend link in ${resendCooldown}s`
                        : 'Resend verification email'}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {view !== 'forgot' && (
                <>
                  <button
                    type="button"
                    className="auth-google-btn"
                    disabled={isBusy}
                    onClick={handleGoogle}
                  >
                    {busyAction === 'google' ? (
                      <span className="auth-spinner auth-spinner--dark" aria-hidden="true" />
                    ) : (
                      <GoogleMark />
                    )}
                    <span>
                      {busyAction === 'google'
                        ? 'Connecting with Google…'
                        : 'Continue with Google'}
                    </span>
                  </button>

                  <div className="auth-divider">
                    <span>or with email</span>
                  </div>
                </>
              )}

              <form className="auth-form" noValidate onSubmit={handleSubmit}>
            {view === 'signup' && (
              <div className="auth-field">
                <label htmlFor="auth-fullname" className="auth-label">
                  Full name
                </label>
                <input
                  id="auth-fullname"
                  name="fullName"
                  type="text"
                  autoComplete="name"
                  placeholder="Alex Rivera"
                  value={fullName}
                  disabled={isBusy}
                  aria-invalid={Boolean(fieldErrors.fullName)}
                  aria-describedby={fieldErrors.fullName ? 'auth-fullname-err' : undefined}
                  className={`auth-input${fieldErrors.fullName ? ' is-invalid' : ''}`}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    clearFieldError('fullName');
                  }}
                />
                {fieldErrors.fullName && (
                  <p id="auth-fullname-err" className="auth-field-error">
                    {fieldErrors.fullName}
                  </p>
                )}
              </div>
            )}

            <div className="auth-field">
              <label htmlFor="auth-email" className="auth-label">
                Email
              </label>
              <input
                id="auth-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                disabled={isBusy}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'auth-email-err' : undefined}
                className={`auth-input${fieldErrors.email ? ' is-invalid' : ''}`}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearFieldError('email');
                }}
              />
              {fieldErrors.email && (
                <p id="auth-email-err" className="auth-field-error">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            {view !== 'forgot' && (
              <div className="auth-field">
                <div className="auth-label-row">
                  <label htmlFor="auth-password" className="auth-label">
                    Password
                  </label>
                  {view === 'signin' && (
                    <button
                      type="button"
                      className="auth-forgot-link"
                      disabled={isBusy}
                      onClick={() => setView('forgot')}
                    >
                      Forgot password?
                    </button>
                  )}
                </div>

                <div className="auth-input-wrap">
                  <input
                    id="auth-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={view === 'signin' ? 'current-password' : 'new-password'}
                    placeholder={
                      view === 'signin' ? 'Enter your password' : 'Minimum 8 characters'
                    }
                    value={password}
                    disabled={isBusy}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={passwordHintId}
                    className={`auth-input auth-input--pw${
                      fieldErrors.password ? ' is-invalid' : ''
                    }`}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearFieldError('password');
                    }}
                  />
                  <button
                    type="button"
                    className="auth-pw-toggle"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    disabled={isBusy}
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    <EyeIcon open={showPassword} />
                  </button>
                </div>

                {fieldErrors.password ? (
                  <p id="auth-password-err" className="auth-field-error">
                    {fieldErrors.password}
                  </p>
                ) : (
                  view === 'signup' && (
                    <p
                      id="auth-password-hint"
                      className={`auth-field-hint${password.length >= 8 ? ' is-met' : ''}`}
                    >
                      At least 8 characters
                    </p>
                  )
                )}
              </div>
            )}

            <button type="submit" className="auth-submit" disabled={isBusy}>
              {busyAction === 'submit' && (
                <span className="auth-spinner auth-spinner--light" aria-hidden="true" />
              )}
              <span>{submitLabel}</span>
            </button>
          </form>

          {view !== 'forgot' && (
            <div className="auth-footer">
              {view === 'signup' && (
                <p className="auth-legal">
                  By continuing you agree to LINOX’s Terms and Privacy Policy.
                </p>
              )}
              <p className="auth-switch">
                {view === 'signin' ? 'New to LINOX? ' : 'Already a member? '}
                <button
                  type="button"
                  className="auth-switch-link"
                  disabled={isBusy}
                  onClick={() => setView(view === 'signin' ? 'signup' : 'signin')}
                >
                  {view === 'signin' ? 'Create an account' : 'Sign in'}
                </button>
              </p>
            </div>
          )}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
