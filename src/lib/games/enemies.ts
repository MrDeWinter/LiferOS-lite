/**
 * The Boss Raid's enemies with their pictures, and how hard a game is: what the raid and the race share.
 */

export type Difficulty = 'gentle' | 'easy' | 'normal' | 'hard' | 'hell';
export type EnemyId = 'slime-soldier' | 'abyssal-sentinel' | 'king-slime' | 'goblin-sentry' | 'hobgoblin' | 'wolf-rider' | 'goblin-king';

export const PICTURE = (name: string) => `/games/pictures/${name}.webp`;

export interface EnemyDef {
  id: EnemyId;
  name: string;
  picture: string;
}

export const ENEMIES: Record<EnemyId, EnemyDef> = {
  'slime-soldier': { id: 'slime-soldier', name: 'Slime Soldier', picture: PICTURE('slime-soldier') },
  'abyssal-sentinel': { id: 'abyssal-sentinel', name: 'Abyssal Sentinel', picture: PICTURE('abyssal-sentinel') },
  'king-slime': { id: 'king-slime', name: 'The King Slime', picture: PICTURE('king-slime') },
  'goblin-sentry': { id: 'goblin-sentry', name: 'Goblin Sentry', picture: PICTURE('goblin-sentry') },
  hobgoblin: { id: 'hobgoblin', name: 'Hobgoblin', picture: PICTURE('hobgoblin') },
  'wolf-rider': { id: 'wolf-rider', name: 'Goblin Wolf Rider', picture: PICTURE('goblin-wolf-rider') },
  'goblin-king': { id: 'goblin-king', name: 'The Goblin King', picture: PICTURE('goblin-warlord') },
};

/**
 * An enemy's three poses (animations brought in by scripts/games-enemies.mjs): `idle` as it stands, `hit`
 * as the person's hit lands on it, `strike` as it rallies. Each is a moving picture (idle loops, a pose plays once each
 * time it lands) and a still: idle's first frame is the enemy's picture everywhere it stands still
 * (`ENEMIES[id].picture`), a pose's still its strongest frame, for Reduce Motion and Android's "Remove animations".
 */
export type EnemyPose = 'idle' | 'hit' | 'strike';
export const ENEMY_POSES: EnemyPose[] = ['idle', 'hit', 'strike'];

/** An enemy's picture in a pose: `moving` its animation, otherwise its still. */
export function enemyPicture(id: EnemyId, pose: EnemyPose = 'idle', moving = false): string {
  const still = ENEMIES[id].picture;
  if (pose === 'idle') return moving ? still.replace(/\.webp$/, '-idle.webp') : still;
  return still.replace(/\.webp$/, moving ? `-${pose}.webp` : `-${pose}-still.webp`);
}

/**
 * The pose a moment of the replay lands in (a raid's feed kind, or a raid together's): hit by what the person did,
 * striking when it rallies; otherwise as it stands.
 */
export function poseForMoment(kind: string): EnemyPose {
  if (kind === 'hit' || kind === 'good') return 'hit';
  if (kind === 'rally') return 'strike';
  return 'idle';
}

// ---- Difficulty -----------------------------------------------------------------------------------

/**
 * How hard: a boss's health (against a week of the person's pace) and how much each miss costs; a win pays more the
 * harder it was.
 */
export interface DifficultyDef {
  id: Difficulty;
  label: string;
  says: string;
  /** A boss's health, times its size. */
  hp: number;
  /** What a miss costs, times its size. */
  strikes: number;
  /** The level's part of a win's score. */
  score: number;
}

export const DIFFICULTIES: DifficultyDef[] = [
  { id: 'gentle', label: 'Gentle', says: 'For a busy stretch: a small boss, and slips barely matter.', hp: 0.6, strikes: 0.5, score: 0 },
  { id: 'easy', label: 'Easy', says: 'Room to slip now and then.', hp: 0.8, strikes: 0.75, score: 250 },
  { id: 'normal', label: 'Normal', says: 'As the games were made.', hp: 1, strikes: 1, score: 500 },
  { id: 'hard', label: 'Hard', says: 'A bigger boss, and every slip counts.', hp: 1.2, strikes: 1.5, score: 1000 },
  { id: 'hell', label: 'Hell', says: 'A huge boss, and slips cost the most.', hp: 1.5, strikes: 2.5, score: 1500 },
];
export const difficultyOf = (id: Difficulty) => DIFFICULTIES.find((d) => d.id === id) ?? DIFFICULTIES[2];
/** Easier first: a lower number is easier. */
export const difficultyRank = (id: Difficulty) => Math.max(0, DIFFICULTIES.findIndex((d) => d.id === id));

export const STARTING_GOLD = 50;
