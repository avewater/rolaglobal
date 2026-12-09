import 'server-only';
import webpush from 'web-push';
import { OS_TABLES, listAll, str } from './os-airtable';
import { chatConfigured, db, ready } from './os-chat';
import { isFormer } from './os-roles';

// Notifications: phone and desktop alerts (web push) and email.
// Push keys are created once and kept in the database, so no setup is needed for push.
// Email needs RESEND_API_KEY (and optionally NOTIFY_FROM) in Vercel; without it, email is skipped.

const g = globalThis as unknown as { rolaNotifyReady?: Promise<{ publicKey: string; privateKey: string }> };

export function notifyConfigured() {
  return chatConfigured();
}
export const emailReady = () => !!process.env.RESEND_API_KEY;

export function keys(): Promise<{ publicKey: string; privateKey: string }> {
  if (!g.rolaNotifyReady) {
    g.rolaNotifyReady = (async () => {
      await ready();
      const c = db();
      await c.query(`
        CREATE TABLE IF NOT EXISTS os_settings (key text PRIMARY KEY, value text NOT NULL);
        CREATE TABLE IF NOT EXISTS push_subs (
          endpoint text PRIMARY KEY,
          user_rec text NOT NULL,
          sub jsonb NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs (user_rec);
        CREATE TABLE IF NOT EXISTS notify_log (user_rec text NOT NULL, kind text NOT NULL, day text NOT NULL, at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_rec, kind, day));
      `);
      if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
      const got = await c.query(`SELECT value FROM os_settings WHERE key = 'vapid'`);
      if (got.rows[0]) return JSON.parse(got.rows[0].value);
      const k = webpush.generateVAPIDKeys();
      await c.query(`INSERT INTO os_settings (key, value) VALUES ('vapid', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify(k)]);
      const again = await c.query(`SELECT value FROM os_settings WHERE key = 'vapid'`);
      return JSON.parse(again.rows[0].value);
    })().catch((e) => {
      g.rolaNotifyReady = undefined;
      throw e;
    });
  }
  return g.rolaNotifyReady;
}

export type Alert = { title: string; body: string; url?: string; tag?: string };

export async function pushTo(userIds: string[], a: Alert): Promise<Set<string>> {
  const reached = new Set<string>();
  if (!notifyConfigured() || !userIds.length) return reached;
  const k = await keys();
  webpush.setVapidDetails('mailto:hello@rolaglobal.com', k.publicKey, k.privateKey);
  const { rows } = await db().query(`SELECT endpoint, user_rec, sub FROM push_subs WHERE user_rec = ANY($1)`, [userIds]);
  await Promise.all(
    rows.map(async (r) => {
      try {
        await webpush.sendNotification(r.sub, JSON.stringify({ ...a, url: a.url ?? '/os' }), { TTL: 60 * 60 * 12 });
        reached.add(r.user_rec);
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db().query(`DELETE FROM push_subs WHERE endpoint = $1`, [r.endpoint]);
        else console.error('push', code);
      }
    }),
  );
  return reached;
}

// Work emails, from each person's profile in the OS.
export async function emails(userIds?: string[]): Promise<Map<string, { name: string; email: string }>> {
  const rows = await listAll(OS_TABLES.reps, { fields: ['rep_name', 'active', 'profile_email'], filterByFormula: '{active}' });
  const out = new Map<string, { name: string; email: string }>();
  for (const r of rows) {
    const name = str(r.fields.rep_name);
    const email = str(r.fields.profile_email);
    if (!email || isFormer(name) || (userIds && !userIds.includes(r.id))) continue;
    out.set(r.id, { name, email });
  }
  return out;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export async function sendEmail(to: string, subject: string, lines: string[], cta?: { label: string; url: string }) {
  if (!emailReady()) return false;
  const from = process.env.NOTIFY_FROM || 'ROLA OS <os@rolaglobal.com>';
  const html = `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.5;color:#0b1b2b;max-width:520px">
${lines.map((l) => `<p style="margin:0 0 10px">${esc(l)}</p>`).join('')}
${cta ? `<p style="margin:18px 0"><a href="${cta.url}" style="background:#0b1b2b;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600">${esc(cta.label)}</a></p>` : ''}
<p style="margin:24px 0 0;color:#5b6672;font-size:12px">ROLA OS. Change your alerts under Account in the OS.</p></div>`;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to, subject, html, text: [...lines, cta ? `${cta.label}: ${cta.url}` : ''].join('\n\n') }),
  });
  if (!res.ok) console.error('email', res.status, (await res.text().catch(() => '')).slice(0, 200));
  return res.ok;
}

// Once per person per kind per day (or per window), so nobody is flooded.
export async function once(userRec: string, kind: string, day: string) {
  const r = await db().query(`INSERT INTO notify_log (user_rec, kind, day) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING user_rec`, [userRec, kind, day]);
  return r.rowCount === 1;
}

export const siteUrl = () => process.env.OS_PUBLIC_URL || 'https://www.rolaglobal.com';

// Chat: alert the other person in a direct message, and anyone @mentioned. Phone first; email only for people
// with no phone alerts set up, at most one email per person every 30 minutes.
export async function chatAlert(opts: { author: { id: string; name: string }; channel: { id: string; name: string; kind: string; members: string[] }; body: string; mentions: string[] }) {
  try {
    const { author, channel, body, mentions } = opts;
    let to = new Set<string>(channel.kind === 'dm' ? channel.members : mentions.filter((m) => m !== '*'));
    if (mentions.includes('*')) {
      if (channel.members.length) channel.members.forEach((m) => to.add(m));
      else {
        const all = await listAll(OS_TABLES.reps, { fields: ['rep_name', 'active'], filterByFormula: '{active}' });
        all.filter((r) => !isFormer(str(r.fields.rep_name))).forEach((r) => to.add(r.id));
      }
    }
    to.delete(author.id);
    if (!to.size) return;
    const where = channel.kind === 'dm' ? '' : ` in #${channel.name}`;
    const text = body.length > 140 ? `${body.slice(0, 137)}...` : body;
    const reached = await pushTo([...to], { title: `${author.name}${where}`, body: text, url: '/os#chat', tag: `chat-${channel.id}` });
    const rest = [...to].filter((id) => !reached.has(id));
    if (!rest.length || !emailReady()) return;
    const now = new Date();
    const window = `${now.toISOString().slice(0, 13)}${now.getUTCMinutes() < 30 ? 'a' : 'b'}`; // 30-minute buckets
    const mail = await emails(rest);
    for (const [id, p] of mail) {
      if (!(await once(id, 'chat-email', window))) continue;
      await sendEmail(p.email, `${author.name} messaged you${where}`, [`${author.name}${where}:`, text], { label: 'Reply in ROLA OS', url: `${siteUrl()}/os#chat` });
    }
  } catch (e) {
    console.error('chatAlert', e);
  }
}
