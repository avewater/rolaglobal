'use client';

// Staff profile: each person edits their own.
import { useEffect, useState } from 'react';
import { api } from './crm';
import { PROFILE_KEYS, profileComplete, type OsUser, type Profile } from '@/lib/os-roles';

/* ---------------- Profile ---------------- */

const PROFILE_LABELS: Record<(typeof PROFILE_KEYS)[number], { label: string; placeholder?: string; type?: string }> = {
  title: { label: 'Title', placeholder: 'e.g. Outreach Coordinator' },
  email: { label: 'Work email', type: 'email' },
  phone: { label: 'Phone', type: 'tel' },
  linkedin: { label: 'LinkedIn', placeholder: 'linkedin.com/in/...' },
  instagram: { label: 'Instagram', placeholder: '@handle' },
  x: { label: 'X', placeholder: '@handle' },
  tiktok: { label: 'TikTok', placeholder: '@handle' },
  website: { label: 'Website', placeholder: 'yoursite.com' },
};

export function ProfileForm({ user, onSaved, notify }: { user: OsUser; onSaved: (u: OsUser) => void; notify: (m: string) => void }) {
  const [f, setF] = useState<Profile & { name: string }>({ name: user.name, ...user.profile });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const r = await api<{ user: OsUser }>('/api/os/profile', f);
      onSaved(r.user);
      notify('Profile saved.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="aos-stack" onSubmit={submit}>
      <div className="aos-eyebrow">Your profile</div>
      {!profileComplete(user.profile) && <p className="aos-small aos-muted">Add your title, work email and phone so the team knows how to reach you.</p>}
      <div className="aos-grid2">
        <label className="aos-field"><span>Name</span><input className="aos-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={120} /></label>
        {PROFILE_KEYS.map((k) => (
          <label key={k} className="aos-field">
            <span>{PROFILE_LABELS[k].label}</span>
            <input className="aos-input" type={PROFILE_LABELS[k].type || 'text'} value={f[k]} placeholder={PROFILE_LABELS[k].placeholder} onChange={(e) => setF({ ...f, [k]: e.target.value })} maxLength={300} />
          </label>
        ))}
      </div>
      <p className="aos-small aos-muted">Your role and access are managed by Michael. Change your passkey below. Never put passwords in these fields.</p>
      {err && <p className="aos-error">{err}</p>}
      <button className="aos-btn aos-self-start" disabled={busy}>{busy ? 'Saving' : 'Save profile'}</button>
    </form>
  );
}

/* ---------------- Passkey ---------------- */

// Change your own passkey. Starter passkeys from Michael should be replaced on first sign-in.
export function PasskeyForm({ starter, onChanged, notify }: { starter: boolean; onChanged: () => void; notify: (m: string) => void }) {
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (f.next !== f.confirm) return setErr('The new passkeys do not match.');
    setBusy(true);
    try {
      await api('/api/os/profile', { action: 'passkey', current: f.current, next: f.next });
      setF({ current: '', next: '', confirm: '' });
      notify('Passkey changed. Use the new one next time you sign in, and update it in 1Password.');
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not change your passkey.');
    } finally {
      setBusy(false);
    }
  };
  const type = show ? 'text' : 'password';
  return (
    <form className="aos-stack" id="passkey" onSubmit={submit}>
      <div className="aos-eyebrow">Your passkey</div>
      {starter && <div className="aos-banner">You are using a starter passkey. Set your own now.</div>}
      <p className="aos-small aos-muted">At least 12 characters. Save it in 1Password and never share it, not even with teammates.</p>
      <div className="aos-grid2">
        <label className="aos-field"><span>Current passkey</span><input className="aos-input" type={type} autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} required maxLength={100} /></label>
        <span />
        <label className="aos-field"><span>New passkey</span><input className="aos-input" type={type} autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} required minLength={12} maxLength={100} /></label>
        <label className="aos-field"><span>New passkey again</span><input className="aos-input" type={type} autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} required minLength={12} maxLength={100} /></label>
      </div>
      <label className="aos-small"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show passkeys</label>
      {err && <p className="aos-error">{err}</p>}
      <button className="aos-btn aos-self-start" disabled={busy}>{busy ? 'Saving' : 'Change passkey'}</button>
    </form>
  );
}

/* ---------------- Team sign-in (admin) ---------------- */

type Member = { id: string; name: string; title: string; role: string; active: boolean; hasPasskey: boolean; starter: boolean };

// Admin: issue a starter passkey. It is shown once here; give it to the person directly, never by chat or email.
export function TeamPasskeys({ notify }: { notify: (m: string) => void }) {
  const [team, setTeam] = useState<Member[] | null>(null);
  const [busy, setBusy] = useState('');
  const [issued, setIssued] = useState<{ name: string; passkey: string } | null>(null);
  const load = () => api<{ team: Member[] }>('/api/os/admin/passkeys').then((r) => setTeam(r.team)).catch(() => setTeam([]));
  useEffect(() => {
    load();
  }, []);
  const issue = async (m: Member) => {
    if (m.hasPasskey && !window.confirm(`Replace ${m.name}'s passkey? Their current one stops working right away.`)) return;
    setBusy(m.id);
    try {
      const r = await api<{ name: string; passkey: string }>('/api/os/admin/passkeys', { rep: m.id });
      setIssued(r);
      load();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not issue a passkey.');
    } finally {
      setBusy('');
    }
  };
  if (!team) return null;
  const status = (m: Member) => (!m.hasPasskey ? 'No passkey yet' : !m.active ? 'Switched off' : m.starter ? 'Starter passkey, not changed yet' : 'Set their own');
  return (
    <div className="aos-stack">
      <div className="aos-eyebrow">Team sign-in</div>
      <p className="aos-small aos-muted">Add new people in Airtable (Reps: name and role). Then press Starter passkey here. It switches them on and shows the passkey once.</p>
      {issued && (
        <div className="aos-panel aos-stack">
          <span className="aos-small">Starter passkey for {issued.name}. Give it to them directly, not by chat or email. It is not shown again.</span>
          <code className="aos-h2" style={{ letterSpacing: '0.08em', userSelect: 'all' }}>{issued.passkey}</code>
          <div className="aos-row">
            <button className="aos-btn aos-btn-sm" onClick={() => navigator.clipboard?.writeText(issued.passkey).then(() => notify('Copied.'))}>Copy</button>
            <button className="aos-ghost" onClick={() => setIssued(null)}>Done</button>
          </div>
        </div>
      )}
      <div className="aos-table-wrap">
        <table className="aos-table aos-table-static">
          <thead><tr><th>Person</th><th>Role</th><th>Sign-in</th><th /></tr></thead>
          <tbody>
            {team.map((m) => (
              <tr key={m.id}>
                <td className="aos-row-title">{m.name}{m.title && <span className="aos-muted aos-small"> · {m.title}</span>}</td>
                <td>{m.role === 'VA' ? 'Outreach' : m.role || <span className="aos-muted">None</span>}</td>
                <td className={m.hasPasskey && m.active && !m.starter ? '' : 'aos-muted'}>{status(m)}</td>
                <td><button className="aos-btn aos-btn-sm" disabled={!!busy || !m.role} onClick={() => issue(m)}>{busy === m.id ? 'Issuing' : m.hasPasskey ? 'Reset' : 'Starter passkey'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
