import { boardsFor } from '../kanbanStore';
import { crmState } from '../crm/store';
import { recordTitle, statusesOf } from '../crm/schema';
import { isDemoBoard } from '../../data/defaultKanbanData';
import type { CrmRecord, CrmSpace } from '../../types/crm';
import type { DayChange } from './backend';
import { dayKey, dayOfTime } from './days';
import { withinSources, type TempleEntry } from './record';
import { record, templeState } from './store';

/**
 * What LiferOS's own tools give the Temple, each counted once under its own
 * key: board cards finished, CRM stages reached and wins, Academy puzzles
 * solved (Knowledge · Academy), and words the person types in pages. Boards,
 * the CRM and the Academy are scanned by one window per person (TempleEverywhere),
 * which also catches work done in another window or by an agent; words are
 * counted where they're typed.
 */

/** Every key already in the record (the days kept, and keys counted once for good). */
function knownKeys(): Set<string> {
  const s = templeState();
  const keys = new Set(s.totals.once);
  for (const day of Object.values(s.days)) for (const key of Object.keys(day.entries)) keys.add(key);
  return keys;
}

/** Collects new entries by day (only keys the record doesn't have yet). */
function collector() {
  const known = knownKeys();
  const changes = new Map<string, DayChange>();
  return {
    add(day: string, key: string, entry: TempleEntry) {
      if (known.has(key)) return;
      known.add(key);
      const change = changes.get(day) ?? { day, add: {} };
      change.add![key] = entry;
      changes.set(day, change);
    },
    save() {
      if (changes.size) record([...changes.values()]);
    },
  };
}

// ---- Boards ---------------------------------------------------------------------------------

/** XP for a finished card, by the energy it was marked with. */
const CARD_XP = { 'high-voltage': 40, coffee: 25, snack: 10 } as const;

/**
 * Cards in Done on the person's boards: theirs when they're on it, or when nobody is and the board is theirs.
 * The demo board LiferOS starts everyone with never counts (sample data never starts anyone with something done).
 */
export function scanBoards(personId: string, today = dayKey()): void {
  const out = collector();
  for (const board of boardsFor(personId)) {
    if (isDemoBoard(board.id)) continue;
    for (const card of board.cards) {
      if (card.columnId !== 'done' || !card.movedToColumnAt) continue;
      const ids = card.assigneeIds?.length ? card.assigneeIds : card.assigneeId ? [card.assigneeId] : [];
      if (ids.length ? !ids.includes(personId) : board.ownerId !== personId) continue;
      const day = dayOfTime(card.movedToColumnAt);
      if (!withinSources(day, today)) continue;
      out.add(day, `board:${board.id}:${card.id}`, {
        kind: 'card-done',
        label: `Finished “${card.title}”`,
        at: card.movedToColumnAt,
        xp: { 'dexterity.milestones': CARD_XP[card.energy] ?? CARD_XP.coffee },
      });
    }
  }
  out.save();
}

// ---- The CRM ----------------------------------------------------------------------------------

/** XP for reaching a stage, a win, and turning a lead into a deal. */
const STAGE_XP = 10;
const WIN_XP = 50;
const CONVERT_XP = 20;

const winWords: Record<CrmRecord['type'], string> = { lead: 'Qualified', deal: 'Won', application: 'Got', contact: 'Won', organization: 'Won' };

