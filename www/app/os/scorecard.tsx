'use client';

import { useEffect, useState } from 'react';
import { api } from './crm';
import { Avatar, Empty } from './studio-ui';
import type { OsUser, ScoreCard, ScoreLine } from '@/lib/os-roles';

type Quarter = { label: string; start: string; end: string; weeks: number; week: number };

// Where each person stands against the quarter goals, and whether they're on pace for this week.
export function lineState(l: ScoreLine, q: Quarter) {
  if (l.key === 'missed') return l.actual === 0 ? 'ok' : 'bad';
  if (l.pct) return l.actual >= 95 ? 'ok' : l.actual >= 80 ? 'warn' : 'bad';
  if (!l.target) return 'none';
  const expected = (l.target * q.week) / q.weeks;
  if (l.actual >= l.target) return 'done';
  return l.actual >= expected * 0.9 ? 'ok' : l.actual >= expected * 0.6 ? 'warn' : 'bad';
}
const STATE_LABEL: Record<string, string> = { done: 'Goal met', ok: 'On pace', warn: 'A little behind', bad: 'Behind', none: '' };

export function useScorecard() {
  const [data, setData] = useState<{ quarter: Quarter; cards: ScoreCard[] } | null>(null);
  useEffect(() => {
    api<{ quarter: Quarter; cards: ScoreCard[] }>('/api/os/scorecard').then(setData).catch(() => setData({ quarter: { label: '', start: '', end: '', weeks: 12, week: 0 }, cards: [] }));
  }, []);
  return data;
}

export function ScorecardView({ user }: { user: OsUser }) {
  const data = useScorecard();
  if (!data) return <p className="aos-muted">Loading</p>;
  const { quarter: q, cards } = data;
  const fmt = (d: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');
  return (
    <div className="sk-wrap">
      <div className="sk-head">
        <p className="sk-q">
          {q.label} · {q.week ? `week ${q.week} of ${q.weeks}` : `starts ${fmt(q.start)}`}
        </p>
        <p className="aos-muted aos-small">
          {fmt(q.start)} to {fmt(q.end)}. Counted automatically from your work in the OS.
        </p>
        <div className="sk-weeks" aria-hidden>
          {Array.from({ length: q.weeks }, (_, i) => (
            <span key={i} className={i < q.week ? 'on' : ''} />
          ))}
        </div>
      </div>
      {cards.length === 0 && <Empty title="No scorecard yet">Scorecards show for people on the Outreach, Video Reporting or Events teams.</Empty>}
      <div className="sk-grid">
        {cards.map((c) => (
          <article key={c.id} className="sk-card">
            <header className="sk-card-head">
              <Avatar name={c.name} size={34} />
              <div>
                <p className="sk-name">{c.id.startsWith(user.id) ? 'You' : c.name}</p>
                <p className="aos-muted aos-small">{c.track}</p>
              </div>
            </header>
            {c.lines.map((l) => {
              const st = lineState(l, q);
              const pct = l.pct ? l.actual : l.target ? Math.min(100, (l.actual / l.target) * 100) : 0;
              const pace = l.target && !l.pct && l.key !== 'missed' ? Math.min(100, (q.week / q.weeks) * 100) : null;
              return (
                <div key={l.key} className="sk-line">
                  <div className="sk-line-top">
                    <span>{l.label}</span>
                    <b className={`sk-${st}`}>
                      {l.pct ? `${l.actual}%` : l.target ? `${l.actual} / ${l.target}` : l.actual}
                    </b>
                  </div>
                  {(l.target > 0 || l.pct) && l.key !== 'missed' && (
                    <div className="sk-bar">
                      <span className={`sk-fill sk-fill-${st}`} style={{ width: `${pct}%` }} />
                      {pace !== null && <i style={{ left: `${pace}%` }} title="Where you should be this week" />}
                    </div>
                  )}
                  <span className="aos-muted aos-small">
                    {[STATE_LABEL[st], l.note].filter(Boolean).join(' · ')}
                  </span>
                </div>
              );
            })}
          </article>
        ))}
      </div>
    </div>
  );
}
