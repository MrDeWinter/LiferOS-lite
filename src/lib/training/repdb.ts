import { useSyncExternalStore } from 'react';
import type { BodyPart, Exercise, ExerciseCategory, ExerciseLevel, Measure } from './library';

/**
 * RepDB's free exercise dataset (github.com/RepDB/exercise-dataset), under RepDB's own licence, not LiferOS's MIT:
 * use inside the app with the credit "Exercise data by RepDB (repdb.co)" shown; never republished as a dataset or an
 * API; its pictures never given to an AI. So nothing of it is in LiferOS's repository: the first time Training opens,
 * the browser downloads the release pinned here from RepDB's own repository (by its commit, so it can't change under
 * us), checks it against the fingerprint below before using it, and keeps what LiferOS needs of it in this browser
 * (IndexedDB). Pictures load from RepDB's files as they're shown. LiferCompanion downloads the release's whole archive
 * once instead, pictures included, for the gym with no signal (its fingerprint is here too).
 */

export const REPDB = {
  release: 'free-708-2026-11',
  commit: '4b1358a63c9f78f982867726f2a73c0f6cb21475',
  count: 708,
  /** All exercises, in English, German and Spanish (the repository's own file). */
  data: { path: 'exercises.json', bytes: 2_635_980, sha256: 'ad7c602fcc6bd4322b6228673c0fff5ad60b87f219352d44f9b92a763835948f' },
  /** Everything, pictures included (the release's archive, for the phone). */
  archive: {
    url: 'https://github.com/RepDB/exercise-dataset/releases/download/free-708-2026-11/repdb-free.zip',
    bytes: 29_862_497,
    sha256: '1c806049086f8a11c2f53b07ba17d69f92759461d622cb8c7419b687da3cd7bc',
  },
} as const;

/** The credit RepDB's licence asks for, shown wherever its exercises are. */
export const REPDB_CREDIT = 'Exercise data by RepDB (repdb.co)';
export const REPDB_SITE = 'https://repdb.co';

export const repdbFile = (path: string) => `https://raw.githubusercontent.com/RepDB/exercise-dataset/${REPDB.commit}/${path}`;
/** One of an exercise's pictures (RepDB's flat 512 px WebP), by its RepDB id and pose. */
export const repdbPicture = (id: string, pose: string) => repdbFile(`images/flat/${id}-${pose}.webp`);

// ---- Reading it ---------------------------------------------------------------------------------------------------

const CATEGORIES: ExerciseCategory[] = ['strength', 'stretching', 'cardio', 'olympic', 'plyometrics', 'strongman'];
const LEVELS: ExerciseLevel[] = ['beginner', 'intermediate', 'advanced'];
const PARTS: BodyPart[] = ['chest', 'back', 'shoulders', 'upper_arms', 'lower_arms', 'core', 'upper_legs', 'lower_legs', 'full_body'];
const ID = /^[a-z0-9][a-z0-9-]{0,99}$/;
const KEY = /^[a-z0-9_]{1,60}$/;

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const list = (v: unknown, max: number, item: number) => (Array.isArray(v) ? v.map((x) => text(x, item)).filter(Boolean).slice(0, max) : []);
const keys = (v: unknown) => (Array.isArray(v) ? v : typeof v === 'string' ? [v] : []).filter((x): x is string => typeof x === 'string' && KEY.test(x)).slice(0, 12);
const oneOf = <T extends string>(v: unknown, options: readonly T[]): T | undefined => (options.includes(v as T) ? (v as T) : undefined);

/** RepDB's pictures of an exercise: the repository writes { flat: { start: path, peak: path } }, the archive { flat: ['start', 'peak'] }. */
function posesOf(images: unknown): string[] {
  const flat = (images as { flat?: unknown } | null)?.flat;
  const names = Array.isArray(flat) ? flat : flat && typeof flat === 'object' ? Object.keys(flat) : [];
  return names.filter((n): n is string => typeof n === 'string' && /^[a-z]{1,12}$/.test(n)).slice(0, 4);
}

/** What a set is counted in: holds and stretches by time, cardio by time (distance can be added), the rest by reps. */
function measureOf(category: ExerciseCategory, force: string | undefined): Measure {
  if (category === 'cardio' || category === 'stretching' || force === 'static') return 'time';
  return 'reps';
}

/**
 * RepDB's exercises as LiferOS's library has them, from either of RepDB's files: the repository's (every language,
 * `name_en`…) or one language of the archive (`name`, with synonyms and equipment alternatives). Anything malformed
 * is left out rather than trusted.
 */
