// LiferOS's specialists: the agents LiferOS adds to an organization in The Business, one for each part of LiferOS
// the person wants help with (when an organization is set up, or when its lead agent adds one later). Each gets its
// own instructions (skills/liferos-business/team/<kind>/AGENTS.md) and only its own areas of LiferOS, never more than
// the organization may use. Shared by the server (vite-plugins/careerCoach.mjs makes them, connector/server.mjs gives
// them their access) and the page (the setup dialog and the lead agent's tools list them).

export const SPECIALISTS = [
  {
    kind: 'sales-assistant',
    name: 'Sales assistant',
    part: 'crm',
    levels: { crm: 'change' },
    for: 'business',
    says: 'Keeps your sales CRM up to date: adds leads without duplicates, notes, tasks and follow-ups, and drafts emails. Sending waits for your yes unless you allow it.',
    capabilities: 'Works in the person’s LiferOS CRM: finds and adds leads and contacts without duplicates, keeps deals, notes, tasks and follow-ups up to date, and drafts emails from the space’s templates.',
  },
  {
    kind: 'career-coach',
    name: 'Career coach',
    part: 'jobs',
    levels: { crm: 'change' },
    for: 'personal',
    says: 'Your job search: finds open jobs that fit, scores them against your CV, tailors CVs and cover letters without inventing anything, and prepares interviews.',
    capabilities: 'Helps with the job search in LiferOS: evaluates jobs against the real CV, tailors CVs and cover letters without inventing facts, reads CVs, prepares interviews and offer negotiations.',
  },
  {
    kind: 'writer',
    name: 'Writer',
    part: 'pages',
    levels: { pages: 'change' },
    for: 'both',
    says: 'Writes and edits your pages, sheets and slides in plain words, and keeps your boards tidy.',
    capabilities: 'Writes and edits pages, sheets and slide decks in the person’s LiferOS Workspace, and keeps boards and their cards up to date.',
  },
  {
    kind: 'mail-assistant',
    name: 'Mail assistant',
    part: 'mail',
    levels: { mail: 'change' },
    for: 'business',
    says: 'Sorts new email, finds and reads emails for you, and drafts replies. Sending waits for your yes unless you allow it.',
    capabilities: 'Sorts new emails in LiferOS Mail and works in the person’s mailboxes: finds, reads and files emails, and writes replies in their name when allowed.',
  },
  {
    kind: 'odin-guide',
    name: 'Odin guide',
    part: 'odin',
    levels: { odin: 'change' },
    for: 'both',
    says: 'Shows you the world on Odin’s globe and answers about live data (flights, ships, weather, events, markets) in a few short sentences.',
    capabilities: 'Operates Odin, LiferOS’s 3D globe: shows places and live data on it and answers in a few short spoken sentences.',
  },
  {
    kind: 'automation-builder',
    name: 'Automation builder',
    part: 'automation',
    levels: { automation: 'change' },
    for: 'business',
    says: 'Builds and fixes your flows in Automation, and tells you what they did. Switching a flow on waits for your yes unless you allow it.',
    capabilities: 'Builds, changes and checks the person’s flows in LiferOS Automation (Activepieces), and explains what they did.',
  },
  {
    kind: 'gamemaster',
    name: 'Gamemaster',
    part: 'temple',
    levels: { temple: 'change' },
    for: 'personal',
    says: 'Runs your Temple like a good game master: each week it reads how you’ve been doing and suggests a few quests that fit, which you accept or pass on. It reads your journal and body only if you tick them.',
    capabilities: 'The Gamemaster of the person’s Temple in LiferOS: reads their levels, XP, rituals, focus time, goals and habits (and their journal and body when allowed), suggests quests that fit each week, and records what they say they did. Never gives XP itself.',
  },
  {
    // Opt-in: added from Settings → The Temple → Training coach, never when an
    // organization is set up (no SETUP_PARTS part is 'training'), on a borrowed AI connection.
    kind: 'training-coach',
    name: 'Training coach',
    part: 'training',
    levels: { temple: 'change' },
    for: 'personal',
    says: 'Your training: reads your routines, workouts, bests and the week’s muscles, explains your next targets, and suggests routines and changes you accept. It records a workout only when you tell it you did it.',
    capabilities: 'The training coach of the person’s Temple in LiferOS: reads their routines, workouts, bests and the week’s muscles, explains LiferOS’s progression, suggests routines and changes for the person to accept (and changes them directly only where the person allowed it), and records a workout only when the person said they did it. Never gives XP itself.',
  },
  {
    kind: 'social-media-manager',
    name: 'Social media manager',
    part: 'social',
    levels: { social: 'change' },
    for: 'both',
    says: 'Plans and drafts your social posts, keeps the calendar full and tidy, and tells you what went out. Scheduling and posting wait for your yes unless you allow it.',
    capabilities: 'Works in the person’s LiferOS Social: drafts posts for their accounts (one idea, said the way each network suits), tags and plans them on the calendar, and reports what went out and what didn’t. Schedules and posts only as the person allows.',
  },
];

/** The parts of LiferOS a person picks when setting an organization up, each with the area it needs. */
export const SETUP_PARTS = [
  { id: 'crm', area: 'crm', label: 'Sales CRM', says: 'Leads, deals, contacts and companies, and email from records.' },
  { id: 'jobs', area: 'crm', label: 'Job search', says: 'Your job-search spaces in the CRM: jobs, applications, CVs and interviews.' },
  { id: 'pages', area: 'pages', label: 'Pages & boards', says: 'Pages, sheets, slides, notebooks and boards in the Workspace.' },
  { id: 'mail', area: 'mail', label: 'Mail', says: 'Your mailboxes: finding, reading, sorting and writing email. Never their passwords.' },
  { id: 'odin', area: 'odin', label: 'Odin', says: 'Live world data and the globe on your screen.' },
  { id: 'automation', area: 'automation', label: 'Automation', says: 'Your flows in Automation and what they did.' },
  { id: 'social', area: 'social', label: 'Social', says: 'Your social accounts: drafting posts, tagging, planning the calendar, and posting only as you allow.' },
  { id: 'worlds', area: 'worlds', label: 'Worlds', says: 'Your story worlds: their characters, places and other cards, their card types, maps, timelines, relation trees, stories and canvases.' },
  { id: 'temple', area: 'temple', label: 'The Temple', says: 'Your levels, quests, goals and habits, and quests suggested each week. Your journal and body only if you tick them later.' },
];

export const specialistOf = (kind) => SPECIALISTS.find((s) => s.kind === kind) ?? null;
/** The specialist that comes with a part of LiferOS. */
export const specialistFor = (part) => SPECIALISTS.find((s) => s.part === part) ?? null;
