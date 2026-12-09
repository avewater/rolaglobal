import { OS_TABLES, createRecord, deleteRecord, getRecord, list, listAll, updateRecord } from '@/lib/os-airtable';
import { Refuse, clip, isRec, pick, readEvent, readPartner, route, safeUrl, uid } from '@/lib/os-studio';
import { CAMPUS_PERMISSION, CHECKLIST_TEMPLATE, EVENT_STATUSES, EVENT_TYPES, type CheckItem, type OsEvent } from '@/lib/os-roles';

export const dynamic = 'force-dynamic';

// RSVP counts only. Names and emails stay in Airtable, out of the interns' view.
async function rsvpSummary() {
  const rows = await listAll(OS_TABLES.rsvps, { fields: ['available_thursdays', 'time_window', 'status'], max: 5000 });
  const byDate: Record<string, number> = {};
  const byTime: Record<string, number> = {};
  for (const r of rows) {
    for (const d of list(r.fields.available_thursdays)) byDate[d] = (byDate[d] ?? 0) + 1;
    for (const t of list(r.fields.time_window)) byTime[t] = (byTime[t] ?? 0) + 1;
  }
  return { total: rows.length, byDate, byTime };
}

export const GET = route('events', async () => {
  const [rows, rsvps] = await Promise.all([listAll(OS_TABLES.events, { max: 2000 }), rsvpSummary().catch(() => null)]);
  const partners = await listAll(OS_TABLES.partners, { max: 2000 }).catch(() => []);
  return { events: rows.map(readEvent), rsvps, partners: partners.map(readPartner).sort((a, b) => a.name.localeCompare(b.name)) };
});

const inPerson = (type: string) => type !== 'Webinar';
function checklistFor(type: string, filmed: boolean): CheckItem[] {
  const t = [...CHECKLIST_TEMPLATE.base, ...(inPerson(type) ? CHECKLIST_TEMPLATE.campus : []), ...(filmed ? CHECKLIST_TEMPLATE.filmed : [])];
  return t.sort((a, b) => a.due_offset - b.due_offset).map((c) => ({ ...c, id: uid(), done: false }));
}

const iso = (v: unknown) => {
  const s = clip(v, 40);
  return s && !isNaN(new Date(s).getTime()) ? s : '';
};
const n = (v: unknown) => Math.max(0, Math.min(100000, Math.round(Number(v) || 0)));

function editable(b: Record<string, unknown>) {
  const f: Record<string, unknown> = {};
  if ('name' in b) f.name = clip(b.name, 200) || 'Untitled event';
  if ('type' in b) f.type = pick(b.type, EVENT_TYPES, 'Webinar');
  if ('status' in b) f.status = pick(b.status, EVENT_STATUSES, 'Planning');
  if ('starts_at' in b) f.starts_at = iso(b.starts_at);
  if ('ends_at' in b) f.ends_at = iso(b.ends_at);
  for (const k of ['campus', 'location', 'speaker', 'educator'] as const) if (k in b) f[k] = clip(b[k], 200);
  if ('join_link' in b) f.join_link = safeUrl(b.join_link) || null;
  if ('filmed' in b) f.filmed = b.filmed === true;
  if ('campus_permission' in b) f.campus_permission = b.campus_permission ? pick(b.campus_permission, CAMPUS_PERMISSION, 'Not needed') : null;
  for (const k of ['releases', 'rsvp_goal', 'headcount', 'sports_count', 'schools_count'] as const) if (k in b) f[k] = n(b[k]);
  if ('counts_workshop_rsvps' in b) f.counts_workshop_rsvps = b.counts_workshop_rsvps === true;
  if ('top_questions' in b) f.top_questions = clip(b.top_questions, 6000);
  if ('notes' in b) f.notes = clip(b.notes, 20000);
  if ('handoff' in b) f.handoff = clip(b.handoff, 20000);
  if ('recap' in b) f.recap = clip(b.recap, 20000);
  return f;
}