export function readRepdb(json: unknown, lang: 'en' | 'de' | 'es' = 'en'): Exercise[] {
  const raw = (json as { exercises?: unknown } | null)?.exercises;
  if (!Array.isArray(raw)) return [];
  const out: Exercise[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    const r = value as Record<string, unknown>;
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !ID.test(r.id) || seen.has(r.id)) continue;
    const pick = (field: string) => r[`${field}_${lang}`] ?? r[`${field}_en`] ?? r[field];
    const name = text(pick('name'), 120);
    if (!name) continue;
    const category = oneOf(r.category, CATEGORIES) ?? 'strength';
    const force = oneOf(r.force_type, ['push', 'pull', 'static', 'dynamic'] as const);
    const met = typeof r.met === 'number' && Number.isFinite(r.met) && r.met > 0 && r.met < 30 ? r.met : undefined;
    const equipment = keys(r.equipment)[0];
    seen.add(r.id);
    out.push({
      ref: `repdb:${r.id}`,
      source: 'repdb',
      name,
      description: text(pick('description'), 600),
      instructions: list(pick('instructions'), 12, 400),
      tips: list(pick('tips'), 8, 300),
      category,
      ...(force ? { force } : {}),
      ...(oneOf(r.mechanic, ['compound', 'isolation'] as const) ? { mechanic: r.mechanic as 'compound' | 'isolation' } : {}),
      ...(oneOf(r.difficulty, LEVELS) ? { level: r.difficulty as ExerciseLevel } : {}),
      ...(oneOf(r.body_part, PARTS) ? { bodyPart: r.body_part as BodyPart } : {}),
      primary: keys(r.primary_muscles),
      secondary: keys(r.secondary_muscles),
      goals: keys(r.goals),
      ...(equipment ? { equipment } : {}),
      alternatives: keys(r.equipment_alternatives),
      extraEquipment: keys(r.additional_required_equipment),
      unilateral: r.is_unilateral === true,
      bodyweight: r.is_bodyweight === true || !equipment,
      ...(met ? { met } : {}),
      poses: posesOf(r.images),
      synonyms: list(r.synonyms, 10, 80),
      ...(typeof r.variation_group === 'string' && ID.test(r.variation_group) ? { variationGroup: r.variation_group } : {}),
      measure: measureOf(category, force),
    });
  }
  return out;
}

// ---- Downloading and keeping it -----------------------------------------------------------------------------------

export interface RepdbState {
  status: 'idle' | 'loading' | 'ready' | 'failed';
  exercises: Exercise[];
  /** Why it couldn't be read, in plain words. */
  problem?: string;
}

let state: RepdbState = { status: 'idle', exercises: [] };
const listeners = new Set<() => void>();
const set = (next: RepdbState) => {
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const repdbState = () => state;
export function useRepdb<T>(select: (s: RepdbState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state), () => select(state));
}

const DB_NAME = 'liferos-exercises';
const STORE = 'releases';

function database(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

async function kept(key: string): Promise<Exercise[] | null> {
  const db = await database();
  if (!db) return null;
  try {
    return await new Promise((resolve) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as Exercise[]) : null);
      req.onerror = () => resolve(null);
    });
  } finally {
    db.close();
  }
}

async function keep(key: string, exercises: Exercise[]): Promise<void> {
  const db = await database();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      // Only this release is kept: an older one goes when a newer is read.
      store.clear();
      store.put(exercises, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } finally {
    db.close();
  }
}

const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');

/** Downloads the pinned file and checks it is exactly the one RepDB published; answers its JSON. */
export async function downloadRepdb(fetcher: typeof fetch = fetch): Promise<unknown> {
  let response: Response;
  try {
    response = await fetcher(repdbFile(REPDB.data.path), { cache: 'no-store' });
  } catch {
    throw new Error('The exercise library couldn’t be downloaded: this device seems to be offline. It downloads once, the next time Training opens with a connection.');
  }
  if (!response.ok) throw new Error(`RepDB’s exercise library couldn’t be downloaded (GitHub answered ${response.status}). Try again in a while.`);
  const bytes = await response.arrayBuffer();
  const fingerprint = hex(await crypto.subtle.digest('SHA-256', bytes));
  if (fingerprint !== REPDB.data.sha256) throw new Error('The exercise library that came back isn’t the one LiferOS expects (its fingerprint differs), so it isn’t used. Nothing was kept.');
  return JSON.parse(new TextDecoder().decode(bytes));
}

const releaseKey = (lang: string) => `${REPDB.release}:${lang}`;
let loading: Promise<void> | null = null;

/** Opens the library: from this browser if it's kept, else downloaded once. Safe to call again (a retry after a failure). */
export function openRepdb(lang: 'en' | 'de' | 'es' = 'en'): Promise<void> {
  if (state.status === 'ready') return Promise.resolve();
  loading ??= (async () => {
    set({ ...state, status: 'loading', problem: undefined });
    try {
      const key = releaseKey(lang);
      const here = await kept(key);
      if (here?.length) {
        set({ status: 'ready', exercises: here });
        return;
      }
      const exercises = readRepdb(await downloadRepdb(), lang);
      if (!exercises.length) throw new Error('RepDB’s exercise library came back empty.');
      await keep(key, exercises);
      set({ status: 'ready', exercises });
    } catch (error) {
      set({ status: 'failed', exercises: [], problem: error instanceof Error ? error.message : String(error) });
    } finally {
      loading = null;
    }
  })();
  return loading;
}
