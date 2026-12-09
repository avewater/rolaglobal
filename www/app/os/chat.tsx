'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './crm';
import { Avatar } from './studio-ui';
import type { ChatChannel, ChatMessage, ChatPerson, OsUser, Teammate } from '@/lib/os-roles';

type Feed = { configured: boolean; now?: string; channels?: ChatChannel[]; people?: ChatPerson[]; tasks?: ChatMessage[]; messages?: ChatMessage[]; last_read?: number };
type Catchup = { summary: string[]; decisions: string[]; asks: { who: string; what: string }[]; unread: number; covered: number };

const TASKS = '__tasks';
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const fmtDay = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
};
const short = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? fmtTime(iso) : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

export function ChatView({ user, notify }: { user: OsUser; team: Teammate[]; notify: (m: string) => void }) {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [lastRead, setLastRead] = useState(0);
  const [filter, setFilter] = useState('');
  const [sheet, setSheet] = useState<'channel' | 'dm' | null>(null);
  const [catchup, setCatchup] = useState<Catchup | 'loading' | null>(null);
  const cursor = useRef({ after: 0, since: '' as string, channel: '' as string | null });
  const listEnd = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  const people = feed?.people ?? [];
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const chName = useCallback(
    (c: ChatChannel) => {
      if (c.kind !== 'dm') return c.name;
      const other = c.members.find((m) => m !== user.id);
      return other ? byId.get(other)?.name ?? 'Teammate' : `${user.name} (you)`;
    },
    [byId, user.id, user.name],
  );

  const merge = (incoming: ChatMessage[]) =>
    setMsgs((cur) => {
      const map = new Map(cur.map((m) => [m.id, m]));
      for (const m of incoming) map.set(m.id, m);
      return [...map.values()].filter((m) => !m.deleted).sort((a, b) => a.id - b.id);
    });

  // One poll gives the channel list, unread counts, my tasks and anything new in the open conversation.
  const poll = useCallback(async () => {
    const c = cursor.current;
    const q = new URLSearchParams();
    if (c.channel && c.channel !== TASKS) {
      q.set('channel', c.channel);
      if (c.after) {
        q.set('after', String(c.after));
        if (c.since) q.set('since', c.since);
      }
    }
    const j = await api<Feed>(`/api/os/chat?${q.toString()}`);
    if (cursor.current.channel !== c.channel) return;
    setFeed(j);
    if (!j.configured) return;
    if (j.messages) {
      if (!c.after) {
        setMsgs(j.messages);
        setLastRead(j.last_read ?? 0);
        stick.current = true;
      } else merge(j.messages);
      const max = j.messages.reduce((n, m) => Math.max(n, m.id), c.after);
      cursor.current.after = max || -1;
      if (j.now) cursor.current.since = j.now;
    }
    return j;
  }, []);

  useEffect(() => {
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const loop = async () => {
      try {
        await poll();
      } catch (e) {
        if (!stop) notify(e instanceof Error ? e.message : 'Chat is not reachable.');
      }
      if (!stop) t = setTimeout(loop, document.hidden ? 15_000 : 3_000);
    };
    loop();
    const wake = () => !document.hidden && poll().catch(() => {});
    document.addEventListener('visibilitychange', wake);
    return () => {
      stop = true;
      clearTimeout(t);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [poll, notify]);

  // Open the first channel once the list arrives (on wide screens).
  useEffect(() => {
    if (!active && feed?.channels?.length && window.innerWidth >= 860) open(feed.channels.find((c) => c.id === 'general')?.id ?? feed.channels[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed?.channels?.length]);

  const open = (id: string | null) => {
    cursor.current = { after: 0, since: '', channel: id };
    setActive(id);
    setMsgs([]);
    setCatchup(null);
    if (id) poll().catch(() => {});
  };

  // Keep the view pinned to the newest message unless the reader scrolled up, and mark what they have seen.
  const newest = msgs[msgs.length - 1]?.id ?? 0;
  useEffect(() => {
    if (stick.current) listEnd.current?.scrollIntoView({ block: 'end' });
    if (active && active !== TASKS && newest && !document.hidden) {
      const ch = feed?.channels?.find((c) => c.id === active);
      if (ch?.unread) api('/api/os/chat', { action: 'read', channel: active, upto: newest }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest, active]);

  const unreadTotal = (feed?.channels ?? []).reduce((n, c) => n + c.unread, 0);
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, '');
    document.title = unreadTotal ? `(${unreadTotal}) ${base}` : base;
    return () => {
      document.title = document.title.replace(/^\(\d+\) /, '');
    };
  }, [unreadTotal]);

  const send = async (body: string) => {
    if (!active) return;
    const j = await api<{ message: ChatMessage }>('/api/os/chat', { action: 'send', channel: active, body });
    stick.current = true;
    merge([j.message]);
    setLastRead(j.message.id);
    cursor.current.after = Math.max(cursor.current.after, j.message.id);
  };

  const act = async (body: Record<string, unknown>) => {
    try {
      const j = await api<{ message?: ChatMessage }>('/api/os/chat', body);
      if (j.message) merge([j.message]);
      if (body.action === 'delete') setMsgs((all) => all.filter((m) => m.id !== body.mid));
      poll().catch(() => {});
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not update that message.');
    }
  };

  if (feed === null) return <div className="ch-wrap ch-center aos-muted">Loading messages</div>;
  if (!feed.configured)
    return (
      <div className="ch-wrap ch-center">
        <div className="ch-setup">
          <p className="aos-h3">Messages needs one setup step</p>
          <p className="aos-muted">
            Team chat keeps messages in a fast database. In Vercel, open the rolaglobal project, go to Storage, create a Postgres database and connect it to this project. Redeploy, and Messages turns on for everyone.
          </p>
        </div>
      </div>
    );

  const chans = (feed.channels ?? []).filter((c) => !filter || chName(c).toLowerCase().includes(filter.toLowerCase()));
  const groups = chans.filter((c) => c.kind === 'channel');
  const dms = chans.filter((c) => c.kind === 'dm').sort((a, b) => (b.last_at ?? '').localeCompare(a.last_at ?? ''));
  const current = feed.channels?.find((c) => c.id === active) ?? null;
  const tasks = feed.tasks ?? [];

  return (
    <div className={`ch-wrap${active ? ' ch-has-open' : ''}`}>
      <aside className="ch-side">
        <div className="ch-side-top">
          <input className="ch-search" placeholder="Search" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <button className="ch-compose" title="New message" aria-label="New message" onClick={() => setSheet('dm')}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
            </svg>
          </button>
        </div>
        <button className="ch-row" aria-current={active === TASKS} onClick={() => open(TASKS)}>
          <span className="ch-glyph ch-glyph-task">✓</span>
          <span className="ch-row-main">
            <span className="ch-row-name">My tasks</span>
          </span>
          {tasks.length > 0 && <span className="ch-badge ch-badge-soft">{tasks.length}</span>}
        </button>
        <div className="ch-sec">
          <span>Channels</span>
          <button onClick={() => setSheet('channel')} aria-label="New channel">
            +
          </button>
        </div>
        {groups.map((c) => (
          <button key={c.id} className={`ch-row${c.unread ? ' ch-unread' : ''}`} aria-current={active === c.id} onClick={() => open(c.id)}>
            <span className="ch-glyph">{c.private ? '🔒' : '#'}</span>
            <span className="ch-row-main">
              <span className="ch-row-name">{c.name}</span>
            </span>
            {c.mentions > 0 ? <span className="ch-badge">@{c.mentions}</span> : c.unread > 0 && <span className="ch-badge">{c.unread}</span>}
          </button>
        ))}
        <div className="ch-sec">
          <span>Direct messages</span>
          <button onClick={() => setSheet('dm')} aria-label="New direct message">
            +
          </button>
        </div>
        {dms.map((c) => (
          <button key={c.id} className={`ch-row ch-row-dm${c.unread ? ' ch-unread' : ''}`} aria-current={active === c.id} onClick={() => open(c.id)}>
            <Avatar name={chName(c)} size={34} />
            <span className="ch-row-main">
              <span className="ch-row-name">
                {chName(c)} <span className="ch-row-time">{short(c.last_at)}</span>
              </span>
              <span className="ch-row-preview">{c.last_text || 'No messages yet'}</span>
            </span>
            {c.unread > 0 && <span className="ch-dot" />}
          </button>
        ))}
        {dms.length === 0 && !filter && <p className="ch-hint">Start a conversation with anyone on the team.</p>}
      </aside>

      <section className="ch-main">
        {active === TASKS ? (
          <TaskList tasks={tasks} onBack={() => open(null)} onDone={(m) => act({ action: 'task_done', mid: m.id, done: true })} onOpen={(m) => open(m.channel_id)} />
        ) : current ? (
          <>
            <header className="ch-head">
              <button className="ch-back" onClick={() => open(null)}>
                ‹
              </button>
              <div className="ch-head-main">
                <p className="ch-head-name">{current.kind === 'dm' ? chName(current) : `${current.private ? '🔒 ' : '# '}${current.name}`}</p>
                <p className="ch-head-sub">{current.kind === 'dm' ? 'Direct message' : current.private ? `${current.members.length} members` : `Everyone on the team · ${people.length} people`}</p>
              </div>
              <button
                className="ch-ai"
                disabled={catchup === 'loading'}
                onClick={async () => {
                  setCatchup('loading');
                  try {
                    const j = await api<{ catchup: Catchup }>('/api/os/chat', { action: 'catchup', channel: current.id });
                    setCatchup(j.catchup);
                  } catch (e) {
                    setCatchup(null);
                    notify(e instanceof Error ? e.message : 'Could not summarize.');
                  }
                }}
              >
                <span aria-hidden>✦</span> {catchup === 'loading' ? 'Reading' : 'Catch me up'}
              </button>
            </header>
            {catchup && catchup !== 'loading' && <CatchupCard c={catchup} onClose={() => setCatchup(null)} />}
            <div
              className="ch-scroll"
              ref={scroller}
              onScroll={(e) => {
                const el = e.currentTarget;
                stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
              }}
            >
              {msgs.length === 0 ? (
                <div className="ch-empty">
                  <Avatar name={current.kind === 'dm' ? chName(current) : current.name} size={56} />
                  <p className="aos-h3">{current.kind === 'dm' ? chName(current) : `# ${current.name}`}</p>
                  <p className="aos-muted aos-small">{current.kind === 'dm' ? 'This is the start of your conversation.' : 'This is the start of the channel. Say hello.'}</p>
                </div>
              ) : (
                <Thread msgs={msgs} me={user} lastRead={lastRead} people={people} act={act} />
              )}
              <div ref={listEnd} />
            </div>
            <Composer key={current.id} people={people} placeholder={current.kind === 'dm' ? `Message ${chName(current)}` : `Message #${current.name}`} onSend={send} notify={notify} />
          </>
        ) : (
          <div className="ch-center aos-muted">Pick a conversation</div>
        )}
      </section>

      {sheet && (
        <NewSheet
          kind={sheet}
          me={user}
          people={people}
          onClose={() => setSheet(null)}
          onDone={(id) => {
            setSheet(null);
            poll()
              .then(() => open(id))
              .catch(() => open(id));
          }}
          notify={notify}
        />
      )}
    </div>
  );
}

function Thread({ msgs, me, lastRead, people, act }: { msgs: ChatMessage[]; me: OsUser; lastRead: number; people: ChatPerson[]; act: (b: Record<string, unknown>) => Promise<void> }) {
  let prev: ChatMessage | null = null;
  let markedNew = false;
  return (
    <>
      {msgs.map((m) => {
        const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
        const grouped = !newDay && prev && prev.author_rec === m.author_rec && new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60_000;
        const showNew = !markedNew && lastRead > 0 && m.id > lastRead && m.author_rec !== me.id;
        if (showNew) markedNew = true;
        prev = m;
        return (
          <Fragment key={m.id}>
            {newDay && <div className="ch-day">{fmtDay(m.created_at)}</div>}
            {showNew && <div className="ch-new">New</div>}
            <Bubble m={m} mine={m.author_rec === me.id} grouped={!!grouped && !showNew} me={me} people={people} act={act} />
          </Fragment>
        );
      })}
    </>
  );
}

// Highlight @mentions and make links clickable, without rendering any HTML from messages.
function Rich({ text, people, me }: { text: string; people: ChatPerson[]; me: OsUser }) {
  const names = [...people.map((p) => p.name), ...people.map((p) => p.name.split(/\s+/)[0]), 'team', 'everyone', 'channel'].sort((a, b) => b.length - a.length);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(https?://[^\\s]+)|@(${names.map(esc).join('|')})\\b`, 'gi');
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    if (m[1])
      out.push(
        <a key={m.index} href={m[1]} target="_blank" rel="noreferrer">
          {m[1]}
        </a>,
      );
    else {
      const self = me.name.toLowerCase().startsWith(m[2].toLowerCase()) || ['team', 'everyone', 'channel'].includes(m[2].toLowerCase());
      out.push(
        <span key={m.index} className={`ch-at${self ? ' ch-at-me' : ''}`}>
          @{m[2]}
        </span>,
      );
    }
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out}</>;
}

function Bubble({ m, mine, grouped, me, people, act }: { m: ChatMessage; mine: boolean; grouped: boolean; me: OsUser; people: ChatPerson[]; act: (b: Record<string, unknown>) => Promise<void> }) {
  const [menu, setMenu] = useState<'main' | 'assign' | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.body);
  const mentionsMe = m.mentions.includes(me.id) || m.mentions.includes('*');
  return (
    <div className={`ch-msg${mine ? ' ch-mine' : ''}${grouped ? ' ch-grouped' : ''}`} onMouseLeave={() => setMenu(null)}>
      {!mine && <div className="ch-msg-av">{!grouped && <Avatar name={m.author_name} size={30} />}</div>}
      <div className="ch-msg-col">
        {!grouped && (
          <div className="ch-meta">
            {!mine && <b>{m.author_name}</b>} <span>{fmtTime(m.created_at)}</span>
          </div>
        )}
        <div className="ch-bubble-row">
          {editing ? (
            <form
              className="ch-edit"
              onSubmit={async (e) => {
                e.preventDefault();
                await act({ action: 'edit', mid: m.id, body: draft });
                setEditing(false);
              }}
            >
              <textarea className="ch-input" value={draft} autoFocus rows={2} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setEditing(false)} />
              <div className="ch-edit-btns">
                <button type="button" className="aos-ghost" onClick={() => setEditing(false)}>
                  Cancel
                </button>
                <button className="aos-btn st-btn-sm">Save</button>
              </div>
            </form>
          ) : (
            <div className={`ch-bubble${mentionsMe && !mine ? ' ch-bubble-at' : ''}`}>
              <Rich text={m.body} people={people} me={me} />
              {m.edited_at && <span className="ch-edited"> (edited)</span>}
            </div>
          )}
          {!editing && (
            <div className="ch-tools">
              <button aria-label="Message actions" onClick={() => setMenu(menu ? null : 'main')}>
                ···
              </button>
              {menu === 'main' && (
                <div className="ch-menu">
                  <button onClick={() => setMenu('assign')}>{m.task_owner ? 'Reassign task' : 'Make it a task'}</button>
                  {m.task_owner && <button onClick={() => act({ action: 'task', mid: m.id, owner: null })}>Remove task</button>}
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(m.body);
                      setMenu(null);
                    }}
                  >
                    Copy text
                  </button>
                  {mine && (
                    <button
                      onClick={() => {
                        setDraft(m.body);
                        setEditing(true);
                        setMenu(null);
                      }}
                    >
                      Edit
                    </button>
                  )}
                  {(mine || me.role === 'Admin') && (
                    <button className="ch-menu-bad" onClick={() => confirm('Delete this message?') && act({ action: 'delete', mid: m.id })}>
                      Delete
                    </button>
                  )}
                </div>
              )}
              {menu === 'assign' && (
                <div className="ch-menu ch-menu-people">
                  <p className="ch-menu-label">Assign to</p>
                  {[...people].sort((a, b) => (a.id === me.id ? -1 : b.id === me.id ? 1 : 0)).map((p) => (
                    <button
                      key={p.id}
                      onClick={() => {
                        act({ action: 'task', mid: m.id, owner: p.id });
                        setMenu(null);
                      }}
                    >
                      <Avatar name={p.name} size={20} /> {p.id === me.id ? 'Me' : p.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        {m.task_owner && (
          <button className={`ch-task${m.task_done ? ' ch-task-done' : ''}`} onClick={() => act({ action: 'task_done', mid: m.id, done: !m.task_done })}>
            <span className="ch-task-box">{m.task_done ? '✓' : ''}</span>
            Task for {m.task_owner === me.id ? 'you' : m.task_owner_name}
            {m.task_done ? ' · done' : ''}
          </button>
        )}
      </div>
    </div>
  );
}

function Composer({ people, placeholder, onSend, notify }: { people: ChatPerson[]; placeholder: string; onSend: (b: string) => Promise<void>; notify: (m: string) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);

  // Suggest teammates while typing @name.
  const at = text.slice(0, ref.current?.selectionStart ?? text.length).match(/@([a-zA-Z'-]*)$/);
  const options = at ? [...people.filter((p) => p.name.toLowerCase().includes(at[1].toLowerCase())).slice(0, 6), ...('team'.startsWith(at[1].toLowerCase()) ? [{ id: '*', name: 'team', teams: [] }] : [])] : [];

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  const insert = (p: ChatPerson) => {
    const pos = ref.current?.selectionStart ?? text.length;
    const before = text.slice(0, pos).replace(/@([a-zA-Z'-]*)$/, `@${p.id === '*' ? 'team' : p.name} `);
    setText(before + text.slice(pos));
    setSel(0);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(before.length, before.length);
    });
  };

  const submit = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      await onSend(body);
      setText('');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Message not sent.');
    } finally {
      setBusy(false);
      ref.current?.focus();
    }
  };

  return (
    <div className="ch-compose-bar">
      {options.length > 0 && (
        <div className="ch-suggest">
          {options.map((p, i) => (
            <button
              key={p.id}
              className={i === sel ? 'on' : ''}
              onMouseDown={(e) => {
                e.preventDefault();
                insert(p);
              }}
            >
              {p.id === '*' ? <span className="ch-glyph">@</span> : <Avatar name={p.name} size={22} />} {p.id === '*' ? 'team (everyone here)' : p.name}
            </button>
          ))}
        </div>
      )}
      <div className="ch-field">
        <textarea
          ref={ref}
          className="ch-input"
          rows={1}
          value={text}
          placeholder={placeholder}
          onChange={(e) => {
            setText(e.target.value);
            setSel(0);
          }}
          onKeyDown={(e) => {
            if (options.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault();
              setSel((s) => (s + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
            } else if (options.length && (e.key === 'Enter' || e.key === 'Tab')) {
              e.preventDefault();
              insert(options[sel]);
            } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button className="ch-send" aria-label="Send" disabled={!text.trim() || busy} onClick={submit}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 19V5M5 12l7-7 7 7" />
          </svg>
        </button>
      </div>
    </div>
  );
}

function CatchupCard({ c, onClose }: { c: Catchup; onClose: () => void }) {
  return (
    <div className="ch-catchup">
      <div className="ch-catchup-head">
        <span>
          <span aria-hidden>✦</span> {c.unread ? `${c.unread} new message${c.unread === 1 ? '' : 's'}` : `Recent ${c.covered} messages`}
        </span>
        <button onClick={onClose} aria-label="Close summary">
          ×
        </button>
      </div>
      <ul>
        {c.summary.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ul>
      {c.decisions.length > 0 && (
        <>
          <p className="ch-catchup-label">Decided</p>
          <ul>
            {c.decisions.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </>
      )}
      {c.asks.length > 0 && (
        <>
          <p className="ch-catchup-label">To do</p>
          <ul>
            {c.asks.map((a, i) => (
              <li key={i}>
                <b>{a.who}</b> {a.what}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function TaskList({ tasks, onBack, onDone, onOpen }: { tasks: ChatMessage[]; onBack: () => void; onDone: (m: ChatMessage) => void; onOpen: (m: ChatMessage) => void }) {
  return (
    <>
      <header className="ch-head">
        <button className="ch-back" onClick={onBack}>
          ‹
        </button>
        <div className="ch-head-main">
          <p className="ch-head-name">My tasks</p>
          <p className="ch-head-sub">Messages the team turned into tasks for you</p>
        </div>
      </header>
      <div className="ch-scroll ch-tasks">
        {tasks.length === 0 ? (
          <div className="ch-empty">
            <p className="aos-h3">All clear</p>
            <p className="aos-muted aos-small">When someone turns a message into a task for you, it shows up here.</p>
          </div>
        ) : (
          tasks.map((t) => (
            <div key={t.id} className="ch-task-row">
              <button className="ch-task-box ch-task-big" aria-label="Mark done" onClick={() => onDone(t)} />
              <button className="ch-task-text" onClick={() => onOpen(t)}>
                <span>{t.body}</span>
                <span className="aos-muted aos-small">
                  {t.author_name} in {t.channel_name?.startsWith('dm-') || !t.channel_name ? 'a direct message' : `#${t.channel_name}`} · {short(t.created_at)}
                </span>
              </button>
            </div>
          ))
        )}
      </div>
    </>
  );
}

function NewSheet({ kind, me, people, onClose, onDone, notify }: { kind: 'channel' | 'dm'; me: OsUser; people: ChatPerson[]; onClose: () => void; onDone: (id: string) => void; notify: (m: string) => void }) {
  const [name, setName] = useState('');
  const [priv, setPriv] = useState(false);
  const [members, setMembers] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const others = people.filter((p) => p.id !== me.id && p.name.toLowerCase().includes(q.toLowerCase()));
  const go = async (body: Record<string, unknown>) => {
    try {
      const j = await api<{ id: string }>('/api/os/chat', body);
      onDone(j.id);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not start that conversation.');
    }
  };
  return (
    <div className="lb-modal" role="dialog" aria-modal="true" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lb-modal-body ch-sheet">
        <div className="lb-modal-head">
          <p className="aos-h3">{kind === 'dm' ? 'New message' : 'New channel'}</p>
          <button className="st-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {kind === 'channel' && (
          <>
            <input className="ev-new-name" autoFocus placeholder="channel-name" value={name} onChange={(e) => setName(e.target.value)} />
            <label className="st-approve">
              <input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} />
              <span>Private: only the people I add</span>
            </label>
          </>
        )}
        {(kind === 'dm' || priv) && (
          <>
            <input className="aos-input" autoFocus={kind === 'dm'} placeholder="Search the team" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="ch-people">
              {kind === 'dm' && !q && (
                <button className="ch-person" onClick={() => go({ action: 'dm', with: me.id })}>
                  <Avatar name={me.name} size={30} /> <span>{me.name} (notes to self)</span>
                </button>
              )}
              {others.map((p) => (
                <button
                  key={p.id}
                  className={`ch-person${members.includes(p.id) ? ' on' : ''}`}
                  onClick={() => (kind === 'dm' ? go({ action: 'dm', with: p.id }) : setMembers((m) => (m.includes(p.id) ? m.filter((x) => x !== p.id) : [...m, p.id])))}
                >
                  <Avatar name={p.name} size={30} />
                  <span>
                    {p.name}
                    {p.teams.length > 0 && <span className="aos-muted aos-small"> · {p.teams.join(', ')}</span>}
                  </span>
                  {kind === 'channel' && <span className="ch-check">{members.includes(p.id) ? '✓' : ''}</span>}
                </button>
              ))}
              {others.length === 0 && <p className="aos-muted aos-small">No one else on the team has Messages yet.</p>}
            </div>
          </>
        )}
        {kind === 'channel' && (
          <div className="lb-modal-foot">
            <button className="aos-ghost" onClick={onClose}>
              Cancel
            </button>
            <button className="aos-btn st-btn-sm" disabled={!name.trim()} onClick={() => go({ action: 'channel', name, private: priv, members })}>
              Create channel
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
