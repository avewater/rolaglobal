'use client';

import { useMemo, useState } from 'react';
import { COLS, colOf, outcomeOf, type Col } from './pipeline';
import { fmtDate, todayET, type Crm } from './crm';
import type { Acx } from './accounts';
import { SAMPLE_FLOOR, type Contact, type Item, type School } from '@/lib/os-roles';

// Schools: every lead and account filed under its school or organization automatically.
// Match order: the lead's linked institution, then an institution whose name appears in the organization,
// then the organization as typed, then the email domain. Nobody tags anything by hand.

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const domainOf = (email?: string) => (email && email.includes('@') ? email.split('@')[1].toLowerCase() : '');

export type Group = { key: string; name: string; school?: School; people: { l: Contact; col: Col }[] };

export function groupBySchool(crm: Crm, cx: Acx, schools: School[]): Group[] {
  const accByLead = new Map(cx.accounts.filter((a) => a.lead).map((a) => [a.lead, a]));
  const touches = new Map<string, Item[]>();
  for (const i of cx.items) if (i.touch > 0) touches.set(i.account, [...(touches.get(i.account) ?? []), i]);
  const known = schools.map((s) => ({ s, n: norm(s.name) })).filter((x) => x.n.length > 2).sort((a, b) => b.n.length - a.n.length);
  const groups = new Map<string, Group>();
  const put = (key: string, name: string, school: School | undefined, l: Contact, col: Col) => {
    const g = groups.get(key) ?? { key, name, school, people: [] };
    g.people.push({ l, col });
    groups.set(key, g);
  };
  for (const l of crm.leads) {
    if (l.stage === 'Do Not Contact') continue;
    const acc = accByLead.get(l.id);
    const col = colOf(l, acc, acc ? touches.get(acc.id) ?? [] : []);
    const org = l.institution || acc?.organization || l.organization || '';
    const no = norm(org);
    const hit = (l.institution && known.find((x) => x.n === norm(l.institution.split(',')[0]))) || (no && known.find((x) => no.includes(x.n) || x.n.includes(no)));
    if (hit) put(`s:${hit.s.id}`, hit.s.name, hit.s, l, col);
    else if (no) put(`o:${no}`, org.trim(), undefined, l, col);
    else {
      const d = domainOf(acc?.email || l.email);
      put(d ? `d:${d}` : 'none', d || 'No organization yet', undefined, l, col);
    }
  }
  for (const s of schools) if (!groups.has(`s:${s.id}`) && s.core > 0) groups.set(`s:${s.id}`, { key: `s:${s.id}`, name: s.name, school: s, people: [] });
  return [...groups.values()].sort((a, b) => (a.key === 'none' ? 1 : b.key === 'none' ? -1 : b.people.length - a.people.length || a.name.localeCompare(b.name)));
}

export function SchoolsView({ crm, cx, schools }: { crm: Crm; cx: Acx; schools: School[] }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const groups = useMemo(() => groupBySchool(crm, cx, schools), [crm, cx, schools]);
  const shown = groups.filter((g) => !q.trim() || g.name.toLowerCase().includes(q.trim().toLowerCase()));
  const today = todayET();
  return (
    <div className="aos-stack">
      <div className="st-toolbar">
        <input className="aos-input st-search" placeholder="Search schools" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="aos-muted aos-small">
          {groups.filter((g) => g.key !== 'none').length} schools and organizations, grouped automatically
        </span>
      </div>
      <div className="sc-grid">
        {shown.map((g) => {
          const counts = Object.fromEntries(COLS.map((c) => [c.key, g.people.filter((p) => p.col === c.key).length])) as Record<Col, number>;
          const booked = g.people.filter((p) => outcomeOf(p.l) === 'Booked').length;
          const next = g.people
            .filter((p) => p.col !== 'outcome' && p.l.next_action_due)
            .sort((a, b) => a.l.next_action_due.localeCompare(b.l.next_action_due))[0];
          const isOpen = open === g.key;
          return (
            <article key={g.key} className={`sc-card${isOpen ? ' sc-open' : ''}`}>
              <button className="sc-head" onClick={() => setOpen(isOpen ? null : g.key)} aria-expanded={isOpen}>
                <span className="sc-band" style={{ background: bandColor(g.name) }} />
                <span className="sc-name">{g.name}</span>
                <span className="sc-sub">
                  {g.people.length} {g.people.length === 1 ? 'person' : 'people'}
                  {booked > 0 && ` · ${booked} booked`}
                </span>
                <span className="sc-stages" aria-label="People by step">
                  {COLS.map((c) => (
                    <span key={c.key} className={`sc-seg pl-col-${c.key}`} style={{ flexGrow: counts[c.key] || 0 }} title={`${c.label}: ${counts[c.key]}`} />
                  ))}
                </span>
                {next ? (
                  <span className={`sc-next${next.l.next_action_due < today ? ' pl-late' : ''}`}>
                    Next: {next.l.next_action} · {fmtDate(next.l.next_action_due)}
                  </span>
                ) : (
                  <span className="sc-next aos-muted">No next step set</span>
                )}
                {g.school && (
                  <span className="sc-research">
                    Research sample {g.school.core}/{SAMPLE_FLOOR}
                    {g.school.core >= SAMPLE_FLOOR ? ' · reportable' : ''}
                  </span>
                )}
              </button>
              {isOpen && (
                <div className="sc-people">
                  {g.people.length === 0 && <p className="aos-muted aos-small">No contacts here yet.</p>}
                  {g.people.map(({ l, col }) => (
                    <button key={l.id} className="sc-person" onClick={() => crm.open(l.id)}>
                      <span>
                        <b>{l.name}</b> <span className="aos-muted aos-small">{l.title}</span>
                      </span>
                      <span className={`sc-step pl-col-${col}`}>{col === 'outcome' ? outcomeOf(l) : COLS.find((c) => c.key === col)?.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

// A steady color per school, like course colors in Canvas.
const BANDS = ['#185FA5', '#0F6E56', '#993C1D', '#534AB7', '#993556', '#3B6D11', '#854F0B', '#0C447C'];
export function bandColor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return BANDS[h % BANDS.length];
}
