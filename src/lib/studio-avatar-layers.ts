import type { MaisonCategoryKey, MaisonLookState } from './maison-data';

export type AvatarLayerManifest = Record<string, Record<string, string>>;

/** Resolves pre-baked transparent avatar overlay URLs for each active garment slot. */
export function resolveLookAvatarLayers(
  manifest: AvatarLayerManifest | undefined,
  influencerId: string,
  look: MaisonLookState
): Partial<Record<MaisonCategoryKey, string>> {
  const byProduct = manifest?.[influencerId];
  if (!byProduct) return {};
  const layers: Partial<Record<MaisonCategoryKey, string>> = {};
  for (const cat of ['s', 'k', 't', 'g'] as const) {
    const url = byProduct[look[cat]];
    if (url) layers[cat] = url;
  }
  return layers;
}
