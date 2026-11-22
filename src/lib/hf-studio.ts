import { Client, handle_file } from '@gradio/client';
import sharp from 'sharp';
import { prepareGarmentPng, type FalTryOnMode } from './fal-studio';
import { getStudioProductByKey } from './studio-store';

type HfClientOptions = Parameters<typeof Client.connect>[1];

export const HF_SPACES = {
  vtonPrimary: 'franciszzj/Leffa',
  vtonFallback: 'yisol/IDM-VTON',
  spin3dPrimary: 'TencentARC/InstantMesh',
  spin3dFallback: 'tencent/Hunyuan3D-2.1',
} as const;

export function hasHfToken(): boolean {
  return Boolean(process.env.HF_TOKEN?.trim());
}

function getHfToken(): `hf_${string}` | undefined {
  const raw = process.env.HF_TOKEN?.trim();
  if (!raw) return undefined;
  return raw as `hf_${string}`;
}

function getHfClientOptions(): HfClientOptions | undefined {
  const token = getHfToken();
  return token ? { token } : undefined;
}

function resolveSpaceFileUrl(item: unknown, spaceRoot: string): string | null {
  if (!item) return null;
  if (typeof item === 'string') {
    if (item.startsWith('http://') || item.startsWith('https://')) return item;
    if (spaceRoot) {
      return `${spaceRoot.replace(/\/$/, '')}/file=${item.replace(/^\/+/, '')}`;
    }
    return null;
  }
  if (typeof item === 'object') {
    const rec = item as { url?: unknown; path?: unknown };
    if (typeof rec.url === 'string' && rec.url.startsWith('http')) {
      return rec.url;
    }
    if (typeof rec.path === 'string' && spaceRoot) {
      if (rec.path.startsWith('http')) return rec.path;
      return `${spaceRoot.replace(/\/$/, '')}/file=${rec.path.replace(/^\/+/, '')}`;
    }
  }
  return null;
}

async function fetchSpaceBinary(url: string): Promise<Buffer> {
  const token = getHfToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`Failed to download Hugging Face Space output (${res.status})`);
  }
  return Buffer.from(await res.arrayBuffer());
}

function buildBlob(buf: Buffer): Blob {
  return new Blob([new Uint8Array(buf)], { type: 'image/png' });
}

export function formatHfError(
  err: unknown,
  fallback: string
): { status: number; message: string } {
  let rawMessage = fallback;
  if (err instanceof Error && err.message.trim()) {
    rawMessage = err.message.trim();
  } else if (err && typeof err === 'object') {
    const rec = err as { message?: unknown; title?: unknown; detail?: unknown };
    if (typeof rec.message === 'string' && rec.message.trim()) {
      rawMessage = rec.message.trim();
    } else if (typeof rec.detail === 'string' && rec.detail.trim()) {
      rawMessage = rec.detail.trim();
    }
  }

  const lower = rawMessage.toLowerCase();
  if (lower.includes('quota') || lower.includes('zerogpu') || lower.includes('exceeded')) {
    return {
      status: 429,
      message:
        'Free ZeroGPU quota reached — add a free HF_TOKEN from huggingface.co/settings/tokens to .env.local or retry shortly.',
    };
  }
  return { status: 502, message: rawMessage };
}

export async function runHfGarmentTryOn(
  modelPng: Buffer,
  productKey: string,
  mode: FalTryOnMode = 'balanced'
): Promise<{ buffer: Buffer; modelUsed: string }> {
  const product = await getStudioProductByKey(productKey);
  if (!product) throw new Error(`Unknown product: ${productKey}`);

  const garmentPng = await prepareGarmentPng(productKey);
  const modelHandle = handle_file(buildBlob(modelPng));
  const garmentHandle = handle_file(buildBlob(garmentPng));
  const opts = getHfClientOptions();

  try {
    const client = await Client.connect(HF_SPACES.vtonPrimary, opts);
    const result = await client.predict('/leffa_predict_vt', {
      src_image_path: modelHandle,
      ref_image_path: garmentHandle,
      ref_acceleration: mode === 'performance',
      step: mode === 'performance' ? 20 : mode === 'quality' ? 40 : 30,
      scale: 2.5,
      seed: 42,
      vt_model_type: product.cat === 'k' ? 'dress_code' : 'viton_hd',
      vt_garment_type: product.cat === 'k' ? 'lower_body' : 'upper_body',
      vt_repaint: false,
    });

    const dataArr = Array.isArray(result.data) ? result.data : [];
    const spaceRoot = client.config?.root ?? 'https://franciszzj-leffa.hf.space';
    const outUrl = resolveSpaceFileUrl(dataArr[0], spaceRoot);
    if (!outUrl) {
      throw new Error('Leffa Space did not return an output image URL');
    }
    const rawBuf = await fetchSpaceBinary(outUrl);
    return {
      buffer: await sharp(rawBuf).png().toBuffer(),
      modelUsed: HF_SPACES.vtonPrimary,
    };
  } catch (primaryErr) {
    // Fallback to IDM-VTON for Tops if Leffa is busy/errored
    if (product.cat === 't') {
      const idmClient = await Client.connect(HF_SPACES.vtonFallback, opts);
      const idmSteps = mode === 'performance' ? 20 : mode === 'quality' ? 35 : 30;
      const result = await idmClient.predict('/tryon', [
        {
          background: handle_file(buildBlob(modelPng)),
          layers: [],
          composite: null,
        },
        handle_file(buildBlob(garmentPng)),
        product.name,
        true,
        false,
        idmSteps,
        42,
      ]);

      const dataArr = Array.isArray(result.data) ? result.data : [];
      const spaceRoot = idmClient.config?.root ?? 'https://yisol-idm-vton.hf.space';
      const outUrl = resolveSpaceFileUrl(dataArr[0], spaceRoot);
      if (!outUrl) {
        throw new Error('IDM-VTON fallback did not return an output image URL');
      }
      const rawBuf = await fetchSpaceBinary(outUrl);
      return {
        buffer: await sharp(rawBuf).png().toBuffer(),
        modelUsed: HF_SPACES.vtonFallback,
      };
    }

    throw primaryErr;
  }
}

