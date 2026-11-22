import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin-auth';
import { getLookCacheStats, listStudioJobs } from '@/lib/studio-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  try {
    const [jobs, lookCacheStats] = await Promise.all([
      listStudioJobs(40),
      getLookCacheStats(),
    ]);
    return NextResponse.json({ jobs, lookCacheStats });
  } catch (err) {
    return NextResponse.json(
      {
        error: 'JOBS_FETCH_FAILED',
        message: err instanceof Error ? err.message : 'Unable to fetch studio jobs',
      },
      { status: 500 }
    );
  }
}
