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

// Consent shown on /workshop. Change CONSENT_VERSION whenever the privacy note or checkbox wording changes,
// so every signup records which wording the athlete agreed to.
const CONSENT_VERSION = '2026-12-07 with workshop terms v1 (/workshop-terms)';
const CONSENT_TEXT = "I am 18 or older. It's OK to email me the workshop date and details, and to ask for my feedback after.";

// LOCKED WEBINARS. Add one line per confirmed session once the date and time are set; Event markup
// (schema.org) for each upcoming one is added to /workshop automatically, and past ones drop off by themselves.
// start: Pacific time with offset, e.g. '2026-12-17T17:00:00-08:00'. join_url: the page where they join (optional).
const SESSIONS: { start: string; minutes: number; join_url?: string }[] = [];

function eventLd(x: { start: string; minutes: number; join_url?: string }) {
  // End time in the same Pacific offset as the start: shift to local wall time, add the length, re-attach the offset.
  const off = x.start.slice(-6);
  const offMin = (off.startsWith('-') ? -1 : 1) * (Number(off.slice(1, 3)) * 60 + Number(off.slice(4, 6)));
  const endIso = new Date(new Date(x.start).getTime() + (offMin + x.minutes) * 60e3).toISOString().slice(0, 19) + off;
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: 'Free NIL Workshop for College Athletes',
    description: 'Online workshop on how NIL money is taxed, when an LLC makes sense, what to check before you sign a deal and how to build for life after your sport. Education, not legal or tax advice.',
    startDate: x.start,
    endDate: endIso,
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode',
    location: { '@type': 'VirtualLocation', url: x.join_url || 'https://rolaglobal.com/workshop' },
    image: ['https://rolaglobal.com/images/og-workshop.png'],
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD', availability: 'https://schema.org/InStock', url: 'https://rolaglobal.com/workshop', validFrom: '2026-12-01T00:00:00-08:00' },
    organizer: { '@type': 'Organization', name: 'ROLA', url: 'https://rolaglobal.com' },
  };
}

const clip = (v: unknown, n = 200) => String(v ?? '').trim().slice(0, n);
const many = (v: unknown, allowed: string[]) =>
  Array.isArray(v) ? [...new Set(v.map((x) => clip(x, 80)).filter((x) => allowed.includes(x)))] : [];

export async function GET() {
  const now = Date.now();
  const sessions = SESSIONS.filter((x) => new Date(x.start).getTime() + x.minutes * 60e3 > now).map(eventLd);
  return NextResponse.json({ thursdays: THURSDAYS, sessions }, { headers: { 'Cache-Control': 'public, max-age=60' } });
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
  // One required box covers age and email consent. Older page versions sent is_adult + email_consent.
  const consented = b.consent === true || (b.is_adult === true && b.email_consent === true);
  if (!consented) {
    return NextResponse.json({ error: 'Check the box to confirm you are 18 or older and that we can email you.' }, { status: 400 });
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
      // Saved with every signup: the exact wording agreed to, its version and the time (server clock).
      consent_text: b.consent === true ? CONSENT_TEXT : 'Legacy form: I am 18 or older. / It’s OK to email me the workshop date and details.',
      consent_version: b.consent === true ? CONSENT_VERSION : 'pre-2026-12-07',
      consent_at: new Date().toISOString(),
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
