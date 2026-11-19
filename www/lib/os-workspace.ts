// Client-safe: no secrets here. The UI and the API both import this file so they agree.
// ROLA OS hosts two separate accounts that share one layout. Each has its own Airtable base,
// so the nonprofit publication (NIL) and ROLA never share records.

export const WORKSPACES = ['rola', 'nil'] as const;
export type Workspace = (typeof WORKSPACES)[number];

export const WS_COOKIE = 'rola_os_ws';

export const WS_INFO: Record<Workspace, { name: string; short: string; tagline: string }> = {
  rola: { name: 'ROLA Global', short: 'ROLA', tagline: 'Research and partnerships' },
  nil: { name: 'Name Image Likeness', short: 'NIL', tagline: 'The publication' },
};

export function isWorkspace(v: unknown): v is Workspace {
  return typeof v === 'string' && (WORKSPACES as readonly string[]).includes(v);
}
