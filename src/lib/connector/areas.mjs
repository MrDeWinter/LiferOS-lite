// LiferOS as AI apps see it, area by area (the CRM, Pages & boards, Mail, …), and what a connection may do in each
// (Settings → AI connections). An area has parts; a connection may see, add, change or delete each part (where that makes
// sense), and for what reaches other people (sending, sharing, running) it never does it, asks the person first, or
// goes ahead. The person decides all of it. Shared by the server (vite-plugins/connector/server.mjs keeps the
// connections and lists their tools) and the page (src/lib/connector/executor.ts checks every call again).
// Keys and secrets are never part of any area: no tool answers with one.

export const RIGHTS = ['read', 'create', 'edit', 'delete'];
export const RIGHT_LABELS = { read: 'See', create: 'Add', edit: 'Change', delete: 'Delete' };
export const OUTWARD = ['never', 'ask', 'allowed'];
export const OUTWARD_LABELS = { never: 'Never', ask: 'Ask me first', allowed: 'Allowed' };
/** The quick settings of an area, from nothing to everything. */
export const LEVELS = ['off', 'read', 'change', 'full'];
export const LEVEL_LABELS = { off: 'Off', read: 'Read', change: 'Change', full: 'Full', custom: 'Custom' };

/** The CRM's record types, each a part of the CRM area. */
export const RECORD_PARTS = ['lead', 'deal', 'contact', 'organization', 'application'];

/**
 * The areas. A part lists the rights that apply to it (all four when left out); `fullOnly` rights come only with
 * Full, not with Change. A `private` part (the Temple's journal and body) is never given by a quick setting: only the
 * person's own tick turns it on, a quick setting keeps it as it was, and it goes off with the rest of its area.
 * An area that isn't `ready` yet is shown as coming, and stays off.
 */
