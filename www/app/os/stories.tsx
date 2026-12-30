'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './crm';
import { Avatar, Inline } from './studio-ui';
import { StoryPlanner } from './planner';
import { BRANDS, FORMATS, STORY_COLORS, STORY_STAGES, type OsUser, type Story } from '@/lib/os-roles';

// Story board: a canvas of stage lanes. Drag a card anywhere; the lane it lands in is its stage.
const LANE_W = 320;
const GAP = 28;
const HEAD = 64;
const CARD_W = 272;
const CARD_H = 132;
const STEP = LANE_W + GAP;
const laneX = (i: number) => i * STEP;
const cardX = (i: number) => laneX(i) + (LANE_W - CARD_W) / 2;
const laneOf = (cx: number) => Math.max(0, Math.min(STORY_STAGES.length - 1, Math.floor((cx + GAP / 2) / STEP)));
const PLAN_LABEL: Record<string, string> = { Draft: 'Plan started', Submitted: 'Plan in review', 'Changes requested': 'Plan changes asked', Approved: 'Plan approved' };
const COLOR: Record<string, string> = { Gold: '#b8964f', Blue: '#3e6aa8', Green: '#2e7d4f', Rose: '#b0526a', Gray: '#7b8591' };

type View = { x: number; y: number; z: number };

