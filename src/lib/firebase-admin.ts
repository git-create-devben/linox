import { cert, getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { AuthProviderKind } from '@/types/auth';

const globalAdmin = globalThis as typeof globalThis & {
  __linoxFirebaseAdminApp?: App;
  __linoxFirebaseAdminAuth?: Auth;
  __linoxFirebaseAdminDb?: Firestore;
};

function getProjectId(): string {
  return (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
}

function getDatabaseId(): string {
  return (process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID || 'linox').trim() || 'linox';
}

function getServiceAccountCreds(): {
  projectId: string;
  clientEmail: string;
  privateKey: string;
} | null {
  const projectId = getProjectId();
  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const rawKey = (process.env.FIREBASE_PRIVATE_KEY || '').trim();
  if (!projectId || !clientEmail || !rawKey) return null;
  const privateKey = rawKey.replace(/\\n/g, '\n');
  return { projectId, clientEmail, privateKey };
}

/**
 * Check whether Firebase Admin SDK server credentials are configured
 * (`FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`, `GOOGLE_APPLICATION_CREDENTIALS`, or App Hosting's
 * built-in service account).
 */
export function isFirebaseAdminConfigured(): boolean {
  if (getServiceAccountCreds()) return true;
  return Boolean(
    (process.env.GOOGLE_APPLICATION_CREDENTIALS || isRunningOnGoogleCloud()) && getProjectId()
  );
}

/**
 * Firebase App Hosting runs on Cloud Run, which sets `K_SERVICE` and provides the
 * backend's service account automatically. There, no private key is needed at all.
 */
export function isRunningOnGoogleCloud(): boolean {
  return Boolean(process.env.K_SERVICE);
}

/** Lazily initialize the singleton Firebase Admin App. */
export function getFirebaseAdminApp(): App {
  if (globalAdmin.__linoxFirebaseAdminApp) {
    return globalAdmin.__linoxFirebaseAdminApp;
  }
  if (getApps().length > 0) {
    globalAdmin.__linoxFirebaseAdminApp = getApp();
    return globalAdmin.__linoxFirebaseAdminApp;
  }

  const creds = getServiceAccountCreds();
  if (creds) {
    globalAdmin.__linoxFirebaseAdminApp = initializeApp({
      credential: cert({
        projectId: creds.projectId,
        clientEmail: creds.clientEmail,
        privateKey: creds.privateKey,
      }),
      projectId: creds.projectId,
    });
    return globalAdmin.__linoxFirebaseAdminApp;
  }

  // Application Default Credentials: a key file locally, or the built-in service account on App Hosting.
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS || isRunningOnGoogleCloud()) {
    globalAdmin.__linoxFirebaseAdminApp = initializeApp({
      projectId: getProjectId() || undefined,
    });
    return globalAdmin.__linoxFirebaseAdminApp;
  }

  throw new Error(
    'Firebase Admin SDK credentials are not configured (set FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY).'
  );
}

/** Return the singleton Firebase Admin Auth service. */
export function getFirebaseAdminAuth(): Auth {
  if (!globalAdmin.__linoxFirebaseAdminAuth) {
    globalAdmin.__linoxFirebaseAdminAuth = getAuth(getFirebaseAdminApp());
  }
  return globalAdmin.__linoxFirebaseAdminAuth;
}

/** Return the singleton Firebase Admin Firestore service targeting the configured database. */
export function getFirebaseAdminDb(): Firestore {
  if (!globalAdmin.__linoxFirebaseAdminDb) {
    const dbId = getDatabaseId();
    globalAdmin.__linoxFirebaseAdminDb =
      dbId === '(default)'
        ? getFirestore(getFirebaseAdminApp())
        : getFirestore(getFirebaseAdminApp(), dbId);
    // Optional fields (e.g. order.carrier) may be undefined; drop them instead of throwing.
    globalAdmin.__linoxFirebaseAdminDb.settings({ ignoreUndefinedProperties: true });
  }
  return globalAdmin.__linoxFirebaseAdminDb;
}

function clampString(val: string, maxLen: number): string {
  const trimmed = val.trim();
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

function sanitizePhotoUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  if (!trimmed.startsWith('https://') && !trimmed.startsWith('http://')) return null;
  return trimmed;
}

/** Validate and normalize a customer delivery phone / call number. */
export function sanitizeDeliveryPhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 18 || trimmed.length > 28) return null;
  if (!/^[+\d][\d\s().-]{5,27}$/.test(trimmed)) return null;
  return trimmed;
}

/** Validate and normalize a customer delivery address. */
export function sanitizeDeliveryAddress(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 5) return null;
  return trimmed.slice(0, 320);
}

export interface ServerUserProfileRecord {
  uid: string;
  name: string;
  email: string;
  provider: AuthProviderKind;
  photoURL: string | null;
  phone: string | null;
  shippingAddress: string | null;
}

/**
 * Server-side sync of the verified user's profile document at `users/{uid}`.
 * Keeps `uid`, `createdAt`, and existing `phone` / `shippingAddress` intact on sign-in updates.
 */