export const AREAS = [
  {
    id: 'crm',
    label: 'CRM',
    says: 'Leads, deals, contacts, companies and job applications, and everything around them.',
    ready: true,
    scope: 'spaces',
    parts: [
      { id: 'lead', label: 'Leads' },
      { id: 'deal', label: 'Deals' },
      { id: 'contact', label: 'Contacts' },
      { id: 'organization', label: 'Companies' },
      { id: 'application', label: 'Job applications' },
      { id: 'notes', label: 'Notes, tasks and comments' },
      { id: 'conversations', label: 'Emails, messages and calls on timelines', rights: ['read'] },
      { id: 'files', label: 'Files on records', rights: ['read', 'create', 'delete'] },
      { id: 'templates', label: 'Email templates' },
      { id: 'campaigns', label: 'Campaigns' },
      { id: 'views', label: 'Saved views' },
      { id: 'dashboard', label: 'Dashboard', rights: ['read'] },
      { id: 'notifications', label: 'Your notifications', rights: ['read', 'edit'] },
      { id: 'settings', label: 'Space settings: fields, stages, lists, layouts and rules', rights: ['read', 'edit'], fullOnly: ['edit'] },
      { id: 'spaces', label: 'Spaces', fullOnly: ['delete'] },
      { id: 'jobs', label: 'Job search: profile, CVs and finding jobs' },
    ],
    outward: [
      { id: 'sending', label: 'Sending emails and messages to people', verb: 'sends emails and messages' },
      { id: 'sharing', label: 'Sharing spaces and records with people', verb: 'shares spaces and records' },
    ],
  },
  {
    id: 'pages',
    label: 'Pages & boards',
    says: 'Pages, sheets, slides, notebooks and boards in the Workspace.',
    ready: true,
    parts: [
      { id: 'pages', label: 'Pages, sheets and slides' },
      { id: 'notebooks', label: 'Notebooks' },
      { id: 'boards', label: 'Boards, their cards and comments' },
    ],
    outward: [{ id: 'sharing', label: 'Sharing pages and boards with people', verb: 'shares pages and boards' }],
  },
  {
    id: 'mail',
    label: 'Mail',
    says: 'Your mailboxes: finding, reading, sorting and writing email. Never their passwords.',
    ready: true,
    scope: 'mailboxes',
    parts: [
      { id: 'emails', label: 'Emails (adding is making folders; changing is marking and moving)' },
      { id: 'contacts', label: 'Contacts: people you write to outside the CRM' },
    ],
    outward: [{ id: 'sending', label: 'Sending email', verb: 'sends email' }],
  },
  {
    id: 'calendar',
    label: 'Calendar',
    says: 'Your calendar in LiferOS (and the Google calendars you keep in step): what’s on, adding and changing events, finding a time. Other people’s busy times only say they’re busy; Google’s sign-in is never shared.',
    ready: true,
    parts: [
      { id: 'events', label: 'Events and meetings' },
      { id: 'busy', label: 'Finding a time (your calendar and LiferOS people’s busy times)', rights: ['read'] },
    ],
    outward: [{ id: 'inviting', label: 'Sending invitations, changes and cancellations', verb: 'sends invitations' }],
  },
  {
    id: 'automation',
    label: 'Automation',
    says: 'Your flows in Automation and what they did.',
    ready: true,
    parts: [
      { id: 'flows', label: 'Flows' },
      { id: 'runs', label: 'What flows did', rights: ['read'] },
    ],
    outward: [{ id: 'running', label: 'Running flows, and switching them on', verb: 'runs flows' }],
  },
  {
    id: 'odin',
    label: 'Odin',
    says: 'Live data from the globe (flights, ships, satellites, fires, world events, weather and news, markets, forecasts) and the globe on your screen.',
    ready: true,
    parts: [
      { id: 'data', label: 'Live data: flights, ships, fires, satellites, events, weather, markets, economies, history', rights: ['read'] },
      { id: 'globe', label: 'The globe on your screen: flying it, its layers, following aircraft, drawing on it', rights: ['edit'] },
    ],
  },
  {
    id: 'temple',
    label: 'The Temple',
    says: 'Your levels and XP, rituals and focus time, quests, goals, habits and training. New quests and routines come as suggestions you accept; a quest, habit or workout is only recorded for you when you’ve said you did it.',
    ready: true,
    parts: [
      { id: 'progress', label: 'Levels and XP, what earned it, rituals and focus time', rights: ['read'] },
      { id: 'quests', label: 'Quests (adding is suggesting; changing includes claiming one you said you did)' },
      { id: 'goals', label: 'Goals (changing is ticking a step you said you did)', rights: ['read', 'edit'] },
      { id: 'habits', label: 'Habits and things to avoid (changing is marking a day you said you kept)', rights: ['read', 'edit'] },
      { id: 'training', label: 'Training: routines, workouts, bests and the week’s muscles (adding is suggesting a routine or a change to one; changing is recording a workout you said you did)', rights: ['read', 'create', 'edit'] },
      { id: 'routines', label: 'Your routines, directly: changing or deleting them without asking first (otherwise an agent’s changes wait as suggestions)', rights: ['edit', 'delete'], fullOnly: ['edit'] },
      { id: 'journal', label: 'Your journal, morning previews and evening reviews', rights: ['read'], private: true, short: 'your journal' },
      { id: 'body', label: 'Your body: day totals, Energy, heart-rate variability, height, weight and BMI', rights: ['read'], private: true, short: 'your body' },
      { id: 'calendar', label: 'Your calendar: what’s on, the last two days and the next two weeks', rights: ['read'], private: true, short: 'your calendar' },
      { id: 'routes', label: 'Your routes: where your runs, walks, hikes and rides went, on a map (their numbers come with training)', rights: ['read'], private: true, short: 'your routes' },
      { id: 'food', label: 'What you eat: meals, targets, water, meal plans and fasting (adding is suggesting a meal plan; changing is logging a meal you said you ate)', rights: ['read', 'create', 'edit'], private: true, short: 'what you eat' },
      { id: 'games', label: 'Your games in the Academy: the raid, the race, gold and gear, and what a miss costs you (adding is suggesting a setup you accept)', rights: ['read', 'create'] },
    ],
  },
  {
    id: 'social',
    label: 'Social',
    says: 'Your social accounts and posts: drafting, tagging, planning the calendar, and (only as you allow) scheduling and posting. Never an account’s sign-in.',
    ready: true,
    parts: [
      { id: 'accounts', label: 'Accounts: names, networks and whether they’re signed in', rights: ['read'] },
      { id: 'posts', label: 'Posts (adding writes a draft; changing includes planning a time; posting is separate, below)' },
      { id: 'tags', label: 'Tags' },
      { id: 'pictures', label: 'Pictures (reading and describing them; they’re added by you)', rights: ['read', 'edit'] },
      { id: 'library', label: 'Library: templates and hashtag groups (your variables and posting slots can be read, and are yours to set)' },
      { id: 'reports', label: 'Reports: followers and how posts did', rights: ['read'] },
    ],
    outward: [{ id: 'publishing', label: 'Scheduling posts and posting them now (they become public)', verb: 'schedules and posts to your accounts' }],
  },
  {
    id: 'worlds',
    label: 'Worlds',
    says: 'Your story worlds in Pages → Worlds: their cards (people, places, groups, things, events), card types, maps (pins, regions and labels; never the pictures), calendar, timelines, relation trees, stories (an agent’s prose arrives as a new draft beside yours), canvases, languages and journeys across the maps. Removing a card archives it; nothing is deleted for good.',
    ready: true,
    parts: [
      { id: 'worlds', label: 'Worlds: their names, and whether each may be changed', rights: ['read'] },
      { id: 'cards', label: 'Cards and their text (removing one archives it)' },
      { id: 'types', label: 'Card types and their properties', rights: ['read', 'edit'] },
      { id: 'maps', label: 'Maps: pins, regions, labels, scale and measuring, painting, decorations, routes, cities and space (not the pictures you brought; maps are deleted only by you)' },
      { id: 'timelines', label: 'The calendar and timelines: events and ages (timelines are deleted only by you)' },
      { id: 'trees', label: 'Relation trees: people and their ties (trees are deleted only by you)' },
      { id: 'writing', label: 'Stories and chapters: reading them, new chapters, drafts beside yours, notes (nothing is deleted)', rights: ['read', 'create', 'edit'] },
      { id: 'sites', label: 'Published sites: what each carries and its link (publishing them stays yours)', rights: ['read'] },
      { id: 'canvas', label: 'Canvases: notes, texts, frames, the world’s things placed on them and arrows between them (not drawings or pictures; canvases are deleted only by you)' },
      { id: 'languages', label: 'Languages: their dictionaries, new languages and words (taking words out and their scripts stay yours)', rights: ['read', 'create', 'edit'] },
      { id: 'journeys', label: 'Journeys: someone’s way across the maps, its stops, dates and ways of travelling (journeys are deleted only by you)', rights: ['read', 'create', 'edit'] },
    ],
  },
  {
    // Only The Business's connections have it, and only an organization's lead agent uses it: it arranges which of
    // the areas above each of its agents may use, never beyond what the person allowed the organization.
    id: 'business',
    label: 'The team',
    says: 'Its lead agent arranges which of these areas each agent may use, never beyond what you allow the organization, and adds LiferOS’s specialists. You’re told of every change.',
    ready: true,
    businessOnly: true,
    parts: [
      { id: 'agents', label: 'Which areas each agent may use', rights: ['read', 'edit'] },
      { id: 'specialists', label: 'Adding LiferOS’s specialists', rights: ['create'] },
    ],
  },
];