export function StoriesView({ user, notify }: { user: OsUser; notify: (m: string) => void }) {
  const [stories, setStories] = useState<Story[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [planning, setPlanning] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [brand, setBrand] = useState('');
  const [mine, setMine] = useState(false);
  const [mode, setMode] = useState<'canvas' | 'list'>(() => (typeof window !== 'undefined' && window.innerWidth < 860 ? 'list' : 'canvas'));

  const load = useCallback(async () => {
    try {
      const j = await api<{ stories: Story[] }>('/api/os/stories');
      setStories(j.stories);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not load stories.');
      setStories([]);
    }
  }, [notify]);
  useEffect(() => {
    load();
  }, [load]);

  const patch = (s: Story) => setStories((all) => (all ?? []).map((x) => (x.id === s.id ? s : x)));

  const send = useCallback(
    async (body: Record<string, unknown>, rollback?: Story) => {
      try {
        const j = await api<{ story?: Story }>('/api/os/stories', body);
        if (j.story) patch(j.story);
        return j.story;
      } catch (e) {
        if (rollback) patch(rollback);
        notify(e instanceof Error ? e.message : 'Could not save.');
      }
    },
    [notify],
  );

  const create = async (stage = 'Idea', at?: { x: number; y: number }) => {
    const i = STORY_STAGES.indexOf(stage as (typeof STORY_STAGES)[number]);
    const inLane = (stories ?? []).filter((s) => s.stage === stage);
    const y = at?.y ?? HEAD + 16 + inLane.reduce((m, s) => Math.max(m, s.y - HEAD - 16 + CARD_H + 16), 0);
    const x = at?.x ?? cardX(i);
    try {
      const j = await api<{ story: Story }>('/api/os/stories', { action: 'create', stage, fields: { x, y } });
      setStories((all) => [...(all ?? []), j.story]);
      setSelected(j.story.id);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not create a story.');
    }
  };

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (stories ?? []).filter(
      (s) =>
        (!t || `${s.title} ${s.summary} ${s.guest}`.toLowerCase().includes(t)) &&
        (!brand || s.brands.includes(brand)) &&
        (!mine || s.owner_rec === user.id),
    );
  }, [stories, q, brand, mine, user.id]);

  const sel = stories?.find((s) => s.id === selected) ?? null;
  const planStory = stories?.find((s) => s.id === planning) ?? null;
  const patchStory = useCallback((s: Story) => setStories((all) => (all ?? []).map((x) => (x.id === s.id ? s : x))), []);

  return (
    <div className="st-board-wrap">
      <div className="st-toolbar">
        <button className="aos-btn st-btn-sm" onClick={() => create()}>
          New story
        </button>
        <input className="aos-input st-search" placeholder="Search stories" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search stories" />
        <select className="aos-input" value={brand} onChange={(e) => setBrand(e.target.value)} aria-label="Filter by brand">
          <option value="">All brands</option>
          {BRANDS.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </select>
        <button className="aos-ghost" aria-pressed={mine} onClick={() => setMine((m) => !m)}>
          {mine ? 'Showing mine' : 'Everyone'}
        </button>
        <div className="aos-seg" role="group" aria-label="View">
          <button aria-pressed={mode === 'canvas'} onClick={() => setMode('canvas')}>
            Canvas
          </button>
          <button aria-pressed={mode === 'list'} onClick={() => setMode('list')}>
            List
          </button>
        </div>
      </div>

      {stories === null ? (
        <div className="st-canvas st-loading">Loading the board</div>
      ) : mode === 'canvas' ? (
        <Canvas
          stories={shown}
          selected={selected}
          onSelect={setSelected}
          onCreate={create}
          onDrop={(s, x, y) => {
            const stage = STORY_STAGES[laneOf(x + CARD_W / 2)];
            const nx = cardX(STORY_STAGES.indexOf(stage));
            const before = s;
            patch({ ...s, x: nx, y, stage });
            if (stage !== s.stage) send({ action: 'move', id: s.id, stage, x: nx, y }, before);
            else send({ action: 'update', id: s.id, fields: { x: nx, y } }, before);
          }}
        />
      ) : (
        <ListView stories={shown} onSelect={setSelected} onCreate={create} />
      )}

      {sel && (
        <Inspector
          key={sel.id}
          story={sel}
          user={user}
          onClose={() => setSelected(null)}
          onSave={(fields) => {
            patch({ ...sel, ...fields } as Story);
            send({ action: 'update', id: sel.id, fields }, sel);
          }}
          onMove={(stage) => {
            const i = STORY_STAGES.indexOf(stage as (typeof STORY_STAGES)[number]);
            const y = HEAD + 16 + (stories ?? []).filter((s) => s.stage === stage).length * (CARD_H + 16);
            send({ action: 'move', id: sel.id, stage, x: cardX(i), y }, sel);
          }}
          onApprove={(approved) => send({ action: 'approve', id: sel.id, approved })}
          onVideo={(body) => send({ ...body, id: sel.id })}
          onClaim={() => send({ action: 'claim', id: sel.id })}
          onPlan={() => setPlanning(sel.id)}
          onDelete={async () => {
            if (!confirm('Delete this story?')) return;
            try {
              await api('/api/os/stories', { action: 'delete', id: sel.id });
              setStories((all) => (all ?? []).filter((s) => s.id !== sel.id));
              setSelected(null);
            } catch (e) {
              notify(e instanceof Error ? e.message : 'Could not delete.');
            }
          }}
        />
      )}
      {planStory && <StoryPlanner key={planStory.id} story={planStory} user={user} notify={notify} onStory={patchStory} onClose={() => setPlanning(null)} />}
    </div>
  );
}

