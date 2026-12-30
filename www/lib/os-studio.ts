import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { list, num, str, type AirtableRecord } from './os-airtable';
import { getUser } from './os-session';
import type { Candidate, CheckItem, Interview, LibraryItem, Note, OsEvent, OsUser, Partner, Perm, Story } from './os-roles';

export class Refuse extends Error {
  constructor(msg: string, public status = 400) {
    super(msg);
  }
}

// Every studio route: sign-in, one permission, friendly errors.
export function route(perm: Perm, fn: (user: OsUser, req: NextRequest) => Promise<unknown>) {
  return async (req: NextRequest) => {
    const user = await getUser(req);
    if (!user) return NextResponse.json({ error: 'signed_out' }, { status: 401 });
    if (!user.perms.includes(perm)) return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
    try {
      const out = await fn(user, req);
      return NextResponse.json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof Refuse) return NextResponse.json({ error: e.message }, { status: e.status });
      console.error(perm, e);
      return NextResponse.json({ error: 'Something went wrong. Try again in a moment.' }, { status: 500 });
    }
  };
}

export const clip = (v: unknown, n = 500) => str(v).trim().slice(0, n);
export const isRec = (v: unknown): v is string => typeof v === 'string' && /^rec[A-Za-z0-9]{14}$/.test(v);
export const pick = <T extends readonly string[]>(v: unknown, allowed: T, fallback: T[number]): T[number] =>
  (allowed as readonly string[]).includes(String(v)) ? (v as T[number]) : fallback;
export const picks = <T extends readonly string[]>(v: unknown, allowed: T): T[number][] =>
  Array.isArray(v) ? [...new Set(v.map(String).filter((x) => (allowed as readonly string[]).includes(x)))] as T[number][] : [];
export const safeUrl = (v: unknown) => {
  const s = clip(v, 600);
  return /^https?:\/\/[^\s]+$/i.test(s) ? s : '';
};
export function parseJson<T>(v: unknown, fallback: T): T {
  try {
    const out = JSON.parse(str(v));
    return out ?? fallback;
  } catch {
    return fallback;
  }
}

export const readStory = (r: AirtableRecord): Story => ({
  id: r.id,
  title: str(r.fields.title),
  stage: str(r.fields.stage) || 'Idea',
  summary: str(r.fields.summary),
  brands: list(r.fields.brands),
  format: str(r.fields.format),
  color: str(r.fields.color) || 'Gold',
  x: num(r.fields.x),
  y: num(r.fields.y),
  guest: str(r.fields.guest),
  guest_approved: r.fields.guest_approved === true,
  guest_approved_on: str(r.fields.guest_approved_on),
  owner_rec: str(r.fields.owner_rec),
  owner_name: str(r.fields.owner_name),
  source_url: str(r.fields.source_url),
  interview_rec: str(r.fields.interview_rec),
  published_links: str(r.fields.published_links),
  due: str(r.fields.due),
  created_by: str(r.fields.created_by),
  created: r.createdTime,
  video_link: str(r.fields.video_link),
  video_review: (['Submitted', 'Changes requested', 'Approved'].includes(str(r.fields.video_review)) ? str(r.fields.video_review) : '') as Story['video_review'],
  review_note: str(r.fields.review_note),
  submitted_at: str(r.fields.submitted_at),
  plan_status: (['Draft', 'Submitted', 'Changes requested', 'Approved'].includes(str(r.fields.plan_status)) ? str(r.fields.plan_status) : '') as Story['plan_status'],
});

export const readNote = (r: AirtableRecord): Note => ({
  id: r.id,
  title: str(r.fields.title),
  body: str(r.fields.body),
  owner_rec: str(r.fields.owner_rec),
  owner_name: str(r.fields.owner_name),
  shared: r.fields.shared === true,
  pinned: r.fields.pinned === true,
  folder: str(r.fields.folder),
  interview_rec: str(r.fields.interview_rec),
  updated_at: str(r.fields.updated_at) || r.createdTime,
  created: r.createdTime,
});

export const readLibrary = (r: AirtableRecord): LibraryItem => ({
  id: r.id,
  title: str(r.fields.title),
  url: str(r.fields.url),
  source: str(r.fields.source),
  published: str(r.fields.published),
  summary: str(r.fields.summary),
  video_status: str(r.fields.video_status) || 'Not started',
  story_rec: str(r.fields.story_rec),
  tags: str(r.fields.tags),
  added_by: str(r.fields.added_by),
  created: r.createdTime,
});

