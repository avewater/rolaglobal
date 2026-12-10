import { NextRequest, NextResponse } from 'next/server';
import { OS_TABLES, createRecord, formulaString, listAll, updateRecord } from '@/lib/os-airtable';

export const dynamic = 'force-dynamic';

// "Feature your department" form on nameimagelikeness.org.
// Step 1 of that form posts here before the booking calendar opens, so every request
// lands in ROLA OS as a pipeline lead and an Idea card on the story board, booked or not.

const ORIGINS = ['https://nameimagelikeness.org', 'https://www.nameimagelikeness.org'];
const PREVIEW = /^https:\/\/nameimagelikeness[a-z0-9-]*-avewaters-projects\.vercel\.app$/;

function cors(origin: string | null) {
  const ok = origin && (ORIGINS.includes(origin) || PREVIEW.test(origin));
  return {
    ...(ok ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

const clip = (v: unknown, n = 200) => String(v ?? '').trim().slice(0, n);
const todayLA = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());

export function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: cors(req.headers.get('origin')) });
}

export async function POST(req: NextRequest) {
  const headers = cors(req.headers.get('origin'));
  const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });

  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return reply({ error: 'The form could not be read. Try again.' }, 400);
  }
  if (clip(b.botcheck) || clip(b.website)) return reply({ ok: true });

  const name = clip(b.name, 120);
  const email = clip(b.email, 160).toLowerCase();
  const position = clip(b.position, 120);
  const org = clip(b.organization, 160);
  const story = clip(b.story, 4000);
  const someoneElse = clip(b.interviewee, 40) === 'Someone else on our staff';
  const guestName = someoneElse ? clip(b.interviewee_name, 120) : name;
  const guestTitle = someoneElse ? clip(b.interviewee_title, 120) : position;

  if (!name || !org || !position || !story || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return reply({ error: 'Name, work email, title, organization and the story are required.' }, 400);
  }
  if (!b.consent) return reply({ error: 'Please confirm the interview is for a published feature.' }, 400);

  const today = todayLA();
  const notes = [
    `Feature request from nameimagelikeness.org (${today})`,
    `Interview: ${guestName || 'Not given'}${guestTitle ? `, ${guestTitle}` : ''}${someoneElse ? ' (someone else on their staff)' : ''}`,
    `Story: ${story}`,
    'Consent to a published feature: Yes',
  ].join('\n');

  try {
    const existing = await listAll(OS_TABLES.contacts, {
      fields: ['notes'],
      filterByFormula: `LOWER({email}) = ${formulaString(email)}`,
      max: 1,
    });
    const leadFields = {
      pipeline_stage: 'Replied',
      stage_changed_at: today,
      next_action: 'Confirm feature interview time',
      next_action_due: today,
    };
    if (existing[0]) {
      const prior = clip(existing[0].fields.notes, 90000);
      await updateRecord(OS_TABLES.contacts, existing[0].id, { ...leadFields, notes: prior ? `${prior}\n\n${notes}` : notes });
    } else {
      await createRecord(OS_TABLES.contacts, {
        name,
        title: [position, org].filter(Boolean).join(', '),
        organization: org,
        email,
        channel: 'Email',
        lead_source: 'Inbound form',
        lead_owner: 'Michael',
        ...leadFields,
        notes,
      });
    }

    await createRecord(OS_TABLES.stories, {
      title: `${org}: feature request`,
      stage: 'Idea',
      color: 'Gold',
      brands: ['nameimagelikeness.org'],
      format: 'Article',
      guest: [guestName, guestTitle].filter(Boolean).join(', '),
      summary: `${story}\n\nRequested by ${name} (${position}, ${org}), ${email}, via the website on ${today}.`,
      created_by: 'Website form',
    });

    return reply({ ok: true });
  } catch (e) {
    console.error('feature-request', e);
    return reply({ error: 'We could not save your request. Try again in a minute.' }, 500);
  }
}
