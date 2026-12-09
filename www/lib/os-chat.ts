import 'server-only';
import { Pool } from 'pg';
import { OS_TABLES, list, listAll, str } from './os-airtable';
import { Refuse } from './os-studio';
import { effectivePerms, isFormer, type ChatPerson, type Role } from './os-roles';

// Team chat lives in Postgres (DATABASE_URL): messages need to be fast and many, which Airtable is not.
const g = globalThis as unknown as { rolaChatPool?: Pool; rolaChatReady?: Promise<void> };

export function chatConfigured() {
  return !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
}

export function db(): Pool {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Refuse('Team chat needs a database. Add a Postgres database to the site in Vercel (Storage › Create › Postgres), then redeploy.', 503);
  if (!g.rolaChatPool) {
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    g.rolaChatPool = new Pool({ connectionString: url, max: 3, ssl: local ? undefined : { rejectUnauthorized: false } });
  }
  return g.rolaChatPool;
}

const DEFAULT_CHANNELS: [string, string][] = [
  ['general', 'general'],
  ['outreach', 'outreach'],
  ['video-reporting', 'video-reporting'],
  ['events', 'events'],
];

export function ready(): Promise<void> {
  if (!g.rolaChatReady) {
    g.rolaChatReady = (async () => {
      const c = db();
      await c.query(`
        CREATE TABLE IF NOT EXISTS chat_channels (
          id text PRIMARY KEY,
          name text NOT NULL,
          kind text NOT NULL DEFAULT 'channel',
          private boolean NOT NULL DEFAULT false,
          members text[] NOT NULL DEFAULT '{}',
          created_by text NOT NULL DEFAULT '',
          created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS chat_messages (
          id bigserial PRIMARY KEY,
          channel_id text NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
          author_rec text NOT NULL,
          author_name text NOT NULL,
          body text NOT NULL,
          mentions text[] NOT NULL DEFAULT '{}',
          created_at timestamptz NOT NULL DEFAULT now(),
          edited_at timestamptz,
          deleted boolean NOT NULL DEFAULT false,
          task_owner text,
          task_owner_name text,
          task_done boolean NOT NULL DEFAULT false,
          updated_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS chat_messages_updated ON chat_messages (channel_id, updated_at);
        CREATE INDEX IF NOT EXISTS chat_messages_channel ON chat_messages (channel_id, id);
        CREATE INDEX IF NOT EXISTS chat_messages_task ON chat_messages (task_owner) WHERE task_owner IS NOT NULL;
        CREATE TABLE IF NOT EXISTS chat_reads (
          channel_id text NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
          user_rec text NOT NULL,
          last_read bigint NOT NULL DEFAULT 0,
          PRIMARY KEY (channel_id, user_rec)
        );
      `);
      for (const [id, name] of DEFAULT_CHANNELS) {
        await c.query(`INSERT INTO chat_channels (id, name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [id, name]);
      }
    })().catch((e) => {
      g.rolaChatReady = undefined;
      throw e;
    });
  }
  return g.rolaChatReady;
}

// Everyone who can use chat. Cached for a minute so polling stays light on Airtable.
let peopleCache: { at: number; people: ChatPerson[] } | null = null;
export async function people(): Promise<ChatPerson[]> {
  if (peopleCache && Date.now() - peopleCache.at < 60_000) return peopleCache.people;
  const rows = await listAll(OS_TABLES.reps, { fields: ['rep_name', 'active', 'os_role', 'os_grant', 'os_revoke', 'os_team'], filterByFormula: '{active}' });
  const out = rows
    .map((r) => {
      const teams = list(r.fields.os_team);
      const perms = effectivePerms(str(r.fields.os_role) as Role, list(r.fields.os_grant), list(r.fields.os_revoke), teams);
      return perms.includes('chat') ? { id: r.id, name: str(r.fields.rep_name), teams } : null;
    })
    .filter((p): p is ChatPerson => !!p && !!p.name && !isFormer(p.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  peopleCache = { at: Date.now(), people: out };
  return out;
}

// @Jordan or @Jordan Intern: match full names first, then unique first names.
export function findMentions(body: string, all: ChatPerson[]): string[] {
  const found = new Set<string>();
  const text = body.toLowerCase();
  for (const p of all) if (text.includes(`@${p.name.toLowerCase()}`)) found.add(p.id);
  const firsts = new Map<string, ChatPerson[]>();
  for (const p of all) {
    const f = p.name.split(/\s+/)[0].toLowerCase();
    firsts.set(f, [...(firsts.get(f) ?? []), p]);
  }
  for (const m of text.matchAll(/@([a-z][a-z'-]*)/g)) {
    const hit = firsts.get(m[1]);
    if (hit?.length === 1) found.add(hit[0].id);
  }
  if (/@(team|everyone|channel)\b/.test(text)) found.add('*');
  return [...found];
}
