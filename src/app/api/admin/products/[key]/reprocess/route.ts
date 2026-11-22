import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin-auth';
import { getStudioProductByKey } from '@/lib/studio-store';
import { enqueueProductProcessing } from '@/lib/studio-worker';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: Request,
  context: { params: Promise<{ key: string }> }
) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  const { key } = await context.params;
  const existing = await getStudioProductByKey(key);
  if (!existing) {
    return NextResponse.json({ error: 'NOT_FOUND', message: 'Product not found' }, { status: 404 });
  }

  let body: {
    generateSpinFrames?: boolean;
    aiMultiView?: boolean;
    generateGlb?: boolean;
    clearOverrides?: boolean;
  } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    body = {};
  }

  const job = await enqueueProductProcessing(key, body);
  const updated = await getStudioProductByKey(key);
  return NextResponse.json({ product: updated, job }, { status: 202 });
}
