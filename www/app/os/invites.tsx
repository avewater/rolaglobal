'use client';

// Athlete invites: the events team's list of college and pro athletes to invite to webinars and events.
// Sequence per event: 1 invite, 2 reminder, 3 last call (with an ask to opt in to future events). Then stop.
// The RSVP form is the opt-in. Anyone who says no, or asks to stop, is set to Declined or Do not invite.
import { useEffect, useMemo, useState } from 'react';
import { api } from './crm';
import { INVITE_CHANNELS, INVITE_MAX_TOUCHES, INVITE_SOURCES, INVITE_STATUSES, INVITE_TYPES, type Invite, type OsEvent, type OsUser } from '@/lib/os-roles';

const STOP = ['Declined', 'Do not invite', 'RSVPed', 'Opted in'];
const first = (n: string) => n.trim().split(/\s+/)[0] || 'there';
const evDate = (iso: string) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '[date]');

// Message templates. No em dashes, no pricing, no tax promises, always an easy way out.
export function inviteMessage(touch: number, inv: Invite, ev?: OsEvent) {
  const name = first(inv.name);
  const event = ev?.name || '[event name]';
  const when = ev ? evDate(ev.starts_at) : '[date]';
  const link = ev?.join_link || '[RSVP link]';
  const kind = (ev?.type || 'session').toLowerCase();
  const team = inv.team_or_school ? ` with ${inv.team_or_school}` : '';
  if (touch === 1)
    return `Hi ${name}, ROLA is hosting a ${kind} for athletes: ${event}, ${when}. Given what you are doing${team}, I thought you would get a lot out of it. You can save a spot here: ${link}\n\nNot your thing? Just say so and I won't follow up.`;
  if (touch === 2)
    return `Hi ${name}, quick reminder that ${event} is ${when}. Spots are still open: ${link}\n\nIf you'd rather not hear about these, reply and I'll take you off the list.`;
  return `Hi ${name}, last call for ${event} (${when}): ${link}\n\nIf this one doesn't work, no problem. Want me to send you future ROLA events for athletes? Just reply yes.`;
}