function Canvas({
  stories,
  selected,
  onSelect,
  onCreate,
  onDrop,
}: {
  stories: Story[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  onCreate: (stage: string, at?: { x: number; y: number }) => void;
  onDrop: (s: Story, x: number, y: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 24, y: 8, z: 1 });
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number; x: number; y: number; moved: boolean } | null>(null);
  const pan = useRef<{ sx: number; sy: number; vx: number; vy: number } | null>(null);

  // Unplaced cards (x and y both 0) stack in their lane.
  const placed = useMemo(() => {
    const next: Record<string, number> = {};
    for (const s of stories) if (s.x || s.y) next[s.stage] = Math.max(next[s.stage] ?? HEAD + 16, s.y + CARD_H + 16);
    return stories.map((s) => {
      const i = Math.max(0, STORY_STAGES.indexOf(s.stage as (typeof STORY_STAGES)[number]));
      if (s.x || s.y) return s;
      const y = next[s.stage] ?? HEAD + 16;
      next[s.stage] = y + CARD_H + 16;
      return { ...s, x: cardX(i), y };
    });
  }, [stories]);

  const height = Math.max(900, ...placed.map((s) => s.y + CARD_H + 240));
  const width = laneX(STORY_STAGES.length) - GAP;

  const toWorld = (cx: number, cy: number) => {
    const r = box.current!.getBoundingClientRect();
    return { x: (cx - r.left - view.x) / view.z, y: (cy - r.top - view.y) / view.z };
  };

  const zoomAt = (cx: number, cy: number, factor: number) => {
    const r = box.current!.getBoundingClientRect();
    setView((v) => {
      const z = Math.min(1.6, Math.max(0.35, v.z * factor));
      const px = cx - r.left;
      const py = cy - r.top;
      return { z, x: px - ((px - v.x) / v.z) * z, y: py - ((py - v.y) / v.z) * z };
    });
  };

  const fit = () => {
    const r = box.current!.getBoundingClientRect();
    const z = Math.min(1, Math.max(0.35, (r.width - 48) / width));
    setView({ x: 24, y: 8, z });
  };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.01));
      else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  const lane = drag ? laneOf(drag.x + CARD_W / 2) : -1;

  return (
    <div
      ref={box}
      className={`st-canvas${pan.current ? ' st-panning' : ''}`}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('.st-card, .st-zoom, .st-lane-add')) return;
        onSelect(null);
        pan.current = { sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (pan.current) {
          const p = pan.current;
          setView((v) => ({ ...v, x: p.vx + e.clientX - p.sx, y: p.vy + e.clientY - p.sy }));
        } else if (drag) {
          const w = toWorld(e.clientX, e.clientY);
          setDrag((d) => d && { ...d, x: w.x - d.dx, y: Math.max(HEAD + 8, w.y - d.dy), moved: d.moved || Math.abs(w.x - d.dx - d.x) + Math.abs(w.y - d.dy - d.y) > 3 });
        }
      }}
      onPointerUp={() => {
        pan.current = null;
        if (drag) {
          const s = placed.find((x) => x.id === drag.id);
          if (s && drag.moved) onDrop(s, drag.x, drag.y);
          else if (s) onSelect(s.id);
          setDrag(null);
        }
      }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('.st-card')) return;
        const w = toWorld(e.clientX, e.clientY);
        const i = laneOf(w.x);
        onCreate(STORY_STAGES[i], { x: cardX(i), y: Math.max(HEAD + 16, w.y - 20) });
      }}
    >
      <div className="st-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`, width, height }}>
        {STORY_STAGES.map((stage, i) => {
          const count = placed.filter((s) => s.stage === stage).length;
          return (
            <div key={stage} className={`st-lane${lane === i ? ' st-lane-hot' : ''}`} style={{ left: laneX(i), width: LANE_W, height }}>
              <div className="st-lane-head">
                <span className="st-lane-name">{stage}</span>
                <span className="st-lane-count">{count}</span>
                <button className="st-lane-add" onClick={() => onCreate(stage)} aria-label={`New story in ${stage}`}>
                  +
                </button>
              </div>
            </div>
          );
        })}
        {placed.map((s) => {
          const d = drag?.id === s.id ? drag : null;
          return (
            <StoryCard
              key={s.id}
              story={s}
              x={d ? d.x : s.x}
              y={d ? d.y : s.y}
              lifted={!!d?.moved}
              active={selected === s.id}
              onPointerDown={(e) => {
                e.stopPropagation();
                const w = toWorld(e.clientX, e.clientY);
                setDrag({ id: s.id, dx: w.x - s.x, dy: w.y - s.y, x: s.x, y: s.y, moved: false });
                box.current?.setPointerCapture(e.pointerId);
              }}
            />
          );
        })}
      </div>
      {placed.length === 0 && (
        <div className="st-canvas-hint">
          <p className="st-empty-title">Your board is empty</p>
          <p className="aos-muted">Double-click anywhere to drop a story there, or press New story.</p>
        </div>
      )}
      <div className="st-zoom" role="group" aria-label="Zoom">
        <button onClick={() => zoomAt(box.current!.getBoundingClientRect().left + 200, box.current!.getBoundingClientRect().top + 200, 1 / 1.2)} aria-label="Zoom out">
          −
        </button>
        <span>{Math.round(view.z * 100)}%</span>
        <button onClick={() => zoomAt(box.current!.getBoundingClientRect().left + 200, box.current!.getBoundingClientRect().top + 200, 1.2)} aria-label="Zoom in">
          +
        </button>
        <button onClick={fit}>Fit</button>
      </div>
    </div>
  );
}

