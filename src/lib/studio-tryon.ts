import {
  MAISON_DEFAULT_LOOKS,
  type MaisonCategoryKey,
  type MaisonLookState,
  type StudioGender,
} from './maison-data';
import {
  cacheDressedLookFrames,
  compositeGarmentSlotOnModel,
} from './asset-processor';
import {
  getActiveStudioProvider,
  isFalConfigured,
  prepareModelPng,
  readCachedArtifact,
  runSinglePieceTryOn,
  sha256Hex,
  writeCachedArtifact,
  type FalTryOnMode,
} from './fal-studio';
import { runHfGarmentTryOn } from './hf-studio';
import { getInfluencerById } from './studio-models';
import {
  getLookCacheEntry,
  getStudioProductMap,
  upsertLookCacheEntry,
} from './studio-store';
import { buildLookSignature, type StudioSpinFrame } from './studio-types';

export interface SequentialTryOnParams {
  gender: StudioGender;
  modelId: string;
  customModelDataUrl?: string;
  look: MaisonLookState;
  mode?: FalTryOnMode;
  preferAiOverPrebaked?: boolean;
  forceRegenerate?: boolean;
}

export interface SequentialTryOnResult {
  imageUrl: string;
  spinFrames: StudioSpinFrame[];
  cached: boolean;
  elapsedMs: number;
  modelUsed: string;
  slotOrder: MaisonCategoryKey[];
}

export async function executeSequentialTryOn(
  params: SequentialTryOnParams
): Promise<SequentialTryOnResult> {
  const startedAt = Date.now();
  const provider = getActiveStudioProvider();
  const gender: StudioGender = params.gender === 'male' ? 'male' : 'female';
  const mode: FalTryOnMode =
    params.mode === 'performance' || params.mode === 'quality'
      ? params.mode
      : ((process.env.FAL_VTON_MODE as FalTryOnMode | undefined) ?? 'balanced');
  const influencer = getInfluencerById(params.modelId, gender);
  const look = params.look;

  // Check look-cache manifest first for preset models
  const lookSig = buildLookSignature(gender, influencer.id, look);
  if (!params.customModelDataUrl && !params.forceRegenerate) {
    const manifestHit = await getLookCacheEntry(lookSig);
    if (
      manifestHit &&
      (!params.preferAiOverPrebaked || manifestHit.source === 'tryon')
    ) {
      return {
        imageUrl: manifestHit.frontImageUrl,
        spinFrames: manifestHit.spinFrames,
        cached: true,
        elapsedMs: Date.now() - startedAt,
        modelUsed: `cache:${manifestHit.source}`,
        slotOrder: ['t', 'k', 's', 'g'],
      };
    }
  }

  const customDigest = params.customModelDataUrl
    ? sha256Hex(params.customModelDataUrl)
    : 'preset';

  const finalHash = sha256Hex(
    JSON.stringify({
      v: 4,
      provider,
      gender,
      modelId: influencer.id,
      customDigest,
      look,
      mode,
    })
  );
  const finalCacheFile = `tryon-${finalHash}.png`;

  if (!params.forceRegenerate) {
    const existingFinal = await readCachedArtifact(finalCacheFile);
    if (existingFinal) {
      let spinFrames: StudioSpinFrame[] = [];
      let imageUrl = `/api/studio/cache/${finalCacheFile}`;
      if (!params.customModelDataUrl) {
        const baked = await cacheDressedLookFrames({
          gender,
          influencerId: influencer.id,
          look,
          frontPng: existingFinal,
        });
        imageUrl = baked.frontImageUrl;
        spinFrames = baked.spinFrames;
        await upsertLookCacheEntry({
          key: lookSig,
          gender,
          influencerId: influencer.id,
          look,
          frontImageUrl: imageUrl,
          spinFrames,
          source: 'tryon',
          updatedAt: new Date().toISOString(),
        });
      }
      return {
        imageUrl,
        spinFrames,
        cached: true,
        elapsedMs: Date.now() - startedAt,
        modelUsed: 'cache',
        slotOrder: ['t', 'k', 's', 'g'],
      };
    }
  }

  if (provider === 'fal' && !isFalConfigured()) {
    const err = new Error(
      'Add FAL_KEY to .env.local to run live fal.ai Virtual Try-On.'
    ) as Error & { code?: string };
    err.code = 'FAL_KEY_MISSING';
    throw err;
  }

  const productMap = await getStudioProductMap({ includeUnpublished: true });
  const targetSize =
    provider === 'hf-free' ? { w: 768, h: 1024 } : { w: 864, h: 1296 };
  const baseSrc = params.customModelDataUrl ?? influencer.imageUrl;
  let workingPng = await prepareModelPng(baseSrc, '#DCE6EA', targetSize);

  const baseLook = MAISON_DEFAULT_LOOKS[gender];
  const modelsUsed = new Set<string>();
  const slotOrder: MaisonCategoryKey[] = ['t', 'k', 's', 'g'];
  const appliedSlots: Partial<Record<MaisonCategoryKey, string>> = {};
  let baseDeviated =
    Boolean(params.customModelDataUrl) || !Boolean(influencer.defaultLookMatchesImage);

  for (const cat of slotOrder) {
    const itemKey = look[cat];
    appliedSlots[cat] = itemKey;

    if (
      !baseDeviated &&
      influencer.defaultLookMatchesImage &&
      itemKey === baseLook[cat]
    ) {
      continue;
    }

    const prefixHash = sha256Hex(
      JSON.stringify({
        v: 4,
        provider,
        gender,
        modelId: influencer.id,
        customDigest,
        mode,
        appliedSlots,
      })
    );
    const prefixFile = `tryon-${prefixHash}.png`;
    const cachedStep = !params.forceRegenerate
      ? await readCachedArtifact(prefixFile)
      : null;

    if (cachedStep) {
      workingPng = cachedStep;
      modelsUsed.add(`${cat}:cache`);
      baseDeviated = true;
      continue;
    }

    if (cat === 't' || cat === 'k') {
      const result =
        provider === 'hf-free'
          ? await runHfGarmentTryOn(workingPng, itemKey, mode)
          : await runSinglePieceTryOn(workingPng, itemKey, mode);
      workingPng = result.buffer;
      modelsUsed.add(result.modelUsed);
    } else if (provider === 'fal') {
      const result = await runSinglePieceTryOn(workingPng, itemKey, mode);
      workingPng = result.buffer;
      modelsUsed.add(result.modelUsed);
    } else {
      const product = productMap[itemKey];
      if (product) {
        workingPng = await compositeGarmentSlotOnModel(workingPng, product, gender);
        modelsUsed.add('slot-composite');
      }
    }

    await writeCachedArtifact(prefixFile, workingPng);
    baseDeviated = true;
  }

  let imageUrl = await writeCachedArtifact(finalCacheFile, workingPng);
  let spinFrames: StudioSpinFrame[] = [];

  if (!params.customModelDataUrl) {
    const baked = await cacheDressedLookFrames({
      gender,
      influencerId: influencer.id,
      look,
      frontPng: workingPng,
    });
    imageUrl = baked.frontImageUrl;
    spinFrames = baked.spinFrames;

    await upsertLookCacheEntry({
      key: lookSig,
      gender,
      influencerId: influencer.id,
      look,
      frontImageUrl: imageUrl,
      spinFrames,
      source: 'tryon',
      updatedAt: new Date().toISOString(),
    });
  }

  return {
    imageUrl,
    spinFrames,
    cached: false,
    elapsedMs: Date.now() - startedAt,
    modelUsed: Array.from(modelsUsed).join(' + ') || 'slot-composite',
    slotOrder,
  };
}
