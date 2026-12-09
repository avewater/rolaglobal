import { NextRequest, NextResponse } from 'next/server';
import { getUser } from '@/lib/os-session';
import { db } from '@/lib/os-chat';
import { emailReady, keys, notifyConfigured, pushTo } from '@/lib/os-notify';

export const dynamic = 'force-dynamic';

// Turn phone or desktop alerts on or off for the signed-in person, and send a test.
export async function GET(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: 'signed_out' }, { status: 401 });
  if (!notifyConfigured()) return NextResponse.json({ ready: false, email: emailReady() });
  const k = await keys();
  const { rows } = await db().query(`SELECT count(*)::int AS n FROM push_subs WHERE user_rec = $1`, [user.id]);
  return NextResponse.json({ ready: true, publicKey: k.publicKey, devices: rows[0].n, email: emailReady(), hasEmail: !!user.profile.email });
}

export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: 'signed_out' }, { status: 401 });
  if (!notifyConfigured()) return NextResponse.json({ error: 'Alerts need the team database. It is set up in Vercel.' }, { status: 503 });
  await keys();
  const b = await req.json().catch(() => ({}));
  if (b.action === 'subscribe') {
    const sub = b.sub;
    if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth)
      return NextResponse.json({ error: 'This device did not give a valid subscription.' }, { status: 400 });
    await db().query(`INSERT INTO push_subs (endpoint, user_rec, sub) VALUES ($1, $2, $3) ON CONFLICT (endpoint) DO UPDATE SET user_rec = $2, sub = $3`, [sub.endpoint, user.id, sub]);
    return NextResponse.json({ ok: true });
  }
  if (b.action === 'unsubscribe') {
    if (typeof b.endpoint === 'string') await db().query(`DELETE FROM push_subs WHERE endpoint = $1 AND user_rec = $2`, [b.endpoint, user.id]);
    else await db().query(`DELETE FROM push_subs WHERE user_rec = $1`, [user.id]);
    return NextResponse.json({ ok: true });
  }
  if (b.action === 'test') {
    const reached = await pushTo([user.id], { title: 'ROLA OS', body: 'Alerts are on. You’ll get your morning to-do list and messages here.', url: '/os' });
    return NextResponse.json({ ok: reached.size > 0 });
  }
  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
}