function StoryCard({
  story: s,
  x,
  y,
  lifted,
  active,
  onPointerDown,
}: {
  story: Story;
  x: number;
  y: number;
  lifted: boolean;
  active: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
}) {
  const waiting = s.stage === 'Guest review' && s.guest && !s.guest_approved;
  return (
    <div
      className={`st-card${lifted ? ' st-lifted' : ''}${active ? ' st-active' : ''}`}
      style={{ left: x, top: y, width: CARD_W, ['--st-color' as string]: COLOR[s.color] ?? COLOR.Gold }}
      onPointerDown={onPointerDown}
      role="button"
      tabIndex={0}
      aria-label={`${s.title}, ${s.stage}`}
    >
      <div className="st-card-top">
        <span className="st-card-format">{s.format || 'Story'}</span>
        {s.due && <span className="st-card-due">{new Date(`${s.due}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}
      </div>
      <p className="st-card-title">{s.title || 'Untitled story'}</p>
      {s.guest && <p className="st-card-guest">with {s.guest}</p>}
      <div className="st-card-foot">
        <div className="st-card-brands">
          {s.brands.map((b) => (
            <span key={b} className="st-brand">
              {b === 'nameimagelikeness.org' ? 'NIL.org' : b === 'Law for Athletes' ? 'LfA' : 'Report'}
            </span>
          ))}
          {s.guest_approved && <span className="st-ok">Approved</span>}
          {waiting && <span className="st-wait">Awaiting guest</span>}
          {s.plan_status === 'Submitted' && <span className="st-wait">Plan in review</span>}
          {s.plan_status === 'Changes requested' && <span className="st-bad">Plan changes</span>}
          {s.plan_status === 'Approved' && !s.video_review && <span className="st-ok">Plan approved</span>}
          {s.video_review === 'Submitted' && <span className="st-wait">Video in review</span>}
          {s.video_review === 'Changes requested' && <span className="st-bad">Video changes</span>}
          {s.video_review === 'Approved' && s.stage !== 'Published' && <span className="st-ok">Video approved</span>}
        </div>
        {s.owner_name && <Avatar name={s.owner_name} size={22} />}
      </div>
    </div>
  );
}

function ListView({ stories, onSelect, onCreate }: { stories: Story[]; onSelect: (id: string) => void; onCreate: (stage: string) => void }) {
  return (
    <div className="st-list">
      {STORY_STAGES.map((stage) => {
        const rows = stories.filter((s) => s.stage === stage);
        return (
          <section key={stage} className="st-list-sec">
            <div className="st-list-head">
              <span>{stage}</span>
              <span className="st-lane-count">{rows.length}</span>
              <button className="st-lane-add" onClick={() => onCreate(stage)} aria-label={`New story in ${stage}`}>
                +
              </button>
            </div>
            {rows.length === 0 ? (
              <p className="aos-muted aos-small st-list-none">Nothing here yet.</p>
            ) : (
              rows.map((s) => (
                <button key={s.id} className="st-list-row" onClick={() => onSelect(s.id)} style={{ ['--st-color' as string]: COLOR[s.color] ?? COLOR.Gold }}>
                  <span className="st-list-title">{s.title || 'Untitled story'}</span>
                  <span className="aos-muted aos-small">{[s.format, s.guest && `with ${s.guest}`, s.owner_name].filter(Boolean).join(' · ')}</span>
                </button>
              ))
            )}
          </section>
        );
      })}
    </div>
  );
}

function Inspector({
  story: s,
  user,
  onClose,
  onSave,
  onMove,
  onApprove,
  onClaim,
  onDelete,
  onVideo,
  onPlan,
}: {
  onPlan: () => void;
  onVideo: (body: Record<string, unknown>) => Promise<Story | undefined>;
  story: Story;
  user: OsUser;
  onClose: () => void;
  onSave: (f: Partial<Story>) => void;
  onMove: (stage: string) => void;
  onApprove: (v: boolean) => void;
  onClaim: () => void;
  onDelete: () => void;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const canDelete = user.role === 'Admin' || s.owner_rec === user.id;
  return (
    <aside className="st-inspector" aria-label="Story details">
      <div className="st-insp-head">
        <select className="st-stage-select" value={s.stage} onChange={(e) => onMove(e.target.value)} aria-label="Stage">
          {STORY_STAGES.map((st) => (
            <option key={st}>{st}</option>
          ))}
        </select>
        <button className="st-x" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      <button className="sp-open" onClick={onPlan}>
        <span>
          <b>{s.plan_status ? 'Open story plan' : 'Plan this story'}</b>
          <span className="aos-muted aos-small">{s.plan_status ? PLAN_LABEL[s.plan_status] : 'Brief, board, shoot and review, from the 60 second template'}</span>
        </span>
        <span aria-hidden="true">→</span>
      </button>
      <Inline className="st-insp-title" value={s.title} placeholder="Story title" onCommit={(title) => onSave({ title })} />
      <Inline multiline className="st-insp-summary" value={s.summary} placeholder="What’s the story? The angle, the moment, why it matters to athletes." onCommit={(summary) => onSave({ summary })} />

      <div className="st-field">
        <span className="st-label">Format</span>
        <div className="st-chips">
          {FORMATS.map((f) => (
            <button key={f} className="st-chip" aria-pressed={s.format === f} onClick={() => onSave({ format: s.format === f ? '' : f })}>
              {f}
            </button>
          ))}
        </div>
      </div>
      <div className="st-field">
        <span className="st-label">Brands</span>
        <div className="st-chips">
          {BRANDS.map((b) => (
            <button key={b} className="st-chip" aria-pressed={s.brands.includes(b)} onClick={() => onSave({ brands: s.brands.includes(b) ? s.brands.filter((x) => x !== b) : [...s.brands, b] })}>
              {b}
            </button>
          ))}
        </div>
      </div>
      <div className="st-field">
        <span className="st-label">Guest</span>
        <Inline value={s.guest} placeholder="Who is this story about?" onCommit={(guest) => onSave({ guest })} />
        {s.guest && (
          <label className="st-approve">
            <input type="checkbox" checked={s.guest_approved} onChange={(e) => onApprove(e.target.checked)} />
            <span>
              Guest approved this piece
              {s.guest_approved_on && <span className="aos-muted aos-small"> · {s.guest_approved_on}</span>}
            </span>
          </label>
        )}
        {s.guest && !s.guest_approved && <p className="aos-small aos-muted">It can’t be marked Published until the guest’s approval is logged.</p>}
      </div>
      <div className="st-two">
        <div className="st-field">
          <span className="st-label">Due</span>
          <input type="date" className="aos-input" value={s.due} onChange={(e) => onSave({ due: e.target.value })} />
        </div>
        <div className="st-field">
          <span className="st-label">Color</span>
          <div className="st-colors">
            {STORY_COLORS.map((c) => (
              <button key={c} className="st-dot" style={{ background: COLOR[c] }} aria-pressed={s.color === c} aria-label={c} onClick={() => onSave({ color: c })} />
            ))}
          </div>
        </div>
      </div>
      <div className="st-field">
        <span className="st-label">Source article</span>
        <Inline value={s.source_url} placeholder="https://" onCommit={(source_url) => onSave({ source_url })} />
      </div>
      <VideoPanel s={s} user={user} onVideo={onVideo} />
      <div className="st-field">
        <span className="st-label">Published links</span>
        <Inline multiline value={s.published_links} placeholder="One link per line, once it’s live" onCommit={(published_links) => onSave({ published_links })} />
      </div>
      <div className="st-insp-foot">
        <span className="st-owner">
          {s.owner_name ? (
            <>
              <Avatar name={s.owner_name} size={22} /> {s.owner_name}
            </>
          ) : (
            <span className="aos-muted">No owner</span>
          )}
        </span>
        {s.owner_rec !== user.id && (
          <button className="aos-ghost" onClick={onClaim}>
            Take it
          </button>
        )}
        {canDelete && (
          <button className="st-danger" onClick={onDelete}>
            Delete
          </button>
        )}
      </div>
    </aside>
  );
}

// Submit a video for review, or review one (admins). Videos are links: files are too big to upload here.
function VideoPanel({ s, user, onVideo }: { s: Story; user: OsUser; onVideo: (b: Record<string, unknown>) => Promise<Story | undefined> }) {
  const [link, setLink] = useState(s.video_link);
  const [c, setC] = useState({ captions: false, sources: false, release: false });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const admin = user.role === 'Admin';
  const canSubmit = !s.video_review || s.video_review === 'Changes requested';
  const go = async (b: Record<string, unknown>) => {
    setBusy(true);
    const out = await onVideo(b);
    setBusy(false);
    if (out) setNote('');
  };
  return (
    <div className="st-field vd-panel">
      <span className="st-label">Video</span>
      {s.video_review && (
        <div className={`vd-status vd-${s.video_review.replace(/\s/g, '').toLowerCase()}`}>
          <b>{s.video_review === 'Submitted' ? 'In review' : s.video_review}</b>
          {s.submitted_at && <span className="aos-muted aos-small"> · submitted {s.submitted_at}</span>}
          {s.video_link && (
            <a href={s.video_link} target="_blank" rel="noreferrer" className="vd-link">
              Watch
            </a>
          )}
          {s.review_note && <p className="vd-note">{s.review_note}</p>}
        </div>
      )}
      {canSubmit && (
        <div className="vd-form">
          <input className="aos-input" placeholder="Video link (Drive, Dropbox or unlisted YouTube)" value={link} onChange={(e) => setLink(e.target.value)} />
          <label className="st-approve"><input type="checkbox" checked={c.captions} onChange={(e) => setC({ ...c, captions: e.target.checked })} /><span>Captions done</span></label>
          <label className="st-approve"><input type="checkbox" checked={c.sources} onChange={(e) => setC({ ...c, sources: e.target.checked })} /><span>Facts and sources cited</span></label>
          <label className="st-approve"><input type="checkbox" checked={c.release} onChange={(e) => setC({ ...c, release: e.target.checked })} /><span>Everyone on camera signed a release</span></label>
          <input className="aos-input" placeholder="Note for the reviewer (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="aos-btn st-btn-sm" disabled={busy || !link.trim()} onClick={() => go({ action: 'submit_video', link, checklist: c, note })}>
            {busy ? 'Submitting' : s.video_review === 'Changes requested' ? 'Resubmit video' : 'Submit video'}
          </button>
        </div>
      )}
      {admin && s.video_review === 'Submitted' && (
        <div className="vd-form">
          <input className="aos-input" placeholder="Note (needed if you ask for changes)" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="vd-actions">
            <button className="aos-btn st-btn-sm" disabled={busy} onClick={() => go({ action: 'review_video', decision: 'Approved', note })}>
              Approve
            </button>
            <button className="aos-ghost" disabled={busy || !note.trim()} onClick={() => go({ action: 'review_video', decision: 'Changes requested', note })}>
              Request changes
            </button>
          </div>
        </div>
      )}
      {s.video_review === 'Approved' && s.stage !== 'Published' && <p className="aos-small aos-muted">Approved. Post it, add the live links below, then move the story to Published.</p>}
    </div>
  );
}
