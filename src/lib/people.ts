import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import type { AttributeKey, PersonColor, PersonId, UserProfile } from '../types';
import { currentOnlinePeople, onlineProfilesReady, saveOnlineProfile, useOnlineAccount, type OnlinePerson, type OnlineProfilePatch } from './supabase';
import { ATTRIBUTE_KEYS, characterLevelOf } from './temple/attributes';
import { isWebEdition } from './edition';

/**
 * Who's in LiferOS, and who "you" are.
 *
 * Online (an online account is set up and you've signed in), everyone has an
 * account and their profile is their row in `liferos_people`. On this computer
 * only, LiferOS keeps up to four profiles in this browser and the toolbar
 * switches between them. Either way, each person writes their own profile
 * (Settings → Profile): a display name, a role and a title in their own words,
 * an avatar and a colour, plus where they live and the currency they think in.
 */

/** Profiles kept in one browser (this computer only). */
export const MAX_PEOPLE = 4;
/** People in a LiferOS online (the sign-up rule in supabase/migrations/20261208000000_liferos_twenty_people.sql). */
export const MAX_ONLINE_PEOPLE = 20;

export const PERSON_COLORS: { value: PersonColor; label: string; p1: string; p2: string }[] = [
  { value: 'indigo', label: 'Indigo', p1: '#7d7aff', p2: '#4b49c7' },
  { value: 'emerald', label: 'Green', p1: '#4cd964', p2: '#248a3d' },
  { value: 'amber', label: 'Orange', p1: '#ffb340', p2: '#c25700' },
  { value: 'rose', label: 'Pink', p1: '#ff6482', p2: '#d30f45' },
  { value: 'cyan', label: 'Blue', p1: '#5ac8fa', p2: '#0071a4' },
  { value: 'violet', label: 'Purple', p1: '#da8fff', p2: '#8944ab' },
  { value: 'teal', label: 'Teal', p1: '#59adc4', p2: '#00828b' },
];
const isColor = (value: unknown): value is PersonColor => PERSON_COLORS.some((c) => c.value === value);

/** A steady default colour for someone who hasn't picked one. */
export function colorFor(id: string): PersonColor {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PERSON_COLORS[hash % PERSON_COLORS.length].value;
}

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || '?';

export type WeekStart = 'monday' | 'sunday' | 'saturday';
export type DateOrder = 'auto' | 'dmy' | 'mdy' | 'ymd';

/** Language & region: used for money, places and times across LiferOS. */
export interface PersonRegion {
  /** Where you live (ISO country code; '' = not said). */
  country: string;
  /** IANA time zone; '' = this device's. */
  timeZone: string;
  /** The currency you think in (ISO code). */
  currency: string;
  weekStart: WeekStart;
  dateOrder: DateOrder;
}
export const DEFAULT_REGION: PersonRegion = { country: '', timeZone: '', currency: 'EUR', weekStart: 'monday', dateOrder: 'auto' };

/**
 * Your progress as the rest of LiferOS shows it (the toolbar's level, Settings,
 * the people menu). The Temple keeps the full record privately (lib/temple) and
 * saves this summary with your profile: your XP per attribute. Online it rides
 * in the profile's progress, which is capped at 4 KB.
 */
export type Progress = {
  templeXp?: Record<AttributeKey, number>;
  /** From before the Temple kept a record: the old overall level and the starter quests finished (carried in once). */
  level?: number;
  currentXp?: number;
  nextLevelXp?: number;
  questIds?: string[];
};

const noXp = (): Record<AttributeKey, number> => Object.fromEntries(ATTRIBUTE_KEYS.map((k) => [k, 0])) as Record<AttributeKey, number>;

/** Everyone starts at level 1, with no XP. */
export const NEW_PROGRESS: Progress = { templeXp: noXp() };

export interface Person extends UserProfile {
  /** Online only. */
  email?: string;
  region: PersonRegion;
  /** Finished "Set up your profile". */
  setUp: boolean;
  /** The summary the Temple saved (unset until it has). */
  templeXp?: Record<AttributeKey, number>;
  /** Starter quests finished before the Temple kept a record, for it to carry in. */
  earlierQuestIds: string[];
}

export type ProfilePatch = Partial<Pick<Person, 'name' | 'role' | 'title' | 'avatar' | 'picture' | 'color' | 'region' | 'setUp'>> & { progress?: Progress };

