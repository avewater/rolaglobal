'use client';

import { useMemo, useState } from 'react';
import { ImportView, NewLead, Pipeline as LeadList, api, todayET, fmtDate, type Crm } from './crm';
import { ConnectionsView } from './connections';
import { OutreachView } from './outreach';
import { DraftsView, type Acx } from './accounts';
import { OWNERS, type Account, type Contact, type Item } from '@/lib/os-roles';

// One screen for the whole CRM, in the order the work happens:
// Lead → Account → Message → Follow-up → Outcome (Booked, No answer, Not right now).
// Every card has one obvious next button. Details open in the lead drawer or the account page.

export type Col = 'lead' | 'account' | 'message' | 'follow' | 'outcome';
export const COLS: { key: Col; label: string; hint: string }[] = [
  { key: 'lead', label: 'Leads', hint: 'New people to look at' },
  { key: 'account', label: 'Accounts', hint: 'Qualified, ready for a message' },
  { key: 'message', label: 'Message', hint: 'Drafted, waiting to send' },
  { key: 'follow', label: 'Follow-up', hint: 'Sent, next touch scheduled' },
  { key: 'outcome', label: 'Outcome', hint: 'Booked, no answer or not right now' },
];
export const NOT_NOW = 'Not right now';
export type Outcome = 'Booked' | 'Replied' | 'No answer' | 'Not right now' | 'Closed' | 'Do not contact';

export function outcomeOf(l: Contact): Outcome | null {
  if (l.stage === 'Meeting Booked' || l.stage === 'Closed Won') return 'Booked';
  if (l.stage === 'Replied') return 'Replied';
  if (l.stage === 'Do Not Contact') return 'Do not contact';
  if (l.stage === 'Closed Lost') {
    if (l.disposition_reason === 'No response') return 'No answer';
    if (l.next_action.startsWith(NOT_NOW)) return 'Not right now';
    return 'Closed';
  }
  return null;
}

export function colOf(l: Contact, acc: Account | undefined, touches: Item[]): Col {
  if (outcomeOf(l)) return 'outcome';
  if (/^Touch [123]$/.test(l.stage)) return 'follow';
  if (l.stage === 'Draft Ready' || l.stage === 'Approved') return 'message';
  if (acc) return touches.some((t) => t.status === 'Open' && t.review !== 'Stopped') ? 'message' : 'account';
  return 'lead';
}

// Everyone on the board: every lead, plus accounts entered by hand that have no lead yet.
// Those get a stand-in card (id "acc:…"); the first action on it creates and links their lead.
export type Person = { l: Contact; acc?: Account; touches: Item[]; col: Col; out: Outcome | null; virtual: boolean; task?: Item };
export function boardPeople(leads: Contact[], accounts: Account[], items: Item[]): Person[] {
  const accByLead = new Map(accounts.filter((a) => a.lead).map((a) => [a.lead, a]));
  const touchesByAcc = new Map<string, Item[]>();
  const taskByAcc = new Map<string, Item>();
  for (const i of items) {
    if (i.touch > 0) touchesByAcc.set(i.account, [...(touchesByAcc.get(i.account) ?? []), i]);
    else if (i.kind === 'Entry' && i.status === 'Open' && i.due_date) {
      const cur = taskByAcc.get(i.account);
      if (!cur || i.due_date < cur.due_date) taskByAcc.set(i.account, i);
    }
  }
  const leadIds = new Set(leads.map((l) => l.id));
  const out: Person[] = leads.map((l) => {
    const acc = accByLead.get(l.id);
    const touches = acc ? touchesByAcc.get(acc.id) ?? [] : [];
    return { l, acc, touches, col: colOf(l, acc, touches), out: outcomeOf(l), virtual: false, task: acc ? taskByAcc.get(acc.id) : undefined };
  });
  for (const acc of accounts) {
    if (acc.lead && leadIds.has(acc.lead)) continue;
    const touches = touchesByAcc.get(acc.id) ?? [];
    const sent = touches.filter((t) => t.status === 'Sent').length;
    const task = taskByAcc.get(acc.id);
    const l = standIn(acc, sent ? `Touch ${Math.min(sent, 3)}` : touches.length ? 'Draft Ready' : 'Researched', task);
    out.push({ l, acc, touches, col: colOf(l, acc, touches), out: null, virtual: true, task });
  }
  return out;
}
function standIn(acc: Account, stage: string, task?: Item): Contact {
  const owner = OWNERS.find((o) => (acc.owner_name || acc.created_by).toLowerCase().startsWith(o.toLowerCase())) || '';
  return {
    id: `acc:${acc.id}`, name: acc.name, title: acc.title, organization: acc.organization, institution: '', stage, grade: '', owner, source: '', host_type: '',
    found_url: '', fit_reason: '', found_on: '', draft_subject: '', draft_message: '', notes: '', channel: '', warm_path: '', athlete_reach: 0,
    next_action: task?.title ?? '', next_action_due: task?.due_date ?? '', last_touch: '', stage_changed_at: '', pinned_note: '', disposition_reason: '', dnc: false,
    linkedin_url: acc.linkedin, lane: '', rel_strength: '', current_work: '', must_mention: '', li_connected_on: '', email_consent: false, email_consent_on: '', email_consent_note: '',
    email: acc.email, phone: acc.phone,
  };
}

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

