import { after, type NextRequest } from 'next/server';
import { chatAlert } from '@/lib/os-notify';
import { chatConfigured, db, findMentions, people, ready } from '@/lib/os-chat';
import { Refuse, STYLE, askJson, clip, route } from '@/lib/os-studio';
import type { ChatChannel, ChatMessage, OsUser } from '@/lib/os-roles';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const cols = (p = '') => `${p}id::int AS id, ${p}channel_id, ${p}author_rec, ${p}author_name, CASE WHEN ${p}deleted THEN '' ELSE ${p}body END AS body, ${p}mentions,
  ${p}created_at, ${p}edited_at, ${p}task_owner, ${p}task_owner_name, ${p}task_done, ${p}deleted`;
const MSG_COLS = cols();

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));
const toMsg = (r: Record<string, unknown>): ChatMessage => ({
  id: Number(r.id),
  channel_id: String(r.channel_id),
  author_rec: String(r.author_rec),
  author_name: String(r.author_name),
  body: String(r.body ?? ''),
  mentions: (r.mentions as string[]) ?? [],
  created_at: iso(r.created_at)!,
  edited_at: iso(r.edited_at),
  task_owner: (r.task_owner as string) ?? null,
  task_owner_name: (r.task_owner_name as string) ?? null,
  task_done: !!r.task_done,
  deleted: !!r.deleted,
  ...(r.channel_name ? { channel_name: String(r.channel_name) } : {}),
});

// Public channels are open to everyone with chat. Private channels and direct messages only to their members.
const VISIBLE = `(c.private = false AND c.kind = 'channel') OR $1 = ANY(c.members)`;

async function channelFor(user: OsUser, id: unknown) {
  const { rows } = await db().query(`SELECT c.* FROM chat_channels c WHERE c.id = $2 AND (${VISIBLE})`, [user.id, String(id ?? '')]);
  if (!rows[0]) throw new Refuse('Conversation not found.', 404);
  return rows[0] as { id: string; name: string; kind: string; members: string[] };
}

async function channels(user: OsUser): Promise<ChatChannel[]> {
  const { rows } = await db().query(
    `SELECT c.id, c.name, c.kind, c.private, c.members,
       COALESCE(u.unread, 0)::int AS unread, COALESCE(u.mentions, 0)::int AS mentions,
       l.created_at AS last_at, COALESCE(l.body, '') AS last_text, COALESCE(l.author_name, '') AS last_by
     FROM chat_channels c
     LEFT JOIN chat_reads r ON r.channel_id = c.id AND r.user_rec = $1
     LEFT JOIN LATERAL (
       SELECT count(*) AS unread, count(*) FILTER (WHERE $1 = ANY(m.mentions) OR '*' = ANY(m.mentions)) AS mentions
       FROM chat_messages m WHERE m.channel_id = c.id AND NOT m.deleted AND m.id > COALESCE(r.last_read, 0) AND m.author_rec <> $1
     ) u ON true
     LEFT JOIN LATERAL (
       SELECT created_at, body, author_name FROM chat_messages m WHERE m.channel_id = c.id AND NOT m.deleted ORDER BY id DESC LIMIT 1
     ) l ON true
     WHERE ${VISIBLE}
     ORDER BY c.kind, c.name`,
    [user.id],
  );
  return rows.map((r) => ({ ...r, last_at: iso(r.last_at), last_text: clip(r.last_text, 120) }) as ChatChannel);
}

async function myTasks(user: OsUser) {
  const { rows } = await db().query(
    `SELECT ${cols('m.')}, c.name AS channel_name
     FROM chat_messages m JOIN chat_channels c ON c.id = m.channel_id
     WHERE m.task_owner = $1 AND NOT m.task_done AND NOT m.deleted ORDER BY m.id DESC LIMIT 50`,
    [user.id],
  );
  return rows.map(toMsg);
}

