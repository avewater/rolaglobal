'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './crm';
import type { OsUser, Story } from '@/lib/os-roles';
import {
  FRAME_HINTS,
  FRAME_SIZES,
  FRAME_TYPES,
  MAX_FRAMES,
  TARGET_SECS,
  frameReady,
  planProblems,
  runtime,
  shotList,
  type Frame,
  type FrameSize,
  type FrameType,
  type PlanNote,
  type StoryPlan,
} from '@/lib/os-plan';

// Story Planner: Brief, Board, Shoot, Review. Opens full screen from a story card.
type Step = 'brief' | 'board' | 'shoot' | 'review';
type Res = { story: Story; plan: StoryPlan; notes: PlanNote[]; status: string; problems: string[] };
const STEPS: { key: Step; name: string }[] = [
  { key: 'brief', name: 'Brief' },
  { key: 'board', name: 'Board' },
  { key: 'shoot', name: 'Shoot' },
  { key: 'review', name: 'Review' },
];
const fid = () => Math.random().toString(36).slice(2, 10);

export function StoryPlanner({ story, user, onClose, onStory, notify }: { story: Story; user: OsUser; onClose: () => void; onStory: (s: Story) => void; notify: (m: string) => void }) {
  const [plan, setPlan] = useState<StoryPlan | null>(null);
  const [notes, setNotes] = useState<PlanNote[]>([]);
  const [status, setStatus] = useState('Draft');
  const [step, setStep] = useState<Step>('brief');
  const [picked, setPicked] = useState(0);
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [playing, setPlaying] = useState(false);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const admin = user.role === 'Admin';
  const locked = status === 'Submitted' || status === 'Approved';

  const take = useCallback(
    (r: Res, keepPlan = false) => {
      if (!keepPlan) setPlan(r.plan);
      setNotes(r.notes);
      setStatus(r.status);
      onStory(r.story);
    },
    [onStory],
  );

  useEffect(() => {
    let live = true;
    api<Res>(`/api/os/stories/plan?id=${story.id}`)
      .then((r) => {
        if (!live) return;
        take(r);
        setStep(r.status === 'Approved' ? 'shoot' : r.plan.angle.trim() ? 'board' : 'brief');
      })
      .catch((e) => notify(e instanceof Error ? e.message : 'Could not open the plan.'));
    return () => {
      live = false;
    };
  }, [story.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const flush = useCallback(
    async (p: StoryPlan) => {
      dirty.current = false;
      setSaving('saving');
      try {
        const r = await api<Res>('/api/os/stories/plan', { action: 'save', id: story.id, plan: p });
        take(r, true);
        setSaving('saved');
      } catch (e) {
        setSaving('error');
        notify(e instanceof Error ? e.message : 'Could not save the plan.');
      }
    },
    [story.id, take, notify],
  );

  // Autosave a moment after the last change.
  const edit = (fn: (p: StoryPlan) => StoryPlan) => {
    setPlan((p) => {
      if (!p) return p;
      const next = fn(p);
      dirty.current = true;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => flush(next), 700);
      return next;
    });
  };

  const close = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    if (dirty.current && plan) flush(plan);
    onClose();
  }, [flush, onClose, plan]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !playing && close();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [close, playing]);

  const act = async (body: Record<string, unknown>) => {
    if (timer.current) clearTimeout(timer.current);
    if (dirty.current && plan) await flush(plan);
    try {
      const r = await api<Res>('/api/os/stories/plan', { ...body, id: story.id });
      take(r);
      return true;
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not save.');
      return false;
    }
  };

  const problems = useMemo(() => (plan ? planProblems(plan, notes) : []), [plan, notes]);

  if (!plan)
    return (
      <div className="sp-root" role="dialog" aria-modal="true" aria-label="Story plan">
        <div className="sp-loading">Opening the plan</div>
      </div>
    );

  const total = runtime(plan);
  const ready = plan.frames.filter(frameReady).length;
  const openNotes = notes.filter((n) => !n.resolved);
  const shots = shotList(plan);
  const doneCount = shots.filter((s) => plan.done.includes(s.id)).length;
  const sub: Record<Step, string> = {
    brief: plan.angle.trim() ? `${plan.questions.filter((q) => q.trim()).length} of 3 questions` : 'Start here: the angle',
    board: `${ready} of ${plan.frames.length} frames ready`,
    shoot: `${doneCount} of ${shots.length} shots${plan.shoot.date ? ` · ${new Date(`${plan.shoot.date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : ''}`,
    review: status === 'Approved' ? 'Approved' : status === 'Submitted' ? 'With Michael' : openNotes.length ? `${openNotes.length} open note${openNotes.length > 1 ? 's' : ''}` : 'Not sent yet',
  };
  const stepDone: Record<Step, boolean> = {
    brief: !!plan.angle.trim() && plan.questions.some((q) => q.trim()),
    board: plan.frames.length > 0 && ready === plan.frames.length && total <= TARGET_SECS,
    shoot: shots.length > 0 && doneCount === shots.length,
    review: status === 'Approved',
  };
  const canSend = !locked && problems.length === 0;

  return (
    <div className="sp-root" role="dialog" aria-modal="true" aria-label={`Story plan: ${story.title}`}>
      <header className="sp-top">
        <button className="sp-back" onClick={close}>
          ← Story board
        </button>
        <div className="sp-titles">
          <span className="sp-kicker">60 second mini-doc</span>
          <h1 className="sp-h1">{story.title || 'Untitled story'}</h1>
        </div>
        <div className="sp-send">
          <span className={`sp-saved sp-saved-${saving}`} aria-live="polite">
            {saving === 'saving' ? 'Saving' : saving === 'saved' ? 'Saved' : saving === 'error' ? 'Not saved' : ''}
          </span>
          {locked ? (
            <span className={`sp-pill sp-pill-${status === 'Approved' ? 'ok' : 'wait'}`}>{status === 'Approved' ? 'Plan approved' : 'With Michael for review'}</span>
          ) : (
            <>
              <button className="sp-primary" disabled={!canSend} onClick={() => act({ action: 'submit' }).then((ok) => ok && notify('Sent to Michael for review.'))}>
                Send to Michael for review
              </button>
              <span className={`sp-hint${canSend ? ' sp-hint-ok' : ''}`}>{canSend ? 'All set.' : `Before sending: ${problems.join(', ')}`}</span>
            </>
          )}
        </div>
      </header>

      <nav className="sp-steps" aria-label="Plan steps">
        {STEPS.map((s, i) => (
          <button key={s.key} className={`sp-step${step === s.key ? ' sp-step-on' : ''}`} aria-current={step === s.key ? 'step' : undefined} onClick={() => setStep(s.key)}>
            <span className={`sp-dot${stepDone[s.key] ? ' sp-dot-done' : step === s.key ? ' sp-dot-on' : ''}`}>{stepDone[s.key] ? '✓' : i + 1}</span>
            <span className="sp-step-txt">
              <b>{s.name}</b>
              <span>{sub[s.key]}</span>
            </span>
          </button>
        ))}
      </nav>

      {locked && step !== 'shoot' && step !== 'review' && (
        <p className="sp-lock">
          {status === 'Approved' ? 'This plan is approved, so the brief and board are locked.' : 'This plan is with Michael, so the brief and board are locked until he replies.'}{' '}
          {(admin || story.owner_rec === user.id) && (
            <button className="sp-link" onClick={() => act({ action: 'reopen' })}>
              Reopen to edit
            </button>
          )}
        </p>
      )}

      <main className="sp-body">
        {step === 'brief' && <Brief plan={plan} story={story} locked={locked} edit={edit} next={() => setStep('board')} />}
        {step === 'board' && (
          <Board
            plan={plan}
            notes={notes}
            locked={locked}
            picked={Math.min(picked, Math.max(0, plan.frames.length - 1))}
            setPicked={setPicked}
            edit={edit}
            total={total}
            ready={ready}
            shotCount={shots.length}
            onPlay={() => setPlaying(true)}
            onNote={(frame, text) => act({ action: 'note', frame, text })}
            onResolve={(note) => act({ action: 'resolve', note })}
            next={() => setStep('shoot')}
          />
        )}
        {step === 'shoot' && <Shoot plan={plan} edit={edit} />}
        {step === 'review' && (
          <Review
            plan={plan}
            notes={notes}
            status={status}
            admin={admin}
            problems={problems}
            goTo={(s, frame) => {
              if (frame !== undefined) setPicked(frame);
              setStep(s);
            }}
            act={act}
          />
        )}
      </main>
      {playing && <Preview frames={plan.frames} onClose={() => setPlaying(false)} />}
    </div>
  );
}

function Brief({ plan, story, locked, edit, next }: { plan: StoryPlan; story: Story; locked: boolean; edit: (fn: (p: StoryPlan) => StoryPlan) => void; next: () => void }) {
  return (
    <div className="sp-card sp-brief">
      <label className="sp-field">
        <b>The angle</b>
        <span className="sp-help">One or two sentences. What is this story really about, and why should an athlete care?</span>
        <textarea className="aos-input" rows={3} disabled={locked} value={plan.angle} placeholder="The story behind the numbers: how an athletic department builds the backbone athletes never see." onChange={(e) => edit((p) => ({ ...p, angle: e.target.value }))} />
      </label>
      <label className="sp-field">
        <b>Why now</b>
        <span className="sp-help">Optional. A news hook, a season, a rule change.</span>
        <input className="aos-input" disabled={locked} value={plan.why} onChange={(e) => edit((p) => ({ ...p, why: e.target.value }))} />
      </label>
      <div className="sp-field">
        <b>Who’s in it</b>
        <span className="sp-help">{story.guest ? `${story.guest}${story.guest_approved ? ' · approval logged' : ''}. Change the guest on the story card.` : 'Add the guest on the story card.'} Everyone on camera must be 18+ and sign a release.</span>
      </div>
      <div className="sp-field">
        <b>On-camera questions</b>
        <span className="sp-help">Up to three. Question 1 usually becomes frame 2 on the board.</span>
        {plan.questions.map((q, i) => (
          <input
            key={i}
            className="aos-input"
            disabled={locked}
            value={q}
            placeholder={['Q1: What does a normal Tuesday look like for you?', 'Q2', 'Q3'][i]}
            onChange={(e) => edit((p) => ({ ...p, questions: p.questions.map((x, j) => (j === i ? e.target.value : x)) }))}
          />
        ))}
      </div>
      <div className="sp-row-end">
        <button className="sp-primary" onClick={next}>
          Next: the board →
        </button>
      </div>
    </div>
  );
}

function Thumb({ f }: { f: Frame }) {
  return (
    <div className="sp-thumb">
      {f.picture ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={f.picture} alt="" />
      ) : (
        <svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect width="160" height="90" fill="#e9e5da" />
          {f.type === 'talk' && (
            <>
              <circle cx="80" cy={f.size === 'close' ? 40 : 34} r={f.size === 'close' ? 22 : f.size === 'wide' ? 8 : 13} fill="none" stroke="#56616e" strokeWidth="2" />
              {f.size !== 'close' && <path d={f.size === 'wide' ? 'M66 90 C68 62 92 62 94 90' : 'M54 90 C56 58 104 58 106 90'} fill="none" stroke="#56616e" strokeWidth="2" />}
            </>
          )}
          {f.type === 'place' && <path d="M0 70 L160 70 M20 70 L20 40 L60 40 L60 70 M70 70 L70 28 L120 28 L120 70" fill="none" stroke="#56616e" strokeWidth="2" />}
          {f.type === 'clip' && <path d="M68 30 L98 45 L68 60 Z" fill="none" stroke="#56616e" strokeWidth="2" />}
          {f.type === 'title' && (
            <>
              <rect x="36" y="36" width="88" height="8" rx="2" fill="#56616e" />
              <rect x="52" y="50" width="56" height="5" rx="2" fill="#8a8f96" />
            </>
          )}
        </svg>
      )}
    </div>
  );
}

