import type { User } from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import { getFirebaseDb } from '@/lib/firebase';
import type { AuthProviderKind } from '@/types/auth';

export interface UserProfileDoc {
  uid: string;
  name: string;
  email: string;
  provider: AuthProviderKind;
  photoURL: string | null;
  phone?: string | null;
  shippingAddress?: string | null;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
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

function deriveProvider(user: User, explicit?: AuthProviderKind): AuthProviderKind {
  if (explicit) return explicit;
  const hasGoogle = user.providerData.some((p) => p.providerId === 'google.com');
  return hasGoogle ? 'google' : 'password';
}

function deriveDisplayName(user: User, explicitName?: string): string {
  const candidate = explicitName?.trim() || user.displayName?.trim();
  if (candidate) return clampString(candidate, 100);
  const local = (user.email ?? '').split('@')[0] ?? '';
  const words = local
    .split(/[._-]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (words.length === 0) return 'LINOX Member';
  return clampString(
    words
      .slice(0, 2)
      .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
      .join(' '),
    100
  );
}

/** Fetch a user's profile document by UID (`users/{uid}`). */
export async function getUserProfile(uid: string): Promise<UserProfileDoc | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(doc(db, 'users', uid));
  if (!snap.exists()) return null;
  return snap.data() as UserProfileDoc;
}

/**
 * Create or update the authenticated user's profile document at `users/{uid}`.
 * Uses `setDoc` on first creation and `updateDoc` on subsequent updates so
 * `uid` and `createdAt` remain strictly immutable.
 */
export async function syncUserProfile(
  firebaseUser: User,
  opts?: { fullName?: string; provider?: AuthProviderKind }
): Promise<void> {
  const email = clampString(firebaseUser.email ?? '', 254);
  if (!email) return;

  const db = getFirebaseDb();
  const userRef = doc(db, 'users', firebaseUser.uid);
  const existing = await getDoc(userRef);

  const name = deriveDisplayName(firebaseUser, opts?.fullName);
  const provider = deriveProvider(firebaseUser, opts?.provider);
  const photoURL = sanitizePhotoUrl(firebaseUser.photoURL);

  if (!existing.exists()) {
    await setDoc(userRef, {
      uid: firebaseUser.uid,
      name,
      email,
      provider,
      photoURL,
      phone: null,
      shippingAddress: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    const prevData = existing.data() as Partial<UserProfileDoc>;
    await updateDoc(userRef, {
      name: opts?.fullName?.trim() ? name : prevData.name || name,
      email,
      provider,
      photoURL,
      phone: prevData.phone ?? null,
      shippingAddress: prevData.shippingAddress ?? null,
      updatedAt: serverTimestamp(),
    });
  }
}
