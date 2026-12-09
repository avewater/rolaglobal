// Simple outline icons (Tabler-style paths), so the OS has no icon dependency.
const P: Record<string, string[]> = {
  home: ['M5 12H3l9-9 9 9h-2', 'M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7', 'M9 21v-6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v6'],
  pipeline: ['M4 4h4v16H4z', 'M10 4h4v10h-4z', 'M16 4h4v6h-4z'],
  school: ['M22 9 12 5 2 9l10 4 10-4v6', 'M6 10.6V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-5.4'],
  calendar: ['M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z', 'M16 3v4', 'M8 3v4', 'M4 11h16'],
  board: ['M4 4h6v8H4z', 'M4 16h6v4H4z', 'M14 12h6v8h-6z', 'M14 4h6v4h-6z'],
  mic: ['M9 5a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z', 'M5 10a7 7 0 0 0 14 0', 'M8 21h8', 'M12 17v4'],
  book: ['M3 19a9 9 0 0 1 9 0 9 9 0 0 1 9 0', 'M3 6a9 9 0 0 1 9 0 9 9 0 0 1 9 0', 'M3 6v13', 'M12 6v13', 'M21 6v13'],
  note: ['M13 20 20 13V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z', 'M13 20v-5a2 2 0 0 1 2-2h5'],
  chart: ['M3 12h4v8H3z', 'M10 8h4v12h-4z', 'M17 4h4v16h-4z'],
  chat: ['M3 20l1.3-3.9A9 8 0 1 1 7.7 19L3 20'],
  user: ['M8 7a4 4 0 1 0 8 0 4 4 0 0 0-8 0', 'M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2'],
  users: ['M5 7a4 4 0 1 0 8 0 4 4 0 0 0-8 0', 'M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2', 'M16 3.1a4 4 0 0 1 0 7.8', 'M21 21v-2a4 4 0 0 0-3-3.9'],
  check: ['M5 12l5 5L20 7'],
  checklist: ['M9.6 7H20', 'M9.6 12H20', 'M9.6 17H20', 'M4 7l1 1 2-2', 'M4 12l1 1 2-2', 'M4 17l1 1 2-2'],
  send: ['M10 14 21 3', 'M21 3l-6.5 18a.55.55 0 0 1-1 0L10 14l-7-3.5a.55.55 0 0 1 0-1z'],
  video: ['M15 10l4.6-2.3A1 1 0 0 1 21 8.6v6.8a1 1 0 0 1-1.4.9L15 14z', 'M3 8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
  refresh: ['M20 11A8.1 8.1 0 0 0 4.5 9M4 5v4h4', 'M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4'],
  menu: ['M4 6h16', 'M4 12h16', 'M4 18h16'],
  target: ['M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0', 'M12 12m-5 0a5 5 0 1 0 10 0a5 5 0 1 0 -10 0', 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0'],
  bell: ['M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3h-16a4 4 0 0 0 2-3v-3a7 7 0 0 1 4-6', 'M9 17v1a3 3 0 0 0 6 0v-1'],
};

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const d = P[name] ?? P.note;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d.map((x, i) => (
        <path key={i} d={x} />
      ))}
    </svg>
  );
}
