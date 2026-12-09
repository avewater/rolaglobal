import { NextRequest, NextResponse } from 'next/server';
import { OS_TABLES, getRecord, updateRecord } from '@/lib/os-airtable';
import { passkeyProblem, passkeyTaken } from '@/lib/os-passkey';
import { getUser } from '@/lib/os-session';

export const dynamic = 'force-dynamic';
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Change your own passkey. Needs the current one, so a borrowed, still-open session cannot lock someone out.
async function changePasskey(repId: string, b: any) {
  const current = typeof b.current === 'string' ? b.current.trim() : '';
  const next = typeof b.next === 'string' ? b.next : '';
  const row = await getRecord(OS_TABLES.reps, repId);
  if (!row || !current || row.fields.os_passkey !== current) {
    await pause(600);
    return bad('Your current passkey is not right.');
  }
  const problem = passkeyProblem(next);
  if (problem) return bad(problem);
  if (next === current) return bad('Pick a passkey different from your current one.');
  try {
    if (await passkeyTaken(next, repId)) return bad('Pick a different passkey.');
    await updateRecord(OS_TABLES.reps, repId, { os_passkey: next, passkey_starter: false });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('passkey', e);
    return bad('Could not save. Try again.', 500);
  }
}

// Each person edits only their own profile and passkey. Role and access stay with Michael in Airtable.
export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return bad('signed_out', 401);
  let b: any;
  try {
    b = await req.json();
  } catch {
    return bad('Bad request.');
  }
  if (b?.action === 'passkey') return changePasskey(user.id, b);
  const t = (v: unknown, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const name = t(b.name);
  if (!name) return bad('Your name is required.');
  const email = t(b.email);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad('That email does not look right.');
  const url = (v: unknown, label: string) => {
    let u = t(v, 300);
    if (!u) return null;
    if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
    try {
      const p = new URL(u);
      if (p.protocol !== 'https:' && p.protocol !== 'http:') throw new Error();
      return p.toString();
    } catch {
      throw new Error(`${label} link does not look right.`);
    }
  };
  // Social handles: store as typed, without a leading @ duplicated.
  const handle = (v: unknown) => t(v, 120).replace(/^@+/, '@') || null;
  try {
    const fields = {
      rep_name: name,
      profile_title: t(b.title) || null,
      profile_email: email || null,
      profile_phone: t(b.phone, 40) || null,
      profile_linkedin: url(b.linkedin, 'LinkedIn'),
      profile_website: url(b.website, 'Website'),
      profile_instagram: handle(b.instagram),
      profile_x: handle(b.x),
      profile_tiktok: handle(b.tiktok),
    };
    await updateRecord(OS_TABLES.reps, user.id, fields);
    const fresh = await getUser(req);
    return NextResponse.json({ ok: true, user: fresh });
  } catch (e) {
    if (e instanceof Error && e.message.endsWith('look right.')) return bad(e.message);
    console.error('profile', e);
    return bad('Could not save. Try again.', 500);
  }
}
