'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './crm';
import { Empty } from './studio-ui';
import { LIBRARY_SOURCES, VIDEO_STATUSES, type FoundArticle, type LibraryItem, type OsUser } from '@/lib/os-roles';

// Library: every published article across our three sites, with where each stands as a video.
export function LibraryView({ user, notify }: { user: OsUser; notify: (m: string) => void }) {
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [source, setSource] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [scan, setScan] = useState<{ found: FoundArticle[]; errors: string[] } | null>(null);
  const [scanning, setScanning] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems((await api<{ items: LibraryItem[] }>('/api/os/library')).items);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not load the library.');
      setItems([]);
    }
  }, [notify]);
  useEffect(() => {
    load();
  }, [load]);

  const runScan = async () => {
    setScanning(true);
    try {
      setScan(await api('/api/os/library', { action: 'scan' }));
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not check the sites.');
    } finally {
      setScanning(false);
    }
  };

  const update = async (it: LibraryItem, fields: Partial<LibraryItem>) => {
    setItems((all) => (all ?? []).map((x) => (x.id === it.id ? { ...x, ...fields } : x)));
    try {
      await api('/api/os/library', { action: 'update', id: it.id, ...fields });
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not save.');
    }
  };

  const toStory = async (it: LibraryItem) => {
    try {
      const j = await api<{ item: LibraryItem }>('/api/os/library', { action: 'to_story', id: it.id });
      setItems((all) => (all ?? []).map((x) => (x.id === it.id ? j.item : x)));
      notify('Added to the story board under Idea.');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not create the story.');
    }
  };

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (items ?? [])
      .filter((i) => (!source || i.source === source) && (!status || i.video_status === status) && (!t || `${i.title} ${i.summary} ${i.tags}`.toLowerCase().includes(t)))
      .sort((a, b) => (b.published || b.created).localeCompare(a.published || a.created));
  }, [items, source, status, q]);

  const counts = useMemo(() => Object.fromEntries(LIBRARY_SOURCES.map((s) => [s, (items ?? []).filter((i) => i.source === s).length])), [items]);
  const videoDone = (items ?? []).filter((i) => i.video_status === 'Published').length;

  return (
    <div className="lb-wrap">
      <div className="lb-head">
        <div className="lb-stats">
          <span>
            <b>{items?.length ?? 0}</b> articles
          </span>
          <span>
            <b>{videoDone}</b> turned into video
          </span>
        </div>
        <button className="aos-btn st-btn-sm" onClick={runScan} disabled={scanning}>
          {scanning ? 'Checking the sites' : 'Check for new articles'}
        </button>
      </div>

      <div className="lb-tabs" role="tablist" aria-label="Source">
        <button role="tab" aria-selected={source === ''} onClick={() => setSource('')}>
          All
        </button>
        {LIBRARY_SOURCES.map((s) => (
          <button key={s} role="tab" aria-selected={source === s} onClick={() => setSource(s)}>
            {s} <span>{counts[s]}</span>
          </button>
        ))}
      </div>
      <div className="st-toolbar">
        <input className="aos-input st-search" placeholder="Search the library" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the library" />
        <select className="aos-input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Video status">
          <option value="">Any video status</option>
          {VIDEO_STATUSES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>

      {items === null ? (
        <p className="aos-muted">Loading</p>
      ) : shown.length === 0 ? (
        <Empty title={items.length ? 'Nothing matches' : 'The library is empty'}>
          {items.length ? 'Try another search or source.' : 'Press “Check for new articles” to pull in everything published on our three sites.'}
        </Empty>
      ) : (
        <div className="lb-grid">
          {shown.map((it) => (
            <article key={it.id} className="lb-card">
              <div className="lb-card-top">
                <span className={`lb-src lb-src-${LIBRARY_SOURCES.indexOf(it.source as (typeof LIBRARY_SOURCES)[number])}`}>{it.source}</span>
                {it.published && <span className="aos-muted aos-small">{fmtDate(it.published)}</span>}
              </div>
              <a className="lb-title" href={it.url} target="_blank" rel="noopener noreferrer">
                {it.title}
              </a>
              {it.summary && <p className="lb-sum">{it.summary}</p>}
              <div className="lb-foot">
                <select className={`lb-status lb-st-${it.video_status.replace(/\s/g, '')}`} value={it.video_status} onChange={(e) => update(it, { video_status: e.target.value })} aria-label="Video status">
                  {VIDEO_STATUSES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                {user.perms.includes('stories') &&
                  (it.story_rec ? (
                    <a className="lb-link" href="#stories">
                      On the board
                    </a>
                  ) : (
                    <button className="lb-link" onClick={() => toStory(it)}>
                      Make a video story
                    </button>
                  ))}
              </div>
            </article>
          ))}
        </div>
      )}

      {scan && <ScanSheet scan={scan} onClose={() => setScan(null)} onAttached={(n) => setItems((all) => [...n, ...(all ?? [])])} notify={notify} />}
    </div>
  );
}

const fmtDate = (d: string) => {
  const t = new Date(`${d.slice(0, 10)}T12:00:00`);
  return isNaN(t.getTime()) ? d : t.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

function ScanSheet({
  scan,
  onClose,
  onAttached,
  notify,
}: {
  scan: { found: FoundArticle[]; errors: string[] };
  onClose: () => void;
  onAttached: (items: LibraryItem[]) => void;
  notify: (m: string) => void;
}) {
  const [sel, setSel] = useState<Set<string>>(() => new Set(scan.found.map((f) => f.url)));
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const shown = scan.found.filter((f) => !q.trim() || f.title.toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (u: string) => setSel((s) => {
    const n = new Set(s);
    if (n.has(u)) n.delete(u);
    else n.add(u);
    return n;
  });
  const attach = async () => {
    setBusy(true);
    try {
      const j = await api<{ items: LibraryItem[] }>('/api/os/library', { action: 'attach', items: scan.found.filter((f) => sel.has(f.url)) });
      onAttached(j.items);
      notify(`${j.items.length} article${j.items.length === 1 ? '' : 's'} added to the library.`);
      onClose();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not attach.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="lb-modal" role="dialog" aria-modal="true" aria-label="New articles" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lb-modal-body">
        <div className="lb-modal-head">
          <div>
            <p className="aos-h3">{scan.found.length ? `${scan.found.length} new article${scan.found.length === 1 ? '' : 's'} found` : 'You’re all caught up'}</p>
            <p className="aos-muted aos-small">Not in the library yet. Choose what to attach.</p>
          </div>
          <button className="st-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {scan.found.length > 0 && (
          <>
            <div className="st-toolbar">
              <input className="aos-input st-search" placeholder="Search what we found" value={q} onChange={(e) => setQ(e.target.value)} />
              <button className="aos-ghost" onClick={() => setSel(sel.size === scan.found.length ? new Set() : new Set(scan.found.map((f) => f.url)))}>
                {sel.size === scan.found.length ? 'Select none' : 'Select all'}
              </button>
            </div>
            <div className="lb-found">
              {shown.map((f) => (
                <label key={f.url} className="lb-found-row">
                  <input type="checkbox" checked={sel.has(f.url)} onChange={() => toggle(f.url)} />
                  <span>
                    <span className="lb-found-title">{f.title}</span>
                    <span className="aos-muted aos-small">
                      {f.source}
                      {f.published && ` · ${fmtDate(f.published)}`}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </>
        )}
        {scan.errors.length > 0 && <p className="aos-muted aos-small">{scan.errors.join('. ')}.</p>}
        <div className="lb-modal-foot">
          <button className="aos-ghost" onClick={onClose}>
            Close
          </button>
          {scan.found.length > 0 && (
            <button className="aos-btn st-btn-sm" disabled={!sel.size || busy} onClick={attach}>
              {busy ? 'Attaching' : `Attach ${sel.size}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
