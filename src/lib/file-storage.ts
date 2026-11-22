/**
 * The one place that picks where files live. Every caller imports from here.
 *
 * Launch backend: Netlify Blobs (free plan). To move back to Firebase Storage
 * (e.g. on Firebase App Hosting / Blaze), change this import to '@/lib/firebase-storage'
 * — both modules export the same four functions.
 */
export {
  deleteStoragePrefix,
  listStorageObjects,
  readStorageObject,
  writeStorageObject,
} from '@/lib/netlify-blobs-storage';
