import { NextRequest, NextResponse } from 'next/server';
import { cookieOptions } from '@/lib/os-auth';
import { nilConfigured } from '@/lib/os-airtable';
import { can, getUser } from '@/lib/os-session';
import { WS_COOKIE, isWorkspace } from '@/lib/os-workspace';

export const dynamic = 'force-dynamic';

// Switches the signed-in person between the ROLA and NIL accounts.
// The cookie is only a preference: getUser() re-checks the permission on every request.
export async function POST(req: NextRequest) {
  const user = await getUser(req).catch(() => null);
  if (!user) return NextResponse.json({ error: 'signed_out' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const ws = body?.workspace;
  if (!isWorkspace(ws)) return NextResponse.json({ error: 'Unknown account.' }, { status: 400 });
  if (ws === 'nil' && !can(user, 'nil_workspace')) return NextResponse.json({ error: 'You do not have access to the NIL account.' }, { status: 403 });
  if (ws === 'nil' && !nilConfigured()) return NextResponse.json({ error: 'The NIL account is not set up yet.' }, { status: 409 });
  const res = NextResponse.json({ ok: true, workspace: ws });
  res.cookies.set(WS_COOKIE, ws, cookieOptions);
  return res;
}
