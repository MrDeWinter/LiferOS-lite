import { useEffect } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PersonId } from '../../types';
import type { MailFilters } from './types';
import type { MailRule, RuleAction } from './rules';
import { newId, personStore } from './localStore';

/**
 * The person's own Mail settings that follow them to every device: rules, quick steps, categories, their own
 * templates, saved searches, where senders go (Focused or Other), blocked senders and ignored conversations, and
 * how the inbox behaves. None of it is a secret (passwords stay with the mailbox on each device), so with an online
 * account it's one small row of theirs (`liferos_prefs`, kind 'mail', private to them); otherwise it stays in this
 * browser. The newest copy wins, as a whole.
 */

export interface MailCategory {
  /** Letters, digits and _ only: it's also the IMAP keyword `$LiferOS_<id>` where the server keeps labels. */
  id: string;
  name: string;
  /** One of CATEGORY_COLORS (colour-blind checked, shown with the name). */
  color: CategoryColor;
}

export type CategoryColor = 'blue' | 'orange' | 'green' | 'purple' | 'red' | 'teal' | 'yellow' | 'gray';
export const CATEGORY_COLORS: CategoryColor[] = ['blue', 'orange', 'green', 'purple', 'red', 'teal', 'yellow', 'gray'];

export interface QuickStep {
  id: string;
  name: string;
  /** The same actions rules use (mailActions.ts does them). */
  actions: RuleAction[];
}

/** One of the person's own email templates (the CRM's space templates sit beside them). */
export interface MyTemplate {
  id: string;
  name: string;
  subject: string;
  /** What it says, as the editor writes it (HTML); blanks like "[First name]" are filled as the CRM's are. */
  html: string;
}

export interface SavedSearch {
  id: string;
  name: string;
  /** The mailbox and folder it searches (the mailbox's Inbox when the folder is unset). */
  accountId: string;
  folder?: string;
  query: string;
  filters?: MailFilters;
}

export interface InboxSettings {
  /** Split the Inbox into Focused and Other. */
  focused: boolean;
  /** Sending waits this long with Undo (0: sends at once). */
  undoSeconds: 0 | 5 | 10 | 30;
  /** Point out emails waiting for an answer, and sent ones nobody answered. */
  nudges: boolean;
  /** After how many days. */
  nudgeDays: number;
  /** Mail's own keys (R reply, E archive…). */
  shortcuts: boolean;
}

export interface MailPrefs {
  rules: MailRule[];
  quickSteps: QuickStep[];
  categories: MailCategory[];
  templates: MyTemplate[];
  savedSearches: SavedSearch[];
  /** Where a sender's email goes: an address or "@domain" → Focused or Other. */
  senders: Record<string, 'focused' | 'other'>;
  /** Blocked senders (addresses or "@domain"): their email goes to Junk. */
  blocked: string[];
  /** Ignored conversations: any of their emails' Message-IDs; later emails in them go to the Trash. */
  ignored: string[];
  inbox: InboxSettings;
  updatedAt: string;
}

export const DEFAULT_INBOX: InboxSettings = { focused: true, undoSeconds: 10, nudges: true, nudgeDays: 3, shortcuts: true };

const STARTER_STEPS: QuickStep[] = [
  { id: 'qs_done', name: 'Done', actions: [{ kind: 'markRead' }, { kind: 'unflag' }, { kind: 'archive' }] },
  { id: 'qs_crm', name: 'To the CRM', actions: [{ kind: 'timeline' }, { kind: 'markRead' }] },
];

const STARTER_CATEGORIES: MailCategory[] = [
  { id: 'red', name: 'Urgent', color: 'red' },
  { id: 'blue', name: 'Clients', color: 'blue' },
  { id: 'green', name: 'Personal', color: 'green' },
  { id: 'orange', name: 'Waiting', color: 'orange' },
];

export const EMPTY_PREFS: MailPrefs = {
  rules: [],
  quickSteps: STARTER_STEPS,
  categories: STARTER_CATEGORIES,
  templates: [],
  savedSearches: [],
  senders: {},
  blocked: [],
  ignored: [],
  inbox: DEFAULT_INBOX,
  updatedAt: '',
};

