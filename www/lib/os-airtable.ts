import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Workspace } from './os-workspace';

// ROLA OS base. Tables are addressed by ID so a rename in Airtable never breaks the app.
export const OS_TABLES = {
  reps: 'tbl5yj9sITpnlRWeR',
  reports: 'tblgmxZVp11rI0A0b',
  agents: 'tblimMd5T14VGVNLM',
  decisions: 'tblCJcXDAcv4SxQeB',
  institutions: 'tblWw3Dk76wYEijNu',
  contacts: 'tbltk2nmj13U6fz5V',
  inquiries: 'tbltNDu34zkYb86gA',
  athletes: 'tblZIj9HNAE4Sgq2m',
  activity: 'tbl2qnsmqNVDtzhfZ',
  accounts: 'tbl2nGeTWCwOcpNTY',
  items: 'tbl4rTnvpadx2OGBx',
  connections: 'tblOt8mU07tVf09pm',
} as const;

// The NIL account's base is a structure-only copy of the ROLA OS base. Its table IDs differ,
// so each ROLA table ID maps to its NIL twin. Reps is never mapped: logins always live in ROLA OS.
// Fill these in from the NIL OS base (Airtable > table > the tbl... part of the URL).
export const NIL_TABLES: Partial<Record<Exclude<keyof typeof OS_TABLES, 'reps'>, string>> = {};

// Which account this request works in. getUser() opens a holder at the very start of the request
// (in the route's own context, before its first await) and fills in the account after the
// permission check. Data tables are refused until it is filled in, so a request can never land
// in the wrong account by default. Reps (logins) always live in ROLA OS.
type WsHolder = { ws?: Workspace };
const wsStore = new AsyncLocalStorage<WsHolder>();
export function beginRequest(): WsHolder {
  const holder: WsHolder = {};
  wsStore.enterWith(holder);
  return holder;
}
// For routes with no signed-in user, such as the public Research Partnership form.
export function setWorkspace(ws: Workspace) {
  wsStore.enterWith({ ws });
}
export function currentWorkspace(): Workspace | undefined {
  return wsStore.getStore()?.ws;
}
export function nilConfigured() {
  return Boolean(process.env.NIL_AIRTABLE_BASE_ID) && Object.keys(NIL_TABLES).length === Object.keys(OS_TABLES).length - 1;
}

export type AirtableRecord = { id: string; createdTime: string; fields: Record<string, unknown> };

export function airtableConnected() {
  return Boolean(process.env.AIRTABLE_API_KEY && process.env.AIRTABLE_BASE_ID);
}

const ROLA_TO_NIL = (): Record<string, string> =>
  Object.fromEntries(Object.entries(NIL_TABLES).map(([k, nilId]) => [OS_TABLES[k as keyof typeof OS_TABLES], nilId as string]));

// Resolves the base and table for one call. The NIL account never falls back to ROLA's base:
// if NIL is not set up, the call fails loudly instead of mixing the two accounts' data.
function target(path: string) {
  const key = process.env.AIRTABLE_API_KEY;
  if (!key) throw new Error('Airtable is not connected. Set AIRTABLE_API_KEY and AIRTABLE_BASE_ID in Vercel.');
  const apiUrl = process.env.AIRTABLE_API_URL || 'https://api.airtable.com/v0';
  const table = path.split(/[/?]/)[0];
  const rest = path.slice(table.length);
  const ws = currentWorkspace();
  if (table !== OS_TABLES.reps && !ws) throw new Error('No account chosen for this request.');
  if (ws === 'nil' && table !== OS_TABLES.reps) {
    const nilBase = process.env.NIL_AIRTABLE_BASE_ID;
    const nilTable = ROLA_TO_NIL()[table];
    if (!nilBase || !nilTable) throw new Error('The NIL account is not set up yet. Set NIL_AIRTABLE_BASE_ID and the NIL table IDs.');
    return { key, url: `${apiUrl}/${nilBase}/${nilTable}${rest}` };
  }
  const id = process.env.AIRTABLE_BASE_ID;
  if (!id) throw new Error('Airtable is not connected. Set AIRTABLE_API_KEY and AIRTABLE_BASE_ID in Vercel.');
  return { key, url: `${apiUrl}/${id}/${path}` };
}

async function call(path: string, init: RequestInit = {}, retried = false): Promise<any> {
  const { key, url } = target(path);
  const res = await fetch(url, {
    ...init,
    cache: 'no-store',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  if (res.status === 429 && !retried) {
    await new Promise((r) => setTimeout(r, 1200));
    return call(path, init, true);
  }
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Airtable ${res.status} on ${path.split('?')[0]}: ${body.slice(0, 300)}`);
  }
  return res.json();
}

// Escape user text placed inside a formula string.
export function formulaString(v: string) {
  return `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

export async function listAll(
  table: string,
  opts: { fields?: string[]; filterByFormula?: string; sort?: { field: string; direction?: 'asc' | 'desc' }[]; max?: number } = {},
): Promise<AirtableRecord[]> {
  const out: AirtableRecord[] = [];
  const max = opts.max ?? 1000;
  let offset: string | undefined;
  do {
    const q = new URLSearchParams({ pageSize: '100' });
    opts.fields?.forEach((f) => q.append('fields[]', f));
    if (opts.filterByFormula) q.set('filterByFormula', opts.filterByFormula);
    opts.sort?.forEach((s, i) => {
      q.set(`sort[${i}][field]`, s.field);
      q.set(`sort[${i}][direction]`, s.direction ?? 'asc');
    });
    if (offset) q.set('offset', offset);
    const page = await call(`${table}?${q.toString()}`);
    out.push(...page.records);
    offset = page.offset;
  } while (offset && out.length < max);
  return out.slice(0, max);
}

export async function getRecord(table: string, id: string): Promise<AirtableRecord | null> {
  if (!/^rec[A-Za-z0-9]{14}$/.test(id)) return null;
  try {
    return await call(`${table}/${id}`);
  } catch {
    return null;
  }
}

// typecast stays false: a select option that does not exist yet is refused, never invented.
export async function createRecord(table: string, fields: Record<string, unknown>): Promise<AirtableRecord> {
  return call(table, { method: 'POST', body: JSON.stringify({ records: [{ fields }], typecast: false }) }).then((r) => r.records[0]);
}

// Airtable takes at most 10 records per write.
export async function createRecords(table: string, rows: Record<string, unknown>[]): Promise<AirtableRecord[]> {
  const out: AirtableRecord[] = [];
  for (let i = 0; i < rows.length; i += 10) {
    const batch = rows.slice(i, i + 10).map((fields) => ({ fields }));
    const r = await call(table, { method: 'POST', body: JSON.stringify({ records: batch, typecast: false }) });
    out.push(...r.records);
  }
  return out;
}

export async function updateRecord(table: string, id: string, fields: Record<string, unknown>): Promise<AirtableRecord> {
  return call(table, { method: 'PATCH', body: JSON.stringify({ records: [{ id, fields }], typecast: false }) }).then((r) => r.records[0]);
}

export async function deleteRecord(table: string, id: string) {
  return call(`${table}/${id}`, { method: 'DELETE' });
}

// Small readers that tolerate missing or oddly typed cells.
export const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : Array.isArray(v) ? v.join(', ') : String(v));
export const num = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0);
export const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' && v ? [v] : []);
