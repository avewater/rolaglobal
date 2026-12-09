import { NextRequest, NextResponse } from 'next/server';
import { OS_TABLES, createRecord, getRecord, listAll, str, updateRecord } from '@/lib/os-airtable';
import { ROLES, TEAMS } from '@/lib/os-roles';
import { getUser } from '@/lib/os-session';
import { uniqueStarterPasskey } from '@/lib/os-passkey';

export const dynamic = 'force-dynamic';

// Admin only. GET lists the team with sign-in status (never the passkeys themselves).
// POST { rep } issues a starter passkey, switches the person on, and returns the passkey once so the admin can hand it over.
// POST { action: 'create' } adds a teammate, switched on right away so they appear in Messages, the Scorecard and task lists
// before their first sign-in. Nobody can sign in without a passkey, so being switched on is safe.
// POST { action: 'activate', rep } switches on someone added in Airtable without the active box ticked.
export async function GET(req: NextRequest) {
  const user = await getUser(req);
  if (!user || user.role !== 'Admin') return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  const rows = await listAll(OS_TABLES.reps, { fields: ['rep_name', 'os_role', 'active', 'os_passkey', 'passkey_starter', 'profile_title', 'os_team'], max: 200 });
  const team = rows
    .map((r) => ({
      id: r.id,
      name: str(r.fields.rep_name),
      title: str(r.fields.profile_title),
      role: str(r.fields.os_role),
      active: r.fields.active === true,
      hasPasskey: Boolean(str(r.fields.os_passkey)),
      starter: r.fields.passkey_starter === true,
      teams: Array.isArray(r.fields.os_team) ? (r.fields.os_team as string[]) : [],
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
  if (b?.action === 'create') {
    const name = typeof b.name === 'string' ? b.name.trim().slice(0, 120) : '';
    if (!name) return NextResponse.json({ error: 'Add their full name.' }, { status: 400 });
    const role = (ROLES as readonly string[]).includes(b.role) && b.role !== 'Admin' ? b.role : 'Facilitator';
    const teams = Array.isArray(b.teams) ? b.teams.filter((t: unknown) => (TEAMS as readonly string[]).includes(String(t))) : [];
    const reps = await listAll(OS_TABLES.reps, { fields: ['rep_name'], max: 200 });
    if (reps.some((r) => str(r.fields.rep_name).trim().toLowerCase() === name.toLowerCase())) return NextResponse.json({ error: `${name} is already on the team.` }, { status: 400 });
    const rec = await createRecord(OS_TABLES.reps, {
      rep_name: name,
      os_role: role,
      os_team: teams,
      profile_title: typeof b.title === 'string' ? b.title.trim().slice(0, 120) || null : null,
      active: true,
      created_by: user.name,
    });
    return NextResponse.json({ ok: true, id: rec.id, name });
  }
  if (b?.action === 'activate') {
    const rid = typeof b.rep === 'string' && /^rec[A-Za-z0-9]{14}$/.test(b.rep) ? b.rep : '';
    if (!rid) return NextResponse.json({ error: 'Teammate not found.' }, { status: 404 });
    await updateRecord(OS_TABLES.reps, rid, { active: true });
    return NextResponse.json({ ok: true });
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
