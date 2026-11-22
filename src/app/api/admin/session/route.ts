import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json(
      { isAdmin: false, error: auth.code, message: auth.message },
      { status: auth.status }
    );
  }

  return NextResponse.json({
    isAdmin: true,
    uid: auth.admin.uid,
    email: auth.admin.email,
    name: auth.admin.name,
  });
}
