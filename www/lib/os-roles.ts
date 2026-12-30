// Client-safe: no secrets here. The UI and the API both import this file so they agree.

export const ROLES = ['Admin', 'Partner', 'VA', 'Facilitator'] as const;
export type Role = (typeof ROLES)[number];

export const PERMS = [
  'today',
  'pipeline',
  'see_contact',
  'athletes',
  'workshops',
  'partnerships',
  'report',
  'foundations',
  'see_revenue',
  'reports',
  'decisions',
  'agents',
  'manage_team',
  'tools',
  'playbook',
  'edit_leads',
  'import_leads',
  'accounts',
  'assign_tasks',
  'approve_outreach',
  'stories',
  'library',
  'interviews',
  'events',
  'chat',
  'notes',
] as const;
export type Perm = (typeof PERMS)[number];

export const ROLE_DEFAULTS: Record<Role, Perm[]> = {
  Admin: [...PERMS],
  Partner: ['today', 'accounts', 'pipeline', 'see_contact', 'edit_leads', 'athletes', 'workshops', 'partnerships', 'report', 'foundations', 'reports', 'tools', 'playbook', 'stories', 'library', 'interviews', 'events', 'chat', 'notes'],
  // VA is the Outreach role: works the pipeline end to end, no revenue, no import.
  // assign_tasks: the Outreach role can assign account tasks to teammates (Michael, Nov 6).
  VA: ['today', 'accounts', 'assign_tasks', 'pipeline', 'see_contact', 'edit_leads', 'workshops', 'reports', 'tools', 'playbook', 'library', 'chat', 'notes'],
  Facilitator: ['today', 'accounts', 'athletes', 'workshops', 'tools', 'playbook', 'events', 'chat', 'notes'],
};

// Intern teams (Reps.os_team). Anyone on a team (other than an Admin) gets ONLY their team's sections plus
// anything in os_grant: the role's defaults do not apply, so interns never see the CRM unless given access.
// To give an intern CRM access, add the Outreach team (or grant pipeline / see_contact).
export const TEAMS = ['Outreach', 'Video Reporting', 'Events'] as const;
export type Team = (typeof TEAMS)[number];
export const TEAM_PERMS: Record<Team, Perm[]> = {
  Outreach: ['accounts', 'pipeline', 'see_contact', 'edit_leads', 'library', 'chat', 'notes'],
  'Video Reporting': ['stories', 'library', 'interviews', 'chat', 'notes'],
  Events: ['events', 'library', 'chat', 'notes'],
};

// Which agents' reports each role may read.
export const AGENTS = ['Marcus Vega', 'Danielle Laurent', 'Jordan Blake', 'Simone Carter', 'Rafael Ortega', 'Amara Kofi', 'Teo Walsh'] as const;
export const ROLE_REPORT_AGENTS: Record<Role, readonly string[]> = {
  Admin: AGENTS,
  Partner: AGENTS.filter((a) => a !== 'Teo Walsh'),
  VA: ['Danielle Laurent', 'Jordan Blake'],
  Facilitator: ['Amara Kofi'],
};

export function isRole(v: unknown): v is Role {
  return typeof v === 'string' && (ROLES as readonly string[]).includes(v);
}

export function effectivePerms(role: Role, grant: string[] = [], revoke: string[] = [], teams: string[] = []): Perm[] {
  if (role === 'Admin') return [...PERMS];
  const onTeam = teams.some((t) => (TEAMS as readonly string[]).includes(t));
  const set = new Set<string>([...(onTeam ? [] : ROLE_DEFAULTS[role]), ...grant]);
  for (const t of teams) if ((TEAMS as readonly string[]).includes(t)) TEAM_PERMS[t as Team].forEach((p) => set.add(p));
  for (const r of revoke) set.delete(r);
  return PERMS.filter((p) => set.has(p));
}

