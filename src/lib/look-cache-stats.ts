import {
  AI_STYLIST_LOOKS_BY_GENDER,
  MAISON_DEFAULT_LOOKS,
} from './maison-data';
import { buildLookSignature, type LookCacheEntry, type LookCacheStats } from './studio-types';

function presetSignatures(): Set<string> {
  return new Set<string>([
    buildLookSignature('female', 'sora', MAISON_DEFAULT_LOOKS.female),
    buildLookSignature('male', 'marcus', MAISON_DEFAULT_LOOKS.male),
    ...AI_STYLIST_LOOKS_BY_GENDER.female.map((p) => buildLookSignature('female', 'sora', p.look)),
    ...AI_STYLIST_LOOKS_BY_GENDER.male.map((p) => buildLookSignature('male', 'marcus', p.look)),
  ]);
}

/** Summarize cached looks for the admin dashboard. */
export function computeLookCacheStats(entries: LookCacheEntry[]): LookCacheStats {
  const presetSigs = presetSignatures();
  let prebakedCount = 0;
  let tryonCount = 0;
  let glbCount = 0;
  let presetCached = 0;
  let lastPrebakedAt: string | undefined;

  for (const entry of entries) {
    if (entry.source === 'prebaked') prebakedCount += 1;
    if (entry.source === 'tryon') tryonCount += 1;
    if (entry.glbUrl) glbCount += 1;
    if (presetSigs.has(entry.key)) presetCached += 1;
    if (entry.source === 'prebaked' && (!lastPrebakedAt || entry.updatedAt > lastPrebakedAt)) {
      lastPrebakedAt = entry.updatedAt;
    }
  }

  return {
    totalCachedLooks: entries.length,
    prebakedCount,
    tryonCount,
    glbCount,
    presetCoverage: { total: presetSigs.size, cached: presetCached },
    lastPrebakedAt,
  };
}
