import { NextRequest, NextResponse } from 'next/server';
import { OS_TABLES, formulaString, listAll, str, updateRecords } from '@/lib/os-airtable';
import { getUser } from '@/lib/os-session';
import { FORMER, isFormer } from '@/lib/os-roles';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// Admin only: move everything a former teammate owned or wrote over to the admin, so their name is gone from the data too.
// GET counts what is left; POST moves it.
const NAME_FIELDS: { table: keyof typeof OS_TABLES; fields: string[] }[] = [
  { table: 'contacts', fields: ['lead_owner'] },
  { table: 'accounts', fields: ['owner_name', 'created_by'] },
  { table: 'items', fields: ['assignee_name', 'created_by', 'done_by', 'review'] },
  { table: 'activity', fields: ['by'] },
];

async function scan(name: string) {
  const out: { table: keyof typeof OS_TABLES; id: string; fields: Record<string, string> }[] = [];
  for (const t of NAME_FIELDS) {
    const f = `OR(${t.fields.map((x) => `FIND(${formulaString(name.toLowerCase())}, LOWER({${x}}))`).join(',')})`;
    const rows = await listAll(OS_TABLES[t.table], { fields: t.fields, filterByFormula: f, max: 5000 });
    for (const r of rows) {
      const hit = Object.fromEntries(t.fields.filter((x) => isFormer(str(r.fields[x]))).map((x) => [x, str(r.fields[x])]));
      if (Object.keys(hit).length) out.push({ table: t.table, id: r.id, fields: hit });
    }
  }
  return out;
}

export async function GET(req: NextRequest) {
  const user = await getUser(req);
  if (!user || user.role !== 'Admin') return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  const left: Record<string, number> = {};
  for (const n of FORMER) left[n] = (await scan(n)).length;
  return NextResponse.json({ left });
}

export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user || user.role !== 'Admin') return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const name = FORMER.find((n) => n === b.name);
  if (!name) return NextResponse.json({ error: 'Unknown name.' }, { status: 400 });
  try {
    const hits = await scan(name);
    const by = new Map<string, { id: string; fields: Record<string, unknown> }[]>();
    for (const h of hits) {
      const fields: Record<string, unknown> = {};
      for (const k of Object.keys(h.fields)) {
        if (k === 'lead_owner') fields[k] = 'Michael';
        else if (k === 'review') fields[k] = 'Michael';
        else fields[k] = user.name;
      }
      if (h.table === 'accounts' && 'owner_name' in fields) fields.owner_rec = user.id;
      if (h.table === 'items' && 'assignee_name' in fields) fields.assignee_rec = user.id;
      by.set(h.table, [...(by.get(h.table) ?? []), { id: h.id, fields }]);
    }
    let moved = 0;
    for (const [table, rows] of by) moved += await updateRecords(OS_TABLES[table as keyof typeof OS_TABLES], rows);
    return NextResponse.json({ ok: true, moved });
  } catch (e) {
    console.error('former', e);
    return NextResponse.json({ error: 'Could not finish moving everything. Run it again; it picks up where it stopped.' }, { status: 500 });
  }
}
