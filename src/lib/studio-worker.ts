import fs from 'node:fs/promises';
import path from 'node:path';
import { formatMoney, STUDIO_BUDGET_CAP_NGN, STUDIO_PREBAKE_CAPS_NGN } from '@/lib/money';
import {
  AI_STYLIST_LOOKS_BY_GENDER,
  MAISON_DEFAULT_LOOKS,
  type MaisonLookState,
  type StudioGender,
} from './maison-data';
import {
  buildProductProcessedAssets,
  cacheDressedLookFrames,
  canCompositeLookPhotorealistically,
  composeLookOnBaseModel,
  findBestBudgetLookForCap,
} from './asset-processor';
import {
  getActiveStudioProvider,
  isFalConfigured,
  loadImageSourceBuffer,
  runImageTo3DGlb,
} from './fal-studio';
import { runHfImageTo3DGlb } from './hf-studio';
import {
  CACHE_ROOT,
  claimNextQueuedJob,
  createStudioJob,
  getStudioProductByKey,
  getStudioProductMap,
  updateStudioJob,
  updateStudioProduct,
  upsertLookCacheEntry,
  writeCacheAssetBuffer,
} from './studio-store';
import { executeSequentialTryOn } from './studio-tryon';
import { buildLookSignature, type StudioJob } from './studio-types';

const globalWorker = globalThis as typeof globalThis & {
  __linoxStudioWorkerPromise?: Promise<void> | null;
};

async function appendJobLog(jobId: string, line: string, patch?: Partial<StudioJob>): Promise<void> {
  const stamped = `[${new Date().toISOString()}] ${line}`;
  await updateStudioJob(jobId, (job) => ({
    ...job,
    ...patch,
    logs: [...job.logs.slice(-39), stamped],
  }));
}

async function readRawAngleFiles(productKey: string): Promise<Buffer[]> {
  const dir = path.join(CACHE_ROOT, 'products', productKey, 'raw-angles');
  try {
    const names = (await fs.readdir(dir)).filter((n) => !n.startsWith('.')).sort();
    const out: Buffer[] = [];
    for (const name of names) {
      out.push(await fs.readFile(path.join(dir, name)));
    }
    return out;
  } catch {
    return [];
  }
}

async function processProductJob(job: StudioJob): Promise<void> {
  const key = job.productKey;
  if (!key) {
    throw new Error('Missing productKey on process-product job');
  }

  const product = await getStudioProductByKey(key);
  if (!product) {
    throw new Error(`Product ${key} no longer exists`);
  }

  await updateStudioProduct(key, (p) => ({
    ...p,
    processing: {
      ...p.processing,
      status: 'processing',
      step: 'Stripping background & trimming transparent padding',
      progress: 15,
      error: undefined,
      updatedAt: new Date().toISOString(),
    },
  }));
  await appendJobLog(job.id, `Cleaning background & cropping ${product.name}`, {
    progress: 15,
    step: 'Cutout & trim',
  });

  const sourceUrl = product.assets.originalUrl ?? product.imageUrl;
  if (!sourceUrl) {
    throw new Error(`No source image found for ${product.key}`);
  }
  const rawBuf = await loadImageSourceBuffer(sourceUrl);
  const uploadedAngles = await readRawAngleFiles(key);
  const version = Date.now();

  await appendJobLog(
    job.id,
    uploadedAngles.length > 0
      ? `Processing ${uploadedAngles.length} uploaded angle frames`
      : product.processing.generateSpinFrames
        ? product.processing.aiMultiView
          ? 'Generating AI multi-view + stepped 360° frames'
          : 'Generating stepped 360° turntable frames'
        : 'Preparing 2D studio cutout only',
    {
      progress: 48,
      step: '360° frames',
    }
  );

  await updateStudioProduct(key, (p) => ({
    ...p,
    processing: {
      ...p.processing,
      step: 'Generating multi-angle frames & thumbnails',
      progress: 50,
      updatedAt: new Date().toISOString(),
    },
  }));

  const processed = await buildProductProcessedAssets({
    product,
    rawOriginalBuf: rawBuf,
    isSvg: sourceUrl.split('?')[0].toLowerCase().endsWith('.svg'),
    uploadedAngleBuffers: uploadedAngles.length > 0 ? uploadedAngles : undefined,
    runAiMultiView: product.processing.aiMultiView,
    version,
  });

  let glbUrl = product.assets.glbUrl;
  let nonFatalWarning = processed.warning;

  if (product.processing.generateGlb && !product.assets.overrides.glb) {
    await updateStudioProduct(key, (p) => ({
      ...p,
      processing: {
        ...p.processing,
        step: 'Generating optional .glb 3D mesh',
        progress: 78,
        updatedAt: new Date().toISOString(),
      },
    }));
    await appendJobLog(job.id, `Generating optional .glb mesh for ${product.name}`, {
      progress: 78,
      step: 'Optional .glb',
    });

    try {
      const provider = getActiveStudioProvider();
      let glbBuf: Buffer;
      if (provider === 'fal' && isFalConfigured()) {
        glbBuf = await runImageTo3DGlb(processed.cutoutPng);
      } else {
        const res = await runHfImageTo3DGlb(processed.cutoutPng);
        glbBuf = res.buffer;
      }
      glbUrl = await writeCacheAssetBuffer(['products', key, 'model.glb'], glbBuf, version);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Optional .glb conversion failed';
      nonFatalWarning = `Cutout & frames ready (.glb skipped: ${msg})`;
      await appendJobLog(job.id, nonFatalWarning);
    }
  }

  await updateStudioProduct(key, (p) => ({
    ...p,
    assets: {
      ...p.assets,
      cutoutUrl: processed.cutoutUrl ?? p.assets.cutoutUrl,
      thumbUrl: processed.thumbUrl ?? p.assets.thumbUrl,
      spinFrames: processed.spinFrames ?? p.assets.spinFrames,
      glbUrl: glbUrl ?? p.assets.glbUrl,
      trimMeta: processed.trimMeta ?? p.assets.trimMeta,
    },
    processing: {
      ...p.processing,
      status: 'ready',
      step: nonFatalWarning ? 'Ready (with notice)' : 'Assets ready',
      progress: 100,
      error: nonFatalWarning,
      updatedAt: new Date().toISOString(),
    },
  }));

  await appendJobLog(
    job.id,
    `Finished ${product.name} (${(processed.spinFrames ?? product.assets.spinFrames).length} angle frames)`,
    {
      status: 'completed',
      progress: 100,
      step: 'Completed',
      finishedAt: new Date().toISOString(),
    }
  );
}

