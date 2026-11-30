import fs from 'node:fs/promises';
import path from 'node:path';
import type { AvatarLayerManifest } from './studio-avatar-layers';

const MANIFEST_PATH = path.resolve(
  process.cwd(),
  'public',
  'assets',
  'studio-layers',
  'manifest.json'
);

/** Reads pre-baked per-garment avatar overlay manifest from public/assets/studio-layers/manifest.json. */
export async function readAvatarLayerManifest(): Promise<AvatarLayerManifest> {
  try {
    const raw = await fs.readFile(MANIFEST_PATH, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: AvatarLayerManifest = {};
    for (const [influencerId, entries] of Object.entries(parsed)) {
      if (!entries || typeof entries !== 'object' || Array.isArray(entries)) continue;
      const cleanEntries: Record<string, string> = {};
      for (const [key, url] of Object.entries(entries)) {
        if (typeof url === 'string' && url.startsWith('/assets/studio-layers/')) {
          cleanEntries[key] = url;
        }
      }
      if (Object.keys(cleanEntries).length > 0) {
        out[influencerId] = cleanEntries;
      }
    }
    return out;
  } catch {
    return {};
  }
}
