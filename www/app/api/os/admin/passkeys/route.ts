import { NextRequest, NextResponse } from 'next/server';
import { OS_TABLES, getRecord, listAll, str, updateRecord } from '@/lib/os-airtable';
import { getUser } from '@/lib/os-session';
import { uniqueStarterPasskey } from '@/lib/os-passkey';

export const dynamic = 'force-dynamic';

// Admin only. GET lists the team with sign-in status (never the passkeys themselves).
// POST { rep } issues a starter passkey, switches the person on, and returns the passkey once so the admin can hand it over.
export async function GET(req: NextRequest) {
  const user = await getUser(req);
  if (!user || user.role !== 'Admin') return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  const rows = await listAll(OS_TABLES.reps, { fields: ['rep_name', 'os_role', 'active', 'os_passkey', 'passkey_starter', 'profile_title'], max: 200 });
  const team = rows
    .map((r) => ({
      id: r.id,
      name: str(r.fields.rep_name),
      title: str(r.fields.profile_title),
      role: str(r.fields.os_role),
      active: r.fields.active === true,
      hasPasskey: Boolean(str(r.fields.os_passkey)),
      starter: r.fields.passkey_starter === true,
    }))
    .filter((r) => r.name)
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  return NextResponse.json({ team });
}

export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user || user.role !== 'Admin') return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  let b: any;
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: 'Bad request.' }, { status: 400 });
  }
  const id = typeof b?.rep === 'string' && /^rec[A-Za-z0-9]{14}$/.test(b.rep) ? b.rep : '';
  const row = id ? await getRecord(OS_TABLES.reps, id) : null;
  if (!row) return NextResponse.json({ error: 'Teammate not found.' }, { status: 404 });
  if (!str(row.fields.os_role)) return NextResponse.json({ error: 'Give them a role in Airtable first.' }, { status: 400 });
  try {
    const passkey = await uniqueStarterPasskey();
    await updateRecord(OS_TABLES.reps, id, { os_passkey: passkey, passkey_starter: true, active: true });
    return NextResponse.json({ ok: true, name: str(row.fields.rep_name), passkey });
  } catch (e) {
    console.error('starter passkey', e);
    return NextResponse.json({ error: 'Could not issue a passkey. Try again.' }, { status: 500 });
  }
}