type Tab = 'board' | 'send' | 'add' | 'list';

// A message needs someone now: waiting for review or approval, or approved and due to send.
export const readyToSend = (i: Item, today: string) =>
  i.kind === 'Message' && i.touch > 0 && i.status === 'Open' && i.review !== 'Stopped' && (i.review !== 'Approved' ? i.touch === 1 : !!i.due_date && i.due_date <= today);

export function PipelineView({ crm, cx, tab, setTab }: { crm: Crm; cx: Acx; tab: string; setTab: (t: Tab) => void }) {
  const t = (['board', 'send', 'add', 'list'].includes(tab) ? tab : 'board') as Tab;
  const canSend = crm.user.perms.includes('edit_leads') && crm.user.perms.includes('accounts');
  const toSend = cx.items.filter((i) => readyToSend(i, todayET())).length;
  return (
    <div className="pl-wrap">
      <div className="pl-top">
        <div className="lb-tabs" role="tablist">
          <button role="tab" aria-selected={t === 'board'} onClick={() => setTab('board')}>
            Board
          </button>
          {canSend && (
            <button role="tab" aria-selected={t === 'send'} onClick={() => setTab('send')}>
              Messages to send {toSend > 0 && <span>{toSend}</span>}
            </button>
          )}
          <button role="tab" aria-selected={t === 'list'} onClick={() => setTab('list')}>
            All leads
          </button>
        </div>
        {crm.canEdit && (
          <button className="aos-btn st-btn-sm" onClick={() => setTab('add')}>
            Add leads
          </button>
        )}
      </div>
      {t === 'board' && <Board crm={crm} cx={cx} goSend={() => setTab('send')} />}
      {t === 'send' && canSend && (
        <div className="aos-stack-lg">
          <OutreachView cx={cx} convert={crm.convert} />
          <details className="pl-more">
            <summary>Other drafts (email, text)</summary>
            <DraftsView cx={cx} />
          </details>
        </div>
      )}
      {t === 'list' && <LeadList crm={crm} />}
      {t === 'add' && <AddLeads crm={crm} />}
    </div>
  );
}

function AddLeads({ crm }: { crm: Crm }) {
  const [how, setHow] = useState<'one' | 'file' | 'linkedin' | null>(null);
  return (
    <div className="aos-stack-lg">
      <div className="pl-add">
        <button className="pl-add-card" onClick={() => setHow('one')}>
          <b>Add one person</b>
          <span>Type their name, organization and title.</span>
        </button>
        {crm.canImport && (
          <button className="pl-add-card" aria-pressed={how === 'file'} onClick={() => setHow('file')}>
            <b>Import a file</b>
            <span>A spreadsheet or CSV of leads.</span>
          </button>
        )}
        <button className="pl-add-card" aria-pressed={how === 'linkedin'} onClick={() => setHow('linkedin')}>
          <b>From LinkedIn connections</b>
          <span>Go through connections and mark who fits.</span>
        </button>
      </div>
      {how === 'one' && <NewLead crm={crm} onClose={() => setHow(null)} />}
      {how === 'file' && <ImportView crm={crm} />}
      {how === 'linkedin' && <ConnectionsView crm={crm} />}
    </div>
  );
}

