'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './crm';
import { Empty, timeAgo, useAutosave } from './studio-ui';
import { BRANDS, type Candidate, type Interview, type Note, type OsUser } from '@/lib/os-roles';

// Interviews: a transcript goes in, up to 100 story candidates come out with the exact quote behind each,
// ranked for our audience. The team picks, cites, comments and redrafts, then sends the best to the story board.
export function InterviewsView({ user, notify }: { user: OsUser; notify: (m: string) => void }) {
  const [list, setList] = useState<Interview[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    api<{ interviews: Interview[] }>('/api/os/interviews')
      .then((j) => {
        setList(j.interviews);
        if (j.interviews[0] && window.innerWidth >= 860) setOpen(j.interviews[0].id);
      })
      .catch((e) => {
        notify(e instanceof Error ? e.message : 'Could not load interviews.');
        setList([]);
      });
  }, [notify]);

  const upsert = (iv: Interview) => setList((all) => (all ?? []).some((x) => x.id === iv.id) ? (all ?? []).map((x) => (x.id === iv.id ? iv : x)) : [iv, ...(all ?? [])]);
  const current = list?.find((i) => i.id === open) ?? null;

  return (
    <div className={`iv-wrap${current ? ' iv-has-open' : ''}`}>
      <div className="iv-side">
        <button className="aos-btn st-btn-sm iv-add" onClick={() => setAdding(true)}>
          New interview
        </button>
        {list === null ? (
          <p className="nt-none">Loading</p>
        ) : list.length === 0 ? (
          <p className="nt-none">No interviews yet. Add a transcript from Zoom or your AI note taker.</p>
        ) : (
          list.map((iv) => (
            <button key={iv.id} className="nt-item" aria-current={open === iv.id} onClick={() => setOpen(iv.id)}>
              <span className="nt-item-title">{iv.guest}</span>
              <span className="nt-item-meta">
                <span>{iv.held_on ? new Date(`${iv.held_on}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : timeAgo(iv.created)}</span>
                <span className="nt-item-preview">{iv.status === 'New' ? 'Ready to extract' : `${iv.candidates.length} stories · ${iv.candidates.filter((c) => c.picked).length} picked`}</span>
              </span>
            </button>
          ))
        )}
      </div>
      <div className="iv-main">
        {current ? (
          <InterviewPage key={current.id} iv={current} user={user} onChange={upsert} onBack={() => setOpen(null)} onDeleted={() => {
            setList((all) => (all ?? []).filter((x) => x.id !== current.id));
            setOpen(null);
          }} notify={notify} />
        ) : (
          <div className="nt-blank">
            <Empty title="Turn a conversation into stories">Add an interview transcript. The AI finds every story in it, ranks them and shows the exact quote behind each one.</Empty>
          </div>
        )}
      </div>
      {adding && (
        <AddInterview
          onClose={() => setAdding(false)}
          onCreated={(iv) => {
            upsert(iv);
            setOpen(iv.id);
            setAdding(false);
          }}
          notify={notify}
        />
      )}
    </div>
  );
}

function AddInterview({ onClose, onCreated, notify }: { onClose: () => void; onCreated: (iv: Interview) => void; notify: (m: string) => void }) {
  const [guest, setGuest] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [source, setSource] = useState('Zoom');
  const [text, setText] = useState('');
  const [rec, setRec] = useState(false);
  const [brands, setBrands] = useState(false);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="lb-modal" role="dialog" aria-modal="true" aria-label="New interview" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="lb-modal-body ev-new"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const j = await api<{ interview: Interview }>('/api/os/interviews', { action: 'create', guest, held_on: date, source, transcript: text, consent_recording: rec, consent_all_brands: brands });
            onCreated(j.interview);
          } catch (err) {
            notify(err instanceof Error ? err.message : 'Could not save the interview.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="lb-modal-head">
          <p className="aos-h3">New interview</p>
          <button type="button" className="st-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <input className="ev-new-name" autoFocus placeholder="Guest name" value={guest} onChange={(e) => setGuest(e.target.value)} required />
        <div className="st-two">
          <label className="st-field">
            <span className="st-label">Date</span>
            <input type="date" className="aos-input" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="st-field">
            <span className="st-label">Transcript from</span>
            <select className="aos-input" value={source} onChange={(e) => setSource(e.target.value)}>
              <option>Zoom</option>
              <option>AI note taker</option>
              <option>Manual</option>
            </select>
          </label>
        </div>
        <div className="iv-drop">
          <button type="button" className="aos-ghost" onClick={() => file.current?.click()}>
            Upload transcript (.vtt, .srt, .txt)
          </button>
          <input
            ref={file}
            type="file"
            accept=".vtt,.srt,.txt,.md,text/plain,text/vtt"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setText(await f.text());
            }}
          />
          <span className="aos-muted aos-small">or paste it below</span>
        </div>
        <textarea className="aos-input iv-paste" rows={8} placeholder="Paste the transcript" value={text} onChange={(e) => setText(e.target.value)} />
        <p className="aos-muted aos-small">{text ? `${text.length.toLocaleString()} characters` : 'Zoom: Recordings › your meeting › Audio transcript › Download.'}</p>
        <label className="st-approve">
          <input type="checkbox" checked={rec} onChange={(e) => setRec(e.target.checked)} />
          <span>Guest agreed to be recorded</span>
        </label>
        <label className="st-approve">
          <input type="checkbox" checked={brands} onChange={(e) => setBrands(e.target.checked)} />
          <span>Guest agreed to use across our three brands</span>
        </label>
        <div className="lb-modal-foot">
          <button type="button" className="aos-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="aos-btn st-btn-sm" disabled={busy || !text.trim() || !guest.trim()}>
            {busy ? 'Saving' : 'Save interview'}
          </button>
        </div>
      </form>
    </div>
  );
}

function InterviewPage({
  iv,
  user,
  onChange,
  onBack,
  onDeleted,
  notify,
}: {
  iv: Interview;
  user: OsUser;
  onChange: (iv: Interview) => void;
  onBack: () => void;
  onDeleted: () => void;
  notify: (m: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'top' | 'all' | 'notes'>('top');
  const [brand, setBrand] = useState('');
  const [q, setQ] = useState('');

  const act = useCallback(
    async (body: Record<string, unknown>) => {
      try {
        const j = await api<{ interview: Interview }>('/api/os/interviews', { id: iv.id, ...body });
        onChange(j.interview);
        return true;
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Could not save.');
        return false;
      }
    },
    [iv.id, onChange, notify],
  );

  const extract = async () => {
    setBusy(true);
    const ok = await act({ action: 'extract' });
    setBusy(false);
    if (ok) setTab('top');
  };

  const picked = iv.candidates.filter((c) => c.picked);
  const top = iv.candidates.filter((c) => !c.picked).slice(0, Math.max(0, 5 - picked.length));
  const all = useMemo(() => {
    const t = q.trim().toLowerCase();
    return iv.candidates.filter((c) => (!brand || c.brand === brand) && (!t || `${c.title} ${c.angle} ${c.quote}`.toLowerCase().includes(t)));
  }, [iv.candidates, brand, q]);

  return (
    <div className="iv-page">
      <div className="iv-head">
        <button className="nt-back" onClick={onBack}>
          ‹ Interviews
        </button>
        <div className="iv-title">
          <p className="ev-hero-title iv-guest">{iv.guest}</p>
          <p className="aos-muted aos-small">
            {iv.held_on && new Date(`${iv.held_on}T12:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })} · {iv.source} · {iv.transcript_chars ? `${Math.round(iv.transcript_chars / 1000)}k characters` : 'transcript saved'} · added by {iv.created_by}
          </p>
          <div className="ev-flags">
            <button className={iv.consent_recording ? 'st-ok iv-flag' : 'st-wait iv-flag'} onClick={() => act({ action: 'consent', consent_recording: !iv.consent_recording })}>
              {iv.consent_recording ? 'Recording approved' : 'Recording consent not logged'}
            </button>
            <button className={iv.consent_all_brands ? 'st-ok iv-flag' : 'st-wait iv-flag'} onClick={() => act({ action: 'consent', consent_all_brands: !iv.consent_all_brands })}>
              {iv.consent_all_brands ? 'OK for all three brands' : 'Brand use not confirmed'}
            </button>
          </div>
        </div>
        <button className="aos-btn st-btn-sm" onClick={extract} disabled={busy}>
          {busy ? 'Reading the interview' : iv.candidates.length ? 'Extract again' : 'Extract stories'}
        </button>
      </div>

      {busy && <div className="iv-working">Finding every story in the conversation. This takes a minute or two.</div>}

      <div className="lb-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'top'} onClick={() => setTab('top')}>
          Top 5
        </button>
        <button role="tab" aria-selected={tab === 'all'} onClick={() => setTab('all')}>
          All stories <span>{iv.candidates.length}</span>
        </button>
        <button role="tab" aria-selected={tab === 'notes'} onClick={() => setTab('notes')}>
          My notes
        </button>
      </div>

      {tab === 'notes' ? (
        <InterviewNotes iv={iv} user={user} notify={notify} />
      ) : iv.candidates.length === 0 ? (
        <Empty title="No stories yet">Press Extract stories. Every candidate comes with the exact quote it rests on, so the team can check it.</Empty>
      ) : tab === 'top' ? (
        <div className="iv-top">
          {picked.length > 0 && <p className="ev-month-label">Picked by the team</p>}
          {picked.map((c, i) => (
            <StoryPick key={c.id} c={c} rank={i + 1} act={act} user={user} />
          ))}
          {top.length > 0 && <p className="ev-month-label">{picked.length ? 'Strongest of the rest' : 'Ranked for our audience'}</p>}
          {top.map((c, i) => (
            <StoryPick key={c.id} c={c} rank={picked.length + i + 1} act={act} user={user} />
          ))}
        </div>
      ) : (
        <div className="iv-all">
          <div className="st-toolbar">
            <input className="aos-input st-search" placeholder="Search stories" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className="aos-input" value={brand} onChange={(e) => setBrand(e.target.value)}>
              <option value="">All brands</option>
              {BRANDS.map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </div>
          {all.map((c) => (
            <CompactRow key={c.id} c={c} act={act} />
          ))}
        </div>
      )}

      {(user.role === 'Admin' || iv.created_by === user.name) && (
        <button
          className="st-danger iv-del"
          onClick={async () => {
            if (!confirm('Delete this interview and its stories?')) return;
            try {
              await api('/api/os/interviews', { action: 'delete', id: iv.id });
              onDeleted();
            } catch (e) {
              notify(e instanceof Error ? e.message : 'Could not delete.');
            }
          }}
        >
          Delete interview
        </button>
      )}
    </div>
  );
}

const brandShort = (b: string) => (b === 'nameimagelikeness.org' ? 'NIL.org' : b === 'Law for Athletes' ? 'Law for Athletes' : 'ROLA Report');

function StoryPick({ c, rank, act, user }: { c: Candidate; rank: number; act: (b: Record<string, unknown>) => Promise<boolean>; user: OsUser }) {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [cite, setCite] = useState(c.cited);
  return (
    <article className={`iv-card${c.picked ? ' iv-picked' : ''}`}>
      <div className="iv-card-head">
        <span className="iv-rank">{rank}</span>
        <div className="iv-card-title">
          <p className="iv-h">{c.title}</p>
          <p className="aos-muted aos-small">
            {brandShort(c.brand)} · fit {c.score}
            {c.redraft && ` · ${c.redraft}`}
          </p>
        </div>
        <button className={`iv-pick${c.picked ? ' on' : ''}`} onClick={() => act({ action: 'pick', cid: c.id, picked: !c.picked })} aria-pressed={c.picked}>
          {c.picked ? 'Picked' : 'Pick'}
        </button>
      </div>
      <p className="iv-angle">{c.angle}</p>
      <blockquote className="iv-quote">“{c.quote}”</blockquote>
      <p className="aos-muted aos-small">Why it lands: {c.why}</p>

      <label className="st-field">
        <span className="st-label">Citation</span>
        <input className="aos-input" value={cite} placeholder="Timestamp, speaker or source the team verified" onChange={(e) => setCite(e.target.value)} onBlur={() => cite !== c.cited && act({ action: 'cite', cid: c.id, cited: cite })} />
      </label>

      {c.comments.length > 0 && (
        <div className="iv-comments">
          {c.comments.map((m, i) => (
            <p key={i} className="iv-comment">
              <b>{m.by}</b> {m.text} <span className="aos-muted aos-small">{timeAgo(m.at)}</span>
            </p>
          ))}
        </div>
      )}
      <form
        className="iv-comment-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!comment.trim()) return;
          if (await act({ action: 'comment', cid: c.id, text: comment })) setComment('');
        }}
      >
        <input className="aos-input" placeholder="Add your insight or direction" value={comment} onChange={(e) => setComment(e.target.value)} />
        <button className="aos-ghost" disabled={!comment.trim()}>
          Comment
        </button>
        <button
          type="button"
          className="aos-ghost iv-ai"
          disabled={busy || (!comment.trim() && !c.comments.length)}
          title="The AI rewrites this pitch using the comments"
          onClick={async () => {
            setBusy(true);
            if (await act({ action: 'redraft', cid: c.id, prompt: comment })) setComment('');
            setBusy(false);
          }}
        >
          {busy ? 'Redrafting' : 'Redraft with AI'}
        </button>
      </form>
      <div className="iv-card-foot">
        {c.story_rec ? (
          <a className="lb-link" href="#stories">
            On the story board
          </a>
        ) : (
          user.perms.includes('stories') && (
            <button className="lb-link" onClick={() => act({ action: 'to_story', cid: c.id })}>
              Send to story board
            </button>
          )
        )}
      </div>
    </article>
  );
}

function CompactRow({ c, act }: { c: Candidate; act: (b: Record<string, unknown>) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`iv-row${c.picked ? ' iv-picked' : ''}`}>
      <button className="iv-row-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="iv-score">{c.score}</span>
        <span className="iv-row-main">
          <span className="iv-row-title">{c.title}</span>
          <span className="aos-muted aos-small">{brandShort(c.brand)}</span>
        </span>
      </button>
      <button className={`iv-pick${c.picked ? ' on' : ''}`} onClick={() => act({ action: 'pick', cid: c.id, picked: !c.picked })} aria-pressed={c.picked}>
        {c.picked ? 'Picked' : 'Pick'}
      </button>
      {open && (
        <div className="iv-row-more">
          <p className="iv-angle">{c.angle}</p>
          <blockquote className="iv-quote">“{c.quote}”</blockquote>
        </div>
      )}
    </div>
  );
}

