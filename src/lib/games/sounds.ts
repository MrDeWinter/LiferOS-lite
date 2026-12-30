import type { FeedEvent } from './feed';
import type { RaceEvent } from './race';
import type { TogetherEvent } from './together';

/**
 * The games' sound effects. Each sound is a file in public/games/sounds/<name>.ogg (Ogg Vorbis, mono), the same file
 * on the computer, the website and LiferCompanion (packed into the app). For now they're placeholders LiferOS makes
 * itself (scripts/games-sounds.mjs); your own sounds replace them by name (`--from <folder>`).
 *
 * What a moment sounds like is worked out here, once, for the computer and the phone alike: the window tells the phone
 * each moment's and button's sound. Sounds play for what happens (a hit, a rally, a drop), never for moving
 * around the screen, and only while the person has them on (kept on this device).
 */

export const SOUNDS = [
  'hit',
  'critical',
  'charge',
  'block',
  'victory',
  'coin',
  'rally',
  'escape',
  'whoosh',
  'boost',
  'stumble',
  'item',
  'fizzle',
  'lose',
  'drop-common',
  'drop-magic',
  'drop-rare',
  'drop-set',
  'drop-legendary',
  'equip',
  'mend',
  'salvage',
  'wear-warning',
  'break',
] as const;

export type SoundId = (typeof SOUNDS)[number];

/** Sounds with several takes, played in turn so a row of hits doesn't sound like a machine. */
export const TAKES: Partial<Record<SoundId, number>> = { hit: 3 };

/** The files a sound is played from. */
export const soundFiles = (id: SoundId): string[] => {
  const n = TAKES[id] ?? 1;
  return n === 1 ? [id] : Array.from({ length: n }, (_, i) => `${id}-${i + 1}`);
};

export const ALL_SOUND_FILES = SOUNDS.flatMap(soundFiles);

export const soundUrl = (file: string) => `/games/sounds/${file}.ogg`;

// ---- What things sound like ---------------------------------------------------------------------------------------

/** A raid's moment. */
export function feedSound(e: Pick<FeedEvent, 'kind' | 'critical' | 'piece'>): SoundId | null {
  switch (e.kind) {
    case 'drop':
      return e.piece ? dropSound(e.piece) : 'drop-common';
    case 'broke':
      return 'break';
    case 'hit':
      return e.critical ? 'critical' : 'hit';
    case 'won':
      return 'victory';
    case 'rally':
      return 'rally';
    case 'escaped':
      return 'escape';
    case 'note':
      return e.piece ? 'wear-warning' : null;
  }
  return null;
}

/** A piece of gear dropping: brighter as it gets rarer. */
export const dropSound = (p: { r: string; set?: string }): SoundId => (p.r === 'legendary' ? 'drop-legendary' : p.set ? 'drop-set' : p.r === 'rare' ? 'drop-rare' : p.r === 'magic' ? 'drop-magic' : 'drop-common');

/** A race's moment (the other runners' steps stay quiet: only what happens to you, and the finish). */
export function raceSound(e: Pick<RaceEvent, 'kind'>): SoundId | null {
  switch (e.kind) {
    case 'run':
      return 'whoosh';
    case 'stumble':
      return 'stumble';
    case 'blocked':
      return 'block';
    case 'boost':
      return 'boost';
    case 'item':
    case 'use':
      return 'item';
    case 'won':
      return 'victory';
    case 'lost':
      return 'lose';
    default:
      return null;
  }
}

/** A raid's or a race's moment together (anyone's: hearing the others hit is the point of playing together). */
export function togetherSound(kind: TogetherEvent['kind']): SoundId | null {
  switch (kind) {
    case 'hit':
      return 'hit';
    case 'good':
      return 'charge';
    case 'rally':
      return 'rally';
    case 'run':
      return 'whoosh';
    case 'boost':
      return 'boost';
    case 'stumble':
    case 'snared':
    case 'treadmill':
    case 'trapped':
      return 'stumble';
    case 'lassoed':
    case 'item':
    case 'use':
      return 'item';
    case 'blocked':
      return 'block';
    case 'fizzle':
      return 'fizzle';
    case 'finished':
    case 'won':
      return 'victory';
    case 'escaped':
      return 'escape';
  }
  return null;
}

/**
 * A button the person presses in a game (the phone's actions by id): only what isn't heard through its moment anyway
 * (a hit is a moment).
 */