export type SectionKey =
  | 'home' | 'insights' | 'scorecard'
  | 'queue' | 'tasks' | 'accounts' | 'drafts' | 'pipeline'
  | 'today' | 'schools' | 'reports' | 'decisions' | 'agents' | 'import' | 'profile' | 'connections' | 'outreach' | 'team'
  | 'stories' | 'notes' | 'library' | 'events' | 'interviews' | 'chat';

export type SectionGroup = 'Main' | 'Studio' | 'Hidden';

// The menu. Kept short on purpose so one training call covers it: a Canvas-style home screen,
// then only the tools this person uses. Older screens stay reachable by link (nav: false) so nothing breaks.
export const SECTIONS: { key: SectionKey; label: string; perm: Perm | null; group: SectionGroup; icon: string }[] = [
  { key: 'home', label: 'Dashboard', perm: null, group: 'Main', icon: 'home' },
  { key: 'pipeline', label: 'Pipeline', perm: 'pipeline', group: 'Main', icon: 'pipeline' },
  { key: 'schools', label: 'Schools', perm: 'pipeline', group: 'Main', icon: 'school' },
  { key: 'events', label: 'Events', perm: 'events', group: 'Main', icon: 'calendar' },
  { key: 'stories', label: 'Story board', perm: 'stories', group: 'Studio', icon: 'board' },
  { key: 'interviews', label: 'Interviews', perm: 'interviews', group: 'Studio', icon: 'mic' },
  { key: 'library', label: 'Library', perm: 'library', group: 'Studio', icon: 'book' },
  { key: 'notes', label: 'Notes', perm: 'notes', group: 'Main', icon: 'note' },
  { key: 'scorecard', label: 'Scorecard', perm: null, group: 'Main', icon: 'target' },
  { key: 'insights', label: 'Insights', perm: 'reports', group: 'Main', icon: 'chart' },
  { key: 'chat', label: 'Messages', perm: 'chat', group: 'Hidden', icon: 'chat' },
  { key: 'profile', label: 'Account', perm: null, group: 'Hidden', icon: 'user' },
  { key: 'accounts', label: 'Accounts', perm: 'accounts', group: 'Hidden', icon: '' },
  { key: 'tasks', label: 'Tasks', perm: 'accounts', group: 'Hidden', icon: '' },
  { key: 'drafts', label: 'Drafts', perm: 'accounts', group: 'Hidden', icon: '' },
  { key: 'queue', label: 'My Queue', perm: 'accounts', group: 'Hidden', icon: '' },
  { key: 'outreach', label: 'LinkedIn outreach', perm: 'edit_leads', group: 'Hidden', icon: '' },
  { key: 'connections', label: 'Connections', perm: 'edit_leads', group: 'Hidden', icon: '' },
  { key: 'import', label: 'Import leads', perm: 'import_leads', group: 'Hidden', icon: '' },
  { key: 'today', label: 'Overview', perm: 'today', group: 'Hidden', icon: '' },
  { key: 'team', label: 'Team report', perm: 'manage_team', group: 'Hidden', icon: '' },
  { key: 'reports', label: 'Reports', perm: 'reports', group: 'Hidden', icon: '' },
  { key: 'decisions', label: 'Decisions', perm: 'decisions', group: 'Hidden', icon: '' },
  { key: 'agents', label: 'Agents', perm: 'agents', group: 'Hidden', icon: '' },
];

export function sectionsFor(perms: Perm[]) {
  return SECTIONS.filter((s) => s.perm === null || perms.includes(s.perm));
}
// The quarter the scorecard measures. Targets come from the intern program's quarter goals.
export const QUARTER = { label: 'Winter quarter', start: '2026-12-14', weeks: 12 };
export type ScoreLine = { key: string; label: string; actual: number; target: number; unit?: string; note?: string; pct?: boolean };
export type ScoreCard = { id: string; name: string; track: string; lines: ScoreLine[] };
export const navFor = (perms: Perm[]) => sectionsFor(perms).filter((s) => s.group !== 'Hidden');