export const areaOf = (id) => AREAS.find((a) => a.id === id);
const rightsOf = (part) => part.rights ?? RIGHTS;
const NONE = Object.fromEntries(RIGHTS.map((r) => [r, false]));

/** Private parts (`private`) stay as they were under a quick setting, and go off when nothing else of the area is on. */
function withPrivate(area, rights, was) {
  const lone = area.parts.filter((part) => !part.private).every((part) => !RIGHTS.some((r) => rights[part.id]?.[r]));
  const out = { ...rights };
  for (const part of area.parts.filter((p) => p.private)) out[part.id] = lone ? { ...NONE } : { ...NONE, ...(was?.[part.id] ?? rights[part.id] ?? {}) };
  return out;
}

/** An area's quick setting, as rights and outward actions (private parts off). */
export function presetArea(area, level) {
  const rights = Object.fromEntries(
    area.parts.map((part) => {
      const allowed = rightsOf(part);
      const on = (r) =>
        !part.private &&
        allowed.includes(r) &&
        (level === 'full' || (level === 'change' && r !== 'delete' && !(part.fullOnly ?? []).includes(r)) || (level === 'read' && r === 'read'));
      return [part.id, Object.fromEntries(RIGHTS.map((r) => [r, on(r)]))];
    }),
  );
  const outward = Object.fromEntries((area.outward ?? []).map((o) => [o.id, level === 'full' ? 'allowed' : level === 'change' ? 'ask' : 'never']));
  return { level, rights, outward, ...(area.scope ? { [area.scope]: 'all' } : {}) };
}