export function actionSound(id: string): SoundId | null {
  switch (id) {
    case 'gear-on':
    case 'gear-off':
      return 'equip';
    case 'gear-mend':
    case 'gear-reforge':
      return 'mend';
    case 'gear-salvage':
      return 'salvage';
    case 'gear-sell':
      return 'coin';
    case 'race-item':
    case 'together-item':
      return 'item';
    default:
      return null;
  }
}

// ---- On or off (this device) -------------------------------------------------------------------------------------

export interface SoundSettings {
  on: boolean;
  /** 0 to 1. */
  volume: number;
}

const KEY = 'liferos.games.sounds.v1';
const DEFAULT: SoundSettings = { on: true, volume: 0.6 };
const listeners = new Set<() => void>();
let cached: SoundSettings | null = null;

export function soundSettings(): SoundSettings {
  if (cached) return cached;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<SoundSettings> | null;
    cached = {
      on: raw?.on !== false,
      volume: typeof raw?.volume === 'number' && raw.volume >= 0 && raw.volume <= 1 ? raw.volume : DEFAULT.volume,
    };
  } catch {
    cached = DEFAULT;
  }
  return cached;
}

export function saveSoundSettings(patch: Partial<SoundSettings>): void {
  cached = { ...soundSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(cached));
  } catch {
    // Kept for this visit only.
  }
  listeners.forEach((l) => l());
}

export function onSoundSettings(listener: () => void): () => void {
  listeners.add(listener);
  const fromElsewhere = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    cached = null;
    listener();
  };
  window.addEventListener('storage', fromElsewhere);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', fromElsewhere);
  };
}

// ---- Playing (the browser's Web Audio) ---------------------------------------------------------------------------

let context: AudioContext | null = null;
let sleep: number | null = null;
let sleepAt = 0;
const bytes = new Map<string, Promise<ArrayBuffer | null>>();
const decoded = new Map<string, Promise<AudioBuffer | null>>();
const turn: Partial<Record<SoundId, number>> = {};

/** A sound file's bytes, by its address (fetched once). */
const fetchUrl = (url: string) => {
  let p = bytes.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .catch(() => null);
    bytes.set(url, p);
  }
  return p;
};

const fetchFile = (file: string) => fetchUrl(soundUrl(file));

/** Fetches the sounds ahead (about 200 KB), so the first hit is heard on time. Only while they're on. */
export function warmSounds(): void {
  if (!soundSettings().on || typeof fetch === 'undefined') return;
  for (const f of ALL_SOUND_FILES) void fetchFile(f);
}

const decode = (ctx: AudioContext, url: string) => {
  let p = decoded.get(url);
  if (!p) {
    p = fetchUrl(url).then((b) => (b ? ctx.decodeAudioData(b.slice(0)).catch(() => null) : null));
    decoded.set(url, p);
  }
  return p;
};

/** The audio context, woken, or null where there's none or sounds are off or LiferOS isn't on screen. */
function wakeContext(): { ctx: AudioContext; volume: number } | null {
  if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null;
  const settings = soundSettings();
  if (!settings.on || settings.volume <= 0 || document.visibilityState !== 'visible') return null;
  try {
    context ??= new AudioContext();
  } catch {
    return null;
  }
  if (context.state === 'suspended') void context.resume().catch(() => undefined);
  keepAwake(6_000);
  return { ctx: context, volume: settings.volume };
}

/** Keeps the audio context awake for at least `ms` more (a long sound pushes its sleep past its end). */
function keepAwake(ms: number): void {
  const ctx = context;
  if (!ctx) return;
  const until = Date.now() + ms;
  if (sleep !== null && until <= sleepAt) return;
  if (sleep !== null) window.clearTimeout(sleep);
  sleepAt = until;
  sleep = window.setTimeout(() => {
    sleep = null;
    void ctx.suspend().catch(() => undefined);
  }, ms);
}

/**
 * Plays a sound, if the person has sounds on and LiferOS is on screen. The audio context sleeps a few seconds after the
 * last sound, so an idle LiferOS leaves the computer idle.
 */
export function playSound(id: SoundId | null | undefined): void {
  if (!id) return;
  const awake = wakeContext();
  if (!awake) return;
  const { ctx, volume } = awake;
  const files = soundFiles(id);
  const file = files[(turn[id] = ((turn[id] ?? -1) + 1) % files.length)];
  void decode(ctx, soundUrl(file)).then((buffer) => {
    if (!buffer) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    // A touch of difference each time, so repeats sound alive.
    if (files.length > 1 || id === 'coin') source.playbackRate.value = 0.96 + Math.random() * 0.08;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(ctx.destination);
    keepAwake(buffer.duration * 1000 + 6_000);
    source.start();
  });
}