// The 12-stage outreach pipeline.
export const LEAD_STAGES = ['New', 'Researched', 'Draft Ready', 'Approved', 'Touch 1', 'Touch 2', 'Touch 3', 'Replied', 'Meeting Booked', 'Closed Won', 'Closed Lost', 'Do Not Contact'] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];
export const CLOSED_STAGES: readonly string[] = ['Closed Won', 'Closed Lost', 'Do Not Contact'];
export const REASON_STAGES: readonly string[] = ['Closed Lost', 'Do Not Contact'];
export const isOpenStage = (s: string) => !CLOSED_STAGES.includes(s);
// Stages that send something to the lead. Do Not Contact blocks every one of them.
export const SEND_STAGES: readonly string[] = ['Approved', 'Touch 1', 'Touch 2', 'Touch 3'];
export const DISPOSITION_REASONS = ['Not interested', 'Wrong person', 'No response', 'Not a fit', 'Other'] as const;
export const GRADES = ['A', 'B', 'C'] as const;
// Source: how the lead reached us. Host type: what kind of organization they are with.
export const SOURCES = ['Online lead', 'Referral', 'Inbound form', 'LinkedIn', 'Event', 'Import', 'Other'] as const;
export const HOST_TYPES = ['SAAC', 'Athletic department', 'Collective', 'Agency', 'Campus organization', 'Sports management program', 'Professional organization', 'Nonprofit', 'Other'] as const;
export const OWNERS = ['Michael', 'Darby', 'Sid', 'Ladi'] as const;
// Ladi's choice in Airtable's lead_owner list is still spelled "Hussain". Read it as Ladi, store it as Hussain.
const STORED_OWNER: Record<string, string> = { Ladi: 'Hussain' };
export const storeOwner = (o: string) => STORED_OWNER[o] ?? o;
export const readOwner = (o: string) => (o === 'Hussain' || o === 'Husain' ? 'Ladi' : o);
// People who have left the team. Their name never shows in the OS: their work reads as Michael's
// until an admin moves it for good (Account › Former teammates).
export const FORMER = ['Rein'] as const;
export const isFormer = (n: string) => !!n && FORMER.some((f) => n.trim().toLowerCase() === f.toLowerCase() || n.trim().toLowerCase().startsWith(`${f.toLowerCase()} `));
export const who = (n: string, full = true) => (isFormer(n) ? (full ? 'Michael Apan' : 'Michael') : n);
export const LOG_TYPES = ['Email logged', 'LinkedIn logged', 'Call logged', 'Reply received'] as const;
export const ACTIVITY_TYPES = ['Stage change', 'Comment', 'Email logged', 'LinkedIn logged', 'Call logged', 'Reply received', 'Note', 'Import'] as const;
// Old 5-stage values, read only so nothing already in Airtable disappears from the board.
export const LEGACY_STAGE: Record<string, LeadStage> = {
  'Research partner identified': 'Researched',
  'Outreach sent': 'Touch 1',
  'Response received': 'Replied',
  'Meeting booked': 'Meeting Booked',
  'Partnership active': 'Closed Won',
};
// Who a signed-in person is in the owner list (Reps name "Darby Copeland" is owner "Darby").
export const ownerFor = (name: string) => OWNERS.find((o) => name.toLowerCase().startsWith(o.toLowerCase())) || '';
export const SAMPLE_FLOOR = 10;

export type Tone = 'ok' | 'warn' | 'bad' | 'neutral';
export type Tile = { key: string; label: string; value: string; note?: string; go?: SectionKey; tone: Tone };

export type Profile = { title: string; email: string; phone: string; linkedin: string; instagram: string; x: string; tiktok: string; website: string };
export const PROFILE_KEYS = ['title', 'email', 'phone', 'linkedin', 'instagram', 'x', 'tiktok', 'website'] as const;
export const profileComplete = (p: Profile) => Boolean(p.title && p.email && p.phone);
export type OsUser = { id: string; name: string; role: Role; perms: Perm[]; profile: Profile; starterPasskey?: boolean };

