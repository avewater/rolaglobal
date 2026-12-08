'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './crm';
import { Avatar, Empty, Inline } from './studio-ui';
import { CAMPUS_PERMISSION, EVENT_STATUSES, EVENT_TYPES, type CheckItem, type OsEvent, type OsUser } from '@/lib/os-roles';

// Events: one place for every webinar, lunch-and-learn and workshop.
// Built around what planners praise most in event software: easy to use, everything in one spot,
// a dashboard that shows what needs doing now, and reusable templates.
type Rsvps = { total: number; byDate: Record<string, number>; byTime: Record<string, number> } | null;

const when = (iso: string) => (iso ? new Date(iso) : null);
const daysUntil = (iso: string) => {
  const d = when(iso);
  if (!d) return null;
  const a = new Date();
  a.setHours(0, 0, 0, 0);
  const b = new Date(d);
  b.setHours(0, 0, 0, 0);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
};
const fmtWhen = (iso: string) =>
  when(iso)?.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) ?? 'Date to be set';
const offsetLabel = (o: number) => (o === 0 ? 'Day of' : o < 0 ? `${-o} day${o === -1 ? '' : 's'} before` : `${o} day${o === 1 ? '' : 's'} after`);
const dueDate = (ev: OsEvent, c: CheckItem) => {
  const d = when(ev.starts_at);
  if (!d) return null;
  const x = new Date(d);
  x.setDate(x.getDate() + c.due_offset);
  return x;
};
const progress = (ev: OsEvent) => (ev.checklist.length ? ev.checklist.filter((c) => c.done).length / ev.checklist.length : 0);

export function EventsView({ user, notify }: { user: OsUser; notify: (m: string) => void }) {
  const [events, setEvents] = useState<OsEvent[] | null>(null);
  const [rsvps, setRsvps] = useState<Rsvps>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const j = await api<{ events: OsEvent[]; rsvps: Rsvps }>('/api/os/events');
      setEvents(j.events);
      setRsvps(j.rsvps);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not load events.');
      setEvents([]);
    }
  }, [notify]);
  useEffect(() => {
    load();
  }, [load]);

  const send = useCallback(
    async (body: Record<string, unknown>) => {
      try {
        const j = await api<{ event?: OsEvent }>('/api/os/events', body);
        if (j.event) setEvents((all) => {
          const list = all ?? [];
          return list.some((e) => e.id === j.event!.id) ? list.map((e) => (e.id === j.event!.id ? j.event! : e)) : [...list, j.event!];
        });
        return j.event;
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Could not save.');
      }
    },
    [notify],
  );

  const sorted = useMemo(() => [...(events ?? [])].sort((a, b) => (a.starts_at || '9999').localeCompare(b.starts_at || '9999')), [events]);
  const upcoming = sorted.filter((e) => e.status !== 'Done' && e.status !== 'Canceled' && (daysUntil(e.starts_at) ?? 1) >= 0);
  const past = sorted.filter((e) => !upcoming.includes(e)).reverse();
  const next = upcoming.find((e) => e.starts_at) ?? upcoming[0];
  const list = tab === 'upcoming' ? upcoming : past;
  const current = events?.find((e) => e.id === open) ?? null;

  return (
    <div className="ev-wrap">
      <div className="ev-head">
        <div className="lb-tabs" role="tablist" aria-label="Which events">
          <button role="tab" aria-selected={tab === 'upcoming'} onClick={() => setTab('upcoming')}>
            Upcoming <span>{upcoming.length}</span>
          </button>
          <button role="tab" aria-selected={tab === 'past'} onClick={() => setTab('past')}>
            Past <span>{past.length}</span>
          </button>
        </div>
        <button className="aos-btn st-btn-sm" onClick={() => setCreating(true)}>
          New event
        </button>
      </div>

      {events === null ? (
        <p className="aos-muted">Loading</p>
      ) : (
        <>
          {tab === 'upcoming' && next && <NextUp ev={next} rsvps={rsvps} onOpen={() => setOpen(next.id)} />}
          {tab === 'upcoming' && rsvps && rsvps.total > 0 && <RsvpPanel rsvps={rsvps} />}
          {list.length === 0 ? (
            <Empty title={tab === 'upcoming' ? 'Nothing on the calendar yet' : 'No past events yet'}>
              {tab === 'upcoming' ? 'Create your first event. A checklist is set up for you automatically.' : 'Finished events land here with their stats.'}
            </Empty>
          ) : (
            <Agenda events={list} onOpen={setOpen} />
          )}
        </>
      )}

      {creating && (
        <NewEvent
          onClose={() => setCreating(false)}
          onCreate={async (fields) => {
            const ev = await send({ action: 'create', fields });
            if (ev) {
              setCreating(false);
              setOpen(ev.id);
            }
          }}
        />
      )}
      {current && (
        <Drawer
          key={current.id}
          ev={current}
          user={user}
          rsvps={rsvps}
          onClose={() => setOpen(null)}
          send={send}
          onDeleted={() => {
            setEvents((all) => (all ?? []).filter((e) => e.id !== current.id));
            setOpen(null);
          }}
          onDuplicated={(id) => setOpen(id)}
          onCheck={(item, done) => {
            setEvents((all) => (all ?? []).map((e) => (e.id === current.id ? { ...e, checklist: e.checklist.map((c) => (c.id === item ? { ...c, done } : c)) } : e)));
            send({ action: 'check', id: current.id, item, done });
          }}
          notify={notify}
        />
      )}
    </div>
  );
}

