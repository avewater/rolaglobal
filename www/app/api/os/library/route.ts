import { OS_TABLES, createRecord, createRecords, deleteRecord, getRecord, listAll, updateRecord } from '@/lib/os-airtable';
import { discover, normUrl } from '@/lib/os-library';
import { Refuse, clip, isRec, pick, readLibrary, readStory, route, safeUrl } from '@/lib/os-studio';
import { BRANDS, LIBRARY_SOURCES, VIDEO_STATUSES } from '@/lib/os-roles';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export const GET = route('library', async () => {
  const rows = await listAll(OS_TABLES.library, { max: 3000 });
  return { items: rows.map(readLibrary) };
});

const brandFor = (source: string) => (source === 'ROLA Report' ? 'ROLA Report' : source === 'Law for Athletes' ? 'Law for Athletes' : 'nameimagelikeness.org');

export const POST = route('library', async (user, req) => {
  const b = await req.json();

  // Scan the three sites and return what is published but not attached yet.
  if (b.action === 'scan') {
    const [{ found, errors }, rows] = await Promise.all([discover(), listAll(OS_TABLES.library, { fields: ['url'], max: 3000 })]);
    const have = new Set(rows.map((r) => normUrl(String(r.fields.url ?? ''))));
    return { found: found.filter((f) => !have.has(normUrl(f.url))), errors };
  }

  if (b.action === 'attach') {
    const list = Array.isArray(b.items) ? b.items.slice(0, 200) : [];
    const rows = await listAll(OS_TABLES.library, { fields: ['url'], max: 3000 });
    const have = new Set(rows.map((r) => normUrl(String(r.fields.url ?? ''))));
    const fresh = list
      .map((a: Record<string, unknown>) => ({
        title: clip(a.title, 300) || 'Untitled article',
        url: safeUrl(a.url),
        source: pick(a.source, LIBRARY_SOURCES, 'nameimagelikeness.org'),
        published: clip(a.published, 20),
        summary: clip(a.summary, 2000),
        video_status: 'Not started',
        added_by: user.name,
      }))
      .filter((a: { url: string }) => a.url && !have.has(normUrl(a.url)) && have.add(normUrl(a.url)));
    const created = await createRecords(OS_TABLES.library, fresh);
    return { items: created.map(readLibrary) };
  }

  if (b.action === 'add') {
    const url = safeUrl(b.url);
    if (!url) throw new Refuse('Add a full link that starts with https://');
    const rec = await createRecord(OS_TABLES.library, {
      title: clip(b.title, 300) || url,
      url,
      source: pick(b.source, LIBRARY_SOURCES, 'nameimagelikeness.org'),
      video_status: 'Not started',
      added_by: user.name,
    });
    return { item: readLibrary(rec) };
  }

  const row = isRec(b.id) ? await getRecord(OS_TABLES.library, b.id) : null;
  if (!row) throw new Refuse('That article was not found.', 404);
  const item = readLibrary(row);

  if (b.action === 'update') {
    const f: Record<string, unknown> = {};
    if ('video_status' in b) f.video_status = pick(b.video_status, VIDEO_STATUSES, 'Not started');
    if ('tags' in b) f.tags = clip(b.tags, 300);
    if ('title' in b) f.title = clip(b.title, 300);
    return { item: readLibrary(await updateRecord(OS_TABLES.library, item.id, f)) };
  }

  // Turn an article into a story card on the board, linked both ways.
  if (b.action === 'to_story') {
    if (!user.perms.includes('stories')) throw new Refuse('You do not have the story board.', 403);
    const brand = brandFor(item.source);
    const story = await createRecord(OS_TABLES.stories, {
      title: `Video: ${item.title}`.slice(0, 200),
      stage: 'Idea',
      format: 'Video report',
      color: 'Blue',
      summary: item.summary,
      source_url: item.url,
      brands: (BRANDS as readonly string[]).includes(brand) ? [brand] : [],
      owner_rec: user.id,
      owner_name: user.name,
      created_by: user.name,
    });
    const updated = await updateRecord(OS_TABLES.library, item.id, { story_rec: story.id, video_status: item.video_status === 'Not started' ? 'Scripted' : item.video_status });
    return { item: readLibrary(updated), story: readStory(story) };
  }

  if (b.action === 'delete') {
    if (user.role !== 'Admin') throw new Refuse('Only an admin can remove articles from the library.', 403);
    await deleteRecord(OS_TABLES.library, item.id);
    return { ok: true };
  }
  throw new Refuse('Unknown action.');
});