// Accounts: customer profiles. Everything else (tasks, notes, messages, updates) lives inside an account.
// An Entry with a date is a task; without a date it is a note.
// A Message with a date is scheduled; without one it is a draft. The OS never sends messages.
export const ACCOUNT_TYPES = ['Athlete', 'Athletic department', 'Collective', 'Agency', 'Professional organization', 'Nonprofit', 'Brand or sponsor', 'Other'] as const;
export const ACCOUNT_FIELDS_EDIT = ['name', 'account_type', 'title', 'organization', 'email', 'phone', 'linkedin', 'instagram', 'x', 'tiktok', 'website', 'about'] as const;
export type Account = {
  id: string;
  name: string;
  account_type: string;
  title: string;
  organization: string;
  email: string;
  phone: string;
  linkedin: string;
  instagram: string;
  x: string;
  tiktok: string;
  website: string;
  about: string;
  lead: string;
  owner_name: string;
  created_by: string;
  created: string;
};
export const CHANNELS = ['Email', 'LinkedIn', 'Text', 'Instagram', 'Other'] as const;
export type Item = {
  id: string;
  account: string;
  kind: 'Entry' | 'Message' | 'Update';
  title: string;
  body: string;
  channel: string;
  to_name: string;
  subject: string;
  due_date: string;
  due_time: string;
  status: 'Open' | 'Done' | 'Sent';
  assignee: string;
  assignee_name: string;
  created_by: string;
  created_by_rec: string;
  done_at: string;
  done_by: string;
  created: string;
  touch: number;
  review: string;
  flags: string;
  ai_drafted: boolean;
  linkedin_url: string;
};
export const isTask = (i: Pick<Item, 'kind' | 'due_date'>) => i.kind === 'Entry' && !!i.due_date;
export const itemLabel = (i: Pick<Item, 'kind' | 'due_date'>) =>
  i.kind === 'Update' ? 'Update' : i.kind === 'Message' ? (i.due_date ? 'Scheduled message' : 'Draft message') : i.due_date ? 'Task' : 'Note';
export type Teammate = { id: string; name: string; canAccounts: boolean };

export type Contact = {
  id: string;
  name: string;
  title: string;
  organization: string;
  institution: string;
  stage: string;
  grade: string;
  owner: string;
  source: string;
  host_type: string;
  found_url: string;
  fit_reason: string;
  found_on: string;
  draft_subject: string;
  draft_message: string;
  notes: string;
  channel: string;
  warm_path: string;
  athlete_reach: number;
  next_action: string;
  next_action_due: string;
  last_touch: string;
  stage_changed_at: string;
  pinned_note: string;
  disposition_reason: string;
  dnc: boolean;
  linkedin_url: string;
  lane: string;
  rel_strength: string;
  current_work: string;
  must_mention: string;
  li_connected_on: string;
  email_consent: boolean;
  email_consent_on: string;
  email_consent_note: string;
  email?: string;
  phone?: string;
};
export type Activity = { id: string; type: string; summary: string; body: string; by: string; at: string; from_stage: string; to_stage: string; mentions: string; lead: string };
export type Mention = Activity & { lead_name: string };
export type School = { id: string; name: string; type: string; conference: string; tier: string; core: number; page_public: boolean; floor_crossed_on: string };
export type Report = { id: string; title: string; date: string; agent: string; status: string; body: string };
export type Decision = { id: string; code: string; decision: string; area: string; status: string; outcome: string; opened_on: string; decided_on: string };
export type Agent = { id: string; agent: string; sort: number; discipline: string; heat: string; build_status: string; schedule: string; focus: string };

export type OsData = {
  user: OsUser;
  generatedAt: string;
  tiles: Tile[];
  contacts?: Contact[];
  mentions?: Mention[];
  accounts?: Account[];
  items?: Item[];
  team?: Teammate[];
  schools?: School[];
  reports?: Report[];
  decisions?: Decision[];
  agents?: Agent[];
  errors: string[];
};

