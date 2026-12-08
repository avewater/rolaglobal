'use client';

import { useEffect, useRef, useState } from 'react';

// Small shared pieces for the studio sections (story board, notes, library, events, interviews, chat).

export function Avatar({ name, size = 24 }: { name: string; size?: number }) {
  const initials = (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
  let h = 0;
  for (const c of name || '') h = (h * 31 + c.charCodeAt(0)) % 360;
  return (
    <span className="st-avatar" style={{ width: size, height: size, fontSize: size * 0.42, background: `hsl(${h} 38% 42%)` }} title={name} aria-label={name}>
      {initials}
    </span>
  );
}

// Calls fn with the latest value once typing has paused.
export function useAutosave<T>(value: T, fn: (v: T) => void | Promise<void>, delay = 900) {
  const first = useRef(true);
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const id = setTimeout(() => latest.current(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
}

export function timeAgo(iso: string) {
  if (!iso) return '';
  const d = new Date(iso).getTime();
  const s = Math.max(1, Math.round((Date.now() - d) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="st-empty">
      <p className="st-empty-title">{title}</p>
      {children && <div className="aos-muted">{children}</div>}
    </div>
  );
}

// A quiet text field that looks like plain text until you focus it.
export function Inline({
  value,
  onCommit,
  placeholder,
  className = '',
  multiline = false,
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  className?: string;
  multiline?: boolean;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => v !== value && onCommit(v);
  if (multiline)
    return (
      <textarea
        className={`st-inline ${className}`}
        value={v}
        placeholder={placeholder}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        rows={Math.max(3, Math.min(14, v.split('\n').length + 1))}
      />
    );
  return (
    <input
      className={`st-inline ${className}`}
      value={v}
      placeholder={placeholder}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}