export function InviteList({ events, onClose, notify, user }: { events: OsEvent[]; onClose: () => void; notify: (m: string) => void; user: OsUser }) {
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<string>('Active');
  const [edit, setEdit] = useState<Invite | 'new' | null>(null);
  const upcoming = useMemo(() => events.filter((e) => e.status !== 'Done' && e.status !== 'Canceled').sort((a, b) => (a.starts_at || '9').localeCompare(b.starts_at || '9')), [events]);
  const [eventId, setEventId] = useState('');
  const ev = upcoming.find((e) => e.id === eventId) ?? upcoming[0];
  const [channel, setChannel] = useState<string>('LinkedIn');
  const [preview, setPreview] = useState<Invite | null>(null);

  useEffect(() => {
    api<{ invites: Invite[] }>('/api/os/invites').then((j) => setInvites(j.invites)).catch((e) => { notify(e instanceof Error ? e.message : 'Could not load.'); setInvites([]); });
  }, [notify]);
  const put = (i: Invite) => setInvites((xs) => (xs ?? []).some((x) => x.id === i.id) ? (xs ?? []).map((x) => (x.id === i.id ? i : x)) : [...(xs ?? []), i].sort((a, b) => a.name.localeCompare(b.name)));

  const all = invites ?? [];
  const shown = all
    .filter((i) => (status === 'All' ? true : status === 'Active' ? !STOP.includes(i.status) : i.status === status))
    .filter((i) => !q.trim() || `${i.name} ${i.team_or_school} ${i.sport} ${i.athlete_type}`.toLowerCase().includes(q.trim().toLowerCase()));
  const nextTouch = (i: Invite) => (ev && i.invited_to === ev.name ? i.touches + 1 : 1);

  const logTouch = async (i: Invite) => {
    if (!ev) return notify('Create the event first, so the invite has a link and a date.');
    try {
      const j = await api<{ invite: Invite }>('/api/os/invites', { action: 'touch', id: i.id, event: ev.name, channel });
      put(j.invite);
      notify(`Logged touch ${j.invite.touches} of ${INVITE_MAX_TOUCHES} for ${i.name}.`);
      setPreview(null);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not log.');
    }
  };
  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => notify('Message copied.'));

  return (
    <div className="lb-modal" role="dialog" aria-modal="true" aria-label="Athlete invites" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lb-modal-body ev-dir ev-inv">
        <div className="lb-modal-head">
          <div>
            <p className="aos-h3">Athlete invites</p>
            <p className="aos-muted aos-small">Invite, reminder, last call. Then stop. RSVPing is the opt-in.</p>
          </div>
          <button className="st-x" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="st-toolbar ev-inv-bar">
          <select className="aos-input" value={ev?.id ?? ''} onChange={(e) => setEventId(e.target.value)} aria-label="Event">
            {upcoming.length === 0 && <option value="">No upcoming events</option>}
            {upcoming.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
          <select className="aos-input" value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Channel">
            {INVITE_CHANNELS.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select className="aos-input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Show">
            {['Active', 'All', ...INVITE_STATUSES].map((s) => <option key={s}>{s}</option>)}
          </select>
          <input className="aos-input st-search" placeholder="Search name, team, sport" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="aos-btn st-btn-sm" onClick={() => setEdit('new')}>Add athlete</button>
        </div>
        {ev && !ev.join_link && <p className="aos-small ev-warn">This event has no RSVP link yet. Add one on the event before sending invites.</p>}
        {channel === 'Email' && <p className="aos-small ev-warn">Email invites: only to addresses from a public page, with ROLA's mailing address and an opt-out line. Wait for Sid's sign-off on email rules before the first send.</p>}
        {invites === null ? <p className="aos-muted">Loading</p> : shown.length === 0 ? <p className="aos-muted">Nobody here yet.</p> : (
          <div className="ev-dir-list">
            {shown.map((i) => {
              const n = nextTouch(i);
              const done = STOP.includes(i.status) || n > INVITE_MAX_TOUCHES;
              return (
                <div key={i.id} className="ev-inv-row">
                  <button className="ev-dir-row" onClick={() => setEdit(i)}>
                    <b>{i.name}{i.rsvp_match && <span className="aos-pill ev-inv-ok"> RSVPed</span>}</b>
                    <span className="aos-muted aos-small">{[i.athlete_type, i.sport, i.team_or_school].filter(Boolean).join(' · ')}</span>
                    <span className="aos-small">{i.status}{i.invited_to ? ` · ${i.invited_to}` : ''}{i.touches ? ` · touch ${i.touches} of ${INVITE_MAX_TOUCHES}` : ''}{i.last_touch ? ` · last ${i.last_touch}` : ''}</span>
                  </button>
                  {!done && <button className="aos-ghost" onClick={() => setPreview(i)}>{n === 1 ? 'Invite' : n === 2 ? 'Reminder' : 'Last call'}</button>}
                </div>
              );
            })}
          </div>
        )}
        <p className="aos-muted aos-small">{all.filter((i) => i.status === 'RSVPed' || i.status === 'Opted in' || i.rsvp_match).length} opted in · {all.filter((i) => i.status === 'Invited').length} in sequence · {all.filter((i) => i.status === 'To invite').length} to invite</p>
      </div>

      {preview && (() => {
        const n = nextTouch(preview);
        const text = inviteMessage(n, preview, ev);
        return (
          <div className="lb-modal" role="dialog" aria-modal="true" onClick={(e) => e.target === e.currentTarget && setPreview(null)}>
            <div className="lb-modal-body ev-new">
              <div className="lb-modal-head">
                <p className="aos-h3">{n === 1 ? 'Invite' : n === 2 ? 'Reminder' : 'Last call'} for {preview.name}</p>
                <button className="st-x" onClick={() => setPreview(null)} aria-label="Close">×</button>
              </div>
              <textarea className="aos-input" rows={8} readOnly value={text} />
              <p className="aos-muted aos-small">Send it yourself by {channel}, then log it. Timing: invite about 2 weeks out, reminder about 5 days out, last call the day before.</p>
              <div className="lb-modal-foot">
                {channel === 'LinkedIn' && preview.linkedin_url && <a className="aos-ghost" href={preview.linkedin_url} target="_blank" rel="noreferrer">Open LinkedIn</a>}
                {channel === 'Email' && preview.email && <a className="aos-ghost" href={`mailto:${preview.email}?subject=${encodeURIComponent(ev?.name || 'ROLA event')}&body=${encodeURIComponent(text)}`}>Open in email</a>}
                <button className="aos-ghost" onClick={() => copy(text)}>Copy message</button>
                <button className="aos-btn st-btn-sm" onClick={() => logTouch(preview)}>Sent, log it</button>
              </div>
            </div>
          </div>
        );
      })()}

      {edit && <InviteForm invite={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} onSaved={(i) => { put(i); setEdit(null); }} onDeleted={(id) => { setInvites((xs) => (xs ?? []).filter((x) => x.id !== id)); setEdit(null); }} notify={notify} isAdmin={user.role === 'Admin'} />}
    </div>
  );
}

const TEXT_FIELDS: [keyof Invite, string, string][] = [
  ['name', 'Name', ''],
  ['sport', 'Sport', 'Cheer, volleyball, football'],
  ['team_or_school', 'Team or school', 'e.g. 49ers Gold Rush, LMU'],
  ['headline', 'Headline or role', ''],
  ['instagram', 'Instagram', '@handle'],
  ['linkedin_url', 'LinkedIn', 'linkedin.com/in/...'],
  ['email', 'Email (public only)', ''],
  ['phone', 'Phone (public only)', ''],
  ['contact_source_url', 'Contact source', 'Page where you found the email or phone'],
];

function InviteForm({ invite, onClose, onSaved, onDeleted, notify, isAdmin }: { invite?: Invite; onClose: () => void; onSaved: (i: Invite) => void; onDeleted: (id: string) => void; notify: (m: string) => void; isAdmin: boolean }) {
  const [f, setF] = useState<Record<string, string>>(() => ({ athlete_type: 'Pro athlete', source: 'Other', status: 'To invite', ...(invite ?? {}) }) as unknown as Record<string, string>);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = Object.fromEntries(['name', 'athlete_type', 'sport', 'team_or_school', 'headline', 'instagram', 'linkedin_url', 'email', 'phone', 'contact_source_url', 'source', 'status', 'notes'].map((k) => [k, f[k] ?? '']));
      const j = await api<{ invite: Invite }>('/api/os/invites', invite ? { action: 'update', id: invite.id, fields: payload } : { action: 'create', fields: payload });
      onSaved(j.invite);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="lb-modal" role="dialog" aria-modal="true" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="lb-modal-body ev-new" onSubmit={save}>
        <div className="lb-modal-head">
          <p className="aos-h3">{invite ? invite.name : 'Add athlete'}</p>
          <button type="button" className="st-x" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="st-two ev-pf">
          <label className="st-field"><span className="st-label">Type</span>
            <select className="aos-input" value={f.athlete_type} onChange={(e) => setF({ ...f, athlete_type: e.target.value })}>{INVITE_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label className="st-field"><span className="st-label">Status</span>
            <select className="aos-input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{INVITE_STATUSES.map((t) => <option key={t}>{t}</option>)}</select></label>
          {TEXT_FIELDS.map(([k, label, ph]) => (
            <label key={k} className="st-field"><span className="st-label">{label}</span>
              <input className="aos-input" value={f[k] ?? ''} placeholder={ph} required={k === 'name'} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
          ))}
          <label className="st-field"><span className="st-label">Source</span>
            <select className="aos-input" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>{INVITE_SOURCES.map((t) => <option key={t}>{t}</option>)}</select></label>
        </div>
        <label className="st-field"><span className="st-label">Notes</span>
          <textarea className="aos-input" rows={2} value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
        <p className="aos-muted aos-small">Public contact details only, with the page they came from. If someone turns out to be under 18, or asks not to be contacted, set Do not invite: their email and phone are cleared.</p>
        <div className="lb-modal-foot">
          {invite && isAdmin && <button type="button" className="aos-ghost" onClick={async () => { if (!window.confirm(`Delete ${invite.name}?`)) return; try { await api('/api/os/invites', { action: 'delete', id: invite.id }); onDeleted(invite.id); } catch (e) { notify(e instanceof Error ? e.message : 'Could not delete.'); } }}>Delete</button>}
          <button type="button" className="aos-ghost" onClick={onClose}>Cancel</button>
          <button className="aos-btn st-btn-sm" disabled={busy || !f.name?.trim()}>{busy ? 'Saving' : 'Save'}</button>
        </div>
      </form>
    </div>
  );
}