function Board({
  plan,
  notes,
  locked,
  picked,
  setPicked,
  edit,
  total,
  ready,
  shotCount,
  onPlay,
  onNote,
  onResolve,
  next,
}: {
  plan: StoryPlan;
  notes: PlanNote[];
  locked: boolean;
  picked: number;
  setPicked: (i: number) => void;
  edit: (fn: (p: StoryPlan) => StoryPlan) => void;
  total: number;
  ready: number;
  shotCount: number;
  onPlay: () => void;
  onNote: (frame: string, text: string) => Promise<boolean>;
  onResolve: (note: string) => Promise<boolean>;
  next: () => void;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const sel = plan.frames[picked];
  const move = (from: number, to: number) => {
    if (locked || from === to || to < 0 || to >= plan.frames.length) return;
    edit((p) => {
      const fr = p.frames.slice();
      const [x] = fr.splice(from, 1);
      fr.splice(to, 0, x);
      return { ...p, frames: fr };
    });
    setPicked(to);
  };
  const setFrame = (patch: Partial<Frame>) => edit((p) => ({ ...p, frames: p.frames.map((f, i) => (i === picked ? { ...f, ...patch } : f)) }));
  const add = () => {
    if (locked || plan.frames.length >= MAX_FRAMES) return;
    edit((p) => ({ ...p, frames: [...p.frames, { id: fid(), title: 'New frame', type: 'place', size: 'wide', secs: 5, line: '', picture: '' }] }));
    setPicked(plan.frames.length);
  };
  const remove = () => {
    if (locked || !sel || !confirm(`Delete frame ${picked + 1}, "${sel.title}"?`)) return;
    edit((p) => ({ ...p, frames: p.frames.filter((_, i) => i !== picked) }));
    setPicked(Math.max(0, picked - 1));
  };
  const frameNotes = sel ? notes.filter((n) => n.frame === sel.id && !n.resolved) : [];
  const over60 = total > TARGET_SECS;

  return (
    <div className="sp-board">
      <section className="sp-board-main" aria-label="Storyboard">
        <div className="sp-card sp-run">
          <div className="sp-run-head">
            <b>
              {total} of {TARGET_SECS} seconds <span className={over60 ? 'sp-bad' : 'sp-muted'}>· {over60 ? `${total - TARGET_SECS}s too long` : `${TARGET_SECS - total}s to spare`}</span>
            </b>
            <span className="sp-muted">
              {ready} of {plan.frames.length} frames ready
            </span>
          </div>
          <div className="sp-bar" aria-hidden="true">
            {plan.frames.map((f) => (
              <div key={f.id} style={{ flex: `${f.secs} 0 0`, background: FRAME_TYPES[f.type].color }} />
            ))}
          </div>
          <div className="sp-legend">
            {(Object.keys(FRAME_TYPES) as FrameType[]).map((k) => (
              <span key={k}>
                <i style={{ background: FRAME_TYPES[k].color }} />
                {FRAME_TYPES[k].name}
              </span>
            ))}
          </div>
        </div>
        <p className="sp-muted sp-small">Click a frame to edit it. Drag a frame, or use the arrows, to change the order. The shot list builds itself from these frames.</p>
        <div className="sp-frames">
          {plan.frames.map((f, i) => {
            const ok = frameReady(f);
            const hasNote = notes.some((n) => n.frame === f.id && !n.resolved);
            return (
              <div
                key={f.id}
                className={`sp-frame${i === picked ? ' sp-frame-on' : ''}${ok ? '' : ' sp-frame-todo'}${over === i && drag !== null && drag !== i ? ' sp-frame-over' : ''}`}
                draggable={!locked}
                onDragStart={(e) => {
                  setDrag(i);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', String(i));
                }}
                onDragOver={(e) => {
                  if (drag === null) return;
                  e.preventDefault();
                  setOver(i);
                }}
                onDragLeave={() => setOver((o) => (o === i ? null : o))}
                onDrop={(e) => {
                  e.preventDefault();
                  if (drag !== null) move(drag, i);
                  setDrag(null);
                  setOver(null);
                }}
                onDragEnd={() => {
                  setDrag(null);
                  setOver(null);
                }}
              >
                <button className="sp-frame-btn" onClick={() => setPicked(i)} aria-pressed={i === picked}>
                  <div className="sp-thumb-wrap">
                    <Thumb f={f} />
                    <span className="sp-num">{i + 1}</span>
                    <span className="sp-secs">{f.secs}s</span>
                    {hasNote && <span className="sp-redot" title="Open review note" />}
                  </div>
                  <span className="sp-tag" style={{ background: FRAME_TYPES[f.type].color }}>
                    {FRAME_TYPES[f.type].name}
                  </span>
                  <span className="sp-frame-title">{f.title}</span>
                  {ok ? <span className="sp-frame-line">{f.line}</span> : <span className="sp-needs">Needs: what we see or hear</span>}
                </button>
                {!locked && (
                  <div className="sp-frame-foot">
                    <span className="sp-grip" aria-hidden="true" title="Drag to reorder">
                      ⋮⋮
                    </span>
                    <span className="sp-grow" />
                    <button className="sp-mv" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Move frame ${i + 1} earlier`}>
                      ←
                    </button>
                    <button className="sp-mv" onClick={() => move(i, i + 1)} disabled={i === plan.frames.length - 1} aria-label={`Move frame ${i + 1} later`}>
                      →
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {!locked && plan.frames.length < MAX_FRAMES && (
            <button className="sp-add" onClick={add}>
              + Add frame
            </button>
          )}
        </div>
        <div className="sp-actions">
          <button className="sp-dark" onClick={onPlay} disabled={!plan.frames.length}>
            ▶ Play preview
          </button>
          <span className="sp-muted sp-small">Next step, Shoot: {shotCount} shots already listed from your frames.</span>
          <span className="sp-grow" />
          <button className="aos-ghost" onClick={next}>
            Next: shoot →
          </button>
        </div>
      </section>

      {sel && (
        <aside className="sp-card sp-editor" aria-label={`Edit frame ${picked + 1}`}>
          <div className="sp-ed-head">
            <span className="sp-kicker">
              Frame {picked + 1} of {plan.frames.length}
            </span>
            <span className="sp-stepper">
              <button className="sp-mv" disabled={locked || sel.secs <= 1} onClick={() => setFrame({ secs: sel.secs - 1 })} aria-label="Shorter">
                −
              </button>
              <b>{sel.secs}s</b>
              <button className="sp-mv" disabled={locked || sel.secs >= 60} onClick={() => setFrame({ secs: sel.secs + 1 })} aria-label="Longer">
                +
              </button>
            </span>
          </div>
          <input className="sp-ed-title" disabled={locked} value={sel.title} onChange={(e) => setFrame({ title: e.target.value })} aria-label="Frame name" />
          {FRAME_HINTS[sel.title] && <p className="sp-help sp-tight">{FRAME_HINTS[sel.title]}</p>}

          {frameNotes.map((n) => (
            <div key={n.id} className="sp-note">
              <b>{n.by}’s note</b>
              <p>{n.text}</p>
              <button className="aos-ghost" onClick={() => onResolve(n.id)}>
                Done, mark resolved
              </button>
            </div>
          ))}

          <div className="sp-field">
            <b>What kind of shot?</b>
            <div className="sp-chips2">
              {(Object.keys(FRAME_TYPES) as FrameType[]).map((k) => (
                <button key={k} className="sp-chip" disabled={locked} aria-pressed={sel.type === k} onClick={() => setFrame({ type: k })}>
                  <b>{FRAME_TYPES[k].name}</b>
                  <span>{FRAME_TYPES[k].help}</span>
                </button>
              ))}
            </div>
          </div>
          {sel.type !== 'title' && (
            <div className="sp-field">
              <b>How close?</b>
              <div className="sp-chips3">
                {(Object.keys(FRAME_SIZES) as FrameSize[]).map((k) => (
                  <button key={k} className="sp-chip" disabled={locked} aria-pressed={sel.size === k} onClick={() => setFrame({ size: k })}>
                    <b>{FRAME_SIZES[k].name}</b>
                    <span>{FRAME_SIZES[k].help}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <label className="sp-field">
            <b>What we see or hear</b>
            <textarea className="aos-input" rows={3} disabled={locked} value={sel.line} placeholder={sel.type === 'talk' ? 'The question they answer, or the line you want' : 'e.g. Staff at desks, whiteboard of the week'} onChange={(e) => setFrame({ line: e.target.value })} />
            <span className="sp-help">This is the script line too. No separate script to keep in sync.</span>
          </label>
          <label className="sp-field">
            <b>
              Picture <span className="sp-muted">(optional, no drawing needed)</span>
            </b>
            <input className="aos-input" disabled={locked} value={sel.picture} placeholder="Paste a link to a reference image or screenshot (https://)" onChange={(e) => setFrame({ picture: e.target.value.trim() })} />
            <span className="sp-help">Words are enough. A link just helps Michael picture it.</span>
          </label>

          <NoteBox label="Leave a note on this frame" onSend={(t) => onNote(sel.id, t)} value={note} setValue={setNote} />
          {!locked && (
            <button className="st-danger sp-del" onClick={remove}>
              Delete this frame
            </button>
          )}
        </aside>
      )}
    </div>
  );
}

function NoteBox({ label, onSend, value, setValue }: { label: string; onSend: (t: string) => Promise<boolean>; value: string; setValue: (v: string) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="sp-field sp-notebox">
      <b>{label}</b>
      <textarea className="aos-input" rows={2} value={value} onChange={(e) => setValue(e.target.value)} />
      <div>
        <button
          className="aos-ghost"
          disabled={busy || !value.trim()}
          onClick={async () => {
            setBusy(true);
            if (await onSend(value.trim())) setValue('');
            setBusy(false);
          }}
        >
          {busy ? 'Adding' : 'Add note'}
        </button>
      </div>
    </div>
  );
}

function Shoot({ plan, edit }: { plan: StoryPlan; edit: (fn: (p: StoryPlan) => StoryPlan) => void }) {
  const [extra, setExtra] = useState('');
  const shots = shotList(plan);
  const done = shots.filter((s) => plan.done.includes(s.id)).length;
  const setShoot = (k: keyof StoryPlan['shoot'], v: string) => edit((p) => ({ ...p, shoot: { ...p.shoot, [k]: v } }));
  const toggle = (id: string) => edit((p) => ({ ...p, done: p.done.includes(id) ? p.done.filter((x) => x !== id) : [...p.done, id] }));
  return (
    <div className="sp-shoot">
      <div className="sp-card sp-shoot-day">
        <b className="sp-sec">Shoot day</b>
        <div className="sp-grid2">
          <label className="sp-field">
            <span className="sp-help">Date</span>
            <input type="date" className="aos-input" value={plan.shoot.date} onChange={(e) => setShoot('date', e.target.value)} />
          </label>
          <label className="sp-field">
            <span className="sp-help">Call time</span>
            <input className="aos-input" value={plan.shoot.call_time} placeholder="10:00 to 10:40" onChange={(e) => setShoot('call_time', e.target.value)} />
          </label>
          <label className="sp-field">
            <span className="sp-help">Where</span>
            <input className="aos-input" value={plan.shoot.location} placeholder="Media room B" onChange={(e) => setShoot('location', e.target.value)} />
          </label>
          <label className="sp-field">
            <span className="sp-help">On camera</span>
            <input className="aos-input" value={plan.shoot.on_camera} placeholder="Michael" onChange={(e) => setShoot('on_camera', e.target.value)} />
          </label>
        </div>
        <p className="sp-help">Before rolling: releases signed, everyone on camera is 18+, lav mic charged, phone on airplane mode.</p>
      </div>
      <div className="sp-card sp-shots">
        <div className="sp-run-head">
          <b className="sp-sec">Shot list</b>
          <span className="sp-muted">
            {done} of {shots.length} captured
          </span>
        </div>
        <div className="sp-prog" aria-hidden="true">
          <div style={{ width: `${shots.length ? (done / shots.length) * 100 : 0}%` }} />
        </div>
        <ul className="sp-checks">
          {shots.map((s) => {
            const on = plan.done.includes(s.id);
            return (
              <li key={s.id}>
                <button className={`sp-check${on ? ' sp-check-on' : ''}`} aria-pressed={on} onClick={() => toggle(s.id)}>
                  <span className="sp-box">{on ? '✓' : ''}</span>
                  <span>
                    <b>{s.text}</b>
                    <span className="sp-muted sp-small">
                      {FRAME_TYPES[s.type].name}
                      {s.size ? ` · ${s.size}` : ''}
                      {s.frame ? ` · frame ${s.frame}` : ''}
                    </span>
                  </span>
                </button>
                {plan.extras.some((x) => x.id === s.id) && (
                  <button className="sp-x" aria-label={`Remove ${s.text}`} onClick={() => edit((p) => ({ ...p, extras: p.extras.filter((x) => x.id !== s.id), done: p.done.filter((x) => x !== s.id) }))}>
                    ×
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <form
          className="sp-extra"
          onSubmit={(e) => {
            e.preventDefault();
            if (!extra.trim()) return;
            edit((p) => ({ ...p, extras: [...p.extras, { id: fid(), text: extra.trim(), type: 'place' }] }));
            setExtra('');
          }}
        >
          <input className="aos-input" value={extra} placeholder="Add a shot to grab on the day, e.g. Hands on a compliance binder" onChange={(e) => setExtra(e.target.value)} />
          <button className="aos-ghost" disabled={!extra.trim()}>
            Add shot
          </button>
        </form>
      </div>
    </div>
  );
}

function Review({
  plan,
  notes,
  status,
  admin,
  problems,
  goTo,
  act,
}: {
  plan: StoryPlan;
  notes: PlanNote[];
  status: string;
  admin: boolean;
  problems: string[];
  goTo: (s: Step, frame?: number) => void;
  act: (b: Record<string, unknown>) => Promise<boolean>;
}) {
  const [note, setNote] = useState('');
  const [general, setGeneral] = useState('');
  const [busy, setBusy] = useState(false);
  const frameName = (id: string) => {
    const i = plan.frames.findIndex((f) => f.id === id);
    return i < 0 ? 'Whole plan' : `Frame ${i + 1}: ${plan.frames[i].title}`;
  };
  const sorted = [...notes].sort((a, b) => Number(a.resolved) - Number(b.resolved));
  const decide = async (decision: 'Approved' | 'Changes requested') => {
    setBusy(true);
    if (await act({ action: 'review', decision, note })) setNote('');
    setBusy(false);
  };
  return (
    <div className="sp-review">
      <div className="sp-card">
        <b className="sp-sec">Status: {status === 'Submitted' ? 'With Michael for review' : status}</b>
        {status === 'Approved' && <p className="sp-help">Approved. Book the shoot day and work through the shot list.</p>}
        {status === 'Changes requested' && <p className="sp-help">Michael asked for changes. Fix the notes below, mark them resolved, then send it again.</p>}
        {(status === 'Draft' || status === 'Changes requested') &&
          (problems.length ? (
            <>
              <p className="sp-help">Before you can send it:</p>
              <ul className="sp-todo">
                {problems.map((p) => (
                  <li key={p}>
                    <button className="sp-link" onClick={() => goTo(p.startsWith('Brief') ? 'brief' : 'board')}>
                      {p}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="sp-help sp-ok">Everything’s in. Use “Send to Michael for review” at the top.</p>
          ))}
        {admin && status === 'Submitted' && (
          <div className="sp-field">
            <b>Your decision</b>
            <textarea className="aos-input" rows={2} value={note} placeholder="Optional note to the reporter (needed to ask for changes, unless you left frame notes)" onChange={(e) => setNote(e.target.value)} />
            <div className="sp-row">
              <button className="sp-primary" disabled={busy} onClick={() => decide('Approved')}>
                Approve plan
              </button>
              <button className="aos-ghost" disabled={busy} onClick={() => decide('Changes requested')}>
                Ask for changes
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="sp-card">
        <b className="sp-sec">Notes</b>
        {!sorted.length && <p className="sp-help">No notes yet. Leave one on a frame from the board, or on the whole plan here.</p>}
        <ul className="sp-notes">
          {sorted.map((n) => (
            <li key={n.id} className={n.resolved ? 'sp-resolved' : ''}>
              <div>
                <button className="sp-link sp-small" onClick={() => n.frame && goTo('board', plan.frames.findIndex((f) => f.id === n.frame))}>
                  {frameName(n.frame)}
                </button>
                <p>
                  <b>{n.by}:</b> {n.text}
                </p>
                <span className="sp-muted sp-small">
                  {n.at}
                  {n.resolved ? ' · resolved' : ''}
                </span>
              </div>
              <button className="aos-ghost" onClick={() => act({ action: 'resolve', note: n.id, resolved: !n.resolved })}>
                {n.resolved ? 'Reopen' : 'Resolve'}
              </button>
            </li>
          ))}
        </ul>
        <NoteBox label="Note on the whole plan" onSend={(t) => act({ action: 'note', frame: '', text: t })} value={general} setValue={setGeneral} />
      </div>
    </div>
  );
}

// Timed run-through of the frames, like an animatic.
function Preview({ frames, onClose }: { frames: Frame[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  const [t, setT] = useState(0);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  useEffect(() => {
    if (i >= frames.length) return;
    const tick = setInterval(() => setT((x) => x + 0.1), 100);
    return () => clearInterval(tick);
  }, [i, frames.length]);
  useEffect(() => {
    if (i < frames.length && t >= frames[i].secs) {
      setI((x) => x + 1);
      setT(0);
    }
  }, [t, i, frames]);
  const total = frames.reduce((a, f) => a + f.secs, 0);
  const elapsed = frames.slice(0, i).reduce((a, f) => a + f.secs, 0) + t;
  const f = frames[i];
  return (
    <div className="sp-play" role="dialog" aria-modal="true" aria-label="Preview">
      <div className="sp-play-box">
        {f ? (
          <>
            <div className="sp-play-pic">
              <Thumb f={f} />
            </div>
            <span className="sp-tag" style={{ background: FRAME_TYPES[f.type].color }}>
              {FRAME_TYPES[f.type].name}
            </span>
            <p className="sp-play-title">
              {i + 1}. {f.title}
            </p>
            <p className="sp-play-line">{f.line || 'No words yet'}</p>
          </>
        ) : (
          <p className="sp-play-title">That’s the whole story: {total} seconds.</p>
        )}
        <div className="sp-prog sp-prog-dark" aria-hidden="true">
          <div style={{ width: `${total ? Math.min(100, (elapsed / total) * 100) : 0}%` }} />
        </div>
        <div className="sp-row">
          <span className="sp-small">
            {Math.floor(elapsed)}s of {total}s
          </span>
          <span className="sp-grow" />
          {!f && (
            <button
              className="aos-ghost sp-on-dark"
              onClick={() => {
                setI(0);
                setT(0);
              }}
            >
              Play again
            </button>
          )}
          <button className="aos-ghost sp-on-dark" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