export const GET = route('chat', async (user, req: NextRequest) => {
  if (!chatConfigured()) return { configured: false };
  await ready();
  const q = req.nextUrl.searchParams;
  const out: Record<string, unknown> = { configured: true, now: new Date().toISOString() };
  const [chs, ppl, tasks] = await Promise.all([channels(user), people(), myTasks(user)]);
  Object.assign(out, { channels: chs, people: ppl, tasks });
  const cid = q.get('channel');
  if (cid) {
    const ch = await channelFor(user, cid);
    const after = Number(q.get('after') || 0);
    const since = q.get('since');
    if (after > 0) {
      const { rows } = await db().query(
        `SELECT ${MSG_COLS} FROM chat_messages WHERE channel_id = $1 AND (id > $2 OR ($3::timestamptz IS NOT NULL AND updated_at > $3::timestamptz)) ORDER BY id`,
        [ch.id, after, since],
      );
      out.messages = rows.map(toMsg);
    } else {
      const { rows } = await db().query(`SELECT * FROM (SELECT ${MSG_COLS} FROM chat_messages WHERE channel_id = $1 AND NOT deleted ORDER BY id DESC LIMIT 200) t ORDER BY id`, [ch.id]);
      out.messages = rows.map(toMsg);
      const r = await db().query(`SELECT last_read::int AS n FROM chat_reads WHERE channel_id = $1 AND user_rec = $2`, [ch.id, user.id]);
      out.last_read = r.rows[0]?.n ?? 0;
    }
  }
  return out;
});

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

