import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin-auth';
import {
  getHomePageConfig,
  resetHomePageConfig,
  saveHomePageConfig,
} from '@/lib/homepage-store';
import { readBaseUpdatedAt, StaleSaveError } from '@/lib/stale-save-error';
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
    const body = (await req.json()) as Partial<HomePageConfig> & { baseUpdatedAt?: unknown };
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'INVALID_PAYLOAD', message: 'Expected a JSON configuration object.' },
        { status: 400, headers: NO_STORE }
      );
    }

    const { baseUpdatedAt, ...input } = body;
    const base = readBaseUpdatedAt(baseUpdatedAt, input.updatedAt);
    if (!base) {
      return NextResponse.json(
        {
          error: 'INVALID_PAYLOAD',
          message: 'Reload the page before saving: the version being edited was not sent.',
        },
        { status: 400, headers: NO_STORE }
      );
    }

    // Reply with what was written: a second read could hold a newer edit and hide a conflict.
    const saved = await saveHomePageConfig(input, auth.admin.email || auth.admin.uid, {
      baseUpdatedAt: base,
    });
    revalidatePath('/');
    return NextResponse.json(saved, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof StaleSaveError) {
      return NextResponse.json(
        { error: err.code, message: err.message },
        { status: 409, headers: NO_STORE }
      );
    }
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
