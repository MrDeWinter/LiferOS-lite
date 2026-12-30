/**
 * The games' music: 25 loops made for LiferOS, as Opus in WebM (64 kbps), fetched only when played. The
 * player's settings are kept on this device.
 */

export interface Track {
  n: number;
  title: string;
  style: string;
  src: string;
}

const LIST: [string, string][] = [
  ['The Oath at Daybreak', 'Afrobeat'],
  ['Unearthing the Ancient Map', 'Opera'],
  ['Crossing the Point of No Return', 'Jazzy hip-hop'],
  ['The Gates Close Behind Us', 'Cuban'],
  ['Omens in the Morning Mist', 'Jazzy pop'],
  ['March of the Valiant', 'Mariachi'],
  ['Crossing the Grand Divide', 'Fado'],
  ['Racing the Sun', 'House'],
  ['The Awakening Forest', 'Scandinavian folk'],
  ['Coffee and Nicotine', 'Jazzy hip-hop'],
  ['Notice Me, Senpai!', 'Japanese-inspired'],
  ['Where Am I?', 'New age'],
  ['The Stage Is Mine Now', 'Opera'],
  ['Trending Up!', 'House'],
  ['Coasting', 'New age'],
  ['Where Did My Ticket Go?', 'Country'],
  ['Damn Near Tea Time', 'Rock'],
  ['Please Stop Honking', 'Fado'],
  ['Where Did All the Chocolate Go?', 'Afrobeat'],
  ['Just One More Before Lunch', 'Jazzy pop'],
  ['Just One More Coffee, Please', 'Café'],
  ['Ready for Another Round', 'Afrobeat'],
  ['What’s Your Decision?', 'Jazzy hip-hop'],
  ['Another Updated Procedure', 'Jazzy hip-hop'],
  ['Deep in the Channel', 'Jazzy hip-hop'],
];

export const TRACKS: Track[] = LIST.map(([title, style], i) => ({ n: i + 1, title, style, src: `/games/music/${String(i + 1).padStart(2, '0')}.webm` }));

export interface MusicSettings {
  volume: number;
  shuffle: boolean;
  /** The track last played. */
  track: number;
}

const KEY = 'liferos.games.music.v1';
const DEFAULT: MusicSettings = { volume: 0.5, shuffle: true, track: 1 };

export function musicSettings(): MusicSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<MusicSettings> | null;
    if (!raw || typeof raw !== 'object') return DEFAULT;
    return {
      volume: typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 1 ? raw.volume : DEFAULT.volume,
      shuffle: raw.shuffle !== false,
      track: typeof raw.track === 'number' && raw.track >= 1 && raw.track <= TRACKS.length ? raw.track : 1,
    };
  } catch {
    return DEFAULT;
  }
}

export function saveMusicSettings(s: MusicSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Kept for this visit only.
  }
}

/** The track after this one (a random other one when shuffling). */
export function nextTrack(current: number, shuffle: boolean, roll = Math.random()): number {
  if (!shuffle) return (current % TRACKS.length) + 1;
  const others = TRACKS.filter((t) => t.n !== current);
  return others[Math.floor(roll * others.length)].n;
}
