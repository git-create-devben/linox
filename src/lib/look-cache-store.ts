import crypto from 'node:crypto';
import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import { computeLookCacheStats } from './look-cache-stats';
import type { LookCacheEntry, LookCacheStats } from './studio-types';

export const LOOK_CACHE_COLLECTION = 'studio_look_cache';

function lookCacheCol() {
  return getFirebaseAdminDb().collection(LOOK_CACHE_COLLECTION);
}

/** Look signatures contain `|` and product keys, so hash them into a safe document id. */
export function lookCacheDocId(signature: string): string {
  return crypto.createHash('sha256').update(signature).digest('hex');
}

export async function getLookCacheMap(): Promise<Record<string, LookCacheEntry>> {
  const snap = await lookCacheCol().get();
  const map: Record<string, LookCacheEntry> = {};
  for (const doc of snap.docs) {
    const entry = doc.data() as LookCacheEntry;
    map[entry.key] = entry;
  }
  return map;
}

export async function getLookCacheEntry(signature: string): Promise<LookCacheEntry | null> {
  const snap = await lookCacheCol().doc(lookCacheDocId(signature)).get();
  return snap.exists ? (snap.data() as LookCacheEntry) : null;
}

export async function upsertLookCacheEntry(entry: LookCacheEntry): Promise<LookCacheEntry> {
  const updated: LookCacheEntry = { ...entry, updatedAt: new Date().toISOString() };
  await lookCacheCol().doc(lookCacheDocId(entry.key)).set(updated);
  return updated;
}

export async function getLookCacheStats(): Promise<LookCacheStats> {
  return computeLookCacheStats(Object.values(await getLookCacheMap()));
}
