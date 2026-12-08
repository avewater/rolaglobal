import { NextRequest } from 'next/server';
import { OS_TABLES, createRecord, deleteRecord, getRecord, listAll, str, updateRecord } from '@/lib/os-airtable';
import { Refuse, STYLE, askJson, clip, isRec, pick, readInterview, readStory, route, uid } from '@/lib/os-studio';
import { BRANDS, type Candidate } from '@/lib/os-roles';

export const dynamic = 'force-dynamic';
// Extraction reads a whole transcript and writes up to 100 candidates: give it room.
export const maxDuration = 300;

const MAX_TRANSCRIPT = 95000; // Airtable long text holds 100,000 characters.

// Zoom (.vtt), most AI note takers (.srt or .txt): keep who said what, drop cue numbers and timestamps.
function cleanTranscript(raw: string) {
  return raw
    .replace(/^﻿/, '')
    .replace(/^WEBVTT.*$/m, '')
    .split(/\r?\n/)
    .filter((l) => !/^\s*\d+\s*$/.test(l) && !/-->/.test(l) && !/^NOTE\b/.test(l))
    .map((l) => l.replace(/<\/?v[^>]*>/g, '').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const norm = (s: string) => s.toLowerCase().replace(/[“”"’‘']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const EXTRACT = `You are the story editor for ROLA's video reporting team. ROLA covers the business side of college athletics and NIL for three outlets:
- nameimagelikeness.org: athletic department reporting and retired athlete interviews (human stories)
- Law for Athletes: the legal stories behind athletes (contracts, taxes, business setup, foundations)
- ROLA Report: numbers-first findings (only when the interview contains a real figure)

Read the interview transcript and extract every distinct story a reporter could build a short video report around. Aim for as many genuinely different stories as the material supports, up to 100. Do not pad: a thin interview may only have 15.

For each story give:
- title: a punchy working headline, under 12 words
- angle: the story in one or two sentences, under 40 words
- quote: the single best supporting line, copied EXACTLY word for word from the transcript, under 40 words
- why: why it would resonate with college athletes, under 15 words
- brand: the best outlet, exactly one of "nameimagelikeness.org", "Law for Athletes", "ROLA Report"
- score: 1 to 100 for how strongly it would resonate with our audience of college athletes and athletic departments

${STYLE}

Reply with JSON only: {"stories": [{"title": "", "angle": "", "quote": "", "why": "", "brand": "", "score": 0}]}`;

const REDRAFT = `You are the story editor for ROLA's video reporting team. Rewrite one story pitch from an interview so it follows the team's direction in their comments. Keep it true to the transcript excerpt and the quote. ${STYLE}
Reply with JSON only: {"title": "under 12 words", "angle": "one or two sentences, under 50 words"}`;

export const GET = route('interviews', async (_user, req: NextRequest) => {
  const id = req.nextUrl.searchParams.get('id');
  if (id) {
    const row = isRec(id) ? await getRecord(OS_TABLES.interviews, id) : null;
    if (!row) throw new Refuse('That interview was not found.', 404);
    return { interview: readInterview(row), transcript: str(row.fields.transcript) };
  }
  const rows = await listAll(OS_TABLES.interviews, {
    fields: ['guest', 'held_on', 'source', 'consent_recording', 'consent_all_brands', 'status', 'candidates', 'extracted_at', 'created_by'],
    max: 1000,
  });
  return { interviews: rows.map(readInterview).sort((a, b) => (b.held_on || b.created).localeCompare(a.held_on || a.created)) };
});

export const POST = route('interviews', async (user, req) => {
  const b = await req.json();

  if (b.action === 'create') {
    const transcript = cleanTranscript(String(b.transcript ?? ''));
    if (transcript.length < 200) throw new Refuse('Paste or upload the transcript first. It looks too short.');
    if (transcript.length > MAX_TRANSCRIPT) throw new Refuse(`That transcript is ${transcript.length.toLocaleString()} characters. The limit is ${MAX_TRANSCRIPT.toLocaleString()}: split it into two parts.`);
    const rec = await createRecord(OS_TABLES.interviews, {
      guest: clip(b.guest, 200) || 'Guest',
      ...(/^\d{4}-\d{2}-\d{2}$/.test(String(b.held_on)) ? { held_on: b.held_on } : {}),
      source: pick(b.source, ['Zoom', 'AI note taker', 'Manual'] as const, 'Manual'),
      transcript,
      consent_recording: b.consent_recording === true,
      consent_all_brands: b.consent_all_brands === true,
      status: 'New',
      created_by: user.name,
      created_by_rec: user.id,
    });
    return { interview: readInterview(rec) };
  }

  const row = isRec(b.id) ? await getRecord(OS_TABLES.interviews, b.id) : null;
  if (!row) throw new Refuse('That interview was not found.', 404);
  const iv = readInterview(row);
  const transcript = str(row.fields.transcript);
  const save = async (cands: Candidate[], extra: Record<string, unknown> = {}) =>
    ({ interview: readInterview(await updateRecord(OS_TABLES.interviews, iv.id, { candidates: JSON.stringify(cands).slice(0, 99000), ...extra })) });
  const find = (cid: unknown) => {
    const c = iv.candidates.find((x) => x.id === cid);
    if (!c) throw new Refuse('That story was not found.');
    return c;
  };
  const replace = (c: Candidate) => iv.candidates.map((x) => (x.id === c.id ? c : x));
  // AI calls take seconds: re-read before writing so picks and comments made meanwhile are kept.
  const latest = async () => readInterview((await getRecord(OS_TABLES.interviews, iv.id)) ?? row).candidates;

  if (b.action === 'extract') {
    const out = await askJson<{ stories: Partial<Candidate>[] }>(EXTRACT, `Guest: ${iv.guest}\n\nTranscript:\n${transcript}`, 16000);
    const whole = norm(transcript);
    // Keep the team's earlier picks, citations and comments when re-running.
    const kept = (await latest()).filter((c) => c.picked || c.cited || c.comments.length);
    const fresh: Candidate[] = (out.stories ?? [])
      .filter((s) => s && s.title && s.quote)
      .slice(0, 100)
      .map((s) => ({
        id: uid(),
        title: clip(s.title, 160),
        angle: clip(s.angle, 400),
        quote: clip(s.quote, 400),
        why: clip(s.why, 160),
        brand: pick(s.brand, BRANDS, 'nameimagelikeness.org'),
        // A quote we cannot find word for word in the transcript loses most of its score and gets flagged.
        score: Math.max(1, Math.min(100, Math.round(Number(s.score) || 50))) * (whole.includes(norm(String(s.quote))) ? 1 : 0.4),
        picked: false,
        cited: '',
        comments: [],
        redraft: '',
        story_rec: '',
      }))
      .map((c) => ({ ...c, score: Math.round(c.score), why: whole.includes(norm(c.quote)) ? c.why : `${c.why} (quote not found word for word: check it)` }));
    const all = [...kept, ...fresh.filter((f) => !kept.some((k) => norm(k.title) === norm(f.title)))].sort((a, z) => z.score - a.score);
    return save(all, { status: 'Extracted', extracted_at: new Date().toISOString() });
  }

  if (b.action === 'pick') {
    const c = find(b.cid);
    const next = replace({ ...c, picked: b.picked === true });
    return save(next, { status: next.some((x) => x.picked) ? 'Selected' : 'Extracted' });
  }
  if (b.action === 'cite') return save(replace({ ...find(b.cid), cited: clip(b.cited, 1000) }));
  if (b.action === 'comment') {
    const text = clip(b.text, 1000);
    if (!text) throw new Refuse('Write a comment first.');
    const c = find(b.cid);
    return save(replace({ ...c, comments: [...c.comments, { by: user.name, text, at: new Date().toISOString() }].slice(-30) }));
  }
  if (b.action === 'redraft') {
    const c = find(b.cid);
    const prompt = clip(b.prompt, 1000);
    const comments = [...c.comments.map((x) => `${x.by}: ${x.text}`), prompt && `${user.name}: ${prompt}`].filter(Boolean).join('\n');
    if (!comments) throw new Refuse('Add a comment or a direction for the redraft.');
    // Give the AI the part of the transcript around the quote, not the whole thing.
    const at = transcript.toLowerCase().indexOf(c.quote.slice(0, 40).toLowerCase());
    const excerpt = at >= 0 ? transcript.slice(Math.max(0, at - 2500), at + 2500) : transcript.slice(0, 5000);
    const r = await askJson<{ title: string; angle: string }>(
      REDRAFT,
      `Guest: ${iv.guest}\nCurrent title: ${c.title}\nCurrent angle: ${c.angle}\nQuote: ${c.quote}\n\nTeam direction:\n${comments}\n\nTranscript excerpt:\n${excerpt}`,
      1500,
    );
    const now = await latest();
    const cur = now.find((x) => x.id === c.id) ?? c;
    const next = { ...cur, title: clip(r.title, 160) || cur.title, angle: clip(r.angle, 500) || cur.angle, redraft: `Redrafted by AI for ${user.name}`, comments: prompt ? [...cur.comments, { by: user.name, text: prompt, at: new Date().toISOString() }].slice(-30) : cur.comments };
    return save(now.map((x) => (x.id === next.id ? next : x)));
  }
  if (b.action === 'to_story') {
    const c = find(b.cid);
    if (!user.perms.includes('stories')) throw new Refuse('You do not have the story board.', 403);
    if (c.story_rec) throw new Refuse('This one is already on the story board.');
    const story = await createRecord(OS_TABLES.stories, {
      title: c.title,
      stage: 'Proposals',
      format: 'Video report',
      color: 'Gold',
      guest: iv.guest,
      summary: `${c.angle}\n\n“${c.quote}”${c.cited ? `\n\nCitation: ${c.cited}` : ''}`,
      brands: [c.brand],
      interview_rec: iv.id,
      owner_rec: user.id,
      owner_name: user.name,
      created_by: user.name,
    });
    const res = await save(replace({ ...c, picked: true, story_rec: story.id }), { status: 'Selected' });
    return { ...res, story: readStory(story) };
  }
  if (b.action === 'consent') {
    const f: Record<string, unknown> = {};
    if ('consent_recording' in b) f.consent_recording = b.consent_recording === true;
    if ('consent_all_brands' in b) f.consent_all_brands = b.consent_all_brands === true;
    return { interview: readInterview(await updateRecord(OS_TABLES.interviews, iv.id, f)) };
  }
  if (b.action === 'delete') {
    if (user.role !== 'Admin' && str(row.fields.created_by_rec) !== user.id) throw new Refuse('Only the person who added it or an admin can delete it.', 403);
    await deleteRecord(OS_TABLES.interviews, iv.id);
    return { ok: true };
  }
  throw new Refuse('Unknown action.');
});
