import 'server-only';
import { randomInt } from 'crypto';
import { OS_TABLES, formulaString, listAll } from './os-airtable';

// Passkeys are the only sign-in. Admins issue a starter passkey; each person can then set their own in My profile.
export const PASSKEY_MIN = 12;
export const PASSKEY_MAX = 100;

// No 0/O, 1/I/L, so a starter passkey can be read aloud or typed from a phone without mistakes.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// Four groups of four, e.g. K7QM-3WTA-RX9P-HD2F (about 79 bits).
export function generatePasskey() {
  const group = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return [group(), group(), group(), group()].join('-');
}

// Returns an error message, or '' when the passkey is acceptable.
export function passkeyProblem(p: string) {
  if (p.length < PASSKEY_MIN) return `Use at least ${PASSKEY_MIN} characters.`;
  if (p.length > PASSKEY_MAX) return `Use at most ${PASSKEY_MAX} characters.`;
  if (/^\s|\s$/.test(p)) return 'No spaces at the start or end.';
  if (new Set(p.toLowerCase()).size < 5) return 'Too easy to guess. Mix in more different characters.';
  return '';
}

// Sign-in looks people up by passkey, so every passkey must be unique across the team.
export async function passkeyTaken(p: string, exceptRepId?: string) {
  const rows = await listAll(OS_TABLES.reps, { fields: ['os_passkey'], filterByFormula: `{os_passkey} = ${formulaString(p)}`, max: 5 });
  return rows.some((r) => r.id !== exceptRepId && r.fields.os_passkey === p);
}

export async function uniqueStarterPasskey() {
  for (let i = 0; i < 5; i++) {
    const p = generatePasskey();
    if (!(await passkeyTaken(p))) return p;
  }
  throw new Error('Could not generate a unique passkey. Try again.');
}