/** The most a profile picture may be (as a data URL): the online database holds the same. */
export const MAX_PICTURE_CHARS = 40_000;
const pictureOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value.startsWith('data:image/') && value.length <= MAX_PICTURE_CHARS ? value : undefined;

const num = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback);

type Shown = Pick<Person, 'level' | 'currentXp' | 'nextLevelXp' | 'stats' | 'templeXp' | 'earlierQuestIds'>;

/** Your level and XP from what's saved: the Temple's summary, or (until it has saved one) the old overall level. */
function progressFrom(value: (Partial<Progress> & { earlierQuestIds?: unknown }) | undefined): Shown {
  const saved = value?.templeXp;
  if (saved && typeof saved === 'object') {
    const templeXp = Object.fromEntries(ATTRIBUTE_KEYS.map((k) => [k, Math.round(num((saved as Record<string, unknown>)[k], 0))])) as Record<AttributeKey, number>;
    const character = characterLevelOf(Object.values(templeXp).reduce((a, b) => a + b, 0));
    return { level: character.level, currentXp: character.into, nextLevelXp: character.need, stats: templeXp, templeXp, earlierQuestIds: [] };
  }
  // Online the old list is `questIds`; a profile on this computer, once saved again, keeps it as `earlierQuestIds`.
  const earlier = value?.questIds ?? value?.earlierQuestIds;
  const questIds = Array.isArray(earlier) ? earlier.filter((id): id is string => typeof id === 'string') : [];
  return {
    level: Math.max(1, num(value?.level, 1)),
    currentXp: num(value?.currentXp, 0),
    nextLevelXp: Math.max(1, num(value?.nextLevelXp, 500)),
    stats: noXp(),
    earlierQuestIds: [...new Set(questIds)],
  };
}

function sanitize(raw: Partial<Person> & { id: string }): Person {
  return {
    id: raw.id,
    email: raw.email,
    name: typeof raw.name === 'string' ? raw.name : '',
    role: typeof raw.role === 'string' ? raw.role : '',
    title: typeof raw.title === 'string' ? raw.title : '',
    avatar: typeof raw.avatar === 'string' && raw.avatar ? raw.avatar : initialsOf(raw.name ?? ''),
    picture: pictureOf(raw.picture),
    color: isColor(raw.color) ? raw.color : colorFor(raw.id),
    region: { ...DEFAULT_REGION, ...(raw.region ?? {}) },
    setUp: Boolean(raw.setUp),
    ...progressFrom(raw),
  };
}

// ---- Online -------------------------------------------------------------------------

function fromOnline(row: OnlinePerson): Person {
  const prefs = row.prefs as { region?: Partial<PersonRegion>; setUp?: boolean };
  const name = row.name || row.email.split('@')[0] || '';
  return sanitize({
    id: row.id,
    email: row.email,
    name,
    role: row.role,
    title: row.title,
    avatar: row.avatar || initialsOf(name),
    picture: row.picture || undefined,
    color: row.color as PersonColor,
    region: { ...DEFAULT_REGION, ...(prefs.region ?? {}) },
    // A project without the profiles setup can't save one yet: don't hold anyone up.
    setUp: Boolean(prefs.setUp) || !onlineProfilesReady(),
    ...progressFrom(row.progress as Partial<Progress>),
  });
}

function toOnlinePatch(row: OnlinePerson | undefined, patch: ProfilePatch): OnlineProfilePatch {
  const out: OnlineProfilePatch = {};
  if (patch.name !== undefined) out.name = patch.name;
  if (patch.role !== undefined) out.role = patch.role;
  if (patch.title !== undefined) out.title = patch.title;
  if (patch.avatar !== undefined) out.avatar = patch.avatar;
  if (patch.picture !== undefined) out.picture = patch.picture;
  if (patch.color !== undefined) out.color = patch.color;
  if (patch.progress !== undefined) out.progress = patch.progress;
  if (patch.region !== undefined || patch.setUp !== undefined) {
    const prefs = { ...(row?.prefs ?? {}) } as { region?: PersonRegion; setUp?: boolean };
    if (patch.region !== undefined) prefs.region = patch.region;
    if (patch.setUp !== undefined) prefs.setUp = patch.setUp;
    out.prefs = prefs;
  }
  return out;
}

// ---- On this computer ------------------------------------------------------------------

