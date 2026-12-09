import { OS_TABLES, createRecord, deleteRecord, getRecord, listAll, updateRecord } from '@/lib/os-airtable';
import { Refuse, clip, isRec, readPartner, route } from '@/lib/os-studio';

export const dynamic = 'force-dynamic';

// The student org directory. Anyone with Events can read and edit it, so the relationship survives a handoff.
export const GET = route('events', async () => ({ partners: (await listAll(OS_TABLES.partners, { max: 2000 })).map(readPartner) }));

function fields(b: Record<string, unknown>) {
  const f: Record<string, unknown> = {};
  for (const k of ['name', 'campus', 'contact_name', 'contact_role', 'instagram'] as const) if (k in b) f[k] = clip(b[k], 200);
  if ('email' in b) {
    const e = clip(b.email, 200);
    if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Refuse('That email does not look right.');
    f.email = e || null;
  }
  if ('phone' in b) f.phone = clip(b.phone, 40) || null;
  if ('how_we_work' in b) f.how_we_work = clip(b.how_we_work, 4000);
  if ('notes' in b) f.notes = clip(b.notes, 8000);
  return f;
}

export const POST = route('events', async (user, req) => {
  const b = await req.json();
  if (b.action === 'create') {
    const f = fields(b.fields ?? {});
    if (!f.name) throw new Refuse('Give the organization a name.');
    return { partner: readPartner(await createRecord(OS_TABLES.partners, { ...f, created_by: user.name })) };
  }
  const row = isRec(b.id) ? await getRecord(OS_TABLES.partners, b.id) : null;
  if (!row) throw new Refuse('That organization was not found.', 404);
  if (b.action === 'update') return { partner: readPartner(await updateRecord(OS_TABLES.partners, row.id, fields(b.fields ?? {}))) };
  if (b.action === 'delete') {
    if (user.role !== 'Admin') throw new Refuse('Only an admin can remove an organization.', 403);
    await deleteRecord(OS_TABLES.partners, row.id);
    return { ok: true };
  }
  throw new Refuse('Unknown action.');
});
