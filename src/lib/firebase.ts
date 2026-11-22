import { getApp, getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import {
  browserPopupRedirectResolver,
  getAuth,
  initializeAuth,
  inMemoryPersistence,
  type Auth,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

const firebaseConfig: FirebaseOptions = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
};

const DATABASE_ID = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID || 'linox';

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

/** Check whether the minimum client Firebase configuration is present. */
export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.projectId &&
      firebaseConfig.appId
  );
}

/** Lazily initialize and return the singleton FirebaseApp instance. */
export function getFirebaseApp(): FirebaseApp {
  if (cachedApp) return cachedApp;
  if (!isFirebaseConfigured()) {
    throw new Error('Firebase Web SDK is not configured. Check NEXT_PUBLIC_FIREBASE_* in .env.local.');
  }
  cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  return cachedApp;
}

/**
 * Lazily initialize Firebase Auth with strict in-memory persistence so no auth tokens
 * are ever written to localStorage, sessionStorage, or IndexedDB. Persistent sessions
 * are handled exclusively via server-set HttpOnly cookies (`/api/auth/session`).
 */
export function getFirebaseAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  const app = getFirebaseApp();
  try {
    cachedAuth = initializeAuth(app, {
      persistence: inMemoryPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    // Fallback if Auth was already initialized during Fast Refresh / HMR
    cachedAuth = getAuth(app);
  }
  return cachedAuth;
}

/** Lazily initialize and return the singleton Cloud Firestore instance. */
export function getFirebaseDb(): Firestore {
  if (cachedDb) return cachedDb;
  cachedDb =
    DATABASE_ID === '(default)'
      ? getFirestore(getFirebaseApp())
      : getFirestore(getFirebaseApp(), DATABASE_ID);
  return cachedDb;
}