// Private parts don't change which quick setting an area is at.
const sameRights = (area, a, b) =>
  area.parts.filter((part) => !part.private).every((part) => RIGHTS.every((r) => Boolean(a.rights?.[part.id]?.[r]) === Boolean(b.rights[part.id]?.[r])));
const sameOutward = (a, b) => Object.keys(b.outward).every((o) => (a.outward?.[o] ?? 'never') === b.outward[o]);

/**
 * Access kept from before an area gained a part (or an outward action): the new one gets what the area's quick
 * setting gives it, so a connection set to Change can use what Change covers now; a Custom area's new parts stay off.
 * Answers the same object when nothing was missing.
 */
export function withNewParts(access) {
  if (!access || typeof access !== 'object') return access;
  let out = access;
  for (const area of AREAS) {
    const a = access[area.id];
    if (!a || !area.ready) continue;
    const missing = area.parts.filter((part) => !a.rights?.[part.id]);
    const missingOut = (area.outward ?? []).filter((o) => !(o.id in (a.outward ?? {})));
    if (!missing.length && !missingOut.length) continue;
    const preset = presetArea(area, LEVELS.includes(a.level) ? a.level : 'off');
    if (out === access) out = { ...access };
    out[area.id] = {
      ...a,
      rights: { ...a.rights, ...Object.fromEntries(missing.map((part) => [part.id, preset.rights[part.id]])) },
      outward: { ...a.outward, ...Object.fromEntries(missingOut.map((o) => [o.id, preset.outward[o.id]])) },
    };
  }
  return out;
}

/** Which quick setting an area's rights are, or 'custom'. */
export function levelOf(area, access) {
  return LEVELS.find((level) => {
    const preset = presetArea(area, level);
    return sameRights(area, access, preset) && sameOutward(access, preset);
  }) ?? 'custom';
}

function cleanScope(given, fallback) {
  if (given === 'all') return 'all';
  if (Array.isArray(given)) return [...new Set(given.map(String))].slice(0, 200);
  return fallback ?? 'all';
}

/**
 * A connection's access from what the page sent, area by area, on top of what it has: a quick setting chosen
 * starts that area from it; rights and outward actions sent go on top. Rights that don't apply to a part are off,
 * and a part it may not see can't be added to, changed or deleted either. Areas that aren't ready stay off.
 */
export function normalizeAccess(input = {}, current = null) {
  current = withNewParts(current);
  const out = {};
  for (const area of AREAS) {
    const given = (input && input[area.id]) || {};
    const was = current?.[area.id];
    const chosen = LEVELS.includes(given.level) ? given.level : null;
    const base = !area.ready ? presetArea(area, 'off') : chosen && chosen !== was?.level ? presetArea(area, chosen) : (was ?? presetArea(area, 'off'));
    const rights = {};
    for (const part of area.parts) {
      const allowed = rightsOf(part);
      const from = base.rights?.[part.id] ?? {};
      const asked = area.ready ? (given.rights?.[part.id] ?? {}) : {};
      const r = Object.fromEntries(RIGHTS.map((x) => [x, allowed.includes(x) && (typeof asked[x] === 'boolean' ? asked[x] : Boolean(from[x]))]));
      if (allowed.includes('read') && !r.read) for (const x of RIGHTS) r[x] = false;
      rights[part.id] = r;
    }
    // A quick setting keeps the private parts as they were (unless the person ticked them now).
    const kept = withPrivate(area, rights, Object.fromEntries(area.parts.filter((p) => p.private && !given.rights?.[p.id]).map((p) => [p.id, was?.rights?.[p.id] ?? base.rights?.[p.id]])));
    Object.assign(rights, kept);
    const outward = Object.fromEntries(
      (area.outward ?? []).map((o) => [o.id, area.ready && OUTWARD.includes(given.outward?.[o.id]) ? given.outward[o.id] : (base.outward?.[o.id] ?? 'never')]),
    );
    const next = { rights, outward, ...(area.scope ? { [area.scope]: cleanScope(given[area.scope], base[area.scope]) } : {}) };
    out[area.id] = { level: levelOf(area, next), ...next };
  }
  return out;
}

