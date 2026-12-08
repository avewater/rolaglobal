import { OS_TABLES, createRecord, deleteRecord, getRecord, listAll, updateRecord } from '@/lib/os-airtable';
import { Refuse, clip, isRec, pick, picks, readStory, route, safeUrl } from '@/lib/os-studio';
import { BRANDS, FORMATS, STORY_COLORS, STORY_STAGES } from '@/lib/os-roles';

export const dynamic = 'force-dynamic';

export const GET = route('stories', async () => {
  const rows = await listAll(OS_TABLES.stories, { max: 2000 });
  return { stories: rows.map(readStory) };
});

// Fields anyone with the board can edit. Stage changes go through "move" so the approval gate holds.
function editable(b: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  if ('title' in b) out.title = clip(b.title, 200) || 'Untitled story';
  if ('summary' in b) out.summary = clip(b.summary, 8000);
  if ('brands' in b) out.brands = picks(b.brands, BRANDS);
  if ('format' in b) out.format = b.format ? pick(b.format, FORMATS, 'Video report') : null;
  if ('color' in b) out.color = pick(b.color, STORY_COLORS, 'Gold');
  if ('guest' in b) out.guest = clip(b.guest, 200);
  if ('source_url' in b) out.source_url = safeUrl(b.source_url) || null;
  if ('published_links' in b) out.published_links = clip(b.published_links, 4000);
  if ('due' in b) out.due = /^\d{4}-\d{2}-\d{2}$/.test(String(b.due)) ? b.due : null;
  if ('x' in b) out.x = Math.round(Number(b.x) || 0);
  if ('y' in b) out.y = Math.round(Number(b.y) || 0);
  return out;
}

export const POST = route('stories', async (user, req) => {
  const b = await req.json();
  const admin = user.role === 'Admin';

  if (b.action === 'create') {
    const rec = await createRecord(OS_TABLES.stories, {
      title: 'Untitled story',
      stage: pick(b.stage, STORY_STAGES, 'Idea'),
      color: 'Gold',
      ...editable(b.fields ?? {}),
      owner_rec: user.id,
      owner_name: user.name,
      created_by: user.name,
      ...(isRec(b.interview_rec) ? { interview_rec: b.interview_rec } : {}),
    });
    return { story: readStory(rec) };
  }

  const row = isRec(b.id) ? await getRecord(OS_TABLES.stories, b.id) : null;
  if (!row) throw new Refuse('That story was not found.', 404);
  const story = readStory(row);

  if (b.action === 'update') return { story: readStory(await updateRecord(OS_TABLES.stories, story.id, editable(b.fields ?? {}))) };

  if (b.action === 'move') {
    const stage = pick(b.stage, STORY_STAGES, story.stage as (typeof STORY_STAGES)[number]);
    if (stage === 'Published' && !story.guest_approved && story.guest)
      throw new Refuse('Log the guest’s approval before marking this story Published.');
    const fields: Record<string, unknown> = { stage };
    if ('x' in b) fields.x = Math.round(Number(b.x) || 0);
    if ('y' in b) fields.y = Math.round(Number(b.y) || 0);
    return { story: readStory(await updateRecord(OS_TABLES.stories, story.id, fields)) };
  }

  if (b.action === 'approve') {
    const on = b.approved === true;
    return {
      story: readStory(
        await updateRecord(OS_TABLES.stories, story.id, { guest_approved: on, guest_approved_on: on ? `${new Date().toISOString().slice(0, 10)} by ${user.name}` : '' }),
      ),
    };
  }

  if (b.action === 'claim') return { story: readStory(await updateRecord(OS_TABLES.stories, story.id, { owner_rec: user.id, owner_name: user.name })) };

  if (b.action === 'delete') {
    if (!admin && story.owner_rec !== user.id) throw new Refuse('Only the story’s owner or an admin can delete it.', 403);
    await deleteRecord(OS_TABLES.stories, story.id);
    return { ok: true };
  }
  throw new Refuse('Unknown action.');
});