/** Stages the person moved records to, wins, and leads they turned into deals (sample spaces never count). */
export function scanCrm(personId: string, today = dayKey()): void {
  const crm = crmState();
  if (crm.status !== 'ready') return;
  const spaces = new Map<string, CrmSpace>(crm.spaces.filter((s) => !s.sample).map((s) => [s.id, s]));
  const records = new Map(crm.records.map((r) => [r.id, r]));
  const out = collector();
  for (const activity of crm.activities) {
    if (activity.actorId !== personId) continue;
    const space = spaces.get(activity.spaceId);
    if (!space) continue;
    const day = dayOfTime(activity.at);
    if (!withinSources(day, today)) continue;
    const rec = records.get(activity.recordId);
    const title = rec ? recordTitle(rec) : 'a record';
    if (activity.kind === 'converted' && activity.recordType === 'lead') {
      out.add(day, `crm:converted:${activity.recordId}`, { kind: 'lead-converted', label: `Turned ${title} into a deal`, at: activity.at, xp: { 'dexterity.milestones': CONVERT_XP } });
      continue;
    }
    if (activity.kind !== 'changed') continue;
    const change = activity.changes?.find((c) => c.field === 'status');
    if (!change?.to) continue;
    const status = statusesOf(space, activity.recordType).find((s) => s.label === change.to || s.id === change.to);
    if (!status) continue;
    out.add(day, `crm:stage:${activity.recordId}:${status.id}`, { kind: 'crm-stage', label: `Moved ${title} to ${status.label}`, at: activity.at, xp: { 'dexterity.milestones': STAGE_XP } });
    if (status.outcome === 'won') {
      const label = activity.recordType === 'application' ? `Got the job: ${title}` : `${winWords[activity.recordType]} ${title}`;
      out.add(day, `crm:won:${activity.recordId}`, { kind: 'crm-won', label, at: activity.at, xp: { 'dexterity.output': WIN_XP } });
    }
  }
  out.save();
}

// ---- Chapters written in Worlds ---------------------------------------------------------------------

/** A chapter that has reached this many words is written (once per chapter, for good). */
export const CHAPTER_WORDS = 500;

/** A chapter just reached 500 words (the person's own writing): 15 XP to Output, once per chapter ever. */
export function noteChapterWords(chapterId: string, title: string, words: number): void {
  if (words < CHAPTER_WORDS) return;
  const s = templeState();
  if (s.status !== 'ready') return;
  const out = collector();
  out.add(dayKey(), `worlds:chapter:${chapterId}`, { kind: 'chapter', label: `Wrote the chapter “${title || 'Untitled'}”`, at: new Date().toISOString(), xp: { 'dexterity.output': 15 }, ref: chapterId });
  out.save();
}

// ---- Words written in pages ------------------------------------------------------------------------

/** One edit adding more than this is a paste or a restored version, not writing. */
const MAX_WORDS_PER_EDIT = 60;
const WORDS_PER_XP = 10;

/** This browser, so two devices writing (or reviewing) the same day each keep their own count. */
export function deviceId(): string {
  try {
    const saved = localStorage.getItem('liferos.temple.device');
    if (saved) return saved;
    const id = Math.random().toString(36).slice(2, 10);
    localStorage.setItem('liferos.temple.device', id);
    return id;
  } catch {
    return 'here';
  }
}

const pending = new Map<string, { title: string; words: number }>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** The page editor: the person just typed `added` words in a page (other people's and agents' changes never come here). */
export function noteWordsWritten(docId: string, title: string, added: number): void {
  if (!(added > 0) || added > MAX_WORDS_PER_EDIT) return;
  const now = pending.get(docId);
  pending.set(docId, { title: title || 'Untitled', words: (now?.words ?? 0) + added });
  flushTimer ??= setTimeout(flushWords, 15_000);
}

/** Puts the words counted so far on today (one entry per page per device, counted up through the day). */
export function flushWords(): void {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  const s = templeState();
  if (s.status !== 'ready' || !pending.size) return;
  const today = dayKey();
  const device = deviceId();
  const replace: Record<string, TempleEntry> = {};
  for (const [docId, { title, words }] of pending) {
    const key = `pages:${docId}:${device}`;
    const amount = (s.days[today]?.entries[key]?.amount ?? 0) + words;
    replace[key] = {
      kind: 'words',
      label: `Wrote ${amount.toLocaleString()} ${amount === 1 ? 'word' : 'words'} in “${title}”`,
      at: new Date().toISOString(),
      xp: { 'dexterity.output': Math.floor(amount / WORDS_PER_XP) },
      amount,
      ref: docId,
    };
  }
  pending.clear();
  record({ day: today, replace });
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushWords);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushWords();
  });
}