// LinkedIn-first outreach (Lane A). Agreed Nov 10, 2026 in the Warm Outreach Engine proposal.
export const LANES = ['A', 'B'] as const;
export const REL_STRENGTHS = ['Strong', 'Some', 'Weak'] as const;
export const OUTREACH = {
  // Days after Touch 1 for each touch. Lane B keeps the Playbook cadence.
  laneA: [0, 4, 9] as const,
  laneB: [0, 8, 19] as const,
  dailyCap: 10,
  // A teammate review step before Michael's approval. Off since Dec 7, 2026: Michael approves directly.
  reinFirst: false,
  // Stop-loss: fewer than this many replies from the first 50 Touch 1 messages means rework the message.
  stopLossReplies: 10,
  stopLossWindow: 50,
};
export const TOUCH_GOAL: Record<number, string> = { 1: 'Get a reply', 2: 'Give value', 3: 'Close the loop' };
export const CONNECTION_TRIAGE = ['Untriaged', 'Fit', 'Not now', 'No'] as const;
export type Connection = { id: string; name: string; title: string; company: string; email: string; linkedin_url: string; connected_on: string; triage: string; lead: string; score: number };

// ---- Studio: stories, notes, library, interviews ----
export const STORY_STAGES = ['Idea', 'Interview', 'Proposals', 'Selected', 'Guest review', 'In production', 'Published'] as const;
export type StoryStage = (typeof STORY_STAGES)[number];
export const BRANDS = ['nameimagelikeness.org', 'Law for Athletes', 'ROLA Report'] as const;
export const FORMATS = ['Video report', 'Article', 'Clip', 'Stat graphic'] as const;
export const STORY_COLORS = ['Gold', 'Blue', 'Green', 'Rose', 'Gray'] as const;
export type Story = {
  id: string; title: string; stage: string; summary: string; brands: string[]; format: string; color: string;
  x: number; y: number; guest: string; guest_approved: boolean; guest_approved_on: string;
  owner_rec: string; owner_name: string; source_url: string; interview_rec: string; published_links: string; due: string;
  created_by: string; created: string;
  video_link: string; video_review: '' | 'Submitted' | 'Changes requested' | 'Approved'; review_note: string; submitted_at: string;
  plan_status: '' | 'Draft' | 'Submitted' | 'Changes requested' | 'Approved';
};
export type Note = { id: string; title: string; body: string; owner_rec: string; owner_name: string; shared: boolean; pinned: boolean; folder: string; interview_rec: string; updated_at: string; created: string };
export const LIBRARY_SOURCES = ['ROLA Report', 'Law for Athletes', 'nameimagelikeness.org'] as const;
export const VIDEO_STATUSES = ['Not started', 'Scripted', 'Recorded', 'Edited', 'Published'] as const;
export type LibraryItem = { id: string; title: string; url: string; source: string; published: string; summary: string; video_status: string; story_rec: string; tags: string; added_by: string; created: string };
export type FoundArticle = { title: string; url: string; source: string; published: string; summary: string };
export type Candidate = {
  id: string; title: string; angle: string; quote: string; score: number; why: string; brand: string;
  picked: boolean; cited: string; comments: { by: string; text: string; at: string }[]; redraft: string; story_rec: string;
};
export type Interview = {
  id: string; guest: string; held_on: string; source: string; transcript_chars: number; consent_recording: boolean; consent_all_brands: boolean;
  status: string; candidates: Candidate[]; extracted_at: string; created_by: string; created: string;
};

