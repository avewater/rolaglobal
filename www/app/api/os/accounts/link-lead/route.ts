import { NextRequest, NextResponse } from 'next/server';
import { OS_TABLES, createRecord, getRecord, updateRecord } from '@/lib/os-airtable';
import { readAccount, readItem, ITEM_READ } from '@/lib/os-accounts';
import { readLead, todayET } from '@/lib/os-leads';
import { listAll } from '@/lib/os-airtable';
import { can, getUser } from '@/lib/os-session';
import { ownerFor, storeOwner } from '@/lib/os-roles';

export const dynamic = 'force-dynamic';

// Accounts entered by hand have no lead behind them. The Pipeline needs one to track the step and outcome,
// so the first time someone acts on such an account, this creates its lead from the account's details and links them.
export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: 'signed_out' }, { status: 401 });
  if (!can(user, 'accounts') || !can(user, 'edit_leads')) return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const id = String(b.id || '');
  if (!/^rec[A-Za-z0-9]{14}$/.test(id)) return NextResponse.json({ error: 'Bad request.' }, { status: 400 });
  try {
    const row = await getRecord(OS_TABLES.accounts, id);
    if (!row) return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
    const acc = readAccount(row);
    const seeContact = can(user, 'see_contact');
    if (acc.lead) {
      const l = await getRecord(OS_TABLES.contacts, acc.lead);
      if (l) return NextResponse.json({ ok: true, lead: readLead(l, seeContact), account: acc });
    }
    // Where the account already is: sent LinkedIn touches put it in Follow-up, drafts in Message.
    const touches = (await listAll(OS_TABLES.items, { fields: ITEM_READ, filterByFormula: `AND({account_rec} = '${id}', {touch} > 0)` })).map(readItem).filter((i) => i.account === id);
    const sent = touches.filter((t) => t.status === 'Sent').length;
    const stage = sent ? `Touch ${Math.min(sent, 3)}` : touches.length ? 'Draft Ready' : 'Researched';
    const li = /^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(acc.linkedin) ? acc.linkedin : undefined;
    const owner = ownerFor(acc.owner_name || acc.created_by);
    const lead = await createRecord(OS_TABLES.contacts, {
      name: acc.name,
      title: acc.title || undefined,
      organization: acc.organization || undefined,
      linkedin_url: li,
      ...(seeContact ? { email: acc.email || undefined, phone: acc.phone || undefined } : {}),
      pipeline_stage: stage,
      stage_changed_at: todayET(),
      lead_owner: owner ? storeOwner(owner) : undefined,
      lead_source: 'LinkedIn',
      next_action: sent ? `LinkedIn touch ${sent + 1}` : touches.length ? 'Approve messages' : 'Send first message',
      next_action_due: todayET(),
    });
    const updated = await updateRecord(OS_TABLES.accounts, id, { lead: [lead.id], lead_rec: lead.id });
    return NextResponse.json({ ok: true, lead: readLead(lead, seeContact), account: readAccount(updated) });
  } catch (e) {
    console.error('link-lead', e);
    return NextResponse.json({ error: 'Could not link a lead to this account. Try again.' }, { status: 500 });
  }
}
