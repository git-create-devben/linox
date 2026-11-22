import { NextResponse } from 'next/server';
import { STUDIO_BUDGET_CAP_NGN } from '@/lib/money';
import { verifyAdminRequest } from '@/lib/admin-auth';
import { enqueuePrebakeLooks } from '@/lib/studio-worker';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  let body: { mode?: 'composite' | 'ai-tryon'; budgetCap?: number } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    body = {};
  }

  const job = await enqueuePrebakeLooks({
    mode: body.mode === 'ai-tryon' ? 'ai-tryon' : 'composite',
    budgetCap: typeof body.budgetCap === 'number' ? body.budgetCap : STUDIO_BUDGET_CAP_NGN,
  });

  return NextResponse.json({ job }, { status: 202 });
}
