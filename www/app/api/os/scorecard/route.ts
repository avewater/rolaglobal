import { NextRequest, NextResponse } from 'next/server';
import { OS_TABLES, list, listAll, str } from '@/lib/os-airtable';
import { getUser } from '@/lib/os-session';
import { readEvent, readStory } from '@/lib/os-studio';
import { QUARTER, effectivePerms, isFormer, isRole, ownerFor, storeOwner, type ScoreCard } from '@/lib/os-roles';

export const dynamic = 'force-dynamic';

// Quarter scorecards, counted from what people actually did in the OS. Everyone sees their own; an admin sees all.
// Targets match the intern program's quarter goals.
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

export async function GET(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: 'signed_out' }, { status: 401 });
  const today = new Date().toISOString().slice(0, 10);
  const start = QUARTER.start;
  const end = addDays(start, QUARTER.weeks * 7);
  const week = Math.max(0, Math.min(QUARTER.weeks, Math.ceil((Date.parse(today) - Date.parse(start) + 86_400_000) / (7 * 86_400_000))));
  try {
    const reps = (await listAll(OS_TABLES.reps, { fields: ['rep_name', 'active', 'os_role', 'os_grant', 'os_revoke', 'os_team'], filterByFormula: '{active}' }))
      .map((r) => ({ id: r.id, name: str(r.fields.rep_name), role: str(r.fields.os_role), teams: list(r.fields.os_team), perms: isRole(r.fields.os_role) ? effectivePerms(r.fields.os_role, list(r.fields.os_grant), list(r.fields.os_revoke), list(r.fields.os_team)) : [] }))
      .filter((r) => r.name && !isFormer(r.name))
      .filter((r) => user.role === 'Admin' || r.id === user.id);

    const needStories = reps.some((r) => r.teams.includes('Video Reporting'));
    const needEvents = reps.some((r) => r.teams.includes('Events'));
    const needComms = reps.some((r) => r.teams.includes('Outreach') || (!r.teams.length && r.perms.includes('edit_leads')));
    const [stories, events, touches, leads] = await Promise.all([
      needStories ? listAll(OS_TABLES.stories, { max: 3000 }).then((x) => x.map(readStory)) : [],
      needEvents ? listAll(OS_TABLES.events, { max: 2000 }).then((x) => x.map(readEvent)) : [],
      needComms ? listAll(OS_TABLES.items, { fields: ['touch', 'status', 'done_by', 'done_at', 'due_date', 'review'], filterByFormula: `AND({touch} > 0, IS_AFTER(CREATED_TIME(), '${addDays(start, -30)}'))`, max: 20000 }) : [],
      needComms ? listAll(OS_TABLES.contacts, { fields: ['lead_owner', 'pipeline_stage', 'next_action_due'], filterByFormula: `{pipeline_stage} = 'Replied'`, max: 5000 }) : [],
    ]);

    const cards: ScoreCard[] = [];
    for (const r of reps) {
      if (r.teams.includes('Video Reporting')) {
        const mine = stories.filter((s) => s.owner_rec === r.id);
        const pub = (f: string) => mine.filter((s) => s.format === f && s.stage === 'Published').length;
        cards.push({
          id: `${r.id}:rep`,
          name: r.name,
          track: 'Reporter',
          lines: [
            { key: 'features', label: 'Features published', actual: pub('Article'), target: 10 },
            { key: 'videos', label: 'Videos or segments published', actual: pub('Video report'), target: 5, note: `${mine.filter((s) => s.video_review === 'Submitted').length} in review` },
            { key: 'clip', label: 'Program experience clip', actual: pub('Clip'), target: 1 },
          ],
        });
      }
      if (r.teams.includes('Events')) {
        const mine = events.filter((e) => e.owner_rec === r.id && e.status === 'Done' && (e.starts_at || '').slice(0, 10) >= start && (e.starts_at || '').slice(0, 10) < end);
        const att = mine.reduce((n, e) => n + e.headcount, 0);
        cards.push({
          id: `${r.id}:events`,
          name: r.name,
          track: 'Events',
          lines: [
            { key: 'webinars', label: 'Webinars held', actual: mine.filter((e) => e.type === 'Webinar').length, target: 12 },
            { key: 'lnl', label: 'Lunch and learns held', actual: mine.filter((e) => e.type === 'Lunch and learn').length, target: 6, note: '3 per school, 2 schools' },
            { key: 'attendance', label: 'Total attendance', actual: att, target: 0, note: mine.length ? `${Math.round(att / mine.length)} per event` : undefined },
          ],
        });
      }
      if (r.teams.includes('Outreach') || (!r.teams.length && r.perms.includes('edit_leads'))) {
        const owner = storeOwner(ownerFor(r.name) || r.name.split(' ')[0]);
        const mineT = touches.filter((t) => str(t.fields.done_by) === r.name);
        const first = mineT.filter((t) => Number(t.fields.touch) === 1 && str(t.fields.status) === 'Sent' && str(t.fields.done_at).slice(0, 10) >= start).length;
        const follow = touches.filter((t) => Number(t.fields.touch) > 1 && str(t.fields.review) === 'Approved' && str(t.fields.due_date) && str(t.fields.due_date) < today && str(t.fields.due_date) >= start);
        const followSent = follow.filter((t) => str(t.fields.status) === 'Sent' && str(t.fields.done_by) === r.name).length;
        const followDue = follow.filter((t) => str(t.fields.status) === 'Sent' ? str(t.fields.done_by) === r.name : true).length;
        const missed = leads.filter((l) => str(l.fields.lead_owner) === owner && str(l.fields.next_action_due) && str(l.fields.next_action_due) < today).length;
        cards.push({
          id: `${r.id}:comms`,
          name: r.name,
          track: 'Outreach',
          lines: [
            r.role === 'Admin'
              ? { key: 'first', label: 'First touches logged', actual: first, target: 100 * QUARTER.weeks, note: 'goal 100 a week' }
              : { key: 'first', label: 'First touches logged', actual: first, target: 600, note: 'goal 50 a week' },
            { key: 'follow', label: 'Follow-ups sent on time', actual: followDue ? Math.round((followSent / followDue) * 100) : 100, target: 100, pct: true },
            { key: 'missed', label: 'Replies waiting too long', actual: missed, target: 0, note: missed ? 'answer these first' : 'none' },
          ],
        });
      }
    }
    return NextResponse.json({ quarter: { ...QUARTER, end, week }, cards });
  } catch (e) {
    console.error('scorecard', e);
    return NextResponse.json({ error: 'Could not load the scorecard.' }, { status: 500 });
  }
}