function Board({ crm, cx, goSend }: { crm: Crm; cx: Acx; goSend: () => void }) {
  const [q, setQ] = useState('');
  const [mine, setMine] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const [phoneCol, setPhoneCol] = useState<Col>('lead');
  const [full, setFull] = useState<Col[]>([]);
  const today = todayET();
  const me = crm.user.name.split(' ')[0];
  const all = useMemo(() => boardPeople(crm.leads, cx.accounts, cx.items), [crm.leads, cx.accounts, cx.items]);

  const cards = useMemo(() => {
    const term = q.trim().toLowerCase();
    return all
      .filter((c) => !term || `${c.l.name} ${c.l.organization} ${c.l.institution} ${c.l.title}`.toLowerCase().includes(term))
      .filter((c) => !mine || c.l.owner === me)
      .filter((c) => showClosed || !(c.out === 'Closed' || c.out === 'Do not contact'));
  }, [all, q, mine, me, showClosed]);

  return (
    <div className="aos-stack">
      <div className="st-toolbar">
        <input className="aos-input st-search" placeholder="Search people or schools" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="aos-seg" role="group" aria-label="Whose">
          <button aria-pressed={!mine} onClick={() => setMine(false)}>
            Everyone
          </button>
          <button aria-pressed={mine} onClick={() => setMine(true)}>
            Mine
          </button>
        </div>
        <label className="pl-check">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show closed
        </label>
      </div>
      <div className="pl-steps" role="tablist" aria-label="Step">
        {COLS.map((c) => (
          <button key={c.key} role="tab" aria-selected={phoneCol === c.key} className={`pl-col-${c.key}`} onClick={() => setPhoneCol(c.key)}>
            {c.label} <span>{cards.filter((x) => x.col === c.key).length}</span>
          </button>
        ))}
      </div>
      <div className="pl-board">
        {COLS.map((c) => {
          const list = cards
            .filter((x) => x.col === c.key)
            .sort((a, b) => (a.l.next_action_due || '9999').localeCompare(b.l.next_action_due || '9999'));
          return (
            <section key={c.key} className={`pl-col pl-col-${c.key}${phoneCol === c.key ? ' pl-phone-on' : ''}`}>
              <header className="pl-col-head">
                <span className="pl-col-name">{c.label}</span>
                <span className="st-lane-count">{list.length}</span>
              </header>
              <p className="pl-col-hint">{c.hint}</p>
              <div className="pl-cards">
                {list.slice(0, full.includes(c.key) ? list.length : 40).map(({ l, acc, touches, out, virtual }) => (
                  <Card key={l.id} l={l} acc={acc} touches={touches} col={c.key} out={out} virtual={virtual} crm={crm} cx={cx} today={today} goSend={goSend} />
                ))}
                {list.length > 40 && !full.includes(c.key) && (
                  <button className="pl-showall" onClick={() => setFull((f) => [...f, c.key])}>
                    Show all {list.length}
                  </button>
                )}
                {list.length === 0 && <p className="pl-empty">Nothing here</p>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Card({ l, acc, touches, col, out, virtual, crm, cx, today, goSend }: { l: Contact; acc?: Account; touches: Item[]; col: Col; out: Outcome | null; virtual: boolean; crm: Crm; cx: Acx; today: string; goSend: () => void }) {
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [later, setLater] = useState(addDays(today, 60));
  const overdue = l.next_action_due && l.next_action_due < today && col !== 'outcome';
  const sent = touches.filter((t) => t.status === 'Sent').length;
  const nextTouch = touches.find((t) => t.status === 'Open' && t.review !== 'Stopped');
  const canWork = crm.canEdit;

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      if (done) crm.notify(done);
    } catch (e) {
      crm.notify(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
      setMenu(false);
    }
  };
  const stopTouches = async (replied: boolean) => {
    const first = touches.find((t) => t.status === 'Open') ?? touches[0];
    if (!first) return;
    const r = await api<{ items: Item[] }>('/api/os/outreach', { action: 'stop', id: first.id, replied });
    cx.setItems((xs) => xs.map((x) => r.items.find((y) => y.id === x.id) ?? x));
  };
  // Hand-entered accounts get their lead the first time someone acts on them.
  const leadId = async () => {
    if (!virtual || !acc) return l.id;
    const r = await api<{ lead: Contact; account: Account }>('/api/os/accounts/link-lead', { id: acc.id });
    crm.add(r.lead);
    cx.setAccounts((xs) => xs.map((x) => (x.id === r.account.id ? r.account : x)));
    return r.lead.id;
  };
  const setStage = async (stage: string, extra: Record<string, unknown> = {}) => {
    const id = await leadId();
    const r = await api<{ lead: Contact }>(`/api/os/lead/${id}`, { action: 'stage', stage, ...extra });
    crm.patch(r.lead);
    return r.lead;
  };

  const outcomes = (
    <div className="pl-menu" role="menu">
      <button
        role="menuitem"
        onClick={() =>
          run(async () => {
            await stopTouches(true);
            await setStage('Meeting Booked', { next_action: l.next_action && l.stage === 'Meeting Booked' ? l.next_action : 'Hold the meeting', next_action_due: l.next_action_due && l.next_action_due >= today ? l.next_action_due : addDays(today, 7) });
          }, `${l.name}: booked.`)
        }
      >
        Booked a meeting
      </button>
      <button role="menuitem" onClick={() => run(async () => (await stopTouches(true), setStage('Replied', { next_action: 'Answer the reply', next_action_due: today })), `${l.name}: replied.`)}>
        They replied
      </button>
      <button role="menuitem" onClick={() => run(async () => (await stopTouches(false), setStage('Closed Lost', { reason: 'No response' })), `${l.name}: no answer.`)}>
        No answer
      </button>
      <form
        className="pl-later"
        onSubmit={(e) => {
          e.preventDefault();
          const due = /^\d{4}-\d{2}-\d{2}$/.test(later) ? later : addDays(today, 60);
          run(async () => {
            await stopTouches(false);
            await setStage('Closed Lost', { reason: 'Other', note: NOT_NOW });
            const r = await api<{ lead: Contact }>(`/api/os/lead/${await leadId()}`, { action: 'update', fields: { next_action: `${NOT_NOW}: check back`, next_action_due: due } });
            crm.patch(r.lead);
          }, `${l.name}: back on ${fmtDate(due)}.`);
        }}
      >
        <span>Not right now, check back</span>
        <input type="date" className="aos-input" value={later} min={today} onChange={(e) => setLater(e.target.value)} aria-label="Check back on" />
        <button className="pl-go">Save</button>
      </form>
    </div>
  );

  let main: React.ReactNode = null;
  if (canWork) {
    if (col === 'lead' && crm.convert)
      main = (
        <button className="pl-go" disabled={busy || l.dnc} onClick={() => run(() => crm.convert!([l.id]))}>
          Make account
        </button>
      );
    if (col === 'account' && acc)
      main = (
        <button
          className="pl-go"
          disabled={busy}
          onClick={() =>
            run(async () => {
              try {
                await leadId();
                const r = await api<{ items: Item[] }>('/api/os/outreach', { action: 'draft', account: acc.id });
                cx.setItems((xs) => [...r.items, ...xs.filter((x) => !(x.account === acc.id && x.touch > 0))]);
              } catch (e) {
                if (!virtual) crm.open(l.id);
                throw e;
              }
            }, 'Messages drafted. Review them under Messages to send.')
          }
        >
          {busy ? 'Drafting' : 'Draft message'}
        </button>
      );
    if (col === 'message')
      main = (
        <button className="pl-go" onClick={goSend}>
          Review and send
        </button>
      );
  }

  return (
    <article className={`pl-card${overdue ? ' pl-overdue' : ''}`}>
      <button className="pl-card-main" onClick={() => (acc && (col !== 'lead' || virtual) ? cx.go('accounts', acc.id) : crm.open(l.id))}>
        <span className="pl-name">{l.name}</span>
        <span className="pl-org">{[l.organization || l.institution, l.title].filter(Boolean).join(' · ')}</span>
        {col === 'follow' && (
          <span className="pl-meta">
            {sent} of 3 sent{nextTouch?.due_date ? ` · next ${fmtDate(nextTouch.due_date)}` : ''}
          </span>
        )}
        {col === 'outcome' && out && <span className={`pl-out pl-out-${out.replace(/\s/g, '').toLowerCase()}`}>{out === 'Not right now' && l.next_action_due ? `Not right now · back ${fmtDate(l.next_action_due)}` : out}</span>}
        {col !== 'outcome' && col !== 'follow' && l.next_action && (
          <span className={`pl-meta${overdue ? ' pl-late' : ''}`}>
            {l.next_action}
            {l.next_action_due ? ` · ${fmtDate(l.next_action_due)}` : ''}
          </span>
        )}
      </button>
      <div className="pl-card-foot">
        {l.owner ? <span className="pl-owner">{l.owner}</span> : <span />}
        <span className="pl-actions">
          {main}
          {canWork && col !== 'lead' && (col !== 'outcome' || out === 'Replied') && (
            <span className="pl-more-wrap">
              <button className="pl-dots" aria-label="Set outcome" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
                Outcome
              </button>
            </span>
          )}
        </span>
      </div>
      {menu && outcomes}
    </article>
  );
}