interface PrebakeTarget {
  gender: StudioGender;
  influencerId: string;
  look: MaisonLookState;
  presetName?: string;
  budgetTag?: string;
}

async function processPrebakeJob(job: StudioJob): Promise<void> {
  const mode = job.prebakeOptions?.mode ?? 'composite';
  const budgetCap = job.prebakeOptions?.budgetCap ?? STUDIO_BUDGET_CAP_NGN;
  const productMap = await getStudioProductMap();
  const products = Object.values(productMap);

  const targetsBySig = new Map<string, PrebakeTarget>();
  const pushTarget = (t: PrebakeTarget) => {
    const sig = buildLookSignature(t.gender, t.influencerId, t.look);
    const existing = targetsBySig.get(sig);
    if (existing) {
      targetsBySig.set(sig, {
        ...existing,
        presetName: existing.presetName ?? t.presetName,
        budgetTag: existing.budgetTag ?? t.budgetTag,
      });
    } else {
      targetsBySig.set(sig, t);
    }
  };

  for (const gender of ['female', 'male'] as const) {
    const influencerId = gender === 'female' ? 'sora' : 'marcus';
    pushTarget({
      gender,
      influencerId,
      look: MAISON_DEFAULT_LOOKS[gender],
      presetName: gender === 'female' ? 'Studio Default (Sora)' : 'LINØX Drop 01 Default',
    });

    for (const preset of AI_STYLIST_LOOKS_BY_GENDER[gender]) {
      pushTarget({
        gender,
        influencerId,
        look: preset.look,
        presetName: preset.name,
      });
    }

    const caps = [...STUDIO_PREBAKE_CAPS_NGN, budgetCap].filter(
      (c, idx, arr) => c > 0 && arr.indexOf(c) === idx
    );
    for (const cap of caps) {
      const found = findBestBudgetLookForCap(products, gender, cap);
      if (found) {
        pushTarget({
          gender,
          influencerId,
          look: found.look,
          budgetTag: `Under ${formatMoney(cap)}`,
        });
      }
    }
  }

  const allTargets = Array.from(targetsBySig.values());
  const targets =
    mode === 'composite'
      ? allTargets.filter((t) =>
          canCompositeLookPhotorealistically(t.gender, t.influencerId, t.look, productMap)
        )
      : allTargets;

  await appendJobLog(
    job.id,
    `Pre-baking ${targets.length} unique preset & Under ${formatMoney(budgetCap)} looks (mode: ${mode})`,
    {
      progress: 5,
      step: `0/${targets.length} looks`,
    }
  );

  let done = 0;
  for (const target of targets) {
    if (mode === 'ai-tryon') {
      try {
        const res = await executeSequentialTryOn({
          gender: target.gender,
          modelId: target.influencerId,
          look: target.look,
        });
        await upsertLookCacheEntry({
          key: buildLookSignature(target.gender, target.influencerId, target.look),
          gender: target.gender,
          influencerId: target.influencerId,
          look: target.look,
          frontImageUrl: res.imageUrl,
          spinFrames: res.spinFrames,
          source: 'tryon',
          presetName: target.presetName,
          budgetTag: target.budgetTag,
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        await appendJobLog(
          job.id,
          `AI pre-bake fallback to composite for ${target.presetName ?? target.budgetTag}: ${
            err instanceof Error ? err.message : 'error'
          }`
        );
        const frontPng = await composeLookOnBaseModel(
          target.gender,
          target.influencerId,
          target.look,
          productMap
        );
        const baked = await cacheDressedLookFrames({
          gender: target.gender,
          influencerId: target.influencerId,
          look: target.look,
          frontPng,
        });
        await upsertLookCacheEntry({
          key: buildLookSignature(target.gender, target.influencerId, target.look),
          gender: target.gender,
          influencerId: target.influencerId,
          look: target.look,
          frontImageUrl: baked.frontImageUrl,
          spinFrames: baked.spinFrames,
          source: 'prebaked',
          presetName: target.presetName,
          budgetTag: target.budgetTag,
          updatedAt: new Date().toISOString(),
        });
      }
    } else {
      const frontPng = await composeLookOnBaseModel(
        target.gender,
        target.influencerId,
        target.look,
        productMap
      );
      const baked = await cacheDressedLookFrames({
        gender: target.gender,
        influencerId: target.influencerId,
        look: target.look,
        frontPng,
      });
      await upsertLookCacheEntry({
        key: buildLookSignature(target.gender, target.influencerId, target.look),
        gender: target.gender,
        influencerId: target.influencerId,
        look: target.look,
        frontImageUrl: baked.frontImageUrl,
        spinFrames: baked.spinFrames,
        source: 'prebaked',
        presetName: target.presetName,
        budgetTag: target.budgetTag,
        updatedAt: new Date().toISOString(),
      });
    }

    done += 1;
    const pct = Math.round((done / targets.length) * 100);
    await updateStudioJob(job.id, (j) => ({
      ...j,
      progress: pct,
      step: `${done}/${targets.length} looks`,
    }));
  }

  await appendJobLog(job.id, `Pre-baked ${done} looks with 8-angle 360° frames`, {
    status: 'completed',
    progress: 100,
    step: `Cached ${done} looks`,
    finishedAt: new Date().toISOString(),
  });
}

export async function processSingleJob(job: StudioJob): Promise<void> {
  try {
    if (job.type === 'process-product') {
      await processProductJob(job);
    } else if (job.type === 'prebake-looks') {
      await processPrebakeJob(job);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Worker job failed';
    if (job.type === 'process-product' && job.productKey) {
      await updateStudioProduct(job.productKey, (p) => ({
        ...p,
        processing: {
          ...p.processing,
          status: 'failed',
          step: 'Failed',
          error: message,
          updatedAt: new Date().toISOString(),
        },
      }));
    }
    await appendJobLog(job.id, `FAILED: ${message}`, {
      status: 'failed',
      error: message,
      step: 'Failed',
      finishedAt: new Date().toISOString(),
    });
  }
}

export function kickStudioWorker(): Promise<void> {
  if (globalWorker.__linoxStudioWorkerPromise) {
    return globalWorker.__linoxStudioWorkerPromise;
  }

  const run = (async () => {
    try {
      while (true) {
        const nextJob = await claimNextQueuedJob();
        if (!nextJob) break;
        await processSingleJob(nextJob);
      }
    } finally {
      globalWorker.__linoxStudioWorkerPromise = null;
    }
  })();

  globalWorker.__linoxStudioWorkerPromise = run;
  return run;
}

export async function enqueueProductProcessing(
  productKey: string,
  options?: {
    generateSpinFrames?: boolean;
    aiMultiView?: boolean;
    generateGlb?: boolean;
    clearOverrides?: boolean;
  }
): Promise<StudioJob> {
  await updateStudioProduct(productKey, (p) => ({
    ...p,
    assets: options?.clearOverrides
      ? {
          ...p.assets,
          overrides: {},
        }
      : p.assets,
    processing: {
      ...p.processing,
      status: 'queued',
      step: 'Queued for background cleanup & frame generation',
      progress: 0,
      error: undefined,
      generateSpinFrames:
        options?.generateSpinFrames ?? p.processing.generateSpinFrames,
      aiMultiView: options?.aiMultiView ?? p.processing.aiMultiView,
      generateGlb: options?.generateGlb ?? p.processing.generateGlb,
      updatedAt: new Date().toISOString(),
    },
  }));

  const job = await createStudioJob({
    type: 'process-product',
    productKey,
    step: 'Queued',
  });

  // Start background processing without blocking the HTTP request
  void kickStudioWorker();
  return job;
}

export async function enqueuePrebakeLooks(options?: {
  mode?: 'composite' | 'ai-tryon';
  budgetCap?: number;
}): Promise<StudioJob> {
  const mode = options?.mode === 'ai-tryon' ? 'ai-tryon' : 'composite';
  const budgetCap =
    typeof options?.budgetCap === 'number' && options.budgetCap > 0
      ? options.budgetCap
      : STUDIO_BUDGET_CAP_NGN;

  const job = await createStudioJob({
    type: 'prebake-looks',
    prebakeOptions: { mode, budgetCap },
    step: 'Queued pre-bake',
  });

  void kickStudioWorker();
  return job;
}
