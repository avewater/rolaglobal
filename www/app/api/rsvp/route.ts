import { NextRequest, NextResponse } from 'next/server';
import { OS_TABLES, createRecord } from '@/lib/os-airtable';

export const dynamic = 'force-dynamic';

// Workshop RSVP form on /workshop. One submission = one row in Workshop RSVPs.
// THIS IS THE ONE PLACE TO CHANGE WORKSHOP DATES. The page loads them from GET /api/rsvp.
// Each date must also exist as an option on the Airtable field available_thursdays
// (typecast is off, so a missing option is refused, never invented).
const THURSDAYS = ['Thu, Dec 17', 'Thu, Jan 7', 'Thu, Jan 14', 'Thu, Jan 21'];
const TIMES = ['Afternoon (12 to 3 PM Pacific)', 'Evening (5 to 7 PM Pacific)'];
const TOPICS = ['Protecting my NIL income', 'Taxes and setting up a business', 'Starting a foundation or camp', 'Life after my sport'];
const YEARS = ['Freshman', 'Sophomore', 'Junior', 'Senior', 'Grad student', 'Other'];

const clip = (v: unknown, n = 200) => String(v ?? '').trim().slice(0, n);
const many = (v: unknown, allowed: string[]) =>
  Array.isArray(v) ? [...new Set(v.map((x) => clip(x, 80)).filter((x) => allowed.includes(x)))] : [];

export async function GET() {
  return NextResponse.json({ thursdays: THURSDAYS }, { headers: { 'Cache-Control': 'public, max-age=60' } });
}

export async function POST(req: NextRequest) {
  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: 'The form could not be read. Try again.' }, { status: 400 });
  }
  // Honeypot: bots fill the hidden field. Pretend it worked.
  if (clip(b.website)) return NextResponse.json({ ok: true });

  const name = clip(b.full_name, 120);
  const email = clip(b.email, 160);
  const school = clip(b.school, 120);
  const sport = clip(b.sport, 80);
  const thursdays = many(b.available_thursdays, THURSDAYS);
  const times = many(b.time_window, TIMES);

  if (!name || !school || !sport || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'Add your name, a valid email, your school and your sport.' }, { status: 400 });
  }
  if (!thursdays.length) return NextResponse.json({ error: 'Pick at least one Thursday.' }, { status: 400 });
  if (!times.length) return NextResponse.json({ error: 'Pick a time of day.' }, { status: 400 });
  if (b.is_adult !== true) return NextResponse.json({ error: 'This workshop is for athletes 18 and older.' }, { status: 400 });
  if (b.email_consent !== true) {
    return NextResponse.json({ error: 'Check the box so we can email you the date.' }, { status: 400 });
  }

  const phone = clip(b.phone, 40);
  const year = YEARS.includes(clip(b.year, 40)) ? clip(b.year, 40) : '';
  const guests = Math.max(0, Math.min(50, Math.floor(Number(b.guests) || 0)));
  const referred = clip(b.referred_by, 120);

  try {
    await createRecord(OS_TABLES.rsvps, {
      full_name: name,
      email,
      school,
      sport,
      available_thursdays: thursdays,
      time_window: times,
      topics: many(b.topics, TOPICS),
      guests,
      is_adult: true,
      email_consent: true,
      status: "RSVP'd",
      ...(phone ? { phone } : {}),
      ...(year ? { year } : {}),
      ...(referred ? { referred_by: referred } : {}),
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('rsvp', e);
    return NextResponse.json({ error: 'We could not save your RSVP. Try again in a minute.' }, { status: 500 });
  }
}
