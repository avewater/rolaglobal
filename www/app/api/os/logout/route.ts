import { NextResponse } from 'next/server';
import { COOKIE, cookieOptions } from '@/lib/os-auth';
import { WS_COOKIE } from '@/lib/os-workspace';

export const dynamic = 'force-dynamic';

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, '', { ...cookieOptions, maxAge: 0 });
  res.cookies.set(WS_COOKIE, '', { ...cookieOptions, maxAge: 0 });
  return res;
}