export async function runHfMultiViewSheet(
  imageBuffer: Buffer
): Promise<{ sheetPng: Buffer; modelUsed: string }> {
  const cleanPng = await sharp(imageBuffer)
    .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#FFFFFF' })
    .png()
    .toBuffer();

  const opts = getHfClientOptions();
  const client = await Client.connect(HF_SPACES.spin3dPrimary, opts);
  const spaceRoot = client.config?.root ?? 'https://tencentarc-instantmesh.hf.space';
  const prep = await client.predict('/preprocess', {
    input_image: handle_file(buildBlob(cleanPng)),
    do_remove_background: true,
  });
  const prepArr = Array.isArray(prep.data) ? prep.data : [];
  const prepImg = prepArr[0] ?? handle_file(buildBlob(cleanPng));

  const mvRes = await client.predict('/generate_mvs', {
    input_image: prepImg,
    sample_steps: 45,
    sample_seed: 42,
  });
  const mvArr = Array.isArray(mvRes.data) ? mvRes.data : [];
  const mvUrl = resolveSpaceFileUrl(mvArr[0], spaceRoot);
  if (!mvUrl) {
    throw new Error('InstantMesh Space did not return a multi-view sheet');
  }
  const rawBuf = await fetchSpaceBinary(mvUrl);
  return {
    sheetPng: await sharp(rawBuf).png().toBuffer(),
    modelUsed: `${HF_SPACES.spin3dPrimary}:mvs`,
  };
}

export async function runHfImageTo3DGlb(
  imageBuffer: Buffer
): Promise<{ buffer: Buffer; modelUsed: string }> {
  const cleanPng = await sharp(imageBuffer)
    .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#FFFFFF' })
    .png()
    .toBuffer();

  const opts = getHfClientOptions();

  try {
    const client = await Client.connect(HF_SPACES.spin3dPrimary, opts);
    const spaceRoot = client.config?.root ?? 'https://tencentarc-instantmesh.hf.space';
    const prep = await client.predict('/preprocess', {
      input_image: handle_file(buildBlob(cleanPng)),
      do_remove_background: true,
    });
    const prepArr = Array.isArray(prep.data) ? prep.data : [];
    const prepImg = prepArr[0] ?? handle_file(buildBlob(cleanPng));

    await client.predict('/generate_mvs', {
      input_image: prepImg,
      sample_steps: 45,
      sample_seed: 42,
    });

    const meshRes = await client.predict('/make3d', {});
    const dataArr = Array.isArray(meshRes.data) ? meshRes.data : [];
    const glbUrl =
      resolveSpaceFileUrl(dataArr[1], spaceRoot) ??
      resolveSpaceFileUrl(dataArr[0], spaceRoot);
    if (!glbUrl) {
      throw new Error('InstantMesh Space did not return a .glb model');
    }
    return {
      buffer: await fetchSpaceBinary(glbUrl),
      modelUsed: HF_SPACES.spin3dPrimary,
    };
  } catch {
    const client = await Client.connect(HF_SPACES.spin3dFallback, opts);
    const result = await client.predict('/shape_generation', {
      image: handle_file(buildBlob(cleanPng)),
      mv_image_front: null,
      mv_image_back: null,
      mv_image_left: null,
      mv_image_right: null,
      steps: 25,
      guidance_scale: 5,
      seed: 1234,
      octree_resolution: 256,
      check_box_rembg: true,
      num_chunks: 8000,
      randomize_seed: false,
    });

    const dataArr = Array.isArray(result.data) ? result.data : [];
    const spaceRoot = client.config?.root ?? 'https://tencent-hunyuan3d-2-1.hf.space';
    const glbUrl = resolveSpaceFileUrl(dataArr[0], spaceRoot);
    if (!glbUrl) {
      throw new Error('Hunyuan3D-2.1 shape fallback did not return a .glb URL');
    }
    return {
      buffer: await fetchSpaceBinary(glbUrl),
      modelUsed: `${HF_SPACES.spin3dFallback}:shape`,
    };
  }
}
