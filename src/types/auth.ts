export type AuthModalView = 'signin' | 'signup' | 'forgot' | 'verify';

export type AuthProviderKind = 'google' | 'password';

export type AuthFieldName = 'fullName' | 'email' | 'password';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  provider: AuthProviderKind;
  avatarInitials: string;
  photoURL?: string | null;
  emailVerified?: boolean;
  phone?: string | null;
  shippingAddress?: string | null;
  /** Set when this account is an admin that must sign in another way. */
  adminHint?: string | null;
}

export interface UserDeliveryProfile {
  name: string;
  email: string;
  phone: string | null;
  shippingAddress: string | null;
}

export interface SignInCredentials {
  email: string;
  password: string;
}

export interface SignUpCredentials {
  fullName: string;
  email: string;
  password: string;
}

export interface AuthActionResult {
  ok: boolean;
  user?: AuthUser;
  isAdmin?: boolean;
  needsVerification?: boolean;
  pendingEmail?: string;
  message?: string;
  fieldErrors?: Partial<Record<AuthFieldName, string>>;
}

export interface AuthHandlers {
  signInWithEmail: (creds: SignInCredentials) => Promise<AuthActionResult>;
  signUpWithEmail: (creds: SignUpCredentials) => Promise<AuthActionResult>;
  continueWithGoogle: (mode: 'signin' | 'signup') => Promise<AuthActionResult>;
  requestPasswordReset: (email: string) => Promise<AuthActionResult>;
  resendVerificationEmail: () => Promise<AuthActionResult>;
  checkEmailVerified: (pendingFullName?: string) => Promise<AuthActionResult>;
  cancelPendingVerification: () => Promise<void>;
  signOut: () => Promise<void>;
}
