import { OS_TABLES, createRecord, deleteRecord, formulaString, getRecord, listAll, updateRecord } from '@/lib/os-airtable';
import { Refuse, clip, isRec, readNote, route } from '@/lib/os-studio';

export const dynamic = 'force-dynamic';

// Notes are private to their author unless shared. Shared notes are read-only to others.
export const GET = route('notes', async (user) => {
  const rows = await listAll(OS_TABLES.notes, { filterByFormula: `OR({owner_rec}=${formulaString(user.id)},{shared})`, max: 2000 });
  return { notes: rows.map(readNote) };
});

export const POST = route('notes', async (user, req) => {
  const b = await req.json();
  const now = new Date().toISOString();
  if (b.action === 'create') {
    const rec = await createRecord(OS_TABLES.notes, {
      title: clip(b.title, 200),
      body: clip(b.body, 90000),
      folder: clip(b.folder, 80),
      owner_rec: user.id,
      owner_name: user.name,
      updated_at: now,
      ...(isRec(b.story_rec) ? { story_rec: b.story_rec } : {}),
      ...(isRec(b.interview_rec) ? { interview_rec: b.interview_rec } : {}),
    });
    return { note: readNote(rec) };
  }
  const row = isRec(b.id) ? await getRecord(OS_TABLES.notes, b.id) : null;
  if (!row) throw new Refuse('That note was not found.', 404);
  const note = readNote(row);
  if (note.owner_rec !== user.id) throw new Refuse('Only the note’s author can change it.', 403);
  if (b.action === 'update') {
    const f: Record<string, unknown> = { updated_at: now };
    if ('title' in b) f.title = clip(b.title, 200);
    if ('body' in b) f.body = clip(b.body, 90000);
    if ('shared' in b) f.shared = b.shared === true;
    if ('pinned' in b) f.pinned = b.pinned === true;
    if ('folder' in b) f.folder = clip(b.folder, 80);
    return { note: readNote(await updateRecord(OS_TABLES.notes, note.id, f)) };
  }
  if (b.action === 'delete') {
    await deleteRecord(OS_TABLES.notes, note.id);
    return { ok: true };
  }
  throw new Refuse('Unknown action.');
});
