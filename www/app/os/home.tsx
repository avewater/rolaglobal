'use client';

import { useEffect, useMemo, useState } from 'react';
import { api, fmtDate, todayET, type Crm } from './crm';
import type { Acx } from './accounts';
import { boardPeople, readyToSend } from './pipeline';
import { bandColor, groupBySchool } from './schools';
import { Icon } from './icons';
import { lineState, useScorecard } from './scorecard';
import { AlertsNudge } from './alerts';
import type { ChatMessage, Interview, OsData, OsEvent, SectionKey, Story } from '@/lib/os-roles';

// The home screen, modeled on the Canvas dashboard students already know:
// a card for each tool on the left, To do and Coming up on the right.
// Everything on it is pulled from the tools themselves; nobody maintains it.

type Todo = { id: string; title: string; where: string; due: string; color: string; icon: string; go: () => void };
type Soon = { id: string; title: string; when: string; sort: string; icon: string; go: () => void };

const COLORS: Partial<Record<SectionKey, string>> = {
  pipeline: '#185FA5',
  schools: '#0F6E56',
  events: '#534AB7',
  stories: '#993C1D',
  interviews: '#993556',
  library: '#854F0B',
  notes: '#5F5E5A',
  insights: '#0C447C',
  scorecard: '#3B6D11',
};
const SUB: Partial<Record<SectionKey, string>> = {
  pipeline: 'Outreach',
  schools: 'Grouped automatically',
  events: 'Webinars and lunch and learns',
  stories: 'Video Reporting',
  interviews: 'Video Reporting',
  library: 'ROLA Report · Law for Athletes · NIL.org',
  notes: 'Your notes',
  insights: 'Reports and decisions',
  scorecard: 'Your quarter goals',
};

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const eventDay = (e: OsEvent) => (e.starts_at || '').slice(0, 10);
const dueLabel = (d: string, today: string) => (d < today ? `overdue · ${fmtDate(d)}` : d === today ? 'due today' : d === addDays(today, 1) ? 'due tomorrow' : `due ${fmtDate(d)}`);

