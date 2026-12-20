import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin-auth';
import {
  getHomePageConfig,
  resetHomePageConfig,
  saveHomePageConfig,
} from '@/lib/homepage-store';
import type { HomePageConfig } from '@/types/homepage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: Request) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  try {
    const config = await getHomePageConfig();
    return NextResponse.json({ config }, { headers: NO_STORE });
  } catch (err) {
    return NextResponse.json(
      {
        error: 'HOMEPAGE_LOAD_FAILED',
        message: err instanceof Error ? err.message : 'Unable to load Home Page settings.',
      },
      { status: 500, headers: NO_STORE }
    );
  }
}

export async function PUT(req: Request) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as Partial<HomePageConfig>;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'INVALID_PAYLOAD', message: 'Expected a JSON configuration object.' },
        { status: 400, headers: NO_STORE }
      );
    }

    await saveHomePageConfig(body, auth.admin.email || auth.admin.uid);
    revalidatePath('/');
    const config = await getHomePageConfig();
    return NextResponse.json({ config }, { headers: NO_STORE });
  } catch (err) {
    return NextResponse.json(
      {
        error: 'HOMEPAGE_SAVE_FAILED',
        message: err instanceof Error ? err.message : 'Unable to save Home Page settings.',
      },
      { status: 500, headers: NO_STORE }
    );
  }
}

export async function POST(req: Request) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) return auth.response;

  try {
    await resetHomePageConfig(auth.admin.email || auth.admin.uid);
    revalidatePath('/');
    const config = await getHomePageConfig();
    return NextResponse.json({ config }, { headers: NO_STORE });
  } catch (err) {
    return NextResponse.json(
      {
        error: 'HOMEPAGE_RESET_FAILED',
        message: err instanceof Error ? err.message : 'Unable to reset Home Page settings.',
      },
      { status: 500, headers: NO_STORE }
    );
  }
}