const LOCAL_KEY = 'liferos.people.v1';
const LOCAL_EVENT = 'liferos:people-changed';
/** The first profile on this computer keeps the id this browser's earlier data (CRM, boards) was saved under. */
const FIRST_LOCAL_ID = 'author';

export interface LocalPeople {
  people: Person[];
  activeId: PersonId | null;
}

let local: LocalPeople | null = null;

function readLocal(): LocalPeople {
  if (local) return local;
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null') as { people?: (Partial<Person> & { id: string })[]; activeId?: string } | null;
    const people = (raw?.people ?? []).filter((p) => typeof p?.id === 'string').slice(0, MAX_PEOPLE).map(sanitize);
    local = { people, activeId: people.some((p) => p.id === raw?.activeId) ? raw!.activeId! : (people[0]?.id ?? null) };
  } catch {
    local = { people: [], activeId: null };
  }
  return local;
}

function writeLocal(next: LocalPeople) {
  local = next;
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(next));
  } catch {
    // storage blocked: the change still applies until the page is closed
  }
  window.dispatchEvent(new Event(LOCAL_EVENT));
}

function subscribeLocal(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== LOCAL_KEY) return;
    local = null;
    onChange();
  };
  window.addEventListener(LOCAL_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(LOCAL_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

export const useLocalPeople = (): LocalPeople => useSyncExternalStore(subscribeLocal, readLocal, readLocal);

/** The profile this browser's own data belongs to (e.g. the CRM kept here before going online). */
export const localActiveId = (): PersonId => readLocal().activeId ?? FIRST_LOCAL_ID;

const newLocalId = () => `person-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Date.now().toString(36)}`;

/** Adds someone on this computer; they finish their profile the first time they use it. */
export function addLocalPerson(name: string): string | null {
  const now = readLocal();
  if (now.people.length >= MAX_PEOPLE) return 'LiferOS keeps four profiles on one computer. Online, it takes up to 20 people.';
  const id = now.people.length === 0 ? FIRST_LOCAL_ID : newLocalId();
  const person = sanitize({ id, name: name.trim(), setUp: false, ...NEW_PROGRESS });
  writeLocal({ people: [...now.people, person], activeId: now.activeId ?? id });
  return null;
}

/** The very first profile on this computer, from "Set up your profile". */
export function createFirstLocalPerson(patch: ProfilePatch): void {
  const now = readLocal();
  const id = now.people.some((p) => p.id === FIRST_LOCAL_ID) ? newLocalId() : FIRST_LOCAL_ID;
  const person = sanitize({ id, ...NEW_PROGRESS, ...patch, ...(patch.progress ?? {}) });
  writeLocal({ people: [...now.people, person].slice(0, MAX_PEOPLE), activeId: id });
}

export function updateLocalPerson(id: PersonId, patch: ProfilePatch): void {
  const now = readLocal();
  writeLocal({
    ...now,
    people: now.people.map((p) => (p.id === id ? sanitize({ ...p, ...patch, ...(patch.progress ?? {}) }) : p)),
  });
}

export function switchLocalPerson(id: PersonId): void {
  const now = readLocal();
  if (now.people.some((p) => p.id === id)) writeLocal({ ...now, activeId: id });
}

/** Takes a profile off this computer (never the one in use). What they made here stays. */
export function removeLocalPerson(id: PersonId): void {
  const now = readLocal();
  if (id === now.activeId) return;
  writeLocal({ ...now, people: now.people.filter((p) => p.id !== id) });
}

// ---- Using LiferOS on this computer without signing in (for this visit) ------------------

const STAY_LOCAL_KEY = 'liferos.stayLocal';
const STAY_EVENT = 'liferos:stay-local';
const readStay = () => {
  try {
    return sessionStorage.getItem(STAY_LOCAL_KEY) === 'yes';
  } catch {
    return false;
  }
};
let stay = readStay();

export function setStayLocal(value: boolean) {
  stay = value;
  try {
    if (value) sessionStorage.setItem(STAY_LOCAL_KEY, 'yes');
    else sessionStorage.removeItem(STAY_LOCAL_KEY);
  } catch {
    // just for now
  }
  window.dispatchEvent(new Event(STAY_EVENT));
}

const subscribeStay = (onChange: () => void) => {
  window.addEventListener(STAY_EVENT, onChange);
  return () => window.removeEventListener(STAY_EVENT, onChange);
};
const useStayLocal = () => useSyncExternalStore(subscribeStay, () => stay, () => stay);

// ---- Who you are -------------------------------------------------------------------------

export interface PeopleState {
  mode: 'online' | 'local';
  me: Person;
  /** Everyone in this LiferOS (online: the accounts; here: the profiles on this computer). */
  people: Person[];
  client: SupabaseClient | null;
  session: Session | null;
  /** Online: the first person to join, who manages invites. On this computer: everyone. */
  isOwner: boolean;
  /** False when the online database hasn't had the profiles setup yet. */
  profilesReady: boolean;
  /** Saves your own profile; returns a plain message if it couldn't be saved. */
  updateMe: (patch: ProfilePatch) => Promise<string | null>;
  signOut: (everywhere?: boolean) => Promise<void>;
}

export type Identity =
  | { status: 'loading' }
  /** The website without its online project (Netlify's settings are missing): nothing to sign in to. */
  | { status: 'unconfigured' }
  | { status: 'signed-out'; client: SupabaseClient }
  /** Signed in by a "set a new password" link: the new password comes first. */
  | { status: 'new-password'; client: SupabaseClient }
  | { status: 'setup'; state: PeopleState | null }
  | ({ status: 'ready' } & PeopleState);

/** The person in use, from the online account or this computer's profiles. */
export function useLiferosIdentity(): Identity {
  const account = useOnlineAccount();
  const stayLocal = useStayLocal();
  const localPeople = useLocalPeople();
  // The website always signs in to the online account: profiles kept in a browser are the desktop app's.
  const online = account.configured && (!stayLocal || isWebEdition) && account.client !== null;

  return useMemo((): Identity => {
    if (isWebEdition && !online) return { status: 'unconfigured' };
    if (online) {
      const client = account.client!;
      if (account.session === undefined) return { status: 'loading' };
      if (account.session === null) return { status: 'signed-out', client };
      if (account.recovering) return { status: 'new-password', client };
      if (account.peopleStatus === 'loading') return { status: 'loading' };
      const session = account.session;
      const people = account.people.map(fromOnline);
      const me =
        people.find((p) => p.id === session.user.id) ??
        // The list couldn't be read (offline): carry on as the signed-in account.
        sanitize({ id: session.user.id, email: session.user.email, name: (session.user.user_metadata?.name as string) || session.user.email?.split('@')[0] || '', setUp: true });
      const state: PeopleState = {
        mode: 'online',
        me,
        people: people.length ? people : [me],
        client,
        session,
        isOwner: (people[0]?.id ?? me.id) === me.id,
        profilesReady: onlineProfilesReady(),
        updateMe: async (patch) => {
          const row = currentOnlinePeople().find((p) => p.id === me.id);
          return saveOnlineProfile(client, me.id, toOnlinePatch(row, patch));
        },
        signOut: async (everywhere) => {
          await client.auth.signOut({ scope: everywhere ? 'global' : 'local' });
        },
      };
      return me.setUp ? { status: 'ready', ...state } : { status: 'setup', state };
    }

    if (localPeople.people.length === 0) return { status: 'setup', state: null };
    const me = localPeople.people.find((p) => p.id === localPeople.activeId) ?? localPeople.people[0];
    const state: PeopleState = {
      mode: 'local',
      me,
      people: localPeople.people,
      client: account.client,
      session: null,
      isOwner: true,
      profilesReady: true,
      updateMe: async (patch) => {
        updateLocalPerson(me.id, patch);
        return null;
      },
      signOut: async () => undefined,
    };
    return me.setUp ? { status: 'ready', ...state } : { status: 'setup', state };
  }, [online, account.client, account.session, account.people, account.peopleStatus, account.recovering, localPeople]);
}

const PeopleContext = createContext<PeopleState | null>(null);
export const PeopleProvider = PeopleContext.Provider;

/** You and the people in this LiferOS (inside the signed-in app). */
export function usePeople(): PeopleState {
  const value = useContext(PeopleContext);
  if (!value) throw new Error('usePeople is used outside LiferOS’s PeopleProvider');
  return value;
}

/** Same, but null on screens shown before anyone is signed in (e.g. Settings opened from setup). */
export const usePeopleOrNull = (): PeopleState | null => useContext(PeopleContext);