const MAX_IGNORED = 300;
const MAX_BLOCKED = 500;

function normalize(raw: Partial<MailPrefs>): MailPrefs {
  const list = <T,>(v: unknown, fallback: T[]): T[] => (Array.isArray(v) ? (v as T[]) : fallback);
  return {
    rules: list<MailRule>(raw.rules, []).map((r) => ({ ...r, accountIds: r.accountIds ?? [], conditions: r.conditions ?? [], exceptions: r.exceptions ?? [], actions: r.actions ?? [], match: r.match ?? 'all' })),
    quickSteps: list(raw.quickSteps, STARTER_STEPS),
    categories: list(raw.categories, STARTER_CATEGORIES),
    templates: list(raw.templates, []),
    savedSearches: list(raw.savedSearches, []),
    senders: raw.senders && typeof raw.senders === 'object' ? raw.senders : {},
    blocked: list<string>(raw.blocked, []).slice(-MAX_BLOCKED),
    ignored: list<string>(raw.ignored, []).slice(-MAX_IGNORED),
    inbox: { ...DEFAULT_INBOX, ...(raw.inbox ?? {}) },
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

const store = personStore<MailPrefs>('liferos.mail.prefs.v1', EMPTY_PREFS, normalize);

export const mailPrefsOf = (personId: PersonId) => store.read(personId);
export const useMailPrefs = (personId: PersonId) => store.use(personId);

/** Changes the person's Mail settings (and, online, saves them to their account shortly after). */
export function changeMailPrefs(personId: PersonId, change: (prefs: MailPrefs) => Partial<MailPrefs>): MailPrefs {
  const next = store.update(personId, (p) => normalize({ ...p, ...change(p), updatedAt: new Date().toISOString() }));
  queueOnlineSave(personId);
  return next;
}

// ---- Small helpers the screens use ----------------------------------------------------------------

export const saveRule = (personId: PersonId, rule: MailRule) =>
  changeMailPrefs(personId, (p) => ({ rules: p.rules.some((r) => r.id === rule.id) ? p.rules.map((r) => (r.id === rule.id ? rule : r)) : [...p.rules, rule] }));
export const deleteRule = (personId: PersonId, id: string) => changeMailPrefs(personId, (p) => ({ rules: p.rules.filter((r) => r.id !== id) }));
export const moveRule = (personId: PersonId, id: string, by: -1 | 1) =>
  changeMailPrefs(personId, (p) => {
    const rules = [...p.rules];
    const at = rules.findIndex((r) => r.id === id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= rules.length) return {};
    [rules[at], rules[to]] = [rules[to]!, rules[at]!];
    return { rules };
  });

/** Where a sender's emails go, by address first, then by "@domain". */
export function senderPlace(prefs: MailPrefs, address: string | null | undefined): 'focused' | 'other' | undefined {
  const a = (address ?? '').trim().toLowerCase();
  if (!a) return undefined;
  return prefs.senders[a] ?? prefs.senders[`@${a.split('@')[1] ?? ''}`];
}

export const setSenderPlace = (personId: PersonId, address: string, place: 'focused' | 'other' | null) =>
  changeMailPrefs(personId, (p) => {
    const senders = { ...p.senders };
    const key = address.trim().toLowerCase();
    if (place) senders[key] = place;
    else delete senders[key];
    return { senders };
  });

export function isBlocked(prefs: MailPrefs, address: string | null | undefined): boolean {
  const a = (address ?? '').trim().toLowerCase();
  if (!a) return false;
  const domain = `@${a.split('@')[1] ?? ''}`;
  return prefs.blocked.includes(a) || prefs.blocked.includes(domain);
}

export const blockSender = (personId: PersonId, address: string) =>
  changeMailPrefs(personId, (p) => ({ blocked: [...new Set([...p.blocked, address.trim().toLowerCase()])] }));
export const unblockSender = (personId: PersonId, address: string) => changeMailPrefs(personId, (p) => ({ blocked: p.blocked.filter((b) => b !== address.trim().toLowerCase()) }));

const bare = (id: string) => id.trim().replace(/^<|>$/g, '').toLowerCase();

/** An ignored conversation: any of these Message-IDs. */
export const ignoreConversation = (personId: PersonId, messageIds: string[]) =>
  changeMailPrefs(personId, (p) => ({ ignored: [...new Set([...p.ignored, ...messageIds.map(bare).filter(Boolean)])] }));
export const stopIgnoring = (personId: PersonId, messageIds: string[]) => {
  const drop = new Set(messageIds.map(bare));
  return changeMailPrefs(personId, (p) => ({ ignored: p.ignored.filter((id) => !drop.has(id)) }));
};
/** Whether an email belongs to a conversation the person ignored (it answers, or refers to, one of its emails). */
export function inIgnored(prefs: MailPrefs, ids: (string | null | undefined)[]): boolean {
  if (!prefs.ignored.length) return false;
  const set = new Set(prefs.ignored);
  return ids.some((id) => id && set.has(bare(id)));
}

export const categoryKeyword = (id: string) => `$LiferOS_${id}`;
export const categoryOfKeyword = (keyword: string) => (keyword.startsWith('$LiferOS_') ? keyword.slice('$LiferOS_'.length) : null);
/** A category's id from its name: letters, digits and _ (also an IMAP keyword). */
export const categoryIdFor = (name: string, taken: string[]) => {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'label';
  let id = base;
  for (let i = 2; taken.includes(id); i += 1) id = `${base}_${i}`;
  return id;
};

export const newRule = (name = 'New rule'): MailRule => ({
  id: newId('rule'),
  name,
  enabled: true,
  accountIds: [],
  match: 'all',
  conditions: [],
  exceptions: [],
  actions: [],
  stop: false,
  createdAt: new Date().toISOString(),
});

// ---- Online: one row per person ---------------------------------------------------------------------

let online: { client: SupabaseClient; personId: PersonId } | null = null;
let saveTimer: number | null = null;
/** False while the online setup hasn't had this part's migration yet (then the settings stay in this browser). */
let onlineReady = true;

function queueOnlineSave(personId: PersonId) {
  if (!online || online.personId !== personId || !onlineReady) return;
  if (saveTimer !== null) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void saveOnline(), 1200);
}

async function saveOnline() {
  saveTimer = null;
  if (!online) return;
  const { client, personId } = online;
  const data = store.read(personId);
  const { error } = await client.from('liferos_prefs').upsert({ person_id: personId, kind: 'mail', data }, { onConflict: 'person_id,kind' });
  if (error && /liferos_prefs|does not exist|schema cache/i.test(error.message)) onlineReady = false;
}

async function readOnline(client: SupabaseClient, personId: PersonId): Promise<void> {
  const { data, error } = await client.from('liferos_prefs').select('data, updated_at').eq('person_id', personId).eq('kind', 'mail').maybeSingle();
  if (error) {
    if (/liferos_prefs|does not exist|schema cache/i.test(error.message)) onlineReady = false;
    return;
  }
  onlineReady = true;
  const here = store.read(personId);
  const there = data?.data ? normalize(data.data as Partial<MailPrefs>) : null;
  if (there && there.updatedAt > here.updatedAt) store.replace(personId, there);
  else if (here.updatedAt && (!there || here.updatedAt > there.updatedAt)) queueOnlineSave(personId);
}

/**
 * Online: the person's Mail settings come from their account (when newer than this browser's) and go back to it as
 * they change; asked for again when LiferOS comes back on screen, so another device's change shows here.
 */
export function useMailPrefsOnline(personId: PersonId, client: SupabaseClient | null): void {
  useEffect(() => {
    if (!client) {
      online = null;
      return;
    }
    online = { client, personId };
    void readOnline(client, personId);
    const again = () => document.visibilityState === 'visible' && void readOnline(client, personId);
    document.addEventListener('visibilitychange', again);
    window.addEventListener('focus', again);
    return () => {
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('focus', again);
      if (online?.client === client) online = null;
    };
  }, [personId, client]);
}

/** Whether Mail's settings are saved with the online account (false until its setup is run there). */
export const mailPrefsOnline = () => Boolean(online) && onlineReady;