export const readEvent = (r: AirtableRecord): OsEvent => ({
  id: r.id,
  name: str(r.fields.name),
  type: str(r.fields.type) || 'Webinar',
  status: str(r.fields.status) || 'Planning',
  starts_at: str(r.fields.starts_at),
  ends_at: str(r.fields.ends_at),
  campus: str(r.fields.campus),
  location: str(r.fields.location),
  join_link: str(r.fields.join_link),
  speaker: str(r.fields.speaker),
  educator: str(r.fields.educator),
  filmed: r.fields.filmed === true,
  campus_permission: str(r.fields.campus_permission),
  releases: num(r.fields.releases),
  rsvp_goal: num(r.fields.rsvp_goal),
  counts_workshop_rsvps: r.fields.counts_workshop_rsvps === true,
  headcount: num(r.fields.headcount),
  sports_count: num(r.fields.sports_count),
  schools_count: num(r.fields.schools_count),
  top_questions: str(r.fields.top_questions),
  checklist: parseJson<CheckItem[]>(r.fields.checklist, []),
  notes: str(r.fields.notes),
  owner_rec: str(r.fields.owner_rec),
  owner_name: str(r.fields.owner_name),
  created_by: str(r.fields.created_by),
  created: r.createdTime,
  partners: parseJson<string[]>(r.fields.partners, []).filter(isRec),
  handoff: str(r.fields.handoff),
  recap: str(r.fields.recap),
  rsvp_log: parseJson<{ date: string; count: number }[]>(r.fields.rsvp_log, []),
});

export const readPartner = (r: AirtableRecord): Partner => ({
  id: r.id,
  name: str(r.fields.name),
  campus: str(r.fields.campus),
  contact_name: str(r.fields.contact_name),
  contact_role: str(r.fields.contact_role),
  email: str(r.fields.email),
  phone: str(r.fields.phone),
  instagram: str(r.fields.instagram),
  how_we_work: str(r.fields.how_we_work),
  notes: str(r.fields.notes),
  created_by: str(r.fields.created_by),
});

export const readInterview = (r: AirtableRecord): Interview => ({
  id: r.id,
  guest: str(r.fields.guest),
  held_on: str(r.fields.held_on),
  source: str(r.fields.source),
  transcript_chars: str(r.fields.transcript).length,
  consent_recording: r.fields.consent_recording === true,
  consent_all_brands: r.fields.consent_all_brands === true,
  status: str(r.fields.status) || 'New',
  candidates: parseJson<Candidate[]>(r.fields.candidates, []),
  extracted_at: str(r.fields.extracted_at),
  created_by: str(r.fields.created_by),
  created: r.createdTime,
});

export const uid = () => Math.random().toString(36).slice(2, 10);

// One call to Claude that must answer with JSON. Long jobs (interview extraction) pass a bigger budget.
export async function askJson<T>(system: string, user: string, maxTokens = 4000): Promise<T> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Refuse('AI is not set up yet: the Anthropic API key is missing from the site settings.');
  const res = await fetch(`${process.env.ANTHROPIC_API_URL || 'https://api.anthropic.com'}/v1/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
  });
  if (!res.ok) {
    console.error('anthropic', res.status, (await res.text().catch(() => '')).slice(0, 400));
    throw new Refuse(res.status === 401 ? 'The Anthropic API key was rejected. Check it in the site settings.' : 'The AI is busy right now. Try again in a minute.', 502);
  }
  const j = await res.json();
  const text: string = (j.content ?? []).map((c: { type: string; text?: string }) => (c.type === 'text' ? c.text : '')).join('');
  const m = text.match(/[\[{][\s\S]*[\]}]/);
  try {
    return JSON.parse(m ? m[0] : text) as T;
  } catch {
    throw new Refuse('The AI reply could not be read. Try again.', 502);
  }
}

// House style for anything the AI writes for ROLA.
export const STYLE = `Write in plain, warm, specific English. No em dashes. No emoji. No hashtags. Never give tax, legal or insurance advice. Never invent facts, numbers or quotes: only use what is in the material.`;
