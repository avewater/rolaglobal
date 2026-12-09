import { NextRequest, NextResponse } from 'next/server';
import { OS_TABLES, listAll, str } from '@/lib/os-airtable';
import { readItem, ITEM_READ } from '@/lib/os-accounts';
import { readLead } from '@/lib/os-leads';
import { readEvent, readStory } from '@/lib/os-studio';
import { chatConfigured, db, ready } from '@/lib/os-chat';
import { emailReady, emails, once, pushTo, sendEmail, siteUrl } from '@/lib/os-notify';
import { CLOSED_STAGES, effectivePerms, isFormer, isRole, ownerFor, readOwner } from '@/lib/os-roles';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// Weekday mornings (Vercel cron): each person gets their to-do list for the day on their phone and by email.
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get('authorization');
  const fromCron = (req.headers.get('user-agent') || '').includes('vercel-cron');
  if (secret ? auth !== `Bearer ${secret}` : !fromCron) return NextResponse.json({ error: 'Not allowed.' }, { status: 401 });

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
  const reps = (await listAll(OS_TABLES.reps, { fields: ['rep_name', 'active', 'os_role', 'os_grant', 'os_revoke', 'os_team', 'profile_email'], filterByFormula: '{active}' }))
    .map((r) => ({ id: r.id, name: str(r.fields.rep_name), role: str(r.fields.os_role), perms: isRole(r.fields.os_role) ? effectivePerms(r.fields.os_role, [], [], []) : [], raw: r }))
    .filter((r) => r.name && !isFormer(r.name));

  const [items, leads, events, stories] = await Promise.all([
    listAll(OS_TABLES.items, { fields: ITEM_READ, filterByFormula: `AND({status} = 'Open', {due_date} != '', NOT(IS_AFTER({due_date}, '${today}')))`, max: 5000 }).then((x) => x.map(readItem)),
    listAll(OS_TABLES.contacts, { fields: ['name', 'pipeline_stage', 'lead_owner', 'next_action', 'next_action_due'], filterByFormula: `AND({next_action_due} != '', NOT(IS_AFTER({next_action_due}, '${today}')))`, max: 5000 }).then((x) => x.map((r) => readLead(r, false))),
    listAll(OS_TABLES.events, { max: 1000 }).then((x) => x.map(readEvent)),
    listAll(OS_TABLES.stories, { max: 3000 }).then((x) => x.map(readStory)),
  ]);
  let chatTasks: { task_owner: string; body: string }[] = [];
  if (chatConfigured()) {
    await ready();
    chatTasks = (await db().query(`SELECT task_owner, body FROM chat_messages WHERE task_owner IS NOT NULL AND NOT task_done AND NOT deleted`)).rows;
  }
  const mail = emailReady() ? await emails() : new Map();
  let sent = 0;

  for (const r of reps) {
    const first = r.name.split(' ')[0].toLowerCase();
    const mine = (o: string) => !!o && (o === r.name || o.toLowerCase() === first);
    const admin = r.role === 'Admin';
    const lines: string[] = [];
    for (const i of items) {
      if (i.kind === 'Entry' && i.assignee === r.id) lines.push(`${i.title}${i.due_date < today ? ' (overdue)' : ''}`);
      if (admin && i.kind === 'Message' && i.touch > 0 && i.review === 'Approved') lines.push(`Send LinkedIn touch ${i.touch} to ${i.to_name}`);
    }
    const owner = readOwner(ownerFor(r.name));
    for (const l of leads)
      if (owner && l.owner === owner && !CLOSED_STAGES.includes(l.stage) && !/^Touch [123]$|^Approved$/.test(l.stage)) lines.push(`${l.next_action || 'Follow up'}: ${l.name}`);
    for (const ev of events) {
      if (ev.status === 'Done' || ev.status === 'Canceled' || !ev.starts_at) continue;
      const day = ev.starts_at.slice(0, 10);
      if (day === today && (ev.owner_rec === r.id || admin)) lines.push(`Event today: ${ev.name}`);
      for (const c of ev.checklist) if (!c.done && (mine(c.owner) || (!c.owner && ev.owner_rec === r.id)) && addDays(day, c.due_offset) <= today) lines.push(`${c.text} (${ev.name})`);
    }
    for (const s of stories) {
      if (admin && s.video_review === 'Submitted') lines.push(`Review video: ${s.title}`);
      if (s.owner_rec === r.id && s.video_review === 'Changes requested') lines.push(`Fix video: ${s.title}`);
      if (s.owner_rec === r.id && s.due && s.due <= today && s.stage !== 'Published') lines.push(`Story due: ${s.title}`);
    }
    for (const t of chatTasks) if (t.task_owner === r.id) lines.push(t.body.slice(0, 90));
    if (!lines.length) continue;
    if (chatConfigured() && !(await once(r.id, 'morning', today))) continue;
    const top = lines.slice(0, 3).join(' · ');
    await pushTo([r.id], { title: `Good morning, ${r.name.split(' ')[0]}: ${lines.length} thing${lines.length === 1 ? '' : 's'} today`, body: top, url: '/os#home', tag: 'morning' });
    const m = mail.get(r.id);
    if (m) await sendEmail(m.email, `Your day in ROLA OS: ${lines.length} thing${lines.length === 1 ? '' : 's'}`, [`Good morning, ${r.name.split(' ')[0]}. Here's what's on your list today:`, ...lines.slice(0, 15).map((l) => `• ${l}`), ...(lines.length > 15 ? [`and ${lines.length - 15} more`] : [])], { label: 'Open your dashboard', url: `${siteUrl()}/os` });
    sent++;
  }
  return NextResponse.json({ ok: true, sent });
}
