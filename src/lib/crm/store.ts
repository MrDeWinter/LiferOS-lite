import { useEffect, useSyncExternalStore } from 'react';
import type {
  AgentRef,
  ApprovalRequest,
  CrmCampaign,
  Application,
  CrmFile,
  CrmNotification,
  CoachEvaluation,
  CoachRequest,
  CvResume,
  CvReview,
  InterviewRound,
  JobOffer,
  Contact,
  Lead,
  MessageChannel,
  TimelineCall,
  TimelineMeeting,
  TimelineMessage,
  CrmActivity,
  CrmNote,
  CrmRecord,
  CrmRecordType,
  CrmSpace,
  CrmTask,
  CrmView,
  AssignmentRule,
  CustomFieldDef,
  Deal,
  DealProduct,
  EmailTemplate,
  FieldChange,
  Organization,
  PersonId,
  RecordLayout,
  RecordOfType,
  ReplyTargets,
  SpaceRole,
  StatusOption,
  TimelineEmail,
} from '../../types/crm';
import { productTotals } from '../../types/crm';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cvForApplication, sentCopy } from '../jobs/sent';
import { cleanReview, withReview } from '../jobs/cvReview';
import { COLLECTIONS, emptyData, openCrmBackend, type Collection, type CrmBackend, type CrmData, type RemoteChange } from './db';
import { SupabaseBackend } from './supabaseBackend';
import { createSampleData } from './sampleData';
import { RECORD_TYPES, fieldsOf, recordTitle, spaceDefaults, statusesOf } from './schema';
import { localToday } from './closeDates';
import { formatDay, formatMoney } from './format';
import { displayValue, personName, rawValue, type DisplayContext } from './display';
import { matchesFilter } from './query';
import { replyState, dueText } from './replies';
import { dateLocale } from '../region';

/**
 * The CRM store — every CRM read and write goes through this module. Behind
 * it is either this browser (IndexedDB, db.ts) or the online account
 * (Supabase, supabaseBackend.ts); no screen knows which.
 *
 * Rules it enforces:
 * - Private until shared: a person sees a space if they own it or are a
 *   member, and a record if they can see its space or it was shared with them.
 *   Notes, tasks, activity and views follow their space.
 * - One record per real thing: organisations are keyed by web domain and
 *   people by email within a space (findDuplicate).
 * - The timeline stores only what changed (field changes, comments…), never
 *   whole snapshots.
 * - Everything a person deletes is theirs: "Delete my CRM data" removes only
 *   the spaces they own.
 */

export interface CrmState extends CrmData {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  /** False when the browser refused storage: changes last only until the tab closes. */
  persistent: boolean;
  /** Where the CRM lives right now. */
  source: 'local' | 'online';
  /** The space each person last opened (also remembered in this browser). */
  activeSpaceIds: Record<PersonId, string>;
}

const FIRST_SAMPLE_OWNER: PersonId = 'author';
const SEEDED_KEY = 'liferos.crm.sampleSeeded';
const ACTIVE_SPACE_KEY = 'liferos.crm.activeSpace.';
const LEGACY_SAMPLE_SPACE = 'space-sample';

let state: CrmState = { status: 'loading', error: null, persistent: true, source: 'local', activeSpaceIds: {}, ...emptyData() };
let backend: CrmBackend | null = null;
let loading: Promise<void> | null = null;

/** Where the CRM is read from and saved to: this browser, or the signed-in online account. */
export type CrmSource = { kind: 'local' } | { kind: 'online'; userId: string; client: SupabaseClient };
let source: CrmSource = { kind: 'local' };
let stopRemote: (() => void) | null = null;

const sameSource = (a: CrmSource, b: CrmSource) => a.kind === b.kind && (a.kind === 'local' || (b.kind === 'online' && a.userId === b.userId && a.client === b.client));

/** Switches between this browser and the online account (after signing in or out), and loads it. */
export async function switchCrmSource(next: CrmSource): Promise<void> {
  if (sameSource(source, next) && loading) return loading;
  stopRemote?.();
  stopRemote = null;
  source = next;
  loading = null;
  backend = null;
  state = { status: 'loading', error: null, persistent: true, source: next.kind, activeSpaceIds: state.activeSpaceIds, ...emptyData() };
  listeners.forEach((listener) => listener());
  return ensureCrmLoaded();
}

/**
 * A change made elsewhere (another person, another device). Our own saves echo
 * back too; an echo older than what's on screen is ignored, so a quick
 * second edit is never undone by the first one's echo.
 */
function applyRemote(change: RemoteChange) {
  const list = state[change.collection] as { id: string; updatedAt?: string; at?: string }[];
  // Someone gave this person a space or a record: its notes, tasks and the rest come with a reload.
  if (!('deletedId' in change) && !list.some((i) => i.id === (change.item as { id: string }).id)) {
    if (change.collection === 'spaces') scheduleRefresh();
    if (change.collection === 'records' && !state.spaces.some((s) => s.id === (change.item as CrmRecord).spaceId)) scheduleRefresh();
  }
  if ('deletedId' in change) {
    if (list.some((i) => i.id === change.deletedId)) setState({ [change.collection]: list.filter((i) => i.id !== change.deletedId) } as Partial<CrmState>);
    return;
  }
  const incoming = change.item as { id: string; updatedAt?: string; at?: string; readAt?: string };
  const current = list.find((i) => i.id === incoming.id) as typeof incoming | undefined;
  const stamp = (i: typeof incoming) => i.updatedAt ?? i.readAt ?? i.at ?? '';
  if (current && stamp(current) > stamp(incoming)) return;
  if (current && JSON.stringify(current) === JSON.stringify(incoming)) return;
  setState({ [change.collection]: [...list.filter((i) => i.id !== incoming.id), incoming] } as Partial<CrmState>);
}
const listeners = new Set<() => void>();

