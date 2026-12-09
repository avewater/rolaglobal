import { OS_TABLES, createRecord, deleteRecord, getRecord, listAll, num, str, updateRecord, type AirtableRecord } from '@/lib/os-airtable';
import { Refuse, clip, isRec, pick, route, safeUrl } from '@/lib/os-studio';
import { INVITE_CHANNELS, INVITE_MAX_TOUCHES, INVITE_SOURCES, INVITE_STATUSES, INVITE_TYPES, type Invite } from '@/lib/os-roles';

export const dynamic = 'force-dynamic';

// Athlete invite list for webinars and events (Events team).
// Promotion keeps going: up to 3 touches per event (invite, reminder, last call), always with an easy opt-out.
// The RSVP form is the opt-in: it records consent and 18+. A "yes, send me future events" reply counts too (status Opted in).
// Public contact details only, and every email or phone carries the page it came from.
// Do not invite clears contact details, so a minor's details never stay on file.
const TEXT = ['name', 'athlete_type', 'sport', 'team_or_school', 'headline', 'email', 'phone', 'instagram', 'linkedin_url', 'contact_source_url', 'source', 'status', 'invited_to', 'notes', 'added_by', 'added_on', 'last_touch', 'channel'] as const;
const STOP = ['Declined', 'Do not invite', 'RSVPed', 'Opted in'];
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const key = (s: string) => s.trim().toLowerCase();

function read(r: AirtableRecord, rsvp?: { emails: Set<string>; names: Set<string> }): Invite {
  const t = Object.fromEntries(TEXT.map((k) => [k, str(r.fields[k])])) as Record<(typeof TEXT)[number], string>;
  const rsvp_match = !!rsvp && ((!!t.email && rsvp.emails.has(key(t.email))) || rsvp.names.has(key(t.name)));
  return { id: r.id, ...t, touches: num(r.fields.touches), rsvp_match };
}

async function rsvpIndex() {
  const rows = await listAll(OS_TABLES.rsvps, { fields: ['full_name', 'email'], max: 5000 }).catch(() => []);
  return { emails: new Set(rows.map((r) => key(str(r.fields.email))).filter(Boolean)), names: new Set(rows.map((r) => key(str(r.fields.full_name))).filter(Boolean)) };
}

function fields(b: Record<string, unknown>, current?: Invite) {
  const f: Record<string, unknown> = {};
  for (const k of ['name', 'sport', 'team_or_school', 'headline', 'instagram', 'invited_to'] as const) if (k in b) f[k] = clip(b[k], 200);
  if ('athlete_type' in b) f.athlete_type = pick(b.athlete_type, INVITE_TYPES, 'Pro athlete');
  if ('source' in b) f.source = pick(b.source, INVITE_SOURCES, 'Other');
  if ('status' in b) f.status = pick(b.status, INVITE_STATUSES, 'To invite');
  if ('channel' in b) f.channel = b.channel ? pick(b.channel, INVITE_CHANNELS, 'LinkedIn') : null;
  if ('notes' in b) f.notes = clip(b.notes, 8000);
  if ('email' in b) {
    const e = clip(b.email, 200);
    if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Refuse('That email does not look right.');
    f.email = e || null;
  }
  if ('phone' in b) f.phone = clip(b.phone, 40) || null;
  if ('linkedin_url' in b) f.linkedin_url = safeUrl(b.linkedin_url) || null;
  if ('contact_source_url' in b) f.contact_source_url = safeUrl(b.contact_source_url) || null;
  const email = 'email' in f ? f.email : current?.email;
  const phone = 'phone' in f ? f.phone : current?.phone;
  const src = 'contact_source_url' in f ? f.contact_source_url : current?.contact_source_url;
  if ((email || phone) && !src) throw new Refuse('Add the public page where you found the email or phone (Contact source).');
  if (f.status === 'Do not invite') Object.assign(f, { email: null, phone: null });
  return f;
}

export const GET = route('events', async () => {
  const [rows, idx] = await Promise.all([listAll(OS_TABLES.invites, { max: 5000 }), rsvpIndex()]);
  return { invites: rows.map((r) => read(r, idx)).sort((a, b) => a.name.localeCompare(b.name)) };
});

export const POST = route('events', async (user, req) => {
  const b = await req.json();
  if (b.action === 'create') {
    const f = fields(b.fields ?? {});
    if (!f.name) throw new Refuse('Add their name.');
    return { invite: read(await createRecord(OS_TABLES.invites, { status: 'To invite', source: 'Other', ...f, added_by: user.name, added_on: today() })) };
  }
  const row = isRec(b.id) ? await getRecord(OS_TABLES.invites, b.id) : null;
  if (!row) throw new Refuse('That person was not found.', 404);
  const cur = read(row);
  if (b.action === 'update') return { invite: read(await updateRecord(OS_TABLES.invites, row.id, fields(b.fields ?? {}, cur))) };
  // Log one sequence touch for an event. A new event restarts the count at 1.
  if (b.action === 'touch') {
    if (STOP.includes(cur.status)) throw new Refuse(`${cur.name} is ${cur.status}. No more invites for them.`);
    const event = clip(b.event, 200);
    if (!event) throw new Refuse('Pick the event you invited them to.');
    const channel = pick(b.channel, INVITE_CHANNELS, 'LinkedIn');
    if (channel === 'Email' && !cur.email) throw new Refuse('There is no email on file for them.');
    const touches = event === cur.invited_to ? cur.touches + 1 : 1;
    if (touches > INVITE_MAX_TOUCHES) throw new Refuse(`Already sent ${INVITE_MAX_TOUCHES} touches for ${event}. Leave it there.`);
    return { invite: read(await updateRecord(OS_TABLES.invites, row.id, { status: 'Invited', invited_to: event, touches, last_touch: today(), channel })) };
  }
  if (b.action === 'delete') {
    if (user.role !== 'Admin') throw new Refuse('Only an admin can delete. Set the status to Do not invite instead.', 403);
    await deleteRecord(OS_TABLES.invites, row.id);
    return { ok: true };
  }
  throw new Refuse('Unknown action.');
});
