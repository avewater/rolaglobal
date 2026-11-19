import 'server-only';
import type { NextRequest } from 'next/server';
import { COOKIE, verifySession } from './os-auth';
import { OS_TABLES, beginRequest, getRecord, list, str } from './os-airtable';
import { WS_COOKIE, type Workspace } from './os-workspace';
import { PROFILE_KEYS, effectivePerms, isRole, type OsUser, type Perm, type Profile } from './os-roles';

// First line of every protected route. Re-reads the person's row on every call,
// so switching someone off or changing a permission takes effect on their next tap.
export async function getUser(req: NextRequest): Promise<OsUser | null> {
  // Must stay the first line, before any await: it opens this request's account holder.
  const ctx = beginRequest();
  const session = verifySession(req.cookies.get(COOKIE)?.value);
  if (!session) return null;
  const row = await getRecord(OS_TABLES.reps, session.sub);
  if (!row || row.fields.active !== true) return null;
  const role = row.fields.os_role;
  if (!isRole(role)) return null;
  const perms = effectivePerms(role, list(row.fields.os_grant), list(row.fields.os_revoke));
  // NIL only for people allowed into it; anyone else always works in ROLA, whatever the cookie says.
  const workspace: Workspace = req.cookies.get(WS_COOKIE)?.value === 'nil' && perms.includes('nil_workspace') ? 'nil' : 'rola';
  ctx.ws = workspace;
  return {
    id: row.id,
    name: str(row.fields.rep_name) || session.name,
    role,
    perms,
    profile: Object.fromEntries(PROFILE_KEYS.map((k) => [k, str(row.fields[`profile_${k}`])])) as Profile,
    workspace,
  };
}

export const can = (user: OsUser, perm: Perm) => user.perms.includes(perm);