export const POST = route('chat', async (user, req: NextRequest) => {
  await ready();
  const b = await req.json();
  const c = db();

  if (b.action === 'send') {
    const ch = await channelFor(user, b.channel);
    const body = clip(b.body, 4000);
    if (!body) throw new Refuse('Write a message first.');
    const mentions = findMentions(body, await people());
    const { rows } = await c.query(
      `INSERT INTO chat_messages (channel_id, author_rec, author_name, body, mentions) VALUES ($1, $2, $3, $4, $5) RETURNING ${MSG_COLS}`,
      [ch.id, user.id, user.name, body, mentions],
    );
    await c.query(
      `INSERT INTO chat_reads (channel_id, user_rec, last_read) VALUES ($1, $2, $3) ON CONFLICT (channel_id, user_rec) DO UPDATE SET last_read = GREATEST(chat_reads.last_read, $3)`,
      [ch.id, user.id, rows[0].id],
    );
    // Phone and email alerts go out after the reply, so sending never waits on them.
    after(() => chatAlert({ author: { id: user.id, name: user.name }, channel: { id: ch.id, name: ch.name, kind: ch.kind, members: ch.members }, body, mentions }));
    return { message: toMsg(rows[0]) };
  }

  if (b.action === 'read') {
    const ch = await channelFor(user, b.channel);
    await c.query(
      `INSERT INTO chat_reads (channel_id, user_rec, last_read) VALUES ($1, $2, $3) ON CONFLICT (channel_id, user_rec) DO UPDATE SET last_read = GREATEST(chat_reads.last_read, $3)`,
      [ch.id, user.id, Number(b.upto) || 0],
    );
    return { ok: true };
  }

  if (b.action === 'channel') {
    const name = slug(clip(b.name, 60));
    if (!name) throw new Refuse('Give the channel a name.');
    const priv = !!b.private;
    const all = await people();
    const members = priv ? [...new Set([user.id, ...(Array.isArray(b.members) ? b.members : []).filter((id: string) => all.some((p) => p.id === id))])] : [];
    const { rows } = await c.query(`INSERT INTO chat_channels (id, name, private, members, created_by) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING RETURNING id`, [
      priv ? `p-${name}-${Date.now().toString(36)}` : name,
      name,
      priv,
      members,
      user.name,
    ]);
    if (!rows[0]) throw new Refuse('A channel with that name already exists.');
    return { id: rows[0].id, channels: await channels(user) };
  }

  if (b.action === 'dm') {
    const other = (await people()).find((p) => p.id === b.with);
    if (!other) throw new Refuse('That teammate cannot use chat yet.');
    const members = [...new Set([user.id, other.id])].sort();
    const id = `dm-${members.join('-')}`;
    await c.query(`INSERT INTO chat_channels (id, name, kind, private, members, created_by) VALUES ($1, '', 'dm', true, $2, $3) ON CONFLICT (id) DO NOTHING`, [id, members, user.name]);
    return { id, channels: await channels(user) };
  }

  // Everything below acts on one message the user can see.
  const { rows: found } = await c.query(`SELECT m.*, c.members, c.private, c.kind FROM chat_messages m JOIN chat_channels c ON c.id = m.channel_id WHERE m.id = $2 AND (${VISIBLE})`, [
    user.id,
    Number(b.mid) || 0,
  ]);
  const m = found[0];

  if (b.action === 'catchup') {
    const ch = await channelFor(user, b.channel);
    const r = await c.query(`SELECT last_read FROM chat_reads WHERE channel_id = $1 AND user_rec = $2`, [ch.id, user.id]);
    const from = Number(r.rows[0]?.last_read ?? 0);
    let { rows } = await c.query(`SELECT author_name, body, created_at FROM chat_messages WHERE channel_id = $1 AND id > $2 AND NOT deleted ORDER BY id LIMIT 300`, [ch.id, from]);
    const unread = rows.length;
    if (rows.length < 3) rows = (await c.query(`SELECT * FROM (SELECT author_name, body, created_at FROM chat_messages WHERE channel_id = $1 AND NOT deleted ORDER BY id DESC LIMIT 80) t ORDER BY created_at`, [ch.id])).rows;
    if (!rows.length) throw new Refuse('Nothing to catch up on yet.');
    const log = rows.map((x) => `[${iso(x.created_at)!.slice(5, 16).replace('T', ' ')}] ${x.author_name}: ${x.body}`).join('\n').slice(-40000);
    const out = await askJson<{ summary: string[]; decisions: string[]; asks: { who: string; what: string }[] }>(
      `You summarize a team chat for ${user.name}, a member of ROLA, who was away. ${STYLE}
Answer only with JSON: {"summary": ["3 to 6 short bullets, most important first"], "decisions": ["things the team agreed"], "asks": [{"who": "name", "what": "what they need to do, especially anything for ${user.name}"}]}.
Use only what is in the messages. Keep each bullet under 25 words. Empty arrays are fine.`,
      log,
      1500,
    );
    return { catchup: { ...out, unread, covered: rows.length } };
  }

  if (!m) throw new Refuse('Message not found.', 404);
  const admin = user.role === 'Admin';

  if (b.action === 'edit') {
    if (m.author_rec !== user.id) throw new Refuse('You can only edit your own messages.', 403);
    const body = clip(b.body, 4000);
    if (!body) throw new Refuse('A message cannot be empty. Delete it instead.');
    const mentions = findMentions(body, await people());
    const { rows } = await c.query(`UPDATE chat_messages SET body = $2, mentions = $3, edited_at = now(), updated_at = now() WHERE id = $1 RETURNING ${MSG_COLS}`, [m.id, body, mentions]);
    return { message: toMsg(rows[0]) };
  }
  if (b.action === 'delete') {
    if (m.author_rec !== user.id && !admin) throw new Refuse('You can only delete your own messages.', 403);
    await c.query(`UPDATE chat_messages SET deleted = true, updated_at = now() WHERE id = $1`, [m.id]);
    return { ok: true };
  }
  if (b.action === 'task') {
    const owner = b.owner ? (await people()).find((p) => p.id === b.owner) : null;
    if (b.owner && !owner) throw new Refuse('That teammate cannot use chat.');
    const { rows } = await c.query(`UPDATE chat_messages SET task_owner = $2, task_owner_name = $3, task_done = false, updated_at = now() WHERE id = $1 RETURNING ${MSG_COLS}`, [
      m.id,
      owner?.id ?? null,
      owner?.name ?? null,
    ]);
    return { message: toMsg(rows[0]) };
  }
  if (b.action === 'task_done') {
    if (!m.task_owner) throw new Refuse('That message is not a task.');
    const { rows } = await c.query(`UPDATE chat_messages SET task_done = $2, updated_at = now() WHERE id = $1 RETURNING ${MSG_COLS}`, [m.id, !!b.done]);
    return { message: toMsg(rows[0]) };
  }
  throw new Refuse('Unknown action.');
});