export async function syncUserProfileServer(params: {
  uid: string;
  email: string;
  name: string;
  provider: AuthProviderKind;
  photoURL?: string | null;
}): Promise<void> {
  if (!isFirebaseAdminConfigured()) return;
  const email = clampString(params.email, 254);
  if (!email) return;

  const db = getFirebaseAdminDb();
  const ref = db.collection('users').doc(params.uid);
  const snap = await ref.get();

  const name = clampString(params.name || 'LINOX Member', 100);
  const photoURL = sanitizePhotoUrl(params.photoURL);

  if (!snap.exists) {
    await ref.set({
      uid: params.uid,
      name,
      email,
      provider: params.provider,
      photoURL,
      phone: null,
      shippingAddress: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  } else {
    const prev = snap.data() as
      | { name?: string; phone?: string | null; shippingAddress?: string | null }
      | undefined;
    await ref.update({
      name: params.name.trim() ? name : prev?.name || name,
      email,
      provider: params.provider,
      photoURL,
      phone: sanitizeDeliveryPhone(prev?.phone) ?? null,
      shippingAddress: sanitizeDeliveryAddress(prev?.shippingAddress) ?? null,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
}

/** Read a user's stored profile (including saved phone & delivery address) from Firestore. */
export async function getUserProfileServer(params: {
  uid: string;
  fallbackName: string;
  fallbackEmail: string;
  fallbackProvider: AuthProviderKind;
  fallbackPhotoURL?: string | null;
}): Promise<ServerUserProfileRecord> {
  const base: ServerUserProfileRecord = {
    uid: params.uid,
    name: clampString(params.fallbackName || 'LINOX Member', 100),
    email: clampString(params.fallbackEmail, 254),
    provider: params.fallbackProvider,
    photoURL: sanitizePhotoUrl(params.fallbackPhotoURL),
    phone: null,
    shippingAddress: null,
  };
  if (!isFirebaseAdminConfigured()) return base;

  const db = getFirebaseAdminDb();
  const snap = await db.collection('users').doc(params.uid).get();
  if (!snap.exists) return base;

  const data = snap.data() as
    | {
        name?: unknown;
        email?: unknown;
        provider?: unknown;
        photoURL?: unknown;
        phone?: unknown;
        shippingAddress?: unknown;
      }
    | undefined;

  return {
    uid: params.uid,
    name:
      typeof data?.name === 'string' && data.name.trim()
        ? clampString(data.name, 100)
        : base.name,
    email:
      typeof data?.email === 'string' && data.email.trim()
        ? clampString(data.email, 254)
        : base.email,
    provider: data?.provider === 'google' || data?.provider === 'password' ? data.provider : base.provider,
    photoURL:
      typeof data?.photoURL === 'string' ? sanitizePhotoUrl(data.photoURL) : base.photoURL,
    phone: sanitizeDeliveryPhone(data?.phone),
    shippingAddress: sanitizeDeliveryAddress(data?.shippingAddress),
  };
}

/**
 * Create or update a user's delivery profile (`name`, `phone`, `shippingAddress`) in Firestore.
 */
export async function updateUserDeliveryProfileServer(params: {
  uid: string;
  email: string;
  provider: AuthProviderKind;
  photoURL?: string | null;
  fallbackName: string;
  name?: string;
  phone?: string | null;
  shippingAddress?: string | null;
}): Promise<ServerUserProfileRecord> {
  const nextName = clampString(
    params.name && params.name.trim() ? params.name : params.fallbackName || 'LINOX Member',
    100
  );
  const nextEmail = clampString(params.email, 254);
  const nextPhoto = sanitizePhotoUrl(params.photoURL);
  const nextPhone = params.phone === null ? null : sanitizeDeliveryPhone(params.phone);
  const nextAddress =
    params.shippingAddress === null ? null : sanitizeDeliveryAddress(params.shippingAddress);

  if (!isFirebaseAdminConfigured()) {
    return {
      uid: params.uid,
      name: nextName,
      email: nextEmail,
      provider: params.provider,
      photoURL: nextPhoto,
      phone: nextPhone,
      shippingAddress: nextAddress,
    };
  }

  const db = getFirebaseAdminDb();
  const ref = db.collection('users').doc(params.uid);
  const snap = await ref.get();

  if (!snap.exists) {
    await ref.set({
      uid: params.uid,
      name: nextName,
      email: nextEmail,
      provider: params.provider,
      photoURL: nextPhoto,
      phone: nextPhone,
      shippingAddress: nextAddress,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return {
      uid: params.uid,
      name: nextName,
      email: nextEmail,
      provider: params.provider,
      photoURL: nextPhoto,
      phone: nextPhone,
      shippingAddress: nextAddress,
    };
  }

  const prev = snap.data() as
    | {
        name?: string;
        phone?: string | null;
        shippingAddress?: string | null;
        photoURL?: string | null;
      }
    | undefined;

  const finalName =
    params.name !== undefined && params.name.trim()
      ? nextName
      : clampString(prev?.name || nextName, 100);
  const finalPhone =
    params.phone !== undefined ? nextPhone : sanitizeDeliveryPhone(prev?.phone);
  const finalAddress =
    params.shippingAddress !== undefined
      ? nextAddress
      : sanitizeDeliveryAddress(prev?.shippingAddress);
  const finalPhoto = sanitizePhotoUrl(prev?.photoURL) ?? nextPhoto;

  await ref.update({
    name: finalName,
    email: nextEmail,
    provider: params.provider,
    photoURL: finalPhoto,
    phone: finalPhone,
    shippingAddress: finalAddress,
    updatedAt: FieldValue.serverTimestamp(),
  });

  return {
    uid: params.uid,
    name: finalName,
    email: nextEmail,
    provider: params.provider,
    photoURL: finalPhoto,
    phone: finalPhone,
    shippingAddress: finalAddress,
  };
}
