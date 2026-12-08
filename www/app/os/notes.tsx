'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './crm';
import { timeAgo, useAutosave } from './studio-ui';
import type { Note, OsUser } from '@/lib/os-roles';

// Notes, in the spirit of Apple Notes: a list on the left, a clean page on the right.
// The first line of a note is its title. Everything saves on its own.
export function NotesView({ user, notify }: { user: OsUser; notify: (m: string) => void }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    api<{ notes: Note[] }>('/api/os/notes')
      .then((j) => {
        setNotes(j.notes);
        const mineFirst = [...j.notes].filter((n) => n.owner_rec === user.id).sort(order)[0];
        if (mineFirst && window.innerWidth >= 860) setOpen(mineFirst.id);
      })
      .catch((e) => {
        notify(e instanceof Error ? e.message : 'Could not load notes.');
        setNotes([]);
      });
  }, [user.id, notify]);

  const create = async () => {
    try {
      const j = await api<{ note: Note }>('/api/os/notes', { action: 'create', title: '', body: '' });
      setNotes((n) => [j.note, ...(n ?? [])]);
      setOpen(j.note.id);
      setQ('');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not create a note.');
    }
  };

  const update = useCallback(
    async (id: string, fields: Partial<Note>) => {
      setNotes((all) => (all ?? []).map((n) => (n.id === id ? { ...n, ...fields, updated_at: new Date().toISOString() } : n)));
      try {
        await api('/api/os/notes', { action: 'update', id, ...fields });
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Could not save the note.');
      }
    },
    [notify],
  );

  const remove = async (id: string) => {
    if (!confirm('Delete this note?')) return;
    try {
      await api('/api/os/notes', { action: 'delete', id });
      setNotes((all) => (all ?? []).filter((n) => n.id !== id));
      setOpen(null);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not delete.');
    }
  };

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return [...(notes ?? [])].filter((n) => !t || `${n.title} ${n.body}`.toLowerCase().includes(t)).sort(order);
  }, [notes, q]);
  const mine = shown.filter((n) => n.owner_rec === user.id);
  const shared = shown.filter((n) => n.owner_rec !== user.id);
  const current = notes?.find((n) => n.id === open) ?? null;

  return (
    <div className={`nt-wrap${current ? ' nt-has-open' : ''}`}>
      <div className="nt-side">
        <div className="nt-side-top">
          <input className="nt-search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search notes" />
          <button className="nt-new" onClick={create} aria-label="New note" title="New note">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
              <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
        {notes === null ? (
          <p className="nt-none">Loading</p>
        ) : (
          <>
            <NoteGroup label="My notes" notes={mine} open={open} onOpen={setOpen} />
            {shared.length > 0 && <NoteGroup label="Shared with the team" notes={shared} open={open} onOpen={setOpen} />}
            {mine.length + shared.length === 0 && <p className="nt-none">{q ? 'No notes match.' : 'No notes yet. Tap the pencil to start one.'}</p>}
          </>
        )}
      </div>
      <div className="nt-page">
        {current ? (
          <Editor key={current.id} note={current} canEdit={current.owner_rec === user.id} onBack={() => setOpen(null)} onChange={update} onDelete={() => remove(current.id)} />
        ) : (
          <div className="nt-blank">
            <button className="aos-ghost" onClick={create}>
              New note
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const order = (a: Note, b: Note) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at);

function NoteGroup({ label, notes, open, onOpen }: { label: string; notes: Note[]; open: string | null; onOpen: (id: string) => void }) {
  if (!notes.length) return null;
  return (
    <div className="nt-group">
      <p className="nt-group-label">{label}</p>
      {notes.map((n) => {
        const lines = n.body.split('\n').filter((l) => l.trim());
        return (
          <button key={n.id} className="nt-item" aria-current={open === n.id} onClick={() => onOpen(n.id)}>
            <span className="nt-item-title">
              {n.pinned && <span className="nt-pin" aria-label="Pinned">●</span>}
              {lines[0] || 'New note'}
            </span>
            <span className="nt-item-meta">
              <span>{timeAgo(n.updated_at)}</span>
              <span className="nt-item-preview">{lines[1] || 'No additional text'}</span>
            </span>
            {n.shared && <span className="nt-item-shared">{n.owner_name}</span>}
          </button>
        );
      })}
    </div>
  );
}

function Editor({
  note,
  canEdit,
  onBack,
  onChange,
  onDelete,
}: {
  note: Note;
  canEdit: boolean;
  onBack: () => void;
  onChange: (id: string, f: Partial<Note>) => void;
  onDelete: () => void;
}) {
  const nl = note.body.indexOf('\n');
  const [head, setHead] = useState(nl < 0 ? note.body : note.body.slice(0, nl));
  const [rest, setRest] = useState(nl < 0 ? '' : note.body.slice(nl + 1));
  const body = rest ? `${head}\n${rest}` : head;
  const [saved, setSaved] = useState(true);
  const ref = useRef<HTMLInputElement>(null);
  const restRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!note.body && canEdit) ref.current?.focus();
  }, [note.body, canEdit]);
  useAutosave(body, async (b) => {
    const title = b.split('\n').find((l) => l.trim())?.trim().slice(0, 200) ?? '';
    await onChange(note.id, { body: b, title });
    setSaved(true);
  });
  return (
    <div className="nt-editor">
      <div className="nt-bar">
        <button className="nt-back" onClick={onBack}>
          ‹ Notes
        </button>
        <span className="nt-stamp">
          {new Date(note.updated_at).toLocaleString(undefined, { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
          {canEdit && <span className="nt-saved">{saved ? ' · Saved' : ' · Saving'}</span>}
          {!canEdit && <span> · {note.owner_name}’s note</span>}
        </span>
        {canEdit && (
          <div className="nt-actions">
            <button className="nt-act" aria-pressed={note.pinned} onClick={() => onChange(note.id, { pinned: !note.pinned })}>
              {note.pinned ? 'Unpin' : 'Pin'}
            </button>
            <button className="nt-act" aria-pressed={note.shared} onClick={() => onChange(note.id, { shared: !note.shared })} title="Shared notes can be read by the whole team">
              {note.shared ? 'Shared' : 'Share'}
            </button>
            <button className="nt-act nt-del" onClick={onDelete}>
              Delete
            </button>
          </div>
        )}
      </div>
      <div className="nt-sheet">
        <input
          ref={ref}
          className="nt-title"
          value={head}
          readOnly={!canEdit}
          placeholder="Title"
          onChange={(e) => {
            setHead(e.target.value);
            setSaved(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              restRef.current?.focus();
            }
          }}
          aria-label="Note title"
        />
        <textarea
          ref={restRef}
          className="nt-text"
          value={rest}
          readOnly={!canEdit}
          placeholder="Start writing"
          onChange={(e) => {
            setRest(e.target.value);
            setSaved(false);
          }}
          aria-label="Note"
        />
      </div>
    </div>
  );
}