// Each person's own notes for this interview: one note per person, kept in Notes.
function InterviewNotes({ iv, user, notify }: { iv: Interview; user: OsUser; notify: (m: string) => void }) {
  const [note, setNote] = useState<Note | null | undefined>(undefined);
  const [body, setBody] = useState('');
  useEffect(() => {
    api<{ notes: Note[] }>('/api/os/notes')
      .then((j) => {
        const n = j.notes.find((x) => x.interview_rec === iv.id && x.owner_rec === user.id) ?? null;
        setNote(n);
        setBody(n?.body.split('\n').slice(1).join('\n') ?? '');
      })
      .catch(() => setNote(null));
  }, [iv.id, user.id]);
  useAutosave(body, async (b) => {
    const full = `${iv.guest} interview notes\n${b}`;
    try {
      if (note) await api('/api/os/notes', { action: 'update', id: note.id, body: full, title: `${iv.guest} interview notes` });
      else if (b.trim()) {
        const j = await api<{ note: Note }>('/api/os/notes', { action: 'create', title: `${iv.guest} interview notes`, body: full, interview_rec: iv.id });
        setNote(j.note);
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not save your notes.');
    }
  });
  if (note === undefined) return <p className="aos-muted">Loading</p>;
  return (
    <div className="iv-notes">
      <textarea className="nt-text iv-notes-text" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Your notes from the call. Saved as you type, and in Notes too." />
    </div>
  );
}