function Ring({ value, label, sub }: { value: number; label: string; sub: string }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="ev-ring">
      <svg viewBox="0 0 76 76" width="76" height="76" aria-hidden>
        <circle cx="38" cy="38" r={r} fill="none" stroke="var(--line)" strokeWidth="7" />
        {v > 0 && <circle cx="38" cy="38" r={r} fill="none" stroke={v >= 1 ? 'var(--ok)' : 'var(--gold-dk)'} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${c * v} ${c}`} transform="rotate(-90 38 38)" />}
      </svg>
      <div>
        <p className="ev-ring-label">{label}</p>
        <p className="aos-muted aos-small">{sub}</p>
      </div>
    </div>
  );
}

function NextUp({ ev, rsvps, onOpen }: { ev: OsEvent; rsvps: Rsvps; onOpen: () => void }) {
  const d = daysUntil(ev.starts_at);
  const done = ev.checklist.filter((c) => c.done).length;
  const rsvpCount = ev.counts_workshop_rsvps && rsvps ? rsvps.total : null;
  const nextStep = ev.checklist.find((c) => !c.done);
  const flags: { text: string; ok: boolean }[] = [];
  if (ev.type !== 'Webinar') flags.push({ text: `Campus permission: ${ev.campus_permission || 'not set'}`, ok: ev.campus_permission === 'Approved' || ev.campus_permission === 'Not needed' });
  if (ev.filmed) flags.push({ text: 'Filmed: bring release forms', ok: ev.releases > 0 });
  flags.push({ text: ev.speaker ? `Speaker: ${ev.speaker}` : 'No speaker yet', ok: !!ev.speaker });
  return (
    <button className="ev-hero" onClick={onOpen}>
      <div className="ev-hero-main">
        <p className="ev-eyebrow">Up next · {ev.type}</p>
        <p className="ev-hero-title">{ev.name}</p>
        <p className="ev-hero-when">
          {fmtWhen(ev.starts_at)}
          {ev.campus && ` · ${ev.campus}`}
        </p>
        <div className="ev-flags">
          {flags.map((f) => (
            <span key={f.text} className={f.ok ? 'st-ok' : 'st-wait'}>
              {f.text}
            </span>
          ))}
        </div>
        {nextStep && (
          <p className="ev-nextstep">
            Next step: <b>{nextStep.text}</b>
            {dueDate(ev, nextStep) && (
              <span className="aos-muted">
                {dueDate(ev, nextStep)!.getTime() < Date.now() - 86400000 ? ' · overdue' : ` · due ${dueDate(ev, nextStep)!.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`}
              </span>
            )}
          </p>
        )}
      </div>
      <div className="ev-hero-side">
        <div className="ev-count">
          <span className="ev-count-n">{d === null ? '–' : d}</span>
          <span className="ev-count-l">{d === null ? 'no date yet' : d === 1 ? 'day to go' : 'days to go'}</span>
        </div>
        {rsvpCount !== null && <Ring value={ev.rsvp_goal ? rsvpCount / ev.rsvp_goal : 0} label={`${rsvpCount} of ${ev.rsvp_goal || '–'}`} sub="RSVPs" />}
        <Ring value={progress(ev)} label={`${done} of ${ev.checklist.length}`} sub="Checklist" />
      </div>
    </button>
  );
}

function RsvpPanel({ rsvps }: { rsvps: NonNullable<Rsvps> }) {
  const dates = Object.entries(rsvps.byDate).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...dates.map(([, n]) => n));
  return (
    <section className="ev-rsvp">
      <div className="ev-rsvp-head">
        <p className="aos-h3">Workshop RSVPs</p>
        <span className="aos-muted aos-small">{rsvps.total} total, from rolaglobal.com/workshop</span>
      </div>
      <div className="ev-bars">
        {dates.map(([d, n], i) => (
          <div key={d} className="ev-bar-row">
            <span className="ev-bar-label">{d}</span>
            <span className="ev-bar">
              <span style={{ width: `${(n / max) * 100}%` }} className={i === 0 ? 'ev-bar-top' : ''} />
            </span>
            <span className="ev-bar-n">
              {n}
              {i === 0 && <span className="ev-best"> most votes</span>}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Agenda({ events, onOpen }: { events: OsEvent[]; onOpen: (id: string) => void }) {
  const groups = new Map<string, OsEvent[]>();
  for (const e of events) {
    const k = when(e.starts_at)?.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) ?? 'Date to be set';
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  return (
    <div className="ev-agenda">
      {[...groups.entries()].map(([month, rows]) => (
        <section key={month} className="ev-month">
          <p className="ev-month-label">{month}</p>
          {rows.map((e) => {
            const d = when(e.starts_at);
            return (
              <button key={e.id} className="ev-row" onClick={() => onOpen(e.id)}>
                <span className="ev-date">
                  <span className="ev-date-dow">{d ? d.toLocaleDateString(undefined, { weekday: 'short' }) : 'TBD'}</span>
                  <span className="ev-date-day">{d ? d.getDate() : '–'}</span>
                </span>
                <span className="ev-row-main">
                  <span className="ev-row-title">{e.name}</span>
                  <span className="aos-muted aos-small">
                    {[e.type, d && d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }), e.campus || (e.type === 'Webinar' ? 'Online' : ''), e.speaker && `with ${e.speaker}`].filter(Boolean).join(' · ')}
                  </span>
                  <span className="ev-prog">
                    <span style={{ width: `${progress(e) * 100}%` }} />
                  </span>
                </span>
                <span className="ev-row-side">
                  <span className={`ev-status ev-status-${e.status}`}>{e.status}</span>
                  {e.owner_name && <Avatar name={e.owner_name} size={24} />}
                </span>
              </button>
            );
          })}
        </section>
      ))}
    </div>
  );
}

function NewEvent({ onClose, onCreate }: { onClose: () => void; onCreate: (f: Record<string, unknown>) => void }) {
  const [name, setName] = useState('');
  const [type, setType] = useState<string>('Lunch and learn');
  const [starts, setStarts] = useState('');
  const [filmed, setFilmed] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="lb-modal" role="dialog" aria-modal="true" aria-label="New event" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="lb-modal-body ev-new"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await onCreate({ name: name || 'Untitled event', type, starts_at: starts, filmed, counts_workshop_rsvps: type === 'Workshop' });
          setBusy(false);
        }}
      >
        <div className="lb-modal-head">
          <p className="aos-h3">New event</p>
          <button type="button" className="st-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <input className="ev-new-name" autoFocus placeholder="Event name" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="st-chips">
          {EVENT_TYPES.map((t) => (
            <button type="button" key={t} className="st-chip" aria-pressed={type === t} onClick={() => setType(t)}>
              {t}
            </button>
          ))}
        </div>
        <label className="st-field">
          <span className="st-label">Starts</span>
          <input type="datetime-local" className="aos-input" value={starts} onChange={(e) => setStarts(e.target.value)} />
        </label>
        <label className="st-approve">
          <input type="checkbox" checked={filmed} onChange={(e) => setFilmed(e.target.checked)} />
          <span>We’ll film it (adds release and signage steps)</span>
        </label>
        <p className="aos-muted aos-small">A checklist is created for you, timed to the event date. You can change any step.</p>
        <div className="lb-modal-foot">
          <button type="button" className="aos-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="aos-btn st-btn-sm" disabled={busy}>
            {busy ? 'Creating' : 'Create event'}
          </button>
        </div>
      </form>
    </div>
  );
}

function Drawer({
  ev,
  user,
  rsvps,
  onClose,
  send,
  onDeleted,
  onDuplicated,
  onCheck,
  notify,
}: {
  ev: OsEvent;
  user: OsUser;
  rsvps: Rsvps;
  onClose: () => void;
  send: (b: Record<string, unknown>) => Promise<OsEvent | undefined>;
  onDeleted: () => void;
  onDuplicated: (id: string) => void;
  onCheck: (item: string, done: boolean) => void;
  notify: (m: string) => void;
}) {
  const [newStep, setNewStep] = useState('');
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const save = (fields: Record<string, unknown>) => send({ action: 'update', id: ev.id, fields });
  const done = ev.checklist.filter((c) => c.done).length;
  const isPast = (daysUntil(ev.starts_at) ?? 1) < 0 || ev.status === 'Done';
  return (
    <aside className="st-inspector ev-drawer" aria-label="Event details">
      <div className="st-insp-head">
        <select className="st-stage-select" value={ev.status} onChange={(e) => save({ status: e.target.value })} aria-label="Status">
          {EVENT_STATUSES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <button className="st-x" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      <Inline className="st-insp-title" value={ev.name} placeholder="Event name" onCommit={(name) => save({ name })} />
      <div className="st-chips">
        {EVENT_TYPES.map((t) => (
          <button key={t} className="st-chip" aria-pressed={ev.type === t} onClick={() => save({ type: t })}>
            {t}
          </button>
        ))}
      </div>
      <div className="st-two">
        <label className="st-field">
          <span className="st-label">Starts</span>
          <input type="datetime-local" className="aos-input" defaultValue={ev.starts_at.slice(0, 16)} onBlur={(e) => e.target.value !== ev.starts_at.slice(0, 16) && save({ starts_at: e.target.value })} />
        </label>
        <label className="st-field">
          <span className="st-label">Ends</span>
          <input type="datetime-local" className="aos-input" defaultValue={ev.ends_at.slice(0, 16)} onBlur={(e) => e.target.value !== ev.ends_at.slice(0, 16) && save({ ends_at: e.target.value })} />
        </label>
      </div>

      <section className="ev-sec">
        <p className="st-label">Where</p>
        <Inline value={ev.campus} placeholder="Campus or school" onCommit={(campus) => save({ campus })} />
        <Inline value={ev.location} placeholder={ev.type === 'Webinar' ? 'Platform (Zoom, Meet)' : 'Room or building'} onCommit={(location) => save({ location })} />
        <Inline value={ev.join_link} placeholder="Join or RSVP link" onCommit={(join_link) => save({ join_link })} />
        {ev.type !== 'Webinar' && (
          <label className="st-field">
            <span className="st-label">Campus permission</span>
            <select className="aos-input" value={ev.campus_permission} onChange={(e) => save({ campus_permission: e.target.value })}>
              <option value="">Not set</option>
              {CAMPUS_PERMISSION.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        )}
      </section>

      <section className="ev-sec">
        <p className="st-label">People</p>
        <Inline value={ev.speaker} placeholder="Guest speaker" onCommit={(speaker) => save({ speaker })} />
        <Inline value={ev.educator} placeholder="Educator running the workshop" onCommit={(educator) => save({ educator })} />
      </section>

      <section className="ev-sec">
        <label className="st-approve">
          <input type="checkbox" checked={ev.filmed} onChange={(e) => save({ filmed: e.target.checked })} />
          <span>Filmed by our reporting team</span>
        </label>
        {ev.filmed && (
          <label className="ev-inline-num">
            Releases signed
            <input type="number" min={0} className="aos-input" defaultValue={ev.releases} onBlur={(e) => save({ releases: e.target.value })} />
          </label>
        )}
        <label className="st-approve">
          <input type="checkbox" checked={ev.counts_workshop_rsvps} onChange={(e) => save({ counts_workshop_rsvps: e.target.checked })} />
          <span>Track workshop RSVPs{ev.counts_workshop_rsvps && rsvps ? ` (${rsvps.total} so far)` : ''}</span>
        </label>
        <label className="ev-inline-num">
          RSVP goal
          <input type="number" min={0} className="aos-input" defaultValue={ev.rsvp_goal} onBlur={(e) => save({ rsvp_goal: e.target.value })} />
        </label>
      </section>

      <section className="ev-sec">
        <div className="ev-check-head">
          <p className="st-label">Checklist</p>
          <span className="aos-muted aos-small">
            {done} of {ev.checklist.length} done
          </span>
        </div>
        <div className="ev-prog ev-prog-lg">
          <span style={{ width: `${progress(ev) * 100}%` }} />
        </div>
        <div className="ev-checks">
          {ev.checklist.map((c) => {
            const due = dueDate(ev, c);
            const late = !c.done && due && due.getTime() < Date.now() - 86400000;
            return (
              <div key={c.id} className={`ev-check${c.done ? ' ev-done' : ''}`}>
                <input type="checkbox" checked={c.done} onChange={(e) => onCheck(c.id, e.target.checked)} aria-label={c.text} />
                <div className="ev-check-main">
                  <span className="ev-check-text">{c.text}</span>
                  <span className={`aos-small ${late ? 'aos-due' : 'aos-muted'}`}>
                    {offsetLabel(c.due_offset)}
                    {due && ` · ${due.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`}
                    {c.done && c.done_by && ` · done by ${c.done_by}`}
                  </span>
                </div>
                <input
                  className="ev-owner"
                  defaultValue={c.owner}
                  placeholder="Owner"
                  aria-label="Owner"
                  onBlur={(e) => e.target.value !== c.owner && send({ action: 'item_update', id: ev.id, item: c.id, owner: e.target.value })}
                />
                <button className="ev-rm" aria-label="Remove step" onClick={() => send({ action: 'remove_item', id: ev.id, item: c.id })}>
                  ×
                </button>
              </div>
            );
          })}
        </div>
        <form
          className="ev-add"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newStep.trim()) return;
            send({ action: 'add_item', id: ev.id, text: newStep, due_offset: -1 });
            setNewStep('');
          }}
        >
          <input className="aos-input" placeholder="Add a step" value={newStep} onChange={(e) => setNewStep(e.target.value)} />
          <button className="aos-ghost">Add</button>
        </form>
      </section>

      <section className="ev-sec">
        <p className="st-label">{isPast ? 'Event stats' : 'Event stats (fill in on the day)'}</p>
        <div className="ev-stats">
          {(
            [
              ['headcount', 'Headcount'],
              ['sports_count', 'Sports'],
              ['schools_count', 'Schools'],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="ev-stat">
              <input type="number" min={0} defaultValue={ev[k] || ''} placeholder="0" onBlur={(e) => Number(e.target.value) !== ev[k] && save({ [k]: e.target.value })} />
              <span>{label}</span>
            </label>
          ))}
        </div>
        <Inline multiline value={ev.top_questions} placeholder="Top questions from the room (no names)" onCommit={(top_questions) => save({ top_questions })} />
        <p className="aos-muted aos-small">Counts and questions only. Participant poll answers stay with Michael.</p>
      </section>

      <section className="ev-sec">
        <p className="st-label">Notes</p>
        <Inline multiline value={ev.notes} placeholder="Anything the team should know" onCommit={(notes) => save({ notes })} />
      </section>

      <div className="st-insp-foot">
        <span className="st-owner">
          {ev.owner_name && <Avatar name={ev.owner_name} size={22} />} {ev.owner_name}
        </span>
        <button
          className="aos-ghost"
          onClick={async () => {
            const copy = await send({ action: 'duplicate', id: ev.id });
            if (copy) {
              notify('Copied. Set the new date and you’re ready.');
              onDuplicated(copy.id);
            }
          }}
        >
          Duplicate
        </button>
        {(user.role === 'Admin' || ev.owner_rec === user.id) && (
          <button
            className="st-danger"
            onClick={async () => {
              if (!confirm('Delete this event?')) return;
              try {
                await api('/api/os/events', { action: 'delete', id: ev.id });
                onDeleted();
              } catch (e) {
                notify(e instanceof Error ? e.message : 'Could not delete.');
              }
            }}
          >
            Delete
          </button>
        )}
      </div>
    </aside>
  );
}
