import { NextResponse } from 'next/server';
import {
  getUserProfileServer,
  sanitizeDeliveryAddress,
  sanitizeDeliveryPhone,
  updateUserDeliveryProfileServer,
} from '@/lib/firebase-admin';
import { getSessionFromRequest, isSameOriginRequest, sessionToAuthUser } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Return the signed-in user's saved delivery profile (name, email, phone, shippingAddress). */
export async function GET(req: Request) {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Sign in to view your delivery settings.' },
      { status: 401 }
    );
  }

  try {
    const baseUser = sessionToAuthUser(session);
    const profile = await getUserProfileServer({
      uid: session.uid,
      fallbackName: baseUser.name,
      fallbackEmail: baseUser.email,
      fallbackProvider: baseUser.provider,
      fallbackPhotoURL: baseUser.photoURL,
    });

    return NextResponse.json(
      {
        profile: {
          name: profile.name,
          email: profile.email,
          phone: profile.phone,
          shippingAddress: profile.shippingAddress,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[LINOX Profile] Failed to fetch profile:', err);
    return NextResponse.json(
      { error: 'PROFILE_LOAD_FAILED', message: 'Unable to load your profile right now.' },
      { status: 500 }
    );
  }
}

/** Update the signed-in user's saved delivery profile (name, phone, shippingAddress). */
export async function PUT(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { error: 'CSRF_ORIGIN_MISMATCH', message: 'Invalid request origin.' },
      { status: 403 }
    );
  }

  const session = await getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Sign in to save your delivery details.' },
      { status: 401 }
    );
  }

  try {
    const body = (await req.json()) as {
      name?: unknown;
      phone?: unknown;
      shippingAddress?: unknown;
    };

    let namePatch: string | undefined;
    if (body?.name !== undefined) {
      if (typeof body.name !== 'string' || body.name.trim().length < 2) {
        return NextResponse.json(
          { error: 'NAME_INVALID', message: 'Enter your full name (at least 2 characters).' },
          { status: 400 }
        );
      }
      namePatch = body.name.trim().slice(0, 100);
    }

    let phonePatch: string | null | undefined;
    if (body?.phone !== undefined) {
      if (body.phone === null || (typeof body.phone === 'string' && !body.phone.trim())) {
        phonePatch = null;
      } else {
        const cleaned = sanitizeDeliveryPhone(body.phone);
        if (!cleaned) {
          return NextResponse.json(
            {
              error: 'PHONE_INVALID',
              message: 'Enter a valid phone / call number for delivery (at least 7 digits).',
            },
            { status: 400 }
          );
        }
        phonePatch = cleaned;
      }
    }

    let addressPatch: string | null | undefined;
    if (body?.shippingAddress !== undefined) {
      if (
        body.shippingAddress === null ||
        (typeof body.shippingAddress === 'string' && !body.shippingAddress.trim())
      ) {
        addressPatch = null;
      } else {
        const cleaned = sanitizeDeliveryAddress(body.shippingAddress);
        if (!cleaned) {
          return NextResponse.json(
            {
              error: 'ADDRESS_INVALID',
              message: 'Enter your complete delivery address (street, area, city).',
            },
            { status: 400 }
          );
        }
        addressPatch = cleaned;
      }
    }

    const baseUser = sessionToAuthUser(session);
    const updated = await updateUserDeliveryProfileServer({
      uid: session.uid,
      email: baseUser.email,
      provider: baseUser.provider,
      photoURL: baseUser.photoURL,
      fallbackName: baseUser.name,
      name: namePatch,
      phone: phonePatch,
      shippingAddress: addressPatch,
    });

    return NextResponse.json(
      {
        ok: true,
        profile: {
          name: updated.name,
          email: updated.email,
          phone: updated.phone,
          shippingAddress: updated.shippingAddress,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[LINOX Profile] Failed to update profile:', err);
    return NextResponse.json(
      { error: 'PROFILE_UPDATE_FAILED', message: 'Unable to save your delivery details right now.' },
      { status: 500 }
    );
  }
}
