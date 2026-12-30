// Story Planner: the planning layer for a story. Four steps: Brief, Board, Shoot, Review.
// Shared by the API (to clean what is saved) and the planner screen (to show progress).

export const FRAME_TYPES = {
  talk: { name: 'Talking to camera', help: 'An interview answer', color: '#0b1b2b' },
  place: { name: 'Footage of the place', help: 'People, rooms, details', color: '#3f6f9b' },
  clip: { name: 'Game or event clip', help: 'Footage we already have', color: '#b07a2a' },
  title: { name: 'Words on screen', help: 'A title or end card', color: '#8a8f96' },
} as const;
export type FrameType = keyof typeof FRAME_TYPES;

export const FRAME_SIZES = {
  close: { name: 'Close', help: 'Face fills it' },
  medium: { name: 'Medium', help: 'Waist up' },
  wide: { name: 'Wide', help: 'Whole room' },
} as const;
export type FrameSize = keyof typeof FRAME_SIZES;

export const PLAN_STATUSES = ['Draft', 'Submitted', 'Changes requested', 'Approved'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

export const TARGET_SECS = 60;
export const MAX_FRAMES = 20;

export type Frame = { id: string; title: string; type: FrameType; size: FrameSize; secs: number; line: string; picture: string };
export type ExtraShot = { id: string; text: string; type: FrameType };
export type StoryPlan = {
  angle: string;
  why: string;
  questions: string[];
  frames: Frame[];
  shoot: { date: string; location: string; call_time: string; on_camera: string };
  extras: ExtraShot[];
  done: string[]; // ids of shots captured on the day
};
export type PlanNote = { id: string; frame: string; by: string; text: string; at: string; resolved: boolean };
export type Shot = { id: string; text: string; type: FrameType; size: string; frame: number | null };

const id = () => Math.random().toString(36).slice(2, 10);

// The 60-second mini-doc: what every new plan starts from.
export function templatePlan(): StoryPlan {
  const f = (title: string, type: FrameType, size: FrameSize, secs: number): Frame => ({ id: id(), title, type, size, secs, line: '', picture: '' });
  return {
    angle: '',
    why: '',
    questions: ['', '', ''],
    frames: [
      f('Cold open', 'clip', 'wide', 6),
      f('The subject', 'talk', 'medium', 16),
      f('The place at work', 'place', 'wide', 8),
      f('Outside voice', 'talk', 'medium', 14),
      f('Close', 'title', 'wide', 8),
    ],
    shoot: { date: '', location: '', call_time: '', on_camera: '' },
    extras: [],
    done: [],
  };
}

export const FRAME_HINTS: Record<string, string> = {
  'Cold open': 'The hook. A moment that makes people stop scrolling.',
  'The subject': 'Your main guest answers question 1.',
  'The place at work': 'What we see while they keep talking.',
  'Outside voice': 'Someone else who confirms why it matters.',
  Close: 'The title card and where to learn more.',
};

const s = (v: unknown, n: number) => (typeof v === 'string' ? v : '').slice(0, n);
const oneOf = <T extends string>(v: unknown, keys: readonly T[], fb: T): T => (keys.includes(v as T) ? (v as T) : fb);
const date = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : '');
const safeId = (v: unknown) => (typeof v === 'string' && /^[a-z0-9]{4,16}$/.test(v) ? v : id());

// Clean anything coming from the browser or from storage into a valid plan.
export function cleanPlan(raw: unknown): StoryPlan {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const types = Object.keys(FRAME_TYPES) as FrameType[];
  const sizes = Object.keys(FRAME_SIZES) as FrameSize[];
  const frames: Frame[] = (Array.isArray(r.frames) ? r.frames : []).slice(0, MAX_FRAMES).map((f: any) => ({
    id: safeId(f?.id),
    title: s(f?.title, 120) || 'Untitled frame',
    type: oneOf(f?.type, types, 'talk'),
    size: oneOf(f?.size, sizes, 'medium'),
    secs: Math.max(1, Math.min(60, Math.round(Number(f?.secs) || 5))),
    line: s(f?.line, 1200),
    picture: /^https:\/\//.test(String(f?.picture ?? '')) ? s(f.picture, 600) : '',
  }));
  const q = (Array.isArray(r.questions) ? r.questions : []).slice(0, 3).map((x: unknown) => s(x, 400));
  while (q.length < 3) q.push('');
  const sh = (r.shoot ?? {}) as Record<string, unknown>;
  return {
    angle: s(r.angle, 1000),
    why: s(r.why, 1000),
    questions: q,
    frames: frames.length || r.frames ? frames : templatePlan().frames,
    shoot: { date: date(sh.date), location: s(sh.location, 200), call_time: s(sh.call_time, 40), on_camera: s(sh.on_camera, 200) },
    extras: (Array.isArray(r.extras) ? r.extras : []).slice(0, 30).map((x: any) => ({ id: safeId(x?.id), text: s(x?.text, 200), type: oneOf(x?.type, types, 'place') })).filter((x: ExtraShot) => x.text.trim()),
    done: (Array.isArray(r.done) ? r.done : []).filter((x: unknown) => typeof x === 'string').slice(0, 80),
  };
}

export function parsePlan(v: unknown): StoryPlan | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  try {
    return cleanPlan(JSON.parse(v));
  } catch {
    return null;
  }
}

export function parseNotes(v: unknown): PlanNote[] {
  if (typeof v !== 'string' || !v.trim()) return [];
  try {
    const a = JSON.parse(v);
    return Array.isArray(a) ? a.filter((n) => n && typeof n.text === 'string') : [];
  } catch {
    return [];
  }
}

// The shot list builds itself: one shot per frame we film (not words on screen), extras, then room tone.
export function shotList(p: StoryPlan): Shot[] {
  const out: Shot[] = [];
  p.frames.forEach((f, i) => {
    if (f.type === 'title') return;
    out.push({ id: f.id, text: f.title, type: f.type, size: FRAME_SIZES[f.size].name, frame: i + 1 });
  });
  for (const x of p.extras) out.push({ id: x.id, text: x.text, type: x.type, size: '', frame: null });
  if (p.frames.some((f) => f.type === 'talk')) out.push({ id: 'roomtone', text: 'Room tone, 30 seconds of silence', type: 'place', size: '', frame: null });
  return out;
}

export const runtime = (p: StoryPlan) => p.frames.reduce((a, f) => a + f.secs, 0);
export const frameReady = (f: Frame) => f.line.trim().length > 0;

// Everything that must be true before a plan can be sent for review. Empty list means ready.
export function planProblems(p: StoryPlan, notes: PlanNote[]): string[] {
  const out: string[] = [];
  if (!p.angle.trim()) out.push('Brief: write the angle');
  if (!p.questions.some((q) => q.trim())) out.push('Brief: add at least one question');
  if (!p.frames.length) out.push('Board: add a frame');
  const empty = p.frames.filter((f) => !frameReady(f)).length;
  if (empty) out.push(`Board: ${empty} frame${empty > 1 ? 's need' : ' needs'} words`);
  const total = runtime(p);
  if (total > TARGET_SECS) out.push(`Board: ${total - TARGET_SECS}s over ${TARGET_SECS}s`);
  const open = notes.filter((n) => !n.resolved).length;
  if (open) out.push(`Review: ${open} open note${open > 1 ? 's' : ''} to resolve`);
  return out;
}