// ---- Events ----
export const EVENT_TYPES = ['Webinar', 'Lunch and learn', 'Workshop', 'Campus event'] as const;
export const EVENT_STATUSES = ['Planning', 'Promoting', 'Ready', 'Done', 'Canceled'] as const;
export const CAMPUS_PERMISSION = ['Not needed', 'Requested', 'Approved'] as const;
export type CheckItem = { id: string; text: string; done: boolean; owner: string; due_offset: number; done_by?: string };
export type OsEvent = {
  id: string; name: string; type: string; status: string; starts_at: string; ends_at: string; campus: string; location: string; join_link: string;
  speaker: string; educator: string; filmed: boolean; campus_permission: string; releases: number; rsvp_goal: number; counts_workshop_rsvps: boolean;
  headcount: number; sports_count: number; schools_count: number; top_questions: string; checklist: CheckItem[]; notes: string;
  owner_rec: string; owner_name: string; created_by: string; created: string;
  partners: string[]; handoff: string; recap: string; rsvp_log: { date: string; count: number }[];
};
// Student orgs and campus partners, shared across events.
export const INVITE_TYPES = ['College athlete', 'Pro athlete', 'Pro cheer or dance'] as const;
// Opt-in sequence: To invite -> Invited (touches 1 to 3) -> RSVPed or Opted in. Declined and Do not invite stop all contact.
export const INVITE_STATUSES = ['To invite', 'Invited', 'RSVPed', 'Opted in', 'Declined', 'Do not invite'] as const;
export const INVITE_CHANNELS = ['LinkedIn', 'Instagram', 'Email', 'In person'] as const;
export const INVITE_MAX_TOUCHES = 3;
export const INVITE_SOURCES = ['LinkedIn', 'Lead', 'Referral', 'Event', 'Other'] as const;
export type Invite = { id: string; name: string; athlete_type: string; sport: string; team_or_school: string; headline: string; email: string; phone: string; instagram: string; linkedin_url: string; contact_source_url: string; source: string; status: string; invited_to: string; notes: string; added_by: string; added_on: string; touches: number; last_touch: string; channel: string; rsvp_match: boolean };
export type Partner = { id: string; name: string; campus: string; contact_name: string; contact_role: string; email: string; phone: string; instagram: string; how_we_work: string; notes: string; created_by: string };
// Checklist template: due_offset is days relative to the event (negative = before).
export const CHECKLIST_TEMPLATE: Record<string, Omit<CheckItem, 'id' | 'done'>[]> = {
  base: [
    { text: 'Confirm date, time and room or link', owner: '', due_offset: -21 },
    { text: 'Confirm speaker and educator', owner: '', due_offset: -21 },
    { text: 'Publish the RSVP page and share link', owner: '', due_offset: -14 },
    { text: 'Promote on all three brands', owner: '', due_offset: -10 },
    { text: 'Reminder to everyone who RSVP’d', owner: '', due_offset: -1 },
    { text: 'Poll link ready for the day', owner: '', due_offset: -1 },
    { text: 'Record headcount and event stats', owner: '', due_offset: 0 },
    { text: 'Thank-you note to speaker and attendees', owner: '', due_offset: 1 },
    { text: 'Recap post and clips handed to Video Reporting', owner: '', due_offset: 3 },
  ],
  campus: [
    { text: 'Campus permission requested', owner: '', due_offset: -21 },
    { text: 'Food ordered', owner: '', due_offset: -5 },
    { text: 'Signage printed', owner: '', due_offset: -3 },
  ],
  filmed: [
    { text: 'Filming approved by campus', owner: '', due_offset: -14 },
    { text: 'Release forms printed and signed on site', owner: '', due_offset: 0 },
    { text: 'Filming-in-progress sign and no-camera seating', owner: '', due_offset: 0 },
  ],
};

// ---- Chat ----
export type ChatChannel = { id: string; name: string; kind: 'channel' | 'dm'; private: boolean; members: string[]; unread: number; mentions: number; last_at: string | null; last_text: string; last_by: string };
export type ChatMessage = {
  id: number;
  channel_id: string;
  author_rec: string;
  author_name: string;
  body: string;
  mentions: string[];
  created_at: string;
  edited_at: string | null;
  task_owner: string | null;
  task_owner_name: string | null;
  task_done: boolean;
  deleted?: boolean;
  channel_name?: string;
};
export type ChatPerson = { id: string; name: string; teams: string[] };