export const POST = route('events', async (user, req) => {
  const b = await req.json();

  if (b.action === 'create') {
    const fields = editable(b.fields ?? {});
    const type = String(fields.type ?? 'Webinar');
    const rec = await createRecord(OS_TABLES.events, {
      name: 'Untitled event',
      status: 'Planning',
      type,
      rsvp_goal: 25,
      ...fields,
      checklist: JSON.stringify(checklistFor(type, fields.filmed === true)),
      owner_rec: user.id,
      owner_name: user.name,
      created_by: user.name,
    });
    return { event: readEvent(rec) };
  }

  const row = isRec(b.id) ? await getRecord(OS_TABLES.events, b.id) : null;
  if (!row) throw new Refuse('That event was not found.', 404);
  const ev: OsEvent = readEvent(row);
  const saveList = async (items: CheckItem[]) => ({ event: readEvent(await updateRecord(OS_TABLES.events, ev.id, { checklist: JSON.stringify(items.slice(0, 80)) })) });

  if (b.action === 'update') {
    const fields = editable(b.fields ?? {});
    // Switching to an in-person event adds the campus steps once.
    if (fields.type && inPerson(String(fields.type)) && !ev.checklist.some((c) => /food ordered/i.test(c.text))) {
      const base = fields.checklist ? (JSON.parse(String(fields.checklist)) as CheckItem[]) : ev.checklist;
      fields.checklist = JSON.stringify([...base, ...CHECKLIST_TEMPLATE.campus.map((c) => ({ ...c, id: uid(), done: false }))].sort((a, z) => a.due_offset - z.due_offset));
    }
    // Turning filming on adds the filming steps once.
    if (fields.filmed === true && !ev.filmed && !ev.checklist.some((c) => /release form/i.test(c.text)))
      fields.checklist = JSON.stringify([...(fields.checklist ? (JSON.parse(String(fields.checklist)) as CheckItem[]) : ev.checklist), ...CHECKLIST_TEMPLATE.filmed.map((c) => ({ ...c, id: uid(), done: false }))].sort((a, z) => a.due_offset - z.due_offset));
    return { event: readEvent(await updateRecord(OS_TABLES.events, ev.id, fields)) };
  }
  if (b.action === 'check')
    return saveList(ev.checklist.map((c) => (c.id === b.item ? { ...c, done: b.done === true, done_by: b.done === true ? user.name : undefined } : c)));
  if (b.action === 'item_update')
    return saveList(
      ev.checklist.map((c) =>
        c.id === b.item
          ? { ...c, ...('text' in b ? { text: clip(b.text, 200) || c.text } : {}), ...('owner' in b ? { owner: clip(b.owner, 80) } : {}), ...('due_offset' in b ? { due_offset: Math.max(-120, Math.min(60, Math.round(Number(b.due_offset) || 0))) } : {}) }
          : c,
      ),
    );
  if (b.action === 'add_item') {
    const text = clip(b.text, 200);
    if (!text) throw new Refuse('Write the step first.');
    return saveList([...ev.checklist, { id: uid(), text, done: false, owner: clip(b.owner, 80), due_offset: Math.round(Number(b.due_offset) || 0) }].sort((a, z) => a.due_offset - z.due_offset));
  }
  // Student orgs on this event, from the shared Partners directory.
  if (b.action === 'set_partners') {
    const ids = (Array.isArray(b.ids) ? b.ids : []).filter(isRec).slice(0, 30);
    return { event: readEvent(await updateRecord(OS_TABLES.events, ev.id, { partners: JSON.stringify([...new Set(ids)]) })) };
  }
  // RSVP check-ins leading up to the event: one count per day, so the trend shows whether promotion is working.
  if (b.action === 'log_rsvp') {
    const count = n(b.count);
    const date = new Date().toISOString().slice(0, 10);
    const log = [...ev.rsvp_log.filter((x) => x.date !== date), { date, count }].sort((a, z) => a.date.localeCompare(z.date)).slice(-120);
    return { event: readEvent(await updateRecord(OS_TABLES.events, ev.id, { rsvp_log: JSON.stringify(log) })) };
  }
  if (b.action === 'remove_item') return saveList(ev.checklist.filter((c) => c.id !== b.item));

  // Reuse a past event as a template: same setup, fresh checklist, no date or stats.
  if (b.action === 'duplicate') {
    const rec = await createRecord(OS_TABLES.events, {
      name: `${ev.name} (copy)`.slice(0, 200),
      type: ev.type,
      status: 'Planning',
      campus: ev.campus,
      location: ev.location,
      ...(ev.join_link ? { join_link: ev.join_link } : {}),
      speaker: ev.speaker,
      educator: ev.educator,
      filmed: ev.filmed,
      rsvp_goal: ev.rsvp_goal,
      counts_workshop_rsvps: ev.counts_workshop_rsvps,
      partners: JSON.stringify(ev.partners),
      ...(ev.recap ? { notes: `From last time (${ev.name}): ${ev.recap}`.slice(0, 20000) } : {}),
      checklist: JSON.stringify(ev.checklist.map((c) => ({ ...c, id: uid(), done: false, done_by: undefined }))),
      owner_rec: user.id,
      owner_name: user.name,
      created_by: user.name,
    });
    return { event: readEvent(rec) };
  }
  if (b.action === 'delete') {
    if (user.role !== 'Admin' && ev.owner_rec !== user.id) throw new Refuse('Only the event’s owner or an admin can delete it.', 403);
    await deleteRecord(OS_TABLES.events, ev.id);
    return { ok: true };
  }
  throw new Refuse('Unknown action.');
});