function setState(patch: Partial<CrmState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Hears every change to the CRM store, outside React (e.g. approvals the phone is told about). */
export const onCrmChange = subscribe;

export const nowIso = () => new Date().toISOString();
export const newId = (prefix: string) =>
  `${prefix}-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`}`;

function readFlag(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeFlag(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // private mode: the preference just isn't remembered
  }
}

/** Surfaces a failed save without losing what's on screen. */
function persist(task: (b: CrmBackend) => Promise<void>) {
  if (!backend) return;
  const target = backend;
  writes.started += 1;
  writes.pending += 1;
  // Saves go out one at a time, in the order they were made: online, a later
  // change can depend on an earlier one (share a space, then tell the person),
  // and two quick edits to one item must not land the wrong way round.
  const run = writeQueue.then(() => task(target));
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  run
    .catch((error: unknown) => {
      console.error('[crm] saving failed', error);
      setState({ error: `Couldn’t save the last change: ${error instanceof Error ? error.message : String(error)}` });
      // Online, a refused save usually means access changed: show what's really there.
      scheduleRefresh();
    })
    .finally(() => {
      writes.pending -= 1;
    });
}
let writeQueue: Promise<void> = Promise.resolve();

// ---- Catching up (online) --------------------------------------------------------

const writes = { started: 0, pending: 0 };
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let refreshing = false;
let lastLoadedAt = 0;
const CATCH_UP_AFTER = 60_000;

/**
 * Reloads everything this person can see, online only. Live updates cover
 * changes as they happen, but not what was missed while the computer slept or
 * was offline, nor losing access to a space (those rows just stop arriving).
 */
function scheduleRefresh(delay = 400) {
  if (source.kind !== 'online') return;
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => void refreshFromBackend(), delay);
}

async function refreshFromBackend() {
  const current = backend;
  if (!current || source.kind !== 'online' || state.status !== 'ready') return;
  // Never overwrite a change that's still on its way.
  if (refreshing || writes.pending > 0) return scheduleRefresh(1000);
  refreshing = true;
  const started = writes.started;
  try {
    const data = await current.loadAll();
    if (backend !== current) return;
    if (writes.started !== started || writes.pending > 0) return scheduleRefresh(1000);
    lastLoadedAt = Date.now();
    setState({ ...data });
  } catch (error) {
    console.warn('[crm] catching up failed', error);
  } finally {
    refreshing = false;
  }
}

/** Catches up when the tab comes back into view or the connection returns. */
function watchForReturn(): () => void {
  const onReturn = () => {
    if (document.visibilityState === 'visible' && Date.now() - lastLoadedAt > CATCH_UP_AFTER) scheduleRefresh(0);
  };
  const onOnline = () => scheduleRefresh(0);
  document.addEventListener('visibilitychange', onReturn);
  window.addEventListener('online', onOnline);
  return () => {
    document.removeEventListener('visibilitychange', onReturn);
    window.removeEventListener('online', onOnline);
  };
}

/** Replaces items (by id) in one collection, in memory and in storage. */
function upsert<C extends Collection>(collection: C, items: CrmData[C]) {
  if (items.length === 0) return;
  const ids = new Set((items as { id: string }[]).map((i) => i.id));
  const current = state[collection] as { id: string }[];
  setState({ [collection]: [...current.filter((i) => !ids.has(i.id)), ...(items as { id: string }[])] } as Partial<CrmState>);
  persist((b) => b.put(collection, items));
}

function removeFrom(collection: Collection, ids: string[]) {
  if (ids.length === 0) return;
  const drop = new Set(ids);
  setState({ [collection]: (state[collection] as { id: string }[]).filter((i) => !drop.has(i.id)) } as Partial<CrmState>);
  persist((b) => b.remove(collection, ids));
}

// ---- Loading -------------------------------------------------------------------

export function ensureCrmLoaded(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      const startedFor = source;
      const online = source.kind === 'online' ? source : null;
      const opened = online ? new SupabaseBackend(online.client, online.userId) : await openCrmBackend();
      let data = await opened.loadAll();
      // Signed in or out while loading: the newer load wins.
      if (source !== startedFor) return;
      backend = opened;
      // The first sample (before samples were per person) used shared ids; swap it for the current one.
      const legacy = online ? undefined : data.spaces.find((s) => s.id === LEGACY_SAMPLE_SPACE);
      if (legacy) {
        await Promise.all(COLLECTIONS.map((c) => backend!.remove(c, (data[c] as { id: string; spaceId?: string }[]).filter((i) => i.id === LEGACY_SAMPLE_SPACE || i.spaceId === LEGACY_SAMPLE_SPACE).map((i) => i.id))));
        const fresh = createSampleData(legacy.ownerId);
        await Promise.all(COLLECTIONS.map((c) => backend!.put(c, fresh[c])));
        data = await backend.loadAll();
      }
      // The very first visit (in this browser) gets the sample pipeline once; after that it only comes back on request.
      if (!online && data.spaces.length === 0 && readFlag(SEEDED_KEY) === null) {
        const sample = createSampleData(FIRST_SAMPLE_OWNER);
        await Promise.all(COLLECTIONS.map((c) => backend!.put(c, sample[c])));
        data = sample;
      }
      if (!online) writeFlag(SEEDED_KEY, 'yes');
      data = await pruneNotifications(data);
      setState({ status: 'ready', error: null, persistent: backend.persistent, source: source.kind, ...data });
      lastLoadedAt = Date.now();
      const stopLive = backend.subscribe?.(applyRemote);
      const stopWatching = online ? watchForReturn() : null;
      stopRemote = () => {
        stopLive?.();
        stopWatching?.();
        clearTimeout(refreshTimer);
      };
    })().catch((error: unknown) => {
      loading = null;
      setState({ status: 'error', error: error instanceof Error ? error.message : String(error) });
    });
    const mine = loading;
    // A failed or superseded load can be tried again.
    void mine.finally(() => {
      if (loading === mine && state.status !== 'ready') loading = null;
    });
  }
  return loading;
}

/** The current state, outside React (for work that runs after an await). */
export const crmState = (): CrmState => state;

/**
 * One value from the CRM state; re-renders only when it changes. It doesn't load
 * the CRM (useMyCrm does). `select` must give a plain value or the same object.
 */
export function useCrmValue<T>(select: (s: CrmState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state));
}

/** The whole CRM state; loads it on first use. */
export function useCrmState(): CrmState {
  useEffect(() => {
    void ensureCrmLoaded();
  }, []);
  return useSyncExternalStore(subscribe, () => state);
}

// ---- Visibility ----------------------------------------------------------------

export function canViewSpace(space: CrmSpace, personId: PersonId): boolean {
  return space.ownerId === personId || space.members.some((m) => m.personId === personId);
}

export function canViewRecord(record: CrmRecord, space: CrmSpace | undefined, personId: PersonId): boolean {
  return (space !== undefined && canViewSpace(space, personId)) || record.sharedWith.some((s) => s.personId === personId);
}

export function visibleSpaces(s: CrmState, personId: PersonId): CrmSpace[] {
  return s.spaces.filter((space) => canViewSpace(space, personId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Records of one type in one space that this person may see, newest change first. */
export function recordsInSpace<T extends CrmRecordType>(s: CrmState, personId: PersonId, spaceId: string, type: T): RecordOfType<T>[] {
  const space = s.spaces.find((sp) => sp.id === spaceId);
  return s.records
    .filter((r): r is RecordOfType<T> => r.type === type && r.spaceId === spaceId && canViewRecord(r, space, personId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function isPrivateSpace(space: CrmSpace): boolean {
  return space.members.length === 0;
}

// ---- Access --------------------------------------------------------------------

/** What someone may do in a space: its owner, or the role it was shared with them in. */
export type SpaceAccess = 'owner' | SpaceRole;

export function accessTo(space: CrmSpace, personId: PersonId): SpaceAccess | null {
  if (space.ownerId === personId) return 'owner';
  return space.members.find((m) => m.personId === personId)?.role ?? null;
}

/** Add, change and delete records, notes and tasks (viewers can only look and comment). */
export function canEditSpace(space: CrmSpace, personId: PersonId): boolean {
  const access = accessTo(space, personId);
  return access === 'owner' || access === 'admin' || access === 'editor';
}

/** Change who the space is shared with. */
export function canShareSpace(space: CrmSpace, personId: PersonId): boolean {
  const access = accessTo(space, personId);
  return access === 'owner' || access === 'admin';
}

/** Checked by every write, so view-only access holds even if a button slips through. */
function mayEdit(actorId: PersonId, spaceId: string): boolean {
  const space = state.spaces.find((s) => s.id === spaceId);
  if (space && canEditSpace(space, actorId)) return true;
  setState({ error: 'You can look at this space but not change it. Ask its owner for edit access.' });
  return false;
}

/** Views this person may use in a space: their own, plus ones shared with the space. */
export function viewsFor(s: CrmState, personId: PersonId, spaceId: string, type?: CrmRecordType): CrmView[] {
  return s.views.filter((v) => v.spaceId === spaceId && (v.ownerId === personId || v.shared) && (!type || v.recordType === type));
}

// ---- Active space (remembered per person) -----------------------------------

export function getActiveSpaceId(s: CrmState, personId: PersonId): string | null {
  return s.activeSpaceIds[personId] ?? readFlag(ACTIVE_SPACE_KEY + personId);
}

export function setActiveSpaceId(personId: PersonId, spaceId: string) {
  writeFlag(ACTIVE_SPACE_KEY + personId, spaceId);
  if (state.activeSpaceIds[personId] !== spaceId) setState({ activeSpaceIds: { ...state.activeSpaceIds, [personId]: spaceId } });
}

/** The space this person is working in, if they can see any. */
export function activeSpace(s: CrmState, personId: PersonId): CrmSpace | undefined {
  const mine = visibleSpaces(s, personId);
  const preferred = getActiveSpaceId(s, personId);
  return mine.find((space) => space.id === preferred) ?? mine[0];
}

// ---- Duplicate keys ------------------------------------------------------------

/** "https://www.Acme.example/about" → "acme.example". */
export function normalizeDomain(input: string | undefined): string | undefined {
  if (!input) return undefined;
  const host = input.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0].replace(/:\d+$/, '').replace(/^www\./, '');
  return host || undefined;
}

export function normalizeEmail(input: string | undefined): string | undefined {
  const email = input?.trim().toLowerCase();
  return email || undefined;
}

/** An existing record in the same space that is the same real company or person, if any. */
export function findDuplicate(s: CrmState, candidate: CrmRecord): CrmRecord | undefined {
  const sameSpace = s.records.filter((r) => r.spaceId === candidate.spaceId && r.id !== candidate.id && r.type === candidate.type);
  if (candidate.type === 'organization') {
    const domain = normalizeDomain(candidate.domain ?? candidate.website);
    return domain ? sameSpace.find((r) => r.type === 'organization' && normalizeDomain(r.domain ?? r.website) === domain) : undefined;
  }
  if (candidate.type === 'contact' || candidate.type === 'lead') {
    const email = normalizeEmail(candidate.email);
    return email ? sameSpace.find((r) => (r.type === 'contact' || r.type === 'lead') && normalizeEmail(r.email) === email) : undefined;
  }
  if (candidate.type === 'application') {
    // One entry per job: the same posting (from a job source) or the same application page.
    return sameSpace.find(
      (r) => r.type === 'application' && ((candidate.sourceKey && r.sourceKey === candidate.sourceKey) || (candidate.jobUrl && r.jobUrl && r.jobUrl === candidate.jobUrl)),
    );
  }
  return undefined;
}

function normalize(record: CrmRecord): CrmRecord {
  if (record.type === 'organization') return { ...record, domain: normalizeDomain(record.domain ?? record.website) };
  if (record.type === 'contact' || record.type === 'lead') return { ...record, email: normalizeEmail(record.email) };
  return record;
}

// ---- Spaces --------------------------------------------------------------------

export function createSpace(ownerId: PersonId, name: string, icon = '💼', kind: 'sales' | 'jobs' = 'sales'): CrmSpace {
  const time = nowIso();
  const space: CrmSpace = { id: newId('space'), name, icon, ownerId, members: [], ...spaceDefaults(kind), createdAt: time, updatedAt: time };
  upsert('spaces', [space]);
  return space;
}

/**
 * Everyone has a private space of their own, even when others have shared
 * theirs (so leaving a shared space never leaves someone with nothing). Call
 * from an effect, not while rendering.
 */
export function ensurePersonalSpace(personId: PersonId): void {
  if (state.status === 'ready' && !state.spaces.some((s) => s.ownerId === personId)) createSpace(personId, 'My CRM');
}

function removeSpaces(spaceIds: string[]) {
  const inSpaces = new Set(spaceIds);
  void backend?.removeBlobs(state.files.filter((f) => inSpaces.has(f.spaceId)));
  for (const c of COLLECTIONS) {
    const items = state[c] as { id: string; spaceId?: string }[];
    removeFrom(c, items.filter((i) => (c === 'spaces' ? inSpaces.has(i.id) : i.spaceId !== undefined && inSpaces.has(i.spaceId))).map((i) => i.id));
  }
}

export function updateSpace(spaceId: string, patch: Partial<Omit<CrmSpace, 'id' | 'ownerId'>>): void {
  const space = state.spaces.find((s) => s.id === spaceId);
  if (space) upsert('spaces', [{ ...space, ...patch, updatedAt: nowIso() }]);
}

/** A job-search space's profile and saved searches (people who can only view it can't change them). */
export function updateJobSearch(actorId: PersonId, spaceId: string, patch: Partial<Pick<CrmSpace, 'jobProfile' | 'jobSearch'>>): void {
  if (!mayEdit(actorId, spaceId)) return;
  updateSpace(spaceId, patch);
}

/**
 * Deletes one space with everything in it. Only its owner may do this; people
 * it was shared with can't delete someone else's pipeline. Returns false when
 * the person isn't the owner.
 */
export function deleteSpace(personId: PersonId, spaceId: string): boolean {
  const space = state.spaces.find((s) => s.id === spaceId);
  if (!space || space.ownerId !== personId) return false;
  removeSpaces([spaceId]);
  forgetActiveSpace(personId, spaceId);
  return true;
}

/**
 * Shares a space with someone (or changes their role, or with `null` stops
 * sharing it with them). Only the owner and people who can share may do this,
 * and nobody can change the owner's access.
 */
export function setSpaceAccess(actorId: PersonId, spaceId: string, personId: PersonId, role: SpaceRole | null): boolean {
  const space = state.spaces.find((s) => s.id === spaceId);
  if (!space || !canShareSpace(space, actorId) || personId === space.ownerId) return false;
  const existing = space.members.find((m) => m.personId === personId);
  const members = !role
    ? space.members.filter((m) => m.personId !== personId)
    : existing
      ? space.members.map((m) => (m.personId === personId ? { ...m, role } : m))
      : [...space.members, { personId, role, addedAt: nowIso() }];
  upsert('spaces', [{ ...space, members, updatedAt: nowIso() }]);
  if (role && !existing) {
    const label = role === 'viewer' ? 'to view and comment' : role === 'editor' ? 'to edit' : 'to edit and share';
    notify(actorId, [personId], { spaceId, kind: 'shared', text: `shared “${space.name}” with you ${label}` });
  }
  return true;
}

/** Stops seeing a space someone else shared with you. Its owner keeps everything. */
export function leaveSpace(personId: PersonId, spaceId: string): boolean {
  const space = state.spaces.find((s) => s.id === spaceId);
  if (!space || space.ownerId === personId || !space.members.some((m) => m.personId === personId)) return false;
  upsert('spaces', [{ ...space, members: space.members.filter((m) => m.personId !== personId), updatedAt: nowIso() }]);
  forgetActiveSpace(personId, spaceId);
  return true;
}

function forgetActiveSpace(personId: PersonId, spaceId: string) {
  if (readFlag(ACTIVE_SPACE_KEY + personId) === spaceId) writeFlag(ACTIVE_SPACE_KEY + personId, null);
  if (state.activeSpaceIds[personId] === spaceId) {
    const { [personId]: _dropped, ...rest } = state.activeSpaceIds;
    setState({ activeSpaceIds: rest });
  }
}

/** (Re)loads this person's own copy of the sample pipeline; nobody else's data is touched. */
export async function loadSampleData(personId: PersonId): Promise<string> {
  await ensureCrmLoaded();
  const sample = createSampleData(personId);
  const spaceId = sample.spaces[0].id;
  removeSpaces([spaceId]);
  for (const c of COLLECTIONS) upsert(c, sample[c]);
  setActiveSpaceId(personId, spaceId);
  return spaceId;
}

/**
 * Deletes every space this person owns, with everything in it. Spaces other
 * people own — even ones shared with this person — are left alone, so one
 * profile can never wipe another's CRM.
 */
export async function deleteMyCrmData(personId: PersonId): Promise<void> {
  await ensureCrmLoaded();
  removeSpaces(state.spaces.filter((s) => s.ownerId === personId).map((s) => s.id));
  removeFrom('views', state.views.filter((v) => v.ownerId === personId).map((v) => v.id));
  writeFlag(ACTIVE_SPACE_KEY + personId, null);
  const { [personId]: _dropped, ...rest } = state.activeSpaceIds;
  setState({ activeSpaceIds: rest, error: null });
}

// ---- Records -------------------------------------------------------------------

// ---- Agents (Settings → AI connections) ------------------------------------------------

/** The agent the store is acting for right now (asAgent), if any. */
let acting: AgentRef | null = null;

/**
 * Runs `work` for the person's agent (a connection's call): the person stays the one who does it (their rights
 * apply), and what it writes says the agent did it: timeline entries, notes and tasks carry `by`, and
 * notifications come from the agent, so the person hears about what their agent did for them too.
 */
export function asAgent<T>(agent: AgentRef, work: () => T): T {
  const before = acting;
  acting = agent;
  try {
    return work();
  } finally {
    acting = before;
  }
}

function logActivity(entry: Omit<CrmActivity, 'id' | 'at'> & { at?: string }) {
  upsert('activities', [{ id: newId('act'), at: nowIso(), ...(acting ? { by: acting } : {}), ...entry }]);
}

export function displayContext(spaceId: string, people: DisplayContext['people']): DisplayContext | null {
  const space = state.spaces.find((s) => s.id === spaceId);
  if (!space) return null;
  const lookup = new Map<string, CrmRecord>();
  state.records.forEach((r) => r.spaceId === spaceId && lookup.set(r.id, r));
  return { space, lookup, people };
}

/** Is this record still being worked on (an open stage; contacts and organizations always are)? */
const isOpen = (space: CrmSpace, record: CrmRecord) => {
  const status = (record as { status?: string }).status;
  const outcome = status ? statusesOf(space, record.type).find((s) => s.id === status)?.outcome : undefined;
  return outcome !== 'won' && outcome !== 'lost';
};

/** Who the space's assignment rules give a new lead or deal to: the first rule that's on and matches. */
function assignedByRules(space: CrmSpace, record: CrmRecord, alsoNew: CrmRecord[] = []): { personId: PersonId; rule: AssignmentRule } | null {
  if (record.type !== 'lead' && record.type !== 'deal') return null;
  const ctx = displayContext(space.id, {});
  if (!ctx) return null;
  for (const rule of space.assignmentRules ?? []) {
    if (!rule.on || rule.type !== record.type) continue;
    // Only people who can still change the space get records.
    const people = rule.people.filter((p) => canEditSpace(space, p));
    if (people.length === 0 || !rule.conditions.every((f) => matchesFilter(record, f, ctx))) continue;
    if (rule.how === 'fewest') {
      const open = (p: PersonId) => [...state.records, ...alsoNew].filter((r) => r.spaceId === space.id && r.type === record.type && r.assignedTo.includes(p) && isOpen(space, r)).length;
      return { personId: people.reduce((best, p) => (open(p) < open(best) ? p : best), people[0]!), rule };
    }
    const after = rule.last ? people.indexOf(rule.last) : -1;
    return { personId: people[(after + 1) % people.length]!, rule };
  }
  return null;
}

/**
 * New record: normalised keys, timestamps, and a "created" line on its
 * timeline. A new lead or deal goes to whoever the space's assignment rules
 * give it to (unless `byRules` is false, e.g. a deal made from a lead keeps
 * the lead's people), and they're told.
 */
export function createRecord<T extends CrmRecord>(actorId: PersonId, record: T, options: { byRules?: boolean } = {}): T {
  if (!mayEdit(actorId, record.spaceId)) return record;
  const time = nowIso();
  let saved = { ...normalize(record), createdAt: time, updatedAt: time } as T;
  const space = state.spaces.find((s) => s.id === saved.spaceId);
  const ruled = space && options.byRules !== false ? assignedByRules(space, saved) : null;
  if (space && ruled) {
    saved = { ...saved, assignedTo: [ruled.personId] };
    if (ruled.rule.how === 'turns') updateSpace(space.id, { assignmentRules: (space.assignmentRules ?? []).map((r) => (r.id === ruled.rule.id ? { ...r, last: ruled.personId } : r)) });
  }
  upsert('records', [saved]);
  logActivity({ spaceId: saved.spaceId, recordId: saved.id, recordType: saved.type, kind: 'created', actorId });
  if (ruled) notify(actorId, [ruled.personId], { spaceId: saved.spaceId, kind: 'assigned', recordId: saved.id, recordType: saved.type, text: `gave you ${recordTitle(saved)} (${ruled.rule.name})` });
  return saved;
}

/**
 * Changes a record and writes what changed to its timeline. Moving a deal to a
 * won or lost stage stamps when it closed; moving it back to an open stage
 * clears that (and a lost reason).
 */
export function updateRecord(actorId: PersonId, id: string, patch: Partial<CrmRecord>, people: DisplayContext['people'] = {}): void {
  const before = state.records.find((r) => r.id === id);
  if (!before || !mayEdit(actorId, before.spaceId)) return;
  let after = normalize({ ...before, ...patch, id, type: before.type } as CrmRecord);
  const space = state.spaces.find((s) => s.id === before.spaceId);
  // Campaign permission: remember when it was set.
  if ((after.type === 'lead' || after.type === 'contact') && 'marketing' in patch && patch.marketing !== (before as Contact).marketing) {
    after = { ...after, marketingAt: nowIso() };
  }

  if (space && (after.type === 'deal' || after.type === 'lead' || after.type === 'application') && 'status' in patch && patch.status !== (before as Deal).status) {
    const newStatus = after.status;
    const outcome = statusesOf(space, after.type).find((s) => s.id === newStatus)?.outcome;
    if (after.type === 'deal' || after.type === 'application') after = { ...after, closedAt: outcome === 'open' ? undefined : after.closedAt ?? nowIso() };
    // Moving an application to Applied fills in the day, unless it's already set.
    if (after.type === 'application' && newStatus === 'applied' && !after.appliedAt) after = { ...after, appliedAt: localToday() };
    // …and keeps a copy of the CV and letter it went with, the first time.
    if (after.type === 'application' && newStatus === 'applied' && !after.sent && space.kind === 'jobs') {
      const sent = sentCopy(after, { cvs: space.jobProfile?.cvs ?? [] }, 'applied');
      if (sent) after = { ...after, sent };
    }
    // A suggestion only names its company; once it's taken further, the company joins the CRM.
    if (after.type === 'application' && (before as Application).status === 'suggested' && newStatus !== 'suggested' && !after.organizationId && after.companyName) {
      after = { ...after, organizationId: companyFor(actorId, after.spaceId, after.companyName), companyName: undefined };
    }
    if (outcome !== 'lost') after = { ...after, lostReason: undefined, lostNote: undefined } as CrmRecord;
  }

  const ctx = displayContext(before.spaceId, people);
  const changes = ctx ? fieldChanges(before, after, ctx, people) : [];
  const stamped = { ...after, updatedAt: nowIso() } as CrmRecord;
  upsert('records', [stamped]);
  if (changes.length) logActivity({ spaceId: before.spaceId, recordId: id, recordType: before.type, kind: 'changed', actorId, changes });
  const newlyAssigned = stamped.assignedTo.filter((p) => !before.assignedTo.includes(p));
  if (newlyAssigned.length) notify(actorId, newlyAssigned, { spaceId: stamped.spaceId, kind: 'assigned', recordId: id, recordType: stamped.type, text: `assigned you ${recordTitle(stamped)}` });
}

/** What changed between two versions of a record, field by field, as the timeline says it. */
function fieldChanges(before: CrmRecord, after: CrmRecord, ctx: DisplayContext, people: DisplayContext['people']): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const field of fieldsOf(ctx.space, before.type)) {
    if (field.key === 'name' || field.key === 'updatedAt' || field.key === 'createdAt') continue;
    const beforeValue = rawValue(before, field.key);
    const afterValue = rawValue(after, field.key);
    const from = displayValue(field, beforeValue, before.type, ctx);
    const to = displayValue(field, afterValue, before.type, ctx);
    if (from === to) continue;
    if (field.kind === 'tags') {
      const was = Array.isArray(beforeValue) ? (beforeValue as string[]) : [];
      const now = Array.isArray(afterValue) ? (afterValue as string[]) : [];
      changes.push({ field: field.key, label: field.label, from, to, added: now.filter((t) => !was.includes(t)), removed: was.filter((t) => !now.includes(t)) });
    } else if (field.kind === 'people') {
      const was = Array.isArray(beforeValue) ? (beforeValue as string[]) : [];
      const now = Array.isArray(afterValue) ? (afterValue as string[]) : [];
      const names = (ids: string[]) => ids.map((pid) => personName(people, pid));
      changes.push({ field: field.key, label: field.label, from, to, added: names(now.filter((p) => !was.includes(p))), removed: names(was.filter((p) => !now.includes(p))) });
    } else {
      changes.push({ field: field.key, label: field.label, from, to });
    }
  }
  return changes;
}

/**
 * An import, in one go (one save, not one per row): new records get their
 * "created" line and go through the assignment rules (each person is told
 * once, with how many), and changed ones a "changed" line with what the file
 * changed. Organizations a file named are added first, so its people can join them.
 */
export function importRecords(
  actorId: PersonId,
  spaceId: string,
  created: CrmRecord[],
  updated: CrmRecord[],
  people: DisplayContext['people'] = {},
  options: { byRules?: boolean } = {},
): { added: number; changed: number } {
  const space = state.spaces.find((s) => s.id === spaceId);
  if (!space || !mayEdit(actorId, spaceId)) return { added: 0, changed: 0 };
  const time = nowIso();
  let rules = space.assignmentRules ?? [];
  const added: CrmRecord[] = [];
  const given = new Map<PersonId, CrmRecord[]>();
  for (const record of created) {
    let saved = { ...normalize(record), spaceId, createdAt: time, updatedAt: time } as CrmRecord;
    const ruled = options.byRules === false ? null : assignedByRules({ ...space, assignmentRules: rules }, saved, added);
    if (ruled) {
      saved = { ...saved, assignedTo: [ruled.personId] } as CrmRecord;
      if (ruled.rule.how === 'turns') rules = rules.map((r) => (r.id === ruled.rule.id ? { ...r, last: ruled.personId } : r));
      if (ruled.personId !== actorId) given.set(ruled.personId, [...(given.get(ruled.personId) ?? []), saved]);
    }
    added.push(saved);
  }
  const ctx = displayContext(spaceId, people);
  const activities: CrmActivity[] = added.map((r) => ({ id: newId('act'), at: time, spaceId, recordId: r.id, recordType: r.type, kind: 'created', actorId }));
  const changed: CrmRecord[] = [];
  for (const after of updated) {
    const before = state.records.find((r) => r.id === after.id && r.spaceId === spaceId);
    if (!before) continue;
    const next = { ...normalize({ ...after, id: before.id, type: before.type } as CrmRecord), updatedAt: time } as CrmRecord;
    const changes = ctx ? fieldChanges(before, next, ctx, people) : [];
    if (changes.length === 0) continue;
    changed.push(next);
    activities.push({ id: newId('act'), at: time, spaceId, recordId: next.id, recordType: next.type, kind: 'changed', actorId, changes });
  }
  upsert('records', [...added, ...changed]);
  upsert('activities', activities);
  if (rules !== (space.assignmentRules ?? [])) updateSpace(spaceId, { assignmentRules: rules });
  for (const [personId, records] of given) {
    const one = records.length === 1 ? records[0]! : null;
    const plural = RECORD_TYPES[records[0]!.type].pluralLabel.toLowerCase();
    notify(actorId, [personId], { spaceId, kind: 'assigned', ...(one ? { recordId: one.id, recordType: one.type } : {}), text: one ? `gave you ${recordTitle(one)} (from an import)` : `gave you ${records.length} ${plural} from an import` });
  }
  return { added: added.length, changed: changed.length };
}

/** The organization with this name in the space, added if it isn't there yet. */
export function companyFor(actorId: PersonId, spaceId: string, name: string): string {
  const key = name.trim().toLowerCase();
  const existing = state.records.find((r): r is Organization => r.type === 'organization' && r.spaceId === spaceId && r.name.trim().toLowerCase() === key);
  if (existing) return existing.id;
  const org: Organization = { id: newId('organization'), type: 'organization', spaceId, name: name.trim(), ownerId: actorId, assignedTo: [actorId], sharedWith: [], custom: {}, createdAt: '', updatedAt: '' };
  return createRecord(actorId, org).id;
}

/** Deletes records with their notes, tasks and timeline, and clears links to them. */
export function deleteRecords(actorId: PersonId, recordIds: string[]): void {
  const ids = recordIds.filter((id) => {
    const record = state.records.find((r) => r.id === id);
    return record !== undefined && mayEdit(actorId, record.spaceId);
  });
  if (ids.length === 0) return;
  const drop = new Set(ids);
  removeFrom('records', ids);
  removeFrom('activities', state.activities.filter((a) => drop.has(a.recordId)).map((a) => a.id));
  removeFrom('notes', state.notes.filter((n) => n.recordId && drop.has(n.recordId)).map((n) => n.id));
  removeFrom('tasks', state.tasks.filter((t) => t.recordId && drop.has(t.recordId)).map((t) => t.id));
  const files = state.files.filter((f) => drop.has(f.recordId));
  removeFrom('files', files.map((f) => f.id));
  void backend?.removeBlobs(files);
  const relinked: CrmRecord[] = [];
  for (const r of state.records) {
    if (r.type === 'contact' && r.organizationId && drop.has(r.organizationId)) relinked.push({ ...r, organizationId: undefined });
    if (r.type === 'deal' && ((r.organizationId && drop.has(r.organizationId)) || r.contactIds.some((c) => drop.has(c)) || (r.leadId && drop.has(r.leadId)))) {
      relinked.push({ ...r, organizationId: r.organizationId && drop.has(r.organizationId) ? undefined : r.organizationId, contactIds: r.contactIds.filter((c) => !drop.has(c)), leadId: r.leadId && drop.has(r.leadId) ? undefined : r.leadId });
    }
    if (r.type === 'lead' && r.convertedDealId && drop.has(r.convertedDealId)) relinked.push({ ...r, convertedDealId: undefined });
  }
  upsert('records', relinked);
}

// ---- Comments, notes and tasks -------------------------------------------------

/** Anyone who can see the space may comment, including people who can only view it. */
export function addComment(actorId: PersonId, record: CrmRecord, text: string, mentions: PersonId[] = []) {
  const space = state.spaces.find((s) => s.id === record.spaceId);
  if (!space || !canViewSpace(space, actorId)) return;
  logActivity({ spaceId: record.spaceId, recordId: record.id, recordType: record.type, kind: 'comment', actorId, text, mentions });
  notify(actorId, mentions, { spaceId: record.spaceId, kind: 'mention', recordId: record.id, recordType: record.type, text: `mentioned you on ${recordTitle(record)}`, excerpt: text.slice(0, 160) });
}

/** Changes your own comment (others' comments can't be changed). */
export function editComment(actorId: PersonId, activityId: string, text: string): void {
  const entry = state.activities.find((a) => a.id === activityId);
  if (!entry || entry.kind !== 'comment' || entry.actorId !== actorId || !text.trim()) return;
  upsert('activities', [{ ...entry, text: text.trim(), editedAt: nowIso() }]);
}

/** Deletes your own comment. */
export function deleteComment(actorId: PersonId, activityId: string): void {
  const entry = state.activities.find((a) => a.id === activityId);
  if (entry && entry.kind === 'comment' && entry.actorId === actorId) removeFrom('activities', [activityId]);
}

export function saveNote(actorId: PersonId, note: CrmNote): CrmNote {
  if (!mayEdit(actorId, note.spaceId)) return note;
  const isNew = !state.notes.some((n) => n.id === note.id);
  const saved = { ...note, ...(isNew && acting ? { by: acting } : {}), updatedAt: nowIso() };
  upsert('notes', [saved]);
  if (isNew && saved.recordId && saved.recordType) {
    logActivity({ spaceId: saved.spaceId, recordId: saved.recordId, recordType: saved.recordType, kind: 'note', actorId, text: saved.title, refId: saved.id });
  }
  return saved;
}

export function deleteNote(actorId: PersonId, id: string) {
  const note = state.notes.find((n) => n.id === id);
  if (note && mayEdit(actorId, note.spaceId)) removeFrom('notes', [id]);
}

export function saveTask(actorId: PersonId, task: CrmTask): CrmTask {
  if (!mayEdit(actorId, task.spaceId)) return task;
  const previous = state.tasks.find((t) => t.id === task.id);
  const isNew = !previous;
  if (task.assigneeId && task.assigneeId !== previous?.assigneeId) {
    notify(actorId, [task.assigneeId], {
      spaceId: task.spaceId,
      kind: 'task',
      recordId: task.recordId,
      recordType: task.recordType,
      text: `gave you a task: ${task.title}`,
      excerpt: task.dueDate ? (task.dueDate === localToday() ? 'Due today' : `Due ${formatDay(task.dueDate)}`) : undefined,
    });
  }
  const saved = { ...task, ...(isNew && acting ? { by: acting } : {}), updatedAt: nowIso() };
  upsert('tasks', [saved]);
  if (isNew && saved.recordId && saved.recordType) {
    logActivity({ spaceId: saved.spaceId, recordId: saved.recordId, recordType: saved.recordType, kind: 'task', actorId, text: saved.title, refId: saved.id });
  }
  return saved;
}

export function deleteTask(actorId: PersonId, id: string) {
  const task = state.tasks.find((t) => t.id === id);
  if (task && mayEdit(actorId, task.spaceId)) removeFrom('tasks', [id]);
}

// ---- Emails on the timeline ----------------------------------------------------

/** A short, stable fingerprint of a text (cyrb53), for ids made from an email's own id. */
function fingerprint(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Message-IDs compare without case or their angle brackets ("<abc@x>" and "abc@x" are one email). */
const messageKey = (messageId: string) => messageId.trim().replace(/^<|>$/g, '').toLowerCase();

/**
 * One email on one record always gets the same entry id, on every device and
 * for everyone in the space, so an email lands on a timeline only once (online,
 * a second copy is simply ignored).
 */
export const emailEntryId = (recordId: string, messageId: string) => `email-${recordId}-${fingerprint(messageKey(messageId))}`;

/** This email's entry on this record, if it's there (also when it was taken off the timeline). */
export function emailEntryOn(s: CrmState, recordId: string, messageId: string): CrmActivity | undefined {
  const id = emailEntryId(recordId, messageId);
  const key = messageKey(messageId);
  return s.activities.find((a) => a.recordId === recordId && a.kind === 'email' && (a.id === id || (a.email !== undefined && messageKey(a.email.messageId) === key)));
}

/**
 * Puts an email on a record's timeline, once: an email already there (or taken
 * off it) is left alone. People who can only view the space can't. `quiet`:
 * LiferOS is doing it by itself (mail checked in the background), so a space
 * this person can't change is skipped without a message.
 */
export function logEmail(actorId: PersonId, record: CrmRecord, email: TimelineEmail, at: string, options: { quiet?: boolean } = {}): boolean {
  const space = state.spaces.find((s) => s.id === record.spaceId);
  if (!space || !email.messageId.trim()) return false;
  if (!canEditSpace(space, actorId)) {
    if (!options.quiet) mayEdit(actorId, record.spaceId);
    return false;
  }
  if (emailEntryOn(state, record.id, email.messageId)) return false;
  upsert('activities', [{ id: emailEntryId(record.id, email.messageId), spaceId: record.spaceId, recordId: record.id, recordType: record.type, kind: 'email', actorId, ...(acting ? { by: acting } : {}), at, email }]);
  return true;
}

/**
 * Takes an email off a record's timeline (it stays in the mailbox). What's
 * left is a marker without anything the email said, so it isn't put back the
 * next time mail is checked.
 */
export function removeEmailFromTimeline(actorId: PersonId, activityId: string): void {
  const entry = state.activities.find((a) => a.id === activityId);
  if (!entry || entry.kind !== 'email' || !entry.email || entry.email.removed || !mayEdit(actorId, entry.spaceId)) return;
  const { direction, from, messageId } = entry.email;
  const marker: CrmActivity = { ...entry, actorId, email: { direction, from, to: [], subject: '', messageId, removed: true } };
  // Online, an entry is never changed in place: the old one goes and the marker takes its id.
  removeFrom('activities', [entry.id]);
  upsert('activities', [marker]);
}

// ---- Messages on the timeline (WhatsApp, texts) -----------------------------------

/**
 * One message on one record always gets the same entry id, on every device and
 * for everyone in the space, so a message lands on a timeline only once.
 */
export const messageEntryId = (recordId: string, channel: MessageChannel, messageId: string) => `msg-${recordId}-${channel}-${fingerprint(messageId.trim())}`;

/** This message's entry on this record, if it's there (also when it was taken off the timeline). */
export function messageEntryOn(s: CrmState, recordId: string, channel: MessageChannel, messageId: string): CrmActivity | undefined {
  const id = messageEntryId(recordId, channel, messageId);
  return s.activities.find((a) => a.id === id);
}

/**
 * Puts a message on a record's timeline, once. An edit changes its words, and a
 * message deleted for everyone leaves a marker without anything it said (so it
 * isn't put back). People who can only view the space can't. `quiet`: LiferOS
 * is doing it by itself, so a space this person can't change is skipped without a message.
 */
export function logMessage(actorId: PersonId, record: CrmRecord, message: TimelineMessage, at: string, options: { quiet?: boolean } = {}): boolean {
  const space = state.spaces.find((s) => s.id === record.spaceId);
  if (!space || !message.messageId.trim()) return false;
  if (!canEditSpace(space, actorId)) {
    if (!options.quiet) mayEdit(actorId, record.spaceId);
    return false;
  }
  const id = messageEntryId(record.id, message.channel, message.messageId);
  const existing = state.activities.find((a) => a.id === id);
  const base = { id, spaceId: record.spaceId, recordId: record.id, recordType: record.type, kind: 'message' as const, actorId };
  if (message.removed) {
    if (existing?.message?.removed) return false;
    const { channel, direction, number, messageId } = message;
    // Online, an entry is never changed in place: the old one goes and the marker takes its id.
    if (existing) removeFrom('activities', [id]);
    upsert('activities', [{ ...base, at: existing?.at ?? at, message: { channel, direction, number, messageId, removed: true } }]);
    return true;
  }
  if (existing) {
    if (!message.edited || !existing.message || existing.message.removed || existing.message.text === message.text) return false;
    removeFrom('activities', [id]);
    upsert('activities', [{ ...existing, message: { ...existing.message, text: message.text, edited: true } }]);
    return true;
  }
  upsert('activities', [{ ...base, ...(acting ? { by: acting } : {}), at, message }]);
  return true;
}

/** Takes a message off a record's timeline (it stays on the phone): a marker is left so it isn't put back. */
export function removeMessageFromTimeline(actorId: PersonId, activityId: string): void {
  const entry = state.activities.find((a) => a.id === activityId);
  if (!entry || entry.kind !== 'message' || !entry.message || entry.message.removed || !mayEdit(actorId, entry.spaceId)) return;
  const { channel, direction, number, messageId } = entry.message;
  removeFrom('activities', [entry.id]);
  upsert('activities', [{ ...entry, actorId, message: { channel, direction, number, messageId, removed: true } }]);
}

// ---- Calls on the timeline (the Relay app) ------------------------------------------

/** One call on one record always gets the same entry id, so a call lands on a timeline only once. */
export const callEntryId = (recordId: string, callId: string) => `call-${recordId}-${fingerprint(callId.trim())}`;

/**
 * Puts a call on a record's timeline, once (notes that come later go on with
 * setCallNotes). People who can only view the space can't. `quiet`: LiferOS is doing it by itself.
 */
export function logCall(actorId: PersonId, record: CrmRecord, call: TimelineCall, at: string, options: { quiet?: boolean } = {}): boolean {
  const space = state.spaces.find((s) => s.id === record.spaceId);
  if (!space || !call.callId.trim()) return false;
  if (!canEditSpace(space, actorId)) {
    if (!options.quiet) mayEdit(actorId, record.spaceId);
    return false;
  }
  const id = callEntryId(record.id, call.callId);
  if (state.activities.some((a) => a.id === id)) return false;
  upsert('activities', [{ id, spaceId: record.spaceId, recordId: record.id, recordType: record.type, kind: 'call', actorId, at, call }]);
  return true;
}

/**
 * Notes on a call: the phone's (typed after the call) or written here. Only the
 * person whose call it was changes them (online an entry belongs to whoever put
 * it there); the entry is replaced, as online entries never change in place.
 */
export function setCallNotes(actorId: PersonId, record: CrmRecord, callId: string, notes: string): boolean {
  const id = callEntryId(record.id, callId);
  const entry = state.activities.find((a) => a.id === id);
  if (!entry?.call || entry.call.removed || entry.actorId !== actorId || !mayEdit(actorId, entry.spaceId)) return false;
  const text = notes.trim().slice(0, 5000);
  if ((entry.call.notes ?? '') === text) return false;
  removeFrom('activities', [id]);
  upsert('activities', [{ ...entry, call: { ...entry.call, notes: text || undefined } }]);
  return true;
}

/** Takes a call off a record's timeline: a marker is left so it isn't put back. */
export function removeCallFromTimeline(actorId: PersonId, activityId: string): void {
  const entry = state.activities.find((a) => a.id === activityId);
  if (!entry || entry.kind !== 'call' || !entry.call || entry.call.removed || !mayEdit(actorId, entry.spaceId)) return;
  const { direction, number, callId } = entry.call;
  removeFrom('activities', [entry.id]);
  upsert('activities', [{ ...entry, actorId, call: { direction, number, callId, seconds: 0, removed: true } }]);
}

// ---- Meetings on the timeline (the calendar) -----------------------------------------------------------

/** One meeting on one record always gets the same entry id, so it's on a timeline once. */
export const meetingEntryId = (recordId: string, uid: string) => `meeting-${recordId}-${fingerprint(uid.trim())}`;

/**
 * Puts a meeting on a record's timeline, or brings the entry up to date when the meeting changed (it's replaced, as
 * online entries never change in place). Only the person whose calendar it's in changes it. Answers whether it did.
 */
export function logMeeting(actorId: PersonId, record: CrmRecord, meeting: TimelineMeeting): boolean {
  const space = state.spaces.find((s) => s.id === record.spaceId);
  if (!space || !meeting.uid.trim() || !canEditSpace(space, actorId)) return false;
  const id = meetingEntryId(record.id, meeting.uid);
  const have = state.activities.find((a) => a.id === id);
  if (have?.meeting?.removed) return false;
  if (have && (have.actorId !== actorId || JSON.stringify(have.meeting) === JSON.stringify(meeting))) return false;
  if (have) removeFrom('activities', [id]);
  upsert('activities', [{ id, spaceId: record.spaceId, recordId: record.id, recordType: record.type, kind: 'meeting', actorId, at: meeting.allDay ? `${meeting.start}T09:00:00.000Z` : meeting.start, meeting }]);
  return true;
}

/** Takes a meeting off a record's timeline: a marker is left so it isn't put back. */
export function removeMeetingFromTimeline(actorId: PersonId, activityId: string): void {
  const entry = state.activities.find((a) => a.id === activityId);
  if (!entry || entry.kind !== 'meeting' || !entry.meeting || entry.meeting.removed || !mayEdit(actorId, entry.spaceId)) return;
  removeFrom('activities', [entry.id]);
  upsert('activities', [{ ...entry, actorId, meeting: { uid: entry.meeting.uid, title: '', start: entry.meeting.start, end: entry.meeting.end, people: [], removed: true } }]);
}

/**
 * In a space someone else owns: whether this person's WhatsApp and texts with
 * this lead or contact go on its timeline (in their own spaces they always do).
 */
export function setMessagesLogged(actorId: PersonId, record: Lead | Contact, on: boolean): void {
  const list = (record.messagesLoggedBy ?? []).filter((p) => p !== actorId);
  updateRecord(actorId, record.id, { messagesLoggedBy: on ? [...list, actorId] : list.length ? list : undefined } as Partial<CrmRecord>);
}

// ---- Customising a space (CRM → Customise) ------------------------------------------

/** Its fields, lists, layouts and rules change the space for everyone in it: its owner and admins change them. */
export const canCustomiseSpace = canShareSpace;

function mayCustomise(actorId: PersonId, spaceId: string): CrmSpace | null {
  const space = state.spaces.find((s) => s.id === spaceId);
  if (space && canCustomiseSpace(space, actorId)) return space;
  setState({ error: 'Only the owner of this space and its admins can change how it’s set up.' });
  return null;
}

/** Records changed because the space's set-up changed (a field deleted, a choice renamed): no history, no new "last changed". */
function rewriteRecords(spaceId: string, change: (record: CrmRecord) => CrmRecord | null): number {
  const changed = state.records.filter((r) => r.spaceId === spaceId).flatMap((r) => {
    const next = change(r);
    return next && next !== r ? [next] : [];
  });
  upsert('records', changed);
  return changed.length;
}

/**
 * Adds or changes one of the space's fields. `renames`: choices renamed (old →
 * new), changed on the records that have them too.
 */
export function saveCustomField(actorId: PersonId, spaceId: string, field: CustomFieldDef, renames: Record<string, string> = {}): void {
  const space = mayCustomise(actorId, spaceId);
  if (!space) return;
  const label = field.label.trim();
  if (!label) return;
  const saved: CustomFieldDef = {
    ...field,
    label,
    ...(field.kind === 'choice' ? { choices: [...new Set((field.choices ?? []).map((c) => c.trim()).filter(Boolean))] } : { choices: undefined }),
  };
  const list = space.customFields ?? [];
  updateSpace(spaceId, { customFields: list.some((f) => f.id === saved.id) ? list.map((f) => (f.id === saved.id ? saved : f)) : [...list, saved] });
  const moved = Object.entries(renames).filter(([from, to]) => from !== to && to.trim());
  if (moved.length) {
    rewriteRecords(spaceId, (r) => {
      const value = r.type === saved.type ? r.custom?.[saved.id] : undefined;
      const to = typeof value === 'string' ? moved.find(([from]) => from === value)?.[1] : undefined;
      return to ? ({ ...r, custom: { ...r.custom, [saved.id]: to.trim() } } as CrmRecord) : null;
    });
  }
}

/** Moves a field up (-1) or down (1) among its record type's fields. */
export function moveCustomField(actorId: PersonId, spaceId: string, id: string, by: -1 | 1): void {
  const space = mayCustomise(actorId, spaceId);
  const list = space?.customFields ?? [];
  const field = list.find((f) => f.id === id);
  if (!space || !field) return;
  const siblings = list.filter((f) => f.type === field.type);
  const at = siblings.indexOf(field);
  const swap = siblings[at + by];
  if (!swap) return;
  const a = list.indexOf(field);
  const b = list.indexOf(swap);
  const next = [...list];
  [next[a], next[b]] = [next[b]!, next[a]!];
  updateSpace(spaceId, { customFields: next });
}

/** How many of the space's records have a value in this field (said before it's deleted). */
export function customFieldUse(s: CrmState, spaceId: string, field: CustomFieldDef): number {
  return s.records.filter((r) => r.spaceId === spaceId && r.type === field.type && r.custom?.[field.id] !== undefined).length;
}

/** Deletes a field, its values on every record and its place on the record page. Answers how many records had one. */
export function deleteCustomField(actorId: PersonId, spaceId: string, id: string): number {
  const space = mayCustomise(actorId, spaceId);
  const field = space?.customFields?.find((f) => f.id === id);
  if (!space || !field) return 0;
  const key = `custom.${id}`;
  const layout = space.layouts?.[field.type];
  updateSpace(spaceId, {
    customFields: (space.customFields ?? []).filter((f) => f.id !== id),
    ...(layout
      ? {
          layouts: {
            ...space.layouts,
            [field.type]: { panel: layout.panel.map((s) => ({ ...s, fields: s.fields.filter((k) => k !== key) })), hidden: (layout.hidden ?? []).filter((k) => k !== key) },
          },
        }
      : {}),
  });
  return rewriteRecords(spaceId, (r) => {
    if (r.custom?.[id] === undefined) return null;
    const custom = { ...r.custom };
    delete custom[id];
    return { ...r, custom } as CrmRecord;
  });
}

/**
 * A record type's stages (lead statuses, deal stages, application stages).
 * `moves`: where the records in a removed stage go (as a change on each, like
 * moving it by hand).
 */
export function saveStatuses(actorId: PersonId, spaceId: string, type: 'lead' | 'deal' | 'application', list: StatusOption[], moves: Record<string, string>, people: DisplayContext['people'] = {}): void {
  const space = mayCustomise(actorId, spaceId);
  const cleaned = list.map((s) => ({ ...s, label: s.label.trim() })).filter((s) => s.label);
  if (!space || cleaned.length === 0 || !cleaned.some((s) => s.outcome === 'open')) return;
  updateSpace(spaceId, { statuses: { ...space.statuses, [type]: cleaned } });
  const kept = new Set(cleaned.map((s) => s.id));
  const firstOpen = cleaned.find((s) => s.outcome === 'open')!.id;
  for (const r of state.records.filter((rec) => rec.spaceId === spaceId && rec.type === type)) {
    const status = (r as { status?: string }).status;
    if (status && !kept.has(status)) updateRecord(actorId, r.id, { status: kept.has(moves[status] ?? '') ? moves[status] : firstOpen } as Partial<CrmRecord>, people);
  }
}

/** Which records' field each of a space's lists fills. */
const LIST_FIELDS: Record<'sources' | 'industries' | 'lostReasons', string> = { sources: 'source', industries: 'industry', lostReasons: 'lostReason' };

/**
 * One of the space's lists (sources, industries, lost reasons). `renames` (old
 * → new) are changed on the records that have the old one too; a value taken
 * out of the list stays on the records that have it.
 */
export function saveSpaceList(actorId: PersonId, spaceId: string, list: 'sources' | 'industries' | 'lostReasons', values: string[], renames: Record<string, string> = {}): void {
  const space = mayCustomise(actorId, spaceId);
  if (!space) return;
  const seen = new Set<string>();
  const cleaned = values.map((v) => v.trim()).filter((v) => v && !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase()));
  updateSpace(spaceId, { [list]: cleaned } as Partial<CrmSpace>);
  const moved = Object.entries(renames).filter(([from, to]) => from !== to && to.trim());
  if (moved.length === 0) return;
  const key = LIST_FIELDS[list];
  rewriteRecords(spaceId, (r) => {
    const value = (r as unknown as Record<string, unknown>)[key];
    const to = typeof value === 'string' ? moved.find(([from]) => from === value)?.[1] : undefined;
    // An organization's list of industries follows a renamed one too.
    const industries = list === 'industries' && r.type === 'organization' && r.industries?.some((i) => moved.some(([from]) => from === i)) ? r.industries.map((i) => moved.find(([from]) => from === i)?.[1] ?? i) : undefined;
    if (!to && !industries) return null;
    return { ...r, ...(to ? { [key]: to.trim() } : {}), ...(industries ? { industries } : {}) } as CrmRecord;
  });
}

/** The space's assignment rules, in the order they're tried. */
export function saveAssignmentRules(actorId: PersonId, spaceId: string, rules: AssignmentRule[]): void {
  if (!mayCustomise(actorId, spaceId)) return;
  updateSpace(spaceId, { assignmentRules: rules.map((r) => ({ ...r, name: r.name.trim() || 'Rule' })) });
}

/** The space's reply targets. Switching them on starts measuring from now (earlier leads aren't counted). */
export function saveReplyTargets(actorId: PersonId, spaceId: string, targets: ReplyTargets): void {
  const space = mayCustomise(actorId, spaceId);
  if (!space) return;
  const switchedOn = targets.on && !space.replyTargets?.on;
  updateSpace(spaceId, { replyTargets: { ...targets, hours: Math.max(0.25, Math.min(500, targets.hours)), ...(switchedOn ? { since: nowIso() } : {}) } });
}

/** A record type's page layout (Customise → Layouts); null goes back to the usual one. */
export function saveLayout(actorId: PersonId, spaceId: string, type: CrmRecordType, layout: RecordLayout | null): void {
  const space = mayCustomise(actorId, spaceId);
  if (!space) return;
  const layouts = { ...space.layouts };
  if (layout) layouts[type] = { panel: layout.panel.map((s) => ({ title: s.title.trim() || 'Details', fields: s.fields })).filter((s) => s.fields.length > 0), ...(layout.hidden?.length ? { hidden: layout.hidden } : {}) };
  else delete layouts[type];
  updateSpace(spaceId, { layouts });
}

// ---- Email templates -------------------------------------------------------------

/** Adds or changes one of a space's email templates (people who can change the space). */
export function saveEmailTemplate(actorId: PersonId, spaceId: string, template: EmailTemplate): EmailTemplate | null {
  const space = state.spaces.find((s) => s.id === spaceId);
  if (!space || !mayEdit(actorId, spaceId)) return null;
  const saved = { ...template, updatedAt: nowIso() };
  const list = space.emailTemplates ?? [];
  updateSpace(spaceId, { emailTemplates: list.some((t) => t.id === saved.id) ? list.map((t) => (t.id === saved.id ? saved : t)) : [...list, saved] });
  return saved;
}

export function deleteEmailTemplate(actorId: PersonId, spaceId: string, templateId: string): void {
  const space = state.spaces.find((s) => s.id === spaceId);
  if (!space || !mayEdit(actorId, spaceId)) return;
  updateSpace(spaceId, { emailTemplates: (space.emailTemplates ?? []).filter((t) => t.id !== templateId) });
}

// ---- Campaigns -------------------------------------------------------------------

/** A space's campaigns, newest first. */
export function campaignsIn(s: CrmState, spaceId: string): CrmCampaign[] {
  return s.campaigns.filter((c) => c.spaceId === spaceId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Adds or changes a campaign (people who can change the space). */
export function saveCampaign(actorId: PersonId, campaign: CrmCampaign): CrmCampaign | null {
  if (!mayEdit(actorId, campaign.spaceId)) return null;
  const saved = { ...campaign, updatedAt: nowIso() };
  upsert('campaigns', [saved]);
  return saved;
}

export function deleteCampaign(actorId: PersonId, id: string): void {
  const campaign = state.campaigns.find((c) => c.id === id);
  if (campaign && mayEdit(actorId, campaign.spaceId)) removeFrom('campaigns', [id]);
}

// ---- Views ---------------------------------------------------------------------

export function saveView(view: CrmView): CrmView {
  const saved = { ...view, updatedAt: nowIso() };
  upsert('views', [saved]);
  return saved;
}

export function deleteView(id: string) {
  removeFrom('views', [id]);
}

// ---- Deal products -------------------------------------------------------------

/**
 * Saves a deal's products and makes its value their total (as Frappe does),
 * and remembers any new product and its latest price in the space's catalogue.
 */
export function saveDealProducts(actorId: PersonId, dealId: string, lines: DealProduct[], people: DisplayContext['people'] = {}): void {
  const deal = state.records.find((r): r is Deal => r.id === dealId && r.type === 'deal');
  const space = deal && state.spaces.find((s) => s.id === deal.spaceId);
  if (!deal || !space || !mayEdit(actorId, space.id)) return;
  const clean = lines.filter((l) => l.name.trim()).map((l) => ({ ...l, name: l.name.trim() }));
  const currency = deal.value?.currency ?? space.currency;
  const patch: Partial<Deal> = { products: clean.length ? clean : undefined };
  if (clean.length) patch.value = { amount: Math.round(productTotals(clean).total * 100) / 100, currency };
  updateRecord(actorId, dealId, patch as Partial<CrmRecord>, people);

  const catalog = [...(space.products ?? [])];
  let changed = false;
  for (const line of clean) {
    const known = catalog.findIndex((p) => p.name.toLowerCase() === line.name.toLowerCase());
    if (known === -1) {
      catalog.push({ id: newId('product'), name: line.name, unitPrice: line.unitPrice, currency });
      changed = true;
    } else if (catalog[known].unitPrice !== line.unitPrice && catalog[known].currency === currency) {
      catalog[known] = { ...catalog[known], unitPrice: line.unitPrice };
      changed = true;
    }
  }
  if (changed) updateSpace(space.id, { products: catalog });
}

// ---- Interviews and offers ------------------------------------------------------

const INTERVIEW_KIND: Record<InterviewRound['kind'], string> = { call: 'Phone call', video: 'Video call', onsite: 'On site', assignment: 'Assignment', final: 'Final round', other: 'Interview' };
const STAGE_ORDER = ['suggested', 'saved', 'evaluated', 'applied', 'interviewing', 'offer'];

function interviewText(round: InterviewRound): string {
  const when = round.at ? new Date(round.at).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' }) : '';
  return [INTERVIEW_KIND[round.kind], when].filter(Boolean).join(', ');
}

/** Moves an application forward to a stage (never back, and never out of a closed one). */
function advanceTo(actorId: PersonId, application: Application, stage: string, people: DisplayContext['people']) {
  const at = STAGE_ORDER.indexOf(application.status);
  if (at !== -1 && at < STAGE_ORDER.indexOf(stage)) updateRecord(actorId, application.id, { status: stage } as Partial<CrmRecord>, people);
}

/**
 * Adds or changes one interview round. A round with a date gets a reminder
 * task (kept in step with it), and the first interview moves the application
 * to Interviewing. The timeline notes rounds added.
 */
export function saveInterview(actorId: PersonId, applicationId: string, round: InterviewRound, people: DisplayContext['people'] = {}): void {
  const application = state.records.find((r): r is Application => r.id === applicationId && r.type === 'application');
  if (!application || !mayEdit(actorId, application.spaceId)) return;
  const rounds = application.interviews ?? [];
  const isNew = !rounds.some((r) => r.id === round.id);

  let saved = round;
  if (round.at) {
    const company = application.organizationId ? state.records.find((r) => r.id === application.organizationId) : undefined;
    const title = `${INTERVIEW_KIND[round.kind]}: ${application.title}${company ? ` at ${recordTitle(company)}` : application.companyName ? ` at ${application.companyName}` : ''}`;
    const existing = round.taskId ? state.tasks.find((t) => t.id === round.taskId) : undefined;
    const time = nowIso();
    const task: CrmTask = {
      ...(existing ?? { id: newId('task'), spaceId: application.spaceId, recordId: application.id, recordType: 'application', status: 'todo', priority: 'high', assigneeId: actorId, ownerId: actorId, createdAt: time, description: '' }),
      title,
      dueDate: round.at.slice(0, 10),
      status: existing?.status === 'done' || round.outcome !== 'upcoming' ? 'done' : existing?.status ?? 'todo',
      updatedAt: time,
    } as CrmTask;
    saveTask(actorId, task);
    saved = { ...round, taskId: task.id };
  }

  const next = isNew ? [...rounds, saved] : rounds.map((r) => (r.id === saved.id ? saved : r));
  upsert('records', [{ ...application, interviews: next, updatedAt: nowIso() }]);
  if (isNew) {
    logActivity({ spaceId: application.spaceId, recordId: application.id, recordType: 'application', kind: 'changed', actorId, changes: [{ field: 'interviews', label: 'Interviews', from: '', to: interviewText(saved), added: [interviewText(saved)] }] });
    advanceTo(actorId, { ...application, interviews: next }, 'interviewing', people);
  }
}

export function deleteInterview(actorId: PersonId, applicationId: string, roundId: string): void {
  const application = state.records.find((r): r is Application => r.id === applicationId && r.type === 'application');
  if (!application || !mayEdit(actorId, application.spaceId)) return;
  const round = application.interviews?.find((r) => r.id === roundId);
  if (round?.taskId) removeFrom('tasks', [round.taskId]);
  upsert('records', [{ ...application, interviews: (application.interviews ?? []).filter((r) => r.id !== roundId), updatedAt: nowIso() }]);
}

/** Saves what was offered; the first offer details move the application to Offer. */
export function saveOffer(actorId: PersonId, applicationId: string, offer: JobOffer, people: DisplayContext['people'] = {}): void {
  const application = state.records.find((r): r is Application => r.id === applicationId && r.type === 'application');
  if (!application || !mayEdit(actorId, application.spaceId)) return;
  const first = !application.offer?.salary && Boolean(offer.salary);
  upsert('records', [{ ...application, offer, updatedAt: nowIso() }]);
  if (first) {
    logActivity({ spaceId: application.spaceId, recordId: application.id, recordType: 'application', kind: 'changed', actorId, changes: [{ field: 'offer', label: 'Offer', from: '', to: formatMoney(offer.salary) }] });
    advanceTo(actorId, { ...application, offer }, 'offer', people);
  }
}

// ---- Career coach --------------------------------------------------------------

/** A letter the coach wrote in Markdown, as the plain paragraphs a letter is kept in. */
export function plainLetter(markdown: string): string {
  return markdown
    .replace(/\r\n?/g, '\n')
    .replace(/^#{1,6}\s+.*$/gm, '')
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_m, a, b) => a ?? b)
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1$2')
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const COACH_ASKED: Record<CoachRequest['kind'], string> = {
  evaluate: 'evaluate this job',
  'tailor-cv': 'tailor a CV for this job',
  'cover-letter': 'write a cover letter',
  'interview-prep': 'prepare the interviews',
  negotiate: 'prepare the offer negotiation',
  'read-cv': 'read a CV',
  'split-cv': 'split a CV into parts',
  'improve-points': 'write better points',
  'translate-cv': 'translate a CV',
  'resignation-letter': 'write a resignation letter',
  'find-jobs': 'find jobs',
  'write-cv': 'write a new CV',
  'research-company': 'research the company',
  outreach: 'write to the hiring manager',
  'follow-up': 'draft a follow-up',
};

export const coachVerdictText = (e: Pick<CoachEvaluation, 'score' | 'verdict'>) =>
  `${e.score.toFixed(1)} of 5${e.verdict === 'apply' ? ', worth applying' : e.verdict === 'skip' ? ', not worth applying' : e.verdict === 'maybe' ? ', could be worth it' : ''}`;

/** Notes that a request went to the Career coach (its task lives in The Business). */
export function recordCoachRequest(actorId: PersonId, applicationId: string, request: CoachRequest): void {
  const application = state.records.find((r): r is Application => r.id === applicationId && r.type === 'application');
  if (!application || !mayEdit(actorId, application.spaceId)) return;
  upsert('records', [{ ...application, coach: [...(application.coach ?? []), request], updatedAt: nowIso() }]);
  logActivity({ spaceId: application.spaceId, recordId: application.id, recordType: 'application', kind: 'comment', actorId, text: `Asked the Career coach to ${COACH_ASKED[request.kind]}${request.identifier ? ` (task ${request.identifier} in The Business)` : ''}.` });
}

export interface CoachAnswer {
  summary: string;
  /** One of the person's own CVs that fits the job as it is (by id), and why. */
  cvChoice?: { cvId: string; why: string };
  /** For reading a CV: suggestions for the profile. */
  profile?: { skills: string[]; targetRoles: string[]; seniority: string[] };
  /** For finding jobs: real, open postings it found. */
  jobs?: { title: string; company: string; url: string; location?: string; workMode?: string; why?: string; description?: string }[];
  score?: number;
  verdict?: CoachEvaluation['verdict'];
  strengths?: string[];
  gaps?: string[];
  warnings?: string[];
  documents?: { title: string; markdown: string }[];
  /** For splitting or translating a CV: the CV in parts (cleaned). */
  resume?: CvResume;
  /** For tailoring and better points: the changes, checked against the CV when they're taken in (cvReview.ts). */
  review?: { cvId?: unknown; changes?: unknown; consider?: unknown };
}

/**
 * Takes the Career coach's answer into the application: an evaluation becomes
 * its score (and moves it from Saved to Evaluated); documents become notes on it.
 */
export function applyCoachAnswer(actorId: PersonId, applicationId: string, requestId: string, answer: CoachAnswer | null, failure?: string, people: DisplayContext['people'] = {}): void {
  const application = state.records.find((r): r is Application => r.id === applicationId && r.type === 'application');
  if (!application || !mayEdit(actorId, application.spaceId)) return;
  const request = application.coach?.find((r) => r.id === requestId);
  if (!request || request.status !== 'sent') return;
  const time = nowIso();
  const done: CoachRequest = { ...request, status: answer ? 'done' : 'failed', answeredAt: time, note: answer ? answer.summary.slice(0, 280) : failure };
  let next: Application = { ...application, coach: (application.coach ?? []).map((r) => (r.id === requestId ? done : r)), updatedAt: time };
  if (answer && request.kind === 'evaluate' && typeof answer.score === 'number') {
    next = {
      ...next,
      evaluation: {
        score: Math.max(1, Math.min(5, answer.score)),
        verdict: answer.verdict,
        summary: answer.summary,
        strengths: answer.strengths ?? [],
        gaps: answer.gaps ?? [],
        warnings: answer.warnings ?? [],
        at: time,
      },
    };
  }
  // One of the person's own CVs fits as it is: that's the one to send (only an id the profile has).
  const chosen = answer?.cvChoice ? state.spaces.find((s) => s.id === application.spaceId)?.jobProfile?.cvs?.find((c) => c.id === answer.cvChoice!.cvId) : undefined;
  if (chosen && answer?.cvChoice) next = { ...next, cvToSend: { cvId: chosen.id, why: answer.cvChoice.why, at: time } };
  // A cover letter the coach wrote becomes this job's letter, when it has none yet (it's a note as well).
  const letter = request.kind === 'cover-letter' ? answer?.documents?.find((d) => d.markdown?.trim()) : undefined;
  if (letter && !application.coverLetter) next = { ...next, coverLetter: { kind: 'cover', body: plainLetter(letter.markdown), updatedAt: time } };
  // Tailoring as changes to a CV in parts: kept on the job search, for the person to go through one by one.
  const space = state.spaces.find((s) => s.id === application.spaceId);
  let review: CvReview | null = null;
  if (answer?.review && request.kind === 'tailor-cv' && space) {
    const cvs = space.jobProfile?.cvs ?? [];
    const base = cvs.find((c) => c.id === answer.review!.cvId && c.resume) ?? cvForApplication(application, cvs.filter((c) => c.resume));
    review = base ? cleanReview(answer.review, base, 'tailor', answer.summary, { applicationId: application.id, ...(request.level ? { level: request.level } : {}) }, time) : null;
    if (review) updateSpace(space.id, { jobSearch: { savedSearches: [], dismissed: [], ...space.jobSearch, cvReviews: withReview(space.jobSearch?.cvReviews, review) } });
  }
  upsert('records', [next]);
  notifyCoachAnswer(
    actorId,
    application.spaceId,
    answer ? `answered: ${COACH_ASKED[request.kind]} for ${application.title}${chosen ? `, and suggests sending your CV “${chosen.name}”` : ''}` : `couldn’t ${COACH_ASKED[request.kind]} for ${application.title}`,
    application.id,
  );
  if (chosen && answer?.cvChoice) {
    logActivity({ spaceId: application.spaceId, recordId: application.id, recordType: 'application', kind: 'comment', actorId, text: `The Career coach suggests sending your CV “${chosen.name}”: ${answer.cvChoice.why}` });
  }
  if (!answer) {
    logActivity({ spaceId: application.spaceId, recordId: application.id, recordType: 'application', kind: 'comment', actorId, text: `The Career coach couldn’t ${COACH_ASKED[request.kind]}${failure ? `: ${failure}` : '.'}` });
    return;
  }
  if (next.evaluation && request.kind === 'evaluate') {
    logActivity({ spaceId: application.spaceId, recordId: application.id, recordType: 'application', kind: 'changed', actorId, changes: [{ field: 'evaluation', label: 'Career coach’s score', from: application.evaluation ? coachVerdictText(application.evaluation) : '', to: coachVerdictText(next.evaluation) }] });
    advanceTo(actorId, next, 'evaluated', people);
  }
  for (const doc of answer.documents ?? []) {
    if (!doc.markdown?.trim()) continue;
    saveNote(actorId, { id: newId('note'), spaceId: application.spaceId, recordId: application.id, recordType: 'application', title: doc.title || 'From the Career coach', content: doc.markdown, ownerId: actorId, createdAt: time, updatedAt: time });
  }
}

// ---- Notifications ---------------------------------------------------------------

/** The Career coach, as the "who" of its notifications. */
export const COACH_ACTOR = 'career-coach';
/** A new email's notification: from someone in the CRM (its record), not from a person in LiferOS. */
export const EMAIL_ACTOR = 'email';
/** A new message's notification (WhatsApp, a text): from someone in the CRM, like an email's. */
export const MESSAGE_ACTOR = 'message';
/** Reply targets: a lead that's waited past its reply target. */
export const REPLY_ACTOR = 'reply-targets';
/** The person's own agent (a connection, Settings → AI connections): the notification names it (`agent`). */
export const AGENT_ACTOR = 'agent';
/** The Temple: shoes or a bike that reached the distance to replace them at. */
export const TEMPLE_ACTOR = 'temple';

/**
 * Leads this person looks after (assigned to them, or theirs when nobody is)
 * that have waited past the space's reply target: each is a notification once.
 * Each person's own LiferOS tells them, so nobody writes notifications for others.
 */
export function checkReplyTargets(personId: PersonId, now = Date.now()): number {
  let told = 0;
  for (const space of state.spaces) {
    if (!space.replyTargets?.on || !canViewSpace(space, personId)) continue;
    for (const lead of state.records) {
      if (lead.spaceId !== space.id || lead.type !== 'lead') continue;
      const mine = lead.assignedTo.length ? lead.assignedTo.includes(personId) : lead.ownerId === personId;
      if (!mine) continue;
      const reply = replyState(space, lead, state.activities, now);
      if (reply?.kind !== 'overdue') continue;
      const id = `reply-${lead.id}-${personId}`;
      if (state.notifications.some((n) => n.id === id)) continue;
      upsert('notifications', [
        { id, personId, actorId: REPLY_ACTOR, at: nowIso(), spaceId: space.id, kind: 'reply', recordId: lead.id, recordType: 'lead', text: 'is waiting for a reply', excerpt: `It was due ${dueText(reply.dueAt, now)}.` },
      ]);
      told += 1;
    }
  }
  return told;
}
const NOTIFICATIONS_KEPT = 150;
const READ_KEPT_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Tells people something happened (never the person who did it, and only people who can see the space). What
 * a person's agent did comes from the agent, so the person is told too.
 */
function notify(actorId: PersonId, recipients: PersonId[], base: Omit<CrmNotification, 'id' | 'personId' | 'actorId' | 'at'>) {
  const space = state.spaces.find((s) => s.id === base.spaceId);
  if (!space) return;
  const at = nowIso();
  const from = acting ? AGENT_ACTOR : actorId;
  const items = [...new Set(recipients)]
    .filter((p) => p !== from && canViewSpace(space, p))
    .map((personId): CrmNotification => ({ id: newId('ntf'), personId, actorId: from, at, ...(acting ? { agent: acting } : {}), ...base }));
  upsert('notifications', items);
}

const APPROVAL_WORDS: Record<NonNullable<ApprovalRequest['channel']>, string> = { email: 'send an email to', whatsapp: 'send a WhatsApp message to', sms: 'text' };

/**
 * The person's agent asks to do something that reaches other people (its connection asks first): a notification
 * with what it would do, which the person approves or declines (NotificationsPanel). Its id is the request's.
 * `target` is the record it's about, or just the space; `line` says what it wants to do (sends say it themselves).
 */
export function requestApproval(personId: PersonId, target: CrmRecord | { spaceId: string }, agent: AgentRef, request: Omit<ApprovalRequest, 'state'>, line?: string): CrmNotification {
  const record = 'type' in target ? target : undefined;
  const item: CrmNotification = {
    id: newId('ntf'),
    personId,
    spaceId: target.spaceId,
    kind: 'approval',
    actorId: AGENT_ACTOR,
    agent,
    ...(record ? { recordId: record.id, recordType: record.type } : {}),
    text: line ?? `wants to ${APPROVAL_WORDS[request.channel ?? 'email']} ${record ? recordTitle(record) : request.to}`,
    excerpt: (request.subject ?? request.text).trim().slice(0, 160),
    at: nowIso(),
    approval: { ...request, state: 'waiting' },
  };
  upsert('notifications', [item]);
  return item;
}

/** What became of a request: sending, sent, declined, or why it failed. Decided requests count as read. */
export function updateApproval(personId: PersonId, id: string, patch: Partial<ApprovalRequest>): void {
  const item = state.notifications.find((n) => n.id === id && n.personId === personId);
  if (!item?.approval) return;
  const decided = patch.state && patch.state !== 'waiting';
  upsert('notifications', [{ ...item, approval: { ...item.approval, ...patch, ...(decided && !item.approval.decidedAt ? { decidedAt: nowIso() } : {}) }, ...(decided && !item.readAt ? { readAt: nowIso() } : {}) }]);
}

/** Tells this person an email came in from someone in their CRM; it opens on that person's Emails tab. */
export function notifyNewEmail(personId: PersonId, record: CrmRecord, subject: string): void {
  notify(EMAIL_ACTOR, [personId], { spaceId: record.spaceId, kind: 'email', recordId: record.id, recordType: record.type, text: 'emailed you', excerpt: subject.trim().slice(0, 160) || '(no subject)' });
}

/**
 * Tells this person a message came in from someone in their CRM; it opens on
 * that person's Messages tab. While one about them is unread, a new message
 * updates it instead of adding another (a chat is many messages).
 */
export function notifyNewMessage(personId: PersonId, record: CrmRecord, channel: MessageChannel, words: string): void {
  const text = channel === 'whatsapp' ? 'sent you a WhatsApp message' : 'texted you';
  const excerpt = words.trim().slice(0, 160) || undefined;
  const unread = state.notifications.find((n) => n.personId === personId && n.kind === 'message' && n.recordId === record.id && !n.readAt);
  if (unread) {
    upsert('notifications', [{ ...unread, text, excerpt, at: nowIso() }]);
    return;
  }
  notify(MESSAGE_ACTOR, [personId], { spaceId: record.spaceId, kind: 'message', recordId: record.id, recordType: record.type, text, excerpt });
}

/** Tells this person someone in their CRM called and nobody answered; it opens on that person's Messages tab. */
export function notifyMissedCall(personId: PersonId, record: CrmRecord): void {
  notify(MESSAGE_ACTOR, [personId], { spaceId: record.spaceId, kind: 'call', recordId: record.id, recordType: record.type, text: 'called you (missed)' });
}

/**
 * A lead agent in The Business changed which areas of LiferOS one of its agents may use. It goes in the person's own
 * space (their notifications live in the CRM) and opens Settings → AI connections, where the change can be undone.
 * Answers false while the person's CRM isn't open yet.
 */
export function notifyAccessChange(personId: PersonId, agent: AgentRef, text: string, excerpt?: string): boolean {
  // Someone who never opened the CRM gets their own space now, as the CRM would make it.
  ensurePersonalSpace(personId);
  const own = state.spaces.find((sp) => sp.ownerId === personId && isPrivateSpace(sp)) ?? state.spaces.find((sp) => sp.ownerId === personId);
  if (!own) return false;
  upsert('notifications', [{ id: newId('ntf'), personId, spaceId: own.id, kind: 'access', actorId: AGENT_ACTOR, agent, text, ...(excerpt ? { excerpt } : {}), at: nowIso() }]);
  return true;
}

/**
 * Someone in this LiferOS invited the person to a game together (the Academy's Games). The person's own LiferOS puts
 * it in their own space, once per game (its id is the game's), and it opens the Games. Answers false while the
 * person's CRM isn't open yet.
 */
export function notifyGameInvite(personId: PersonId, fromId: PersonId, roomId: string, text: string, excerpt?: string): boolean {
  const id = `game-${roomId}-${personId}`;
  if (state.notifications.some((n) => n.id === id)) return true;
  ensurePersonalSpace(personId);
  const own = state.spaces.find((sp) => sp.ownerId === personId && isPrivateSpace(sp)) ?? state.spaces.find((sp) => sp.ownerId === personId);
  if (!own) return false;
  upsert('notifications', [{ id, personId, spaceId: own.id, kind: 'game', actorId: fromId, text, ...(excerpt ? { excerpt } : {}), at: nowIso() }]);
  return true;
}

/**
 * Shoes or a bike reached the distance the person set to replace them at: once for
 * that distance (a new distance set on them can remind again), in the person's own space, opening the Temple's
 * activities. Answers false while the person's CRM isn't open yet (the Temple's leader asks again).
 */
export function notifyGearWorn(personId: PersonId, gearId: string, replaceAtM: number, text: string, excerpt?: string): boolean {
  const id = `gear-${gearId}-${Math.round(replaceAtM)}`;
  if (state.status !== 'ready') return false;
  if (state.notifications.some((n) => n.id === id)) return true;
  ensurePersonalSpace(personId);
  const own = state.spaces.find((sp) => sp.ownerId === personId && isPrivateSpace(sp)) ?? state.spaces.find((sp) => sp.ownerId === personId);
  if (!own) return false;
  upsert('notifications', [{ id, personId, spaceId: own.id, kind: 'gear', actorId: TEMPLE_ACTOR, text, ...(excerpt ? { excerpt } : {}), at: nowIso() }]);
  return true;
}

/**
 * Crossed paths with someone in this LiferOS: told once for each crossing (its id is
 * the database's), from the other person, in the person's own space, opening the Temple's activities.
 */
export function notifyCrossedPaths(personId: PersonId, crossingId: number, otherId: PersonId, text: string, excerpt?: string): boolean {
  const id = `crossed-${crossingId}`;
  if (state.status !== 'ready') return false;
  if (state.notifications.some((n) => n.id === id)) return true;
  ensurePersonalSpace(personId);
  const own = state.spaces.find((sp) => sp.ownerId === personId && isPrivateSpace(sp)) ?? state.spaces.find((sp) => sp.ownerId === personId);
  if (!own) return false;
  upsert('notifications', [{ id, personId, spaceId: own.id, kind: 'crossed', actorId: otherId, text, ...(excerpt ? { excerpt } : {}), at: nowIso() }]);
  return true;
}

export function notifyCoachAnswer(personId: PersonId, spaceId: string, text: string, recordId?: string) {
  notify(COACH_ACTOR, [personId], { spaceId, kind: 'coach', recordId, recordType: recordId ? 'application' : undefined, text });
}

/** One person's notifications, newest first. */
export function notificationsFor(s: CrmState, personId: PersonId): CrmNotification[] {
  return s.notifications.filter((n) => n.personId === personId).sort((a, b) => b.at.localeCompare(a.at));
}

export function markNotificationsRead(personId: PersonId, ids?: string[]): void {
  const at = nowIso();
  const unread = state.notifications.filter((n) => n.personId === personId && !n.readAt && (!ids || ids.includes(n.id)));
  upsert('notifications', unread.map((n) => ({ ...n, readAt: at })));
}

/** Keeps storage lean: read notifications go after 30 days, and each person keeps at most 150. */
async function pruneNotifications(data: CrmData): Promise<CrmData> {
  const now = Date.now();
  const byPerson = new Map<string, CrmNotification[]>();
  for (const n of data.notifications) byPerson.set(n.personId, [...(byPerson.get(n.personId) ?? []), n]);
  const drop = new Set<string>();
  for (const list of byPerson.values()) {
    list.sort((a, b) => b.at.localeCompare(a.at));
    list.forEach((n, i) => {
      // A request still waiting for the person's yes stays, however old.
      if (n.approval?.state === 'waiting') return;
      if (i >= NOTIFICATIONS_KEPT || (n.readAt && now - new Date(n.readAt).getTime() > READ_KEPT_MS)) drop.add(n.id);
    });
  }
  if (drop.size === 0) return data;
  await backend?.remove('notifications', [...drop]);
  return { ...data, notifications: data.notifications.filter((n) => !drop.has(n.id)) };
}

// ---- Files -------------------------------------------------------------------------

/** Largest attachment, to keep storage lean (the online free tier has 1 GB in all). */
export const FILE_LIMIT = 10 * 1024 * 1024;

/** Attaches files to a record. Files over the limit are skipped and named in the answer. `by`: the person's agent did it. */
export async function addFiles(actorId: PersonId, record: CrmRecord, files: File[], by?: AgentRef): Promise<{ added: number; skipped: string[]; ids: string[] }> {
  const skipped: string[] = [];
  const ids: string[] = [];
  let added = 0;
  if (!backend || !mayEdit(actorId, record.spaceId)) return { added, skipped, ids };
  for (const file of files) {
    if (file.size > FILE_LIMIT) {
      skipped.push(file.name);
      continue;
    }
    const time = nowIso();
    const meta: CrmFile = { id: newId('file'), spaceId: record.spaceId, recordId: record.id, recordType: record.type, name: file.name, size: file.size, type: file.type || 'application/octet-stream', ownerId: actorId, createdAt: time, updatedAt: time };
    try {
      await backend.putBlob(meta, file);
    } catch (error) {
      setState({ error: `Couldn’t save ${file.name}: ${error instanceof Error ? error.message : String(error)}` });
      continue;
    }
    upsert('files', [meta]);
    logActivity({ spaceId: record.spaceId, recordId: record.id, recordType: record.type, kind: 'file', actorId, text: file.name, refId: meta.id, ...(by ? { by } : {}) });
    ids.push(meta.id);
    added += 1;
  }
  return { added, skipped, ids };
}

/** A file's contents, for opening or downloading. */
export async function readFile(fileId: string): Promise<Blob | undefined> {
  const file = state.files.find((f) => f.id === fileId);
  return file ? backend?.getBlob(file) : undefined;
}

export function deleteFile(actorId: PersonId, fileId: string): void {
  const file = state.files.find((f) => f.id === fileId);
  if (!file || !mayEdit(actorId, file.spaceId)) return;
  removeFrom('files', [fileId]);
  void backend?.removeBlobs([file]);
}

// ---- Lead → deal ---------------------------------------------------------------

export interface ConvertChoice {
  /** An existing organization's id, or 'new' to create one from the lead's company. */
  organization: string | 'new' | 'none';
  /** An existing contact's id, or 'new' to create one from the lead's person. */
  contact: string | 'new';
  dealName: string;
}

/**
 * Turns a qualified lead into a deal (Frappe's "Convert to Deal"): finds or
 * creates the organization and contact, creates the deal in the first stage,
 * links everything, and marks the lead converted. Returns the new deal's id.
 */
export function convertLead(actorId: PersonId, leadId: string, choice: ConvertChoice, people: DisplayContext['people'] = {}): string | null {
  const lead = state.records.find((r): r is RecordOfType<'lead'> => r.id === leadId && r.type === 'lead');
  const space = lead && state.spaces.find((s) => s.id === lead.spaceId);
  if (!lead || !space || !mayEdit(actorId, space.id)) return null;
  const common = { spaceId: lead.spaceId, ownerId: lead.ownerId, assignedTo: lead.assignedTo, sharedWith: lead.sharedWith, custom: {}, createdAt: '', updatedAt: '' };

  let organizationId: string | undefined;
  if (choice.organization === 'new') {
    const org: Organization = {
      ...common, id: newId('org'), type: 'organization', name: lead.organizationName || recordTitle(lead),
      website: lead.website, domain: normalizeDomain(lead.website), industry: lead.industry, employees: lead.employees, location: lead.location,
    };
    organizationId = createRecord(actorId, org).id;
  } else if (choice.organization !== 'none') {
    organizationId = choice.organization;
  }

  let contactId: string;
  if (choice.contact === 'new') {
    const contact: Contact = {
      ...common, id: newId('con'), type: 'contact', firstName: lead.firstName, lastName: lead.lastName, email: lead.email,
      phone: lead.phone, jobTitle: lead.jobTitle, organizationId, location: lead.location,
    };
    contactId = createRecord(actorId, contact).id;
  } else {
    contactId = choice.contact;
  }

  const firstStage = space.statuses.deal.find((s) => s.outcome === 'open') ?? space.statuses.deal[0];
  const deal: Deal = {
    ...common, id: newId('deal'), type: 'deal', name: choice.dealName.trim() || `${lead.organizationName ?? recordTitle(lead)} deal`,
    organizationId, contactIds: [contactId], leadId: lead.id, status: firstStage.id, source: lead.source,
  };
  const created = createRecord(actorId, deal, { byRules: false });

  const qualified = space.statuses.lead.find((s) => s.outcome === 'won');
  updateRecord(actorId, lead.id, { convertedDealId: created.id, ...(qualified ? { status: qualified.id } : {}) } as Partial<CrmRecord>, people);
  logActivity({ spaceId: lead.spaceId, recordId: lead.id, recordType: 'lead', kind: 'converted', actorId, text: created.name, refId: created.id });
  logActivity({ spaceId: lead.spaceId, recordId: created.id, recordType: 'deal', kind: 'converted', actorId, text: recordTitle(lead), refId: lead.id });
  return created.id;
}

export function dismissError() {
  setState({ error: null });
}