export function Dashboard({ data, crm, cx, nav, go }: { data: OsData; crm: Crm; cx: Acx; nav: { key: SectionKey; label: string; icon: string }[]; go: (k: SectionKey, sub?: string) => void }) {
  const p = data.user.perms;
  const [events, setEvents] = useState<OsEvent[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [chatTasks, setChatTasks] = useState<ChatMessage[]>([]);
  const today = todayET();
  const score = useScorecard();

  useEffect(() => {
    const quiet = <T,>(path: string, fn: (j: T) => void) => api<T>(path).then(fn).catch(() => {});
    if (p.includes('events')) quiet<{ events: OsEvent[] }>('/api/os/events', (j) => setEvents(j.events));
    if (p.includes('stories')) quiet<{ stories: Story[] }>('/api/os/stories', (j) => setStories(j.stories));
    if (p.includes('interviews')) quiet<{ interviews: Interview[] }>('/api/os/interviews', (j) => setInterviews(j.interviews));
    if (p.includes('chat')) quiet<{ tasks?: ChatMessage[] }>('/api/os/chat', (j) => setChatTasks(j.tasks ?? []));
  }, [p]);

  const me = data.user;
  const first = me.name.split(' ')[0].toLowerCase();
  const mine = (owner: string) => !!owner && (owner === me.name || owner.toLowerCase() === first || owner.toLowerCase().startsWith(`${first} `));

  // ---- To do: everything with a date that is mine, from every tool ----
  const todos = useMemo(() => {
    const out: Todo[] = [];
    const soon = addDays(today, 7);
    for (const i of cx.items) {
      if (i.status !== 'Open' || !i.due_date || i.due_date > soon) continue;
      const acc = cx.accounts.find((a) => a.id === i.account);
      if (i.kind === 'Entry' && i.assignee === me.id)
        out.push({ id: i.id, title: i.title, where: acc?.name ?? 'Account', due: i.due_date, color: COLORS.pipeline!, icon: 'check', go: () => go('accounts', i.account) });
      if (i.kind === 'Message' && i.touch > 0 && i.review === 'Approved' && p.includes('approve_outreach'))
        out.push({ id: i.id, title: `Send LinkedIn touch ${i.touch} to ${i.to_name}`, where: 'Pipeline', due: i.due_date, color: COLORS.pipeline!, icon: 'send', go: () => go('pipeline', 'send') });
    }
    if (p.includes('pipeline'))
      for (const l of crm.leads) {
        if (!mine(l.owner) || !l.next_action_due || l.next_action_due > soon) continue;
        const notNow = l.stage === 'Closed Lost' && l.next_action.startsWith('Not right now');
        if (!notNow && ['Closed Won', 'Closed Lost', 'Do Not Contact'].includes(l.stage)) continue;
        if (/^Touch [123]$/.test(l.stage) || l.stage === 'Approved' || l.stage === 'Meeting Booked') continue; // shown as a touch or under Coming up
        out.push({ id: `l${l.id}`, title: notNow ? `Check back: ${l.name}` : `${l.next_action}: ${l.name}`, where: 'Pipeline', due: l.next_action_due, color: COLORS.pipeline!, icon: 'user', go: () => crm.open(l.id) });
      }
    for (const ev of events) {
      if (ev.status === 'Done' || ev.status === 'Canceled' || !eventDay(ev)) continue;
      for (const c of ev.checklist) {
        if (c.done || !(mine(c.owner) || (!c.owner && ev.owner_rec === me.id))) continue;
        const due = addDays(eventDay(ev), c.due_offset);
        if (due <= addDays(today, 14)) out.push({ id: `${ev.id}${c.id}`, title: c.text, where: ev.name, due, color: COLORS.events!, icon: 'checklist', go: () => go('events') });
      }
    }
    for (const s of stories) {
      if (me.role === 'Admin' && s.video_review === 'Submitted')
        out.push({ id: `v${s.id}`, title: `Review video: ${s.title}`, where: `Story board · from ${s.submitted_at.split(' by ')[1] ?? s.owner_name}`, due: today, color: COLORS.stories!, icon: 'video', go: () => go('stories') });
      if (s.owner_rec === me.id && s.video_review === 'Changes requested')
        out.push({ id: `f${s.id}`, title: `Fix video: ${s.title}`, where: 'Story board · changes requested', due: today, color: COLORS.stories!, icon: 'video', go: () => go('stories') });
    }
    for (const s of stories)
      if (s.owner_rec === me.id && s.due && s.stage !== 'Published' && s.due <= addDays(today, 14))
        out.push({ id: s.id, title: s.title, where: `Story board · ${s.stage}`, due: s.due, color: COLORS.stories!, icon: 'video', go: () => go('stories') });
    for (const t of chatTasks) out.push({ id: `c${t.id}`, title: t.body.slice(0, 90), where: `Messages · from ${t.author_name}`, due: '', color: '#5F5E5A', icon: 'chat', go: () => go('chat') });
    return out.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cx.items, cx.accounts, crm.leads, events, stories, chatTasks, today]);

  // ---- Coming up: dated things in the next 30 days ----
  const coming = useMemo(() => {
    const out: Soon[] = [];
    const until = addDays(today, 30);
    for (const ev of events) {
      const d = eventDay(ev);
      if (d && d >= today && d <= until && ev.status !== 'Canceled')
        out.push({ id: ev.id, title: ev.name, when: new Date(ev.starts_at).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), sort: ev.starts_at, icon: 'calendar', go: () => go('events') });
    }
    for (const iv of interviews)
      if (iv.held_on && iv.held_on >= today && iv.held_on <= until) out.push({ id: iv.id, title: `Interview: ${iv.guest}`, when: fmtDate(iv.held_on), sort: iv.held_on, icon: 'mic', go: () => go('interviews') });
    if (p.includes('pipeline'))
      for (const l of crm.leads)
        if (l.stage === 'Meeting Booked' && l.next_action_due >= today && l.next_action_due <= until)
          out.push({ id: l.id, title: `Meeting: ${l.name}`, when: fmtDate(l.next_action_due), sort: l.next_action_due, icon: 'users', go: () => crm.open(l.id) });
    return out.sort((a, b) => a.sort.localeCompare(b.sort)).slice(0, 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, interviews, crm.leads, today]);

  // ---- Card stats ----
  const stats = (k: SectionKey): string[] => {
    if (k === 'pipeline') {
      const cols = boardPeople(crm.leads, cx.accounts, cx.items).map((x) => x.col);
      const toSend = cx.items.filter((i) => readyToSend(i, today)).length;
      return [`${cols.filter((c) => c === 'lead').length} leads`, `${cols.filter((c) => c === 'account').length} accounts`, `${toSend} to send`, `${cols.filter((c) => c === 'follow').length} following up`];
    }
    if (k === 'schools') {
      const g = groupBySchool(crm, cx, data.schools ?? []).filter((x) => x.key !== 'none');
      return [`${g.length} schools and orgs`, `${g.filter((x) => x.people.some((y) => y.col !== 'outcome')).length} active`];
    }
    if (k === 'events') {
      const up = events.filter((e) => eventDay(e) >= today && e.status !== 'Canceled');
      return [`${up.length} upcoming`, up[0] ? `next ${fmtDate(eventDay(up[0]))}` : 'none scheduled'];
    }
    if (k === 'stories') {
      const review = stories.filter((s) => s.video_review === 'Submitted').length;
      return [`${stories.filter((s) => s.stage !== 'Published').length} in progress`, me.role === 'Admin' ? `${review} videos to review` : `${stories.filter((s) => s.stage === 'Published').length} published`];
    }
    if (k === 'interviews') return [`${interviews.length} interviews`, `${interviews.filter((i) => i.status === 'New').length} to extract`];
    if (k === 'scorecard') {
      if (!score) return [];
      const mine = score.cards.filter((c) => c.id.startsWith(me.id));
      const lines = (mine.length ? mine : score.cards).flatMap((c) => c.lines).filter((l) => l.target > 0 && !l.pct);
      const onPace = lines.filter((l) => ['ok', 'done'].includes(lineState(l, score.quarter))).length;
      return [score.quarter.week ? `Week ${score.quarter.week} of ${score.quarter.weeks}` : 'Quarter starts Dec 14', lines.length ? `${onPace} of ${lines.length} goals on pace` : 'No goals yet'];
    }
    if (k === 'insights') return [(data.decisions ?? []).filter((d) => d.status === 'Open').length + ' decisions open'];
    return [];
  };

  const cards = nav.filter((s) => s.key !== 'home');
  const now = new Date();
  const hello = now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="hm-wrap">
      <p className="hm-hello">
        {hello}, {me.name.split(' ')[0]}
      </p>
      <div className="hm-nudge-wrap">
        <AlertsNudge go={() => go('profile')} />
      </div>
      <div className="hm-main">
        <div className="hm-cards">
          {cards.map((c) => (
            <button key={c.key} className="hm-card" onClick={() => go(c.key)}>
              <span className="hm-band" style={{ background: COLORS[c.key] ?? bandColor(c.label) }}>
                <Icon name={c.icon} size={26} />
              </span>
              <span className="hm-card-body">
                <span className="hm-card-title" style={{ color: COLORS[c.key] }}>
                  {c.label}
                </span>
                <span className="hm-card-sub">{SUB[c.key]}</span>
                <span className="hm-stats">
                  {stats(c.key).map((s) => (
                    <span key={s}>{s}</span>
                  ))}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <aside className="hm-side">
        <section className="hm-panel">
          <p className="hm-panel-title">To do</p>
          {todos.length === 0 && <p className="hm-empty">Nothing due. Nice work.</p>}
          {todos.slice(0, 12).map((t) => (
            <button key={t.id} className="hm-todo" onClick={t.go}>
              <span className="hm-todo-icon" style={{ color: t.color }}>
                <Icon name={t.icon} size={18} />
              </span>
              <span className="hm-todo-text">
                <span className="hm-todo-title" style={{ color: t.color }}>
                  {t.title}
                </span>
                <span className={`hm-todo-meta${t.due && t.due < today ? ' pl-late' : ''}`}>
                  {t.where}
                  {t.due ? ` · ${dueLabel(t.due, today)}` : ''}
                </span>
              </span>
            </button>
          ))}
          {todos.length > 12 && <p className="hm-empty">{todos.length - 12} more</p>}
        </section>
        <section className="hm-panel">
          <p className="hm-panel-title">Coming up</p>
          {coming.length === 0 && <p className="hm-empty">Nothing in the next 30 days.</p>}
          {coming.map((c) => (
            <button key={c.id} className="hm-todo" onClick={c.go}>
              <span className="hm-todo-icon">
                <Icon name={c.icon} size={18} />
              </span>
              <span className="hm-todo-text">
                <span className="hm-todo-title hm-plain">{c.title}</span>
                <span className="hm-todo-meta">{c.when}</span>
              </span>
            </button>
          ))}
        </section>
      </aside>
    </div>
  );
}
