import { OS_TABLES, getRecord, listAll, str, updateRecord } from '@/lib/os-airtable';
import { pushTo } from '@/lib/os-notify';
import { Refuse, clip, isRec, readStory, route } from '@/lib/os-studio';
import { cleanPlan, parseNotes, parsePlan, planProblems, templatePlan, type PlanNote, type StoryPlan } from '@/lib/os-plan';

export const dynamic = 'force-dynamic';

const nid = () => Math.random().toString(36).slice(2, 10);
const today = () => new Date().toISOString().slice(0, 10);

async function load(id: unknown) {
  const row = isRec(id) ? await getRecord(OS_TABLES.stories, id) : null;
  if (!row) throw new Refuse('That story was not found.', 404);
  return {
    row,
    plan: parsePlan(row.fields.plan) ?? templatePlan(),
    notes: parseNotes(row.fields.plan_notes),
    status: str(row.fields.plan_status) || 'Draft',
    started: !!str(row.fields.plan),
  };
}

const out = (row: { id: string; createdTime: string; fields: Record<string, unknown> }, plan: StoryPlan, notes: PlanNote[], status: string) => ({
  story: readStory(row),
  plan,
  notes,
  status,
  problems: planProblems(plan, notes),
});

// Best effort: a failed alert never blocks the save.
async function alert(ids: string[], title: string, body: string) {
  try {
    await pushTo(ids, { title, body, url: '/os#stories', tag: 'plan' });
  } catch (e) {
    console.error('plan alert', e);
  }
}
async function adminIds() {
  const reps = await listAll(OS_TABLES.reps, { fields: ['role', 'active'], max: 200 });
  return reps.filter((r) => r.fields.role === 'Admin' && r.fields.active === true).map((r) => r.id);
}

export const GET = route('stories', async (_user, req) => {
  const { row, plan, notes, status } = await load(req.nextUrl.searchParams.get('id'));
  return out(row, plan, notes, status);
});

export const POST = route('stories', async (user, req) => {
  const b = await req.json();
  const admin = user.role === 'Admin';
  const { row, plan, notes, status } = await load(b.id);
  const story = readStory(row);
  const save = async (fields: Record<string, unknown>, p = plan, n = notes, st = status) =>
    out(await updateRecord(OS_TABLES.stories, story.id, fields), p, n, st);

  if (b.action === 'save') {
    const next = cleanPlan(b.plan);
    // While Michael is reviewing, or once approved, only the shoot-day details and the checklist can change.
    const locked = status === 'Submitted' || status === 'Approved';
    const merged: StoryPlan = locked ? { ...plan, shoot: next.shoot, extras: next.extras, done: next.done } : next;
    return save({ plan: JSON.stringify(merged), ...(status ? {} : { plan_status: 'Draft' }) }, merged, notes, status || 'Draft');
  }

  if (b.action === 'submit') {
    if (status === 'Submitted') throw new Refuse('This plan is already with Michael for review.');
    if (status === 'Approved') throw new Refuse('This plan is already approved.');
    const problems = planProblems(plan, notes);
    if (problems.length) throw new Refuse(`Before sending: ${problems.join('; ')}.`);
    const res = await save({ plan_status: 'Submitted' }, plan, notes, 'Submitted');
    const ids = (await adminIds()).filter((x) => x !== user.id);
    await alert(ids, 'Story plan to review', `${user.name} sent "${story.title}" for review.`);
    return res;
  }

  if (b.action === 'review') {
    if (!admin) throw new Refuse('Only an admin approves story plans.', 403);
    if (status !== 'Submitted') throw new Refuse('This plan has not been sent for review.');
    const ok = b.decision === 'Approved';
    const text = clip(b.note, 2000);
    if (!ok && !text && !notes.some((n) => !n.resolved)) throw new Refuse('Leave a note on what to change, on a frame or on the whole plan.');
    const n = text ? [...notes, { id: nid(), frame: '', by: user.name, text, at: today(), resolved: ok }] : notes;
    const st = ok ? 'Approved' : 'Changes requested';
    const res = await save({ plan_status: st, plan_notes: JSON.stringify(n) }, plan, n, st);
    if (story.owner_rec && story.owner_rec !== user.id)
      await alert([story.owner_rec], ok ? 'Story plan approved' : 'Story plan: changes requested', `"${story.title}": ${ok ? 'approved, you can book the shoot.' : 'Michael left notes to fix.'}`);
    return res;
  }

  if (b.action === 'reopen') {
    if (!admin && story.owner_rec !== user.id) throw new Refuse('Only the story’s owner or an admin can reopen the plan.', 403);
    return save({ plan_status: 'Draft' }, plan, notes, 'Draft');
  }

  if (b.action === 'note') {
    const text = clip(b.text, 2000);
    if (!text) throw new Refuse('Write the note first.');
    const frame = typeof b.frame === 'string' && plan.frames.some((f) => f.id === b.frame) ? b.frame : '';
    const n = [...notes, { id: nid(), frame, by: user.name, text, at: today(), resolved: false }].slice(-200);
    return save({ plan_notes: JSON.stringify(n) }, plan, n);
  }

  if (b.action === 'resolve') {
    const target = notes.find((x) => x.id === b.note);
    if (!target) throw new Refuse('That note was not found.', 404);
    const n = notes.map((x) => (x.id === target.id ? { ...x, resolved: b.resolved !== false } : x));
    return save({ plan_notes: JSON.stringify(n) }, plan, n);
  }

  throw new Refuse('Unknown action.');
});