/** A connection from before areas: its CRM rights become the CRM area's, every other area is off. */
export function accessFromLegacy(c) {
  const level = { read: 'read', assistant: 'change', full: 'full' }[c?.level] ?? 'change';
  const anyRead = RECORD_PARTS.some((t) => c?.rights?.[t]?.read);
  const rights = {
    ...Object.fromEntries(RECORD_PARTS.map((t) => [t, { ...(c?.rights?.[t] ?? {}) }])),
    notes: { read: anyRead, create: Boolean(c?.notes), edit: Boolean(c?.notes), delete: false },
    conversations: { read: Boolean(c?.conversations) },
  };
  return normalizeAccess({ crm: { level, rights, outward: { sending: c?.sending ?? 'never' }, spaces: c?.spaces ?? 'all' } }, null);
}

/**
 * Whether an area's access allows something: `part.right` (e.g. `templates.edit`), `records.right` (the right on
 * at least one CRM record type), or an outward action's id (it isn't "never").
 */
export function allows(access, areaId, need) {
  const a = access?.[areaId];
  if (!a) return false;
  const [part, right] = String(need).split('.');
  if (!right) return (a.outward?.[part] ?? 'never') !== 'never';
  if (part === 'records') return RECORD_PARTS.some((t) => Boolean(a.rights?.[t]?.[right]));
  return Boolean(a.rights?.[part]?.[right]);
}

/** The areas a connection may use at all. */
export const areasOn = (access) => AREAS.filter((area) => area.ready && access?.[area.id] && Object.values(access[area.id].rights ?? {}).some((r) => Object.values(r).some(Boolean)));

/** A connection that isn't The Business's never has its team area. */
export function withoutBusinessArea(access) {
  if (!access?.business || access.business.level === 'off') return access;
  return { ...access, business: presetArea(areaOf('business'), 'off') };
}

const lower = (a, b) => OUTWARD[Math.min(OUTWARD.indexOf(a ?? 'never'), OUTWARD.indexOf(b ?? 'never'))] ?? 'never';

/**
 * An agent's access kept within its organization's limit (both whole access, as normalizeAccess gives): each right
 * only where the limit has it too, what reaches people at most what the limit allows, and only the limit's spaces and
 * mailboxes. The team area follows the limit like any other.
 */
export function clampAccess(access, limit) {
  const out = {};
  for (const area of AREAS) {
    const a = access?.[area.id] ?? presetArea(area, 'off');
    const l = limit?.[area.id] ?? presetArea(area, 'off');
    const rights = withPrivate(
      area,
      Object.fromEntries(area.parts.map((part) => [part.id, Object.fromEntries(RIGHTS.map((r) => [r, Boolean(a.rights?.[part.id]?.[r]) && Boolean(l.rights?.[part.id]?.[r])]))])),
      null,
    );
    const outward = Object.fromEntries((area.outward ?? []).map((o) => [o.id, lower(a.outward?.[o.id], l.outward?.[o.id])]));
    let scope = {};
    if (area.scope) {
      const mine = a[area.scope] ?? 'all';
      const theirs = l[area.scope] ?? 'all';
      scope = { [area.scope]: theirs === 'all' ? mine : mine === 'all' ? [...theirs] : mine.filter((id) => theirs.includes(id)) };
    }
    const next = { rights, outward, ...scope };
    out[area.id] = { level: levelOf(area, next), ...next };
  }
  return out;
}

/**
 * Access from quick settings per area ({ crm: 'read', odin: 'change', … }), on top of `current` (areas not named keep
 * theirs), then kept within `limit`. What a person or a lead agent asks for in a few words.
 */
export function accessFromLevels(levels, current, limit) {
  const asked = {};
  for (const [id, level] of Object.entries(levels ?? {})) {
    const area = areaOf(id);
    if (!area?.ready || !LEVELS.includes(level)) continue;
    asked[id] = { level };
  }
  return clampAccess(normalizeAccess(asked, current), limit);
}
