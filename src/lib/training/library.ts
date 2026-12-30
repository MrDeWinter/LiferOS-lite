/**
 * The exercise library: RepDB's exercises (repdb.ts reads them) and the person's own, as one
 * kind of thing. Pure: search, filters and swaps work on what's given. The names of muscles, equipment and kinds of
 * exercise are LiferOS's own plain words for RepDB's ids.
 */

export type ExerciseCategory = 'strength' | 'stretching' | 'cardio' | 'olympic' | 'plyometrics' | 'strongman';
export type ExerciseLevel = 'beginner' | 'intermediate' | 'advanced';
export type BodyPart = 'chest' | 'back' | 'shoulders' | 'upper_arms' | 'lower_arms' | 'core' | 'upper_legs' | 'lower_legs' | 'full_body';
/** What a set of it is counted in: reps (and weight), time held or done, or distance. */
export type Measure = 'reps' | 'time' | 'distance';

/** `repdb:<id>` for RepDB's, `own:<item id>` for the person's own. */
export type ExerciseRef = string;

export interface Exercise {
  ref: ExerciseRef;
  source: 'repdb' | 'own';
  name: string;
  description: string;
  instructions: string[];
  tips: string[];
  category: ExerciseCategory;
  force?: 'push' | 'pull' | 'static' | 'dynamic';
  mechanic?: 'compound' | 'isolation';
  level?: ExerciseLevel;
  bodyPart?: BodyPart;
  primary: string[];
  secondary: string[];
  goals: string[];
  /** The equipment it's done with (one of EQUIPMENT's ids); none for bodyweight. */
  equipment?: string;
  /** Other equipment it can be done with (RepDB's full download only). */
  alternatives: string[];
  /** Equipment it needs besides (a bench for a bench press with dumbbells; full download only). */
  extraEquipment: string[];
  unilateral: boolean;
  bodyweight: boolean;
  /** Its MET (the 2024 Compendium's measure of effort), for calories. */
  met?: number;
  /** RepDB's poses (picture names: 'main', or 'start' and 'peak'); the person's own have none yet. */
  poses: string[];
  /** Other names people search for (full download only). */
  synonyms: string[];
  /** Exercises in the same group are versions of one movement: the first place to look for a swap. */
  variationGroup?: string;
  measure: Measure;
  /** A link the person added to their own exercise (a video, a guide). */
  link?: string;
}

// ---- Plain names ------------------------------------------------------------------------------------------------

export const CATEGORY_LABELS: Record<ExerciseCategory, string> = {
  strength: 'Strength',
  stretching: 'Stretching',
  cardio: 'Cardio',
  olympic: 'Olympic lifting',
  plyometrics: 'Jumps',
  strongman: 'Strongman',
};

export const LEVEL_LABELS: Record<ExerciseLevel, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };

export const BODY_PART_LABELS: Record<BodyPart, string> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  upper_arms: 'Arms',
  lower_arms: 'Forearms',
  core: 'Core',
  upper_legs: 'Legs',
  lower_legs: 'Calves',
  full_body: 'Full body',
};
export const BODY_PARTS = Object.keys(BODY_PART_LABELS) as BodyPart[];

/** Muscles by RepDB's id: an everyday name, and where on the body (for grouping). */
export const MUSCLES: Record<string, { label: string; part: BodyPart }> = {
  pectoralis_major: { label: 'Chest', part: 'chest' },
  serratus_anterior: { label: 'Serratus', part: 'chest' },
  latissimus_dorsi: { label: 'Lats', part: 'back' },
  trapezius: { label: 'Traps', part: 'back' },
  rhomboids: { label: 'Rhomboids', part: 'back' },
  erector_spinae: { label: 'Lower back', part: 'back' },
  quadratus_lumborum: { label: 'Quadratus lumborum', part: 'back' },
  infraspinatus_teres_minor: { label: 'Rotator cuff', part: 'shoulders' },
  anterior_deltoid: { label: 'Front delts', part: 'shoulders' },
  lateral_deltoid: { label: 'Side delts', part: 'shoulders' },
  posterior_deltoid: { label: 'Rear delts', part: 'shoulders' },
  biceps_brachii: { label: 'Biceps', part: 'upper_arms' },
  brachialis: { label: 'Brachialis', part: 'upper_arms' },
  triceps_brachii: { label: 'Triceps', part: 'upper_arms' },
  brachioradialis: { label: 'Brachioradialis', part: 'lower_arms' },
  forearm_flexors: { label: 'Forearm flexors', part: 'lower_arms' },
  forearm_extensors: { label: 'Forearm extensors', part: 'lower_arms' },
  rectus_abdominis: { label: 'Abs', part: 'core' },
  obliques: { label: 'Obliques', part: 'core' },
  transverse_abdominis: { label: 'Deep core', part: 'core' },
  hip_flexors: { label: 'Hip flexors', part: 'upper_legs' },
  gluteus_maximus: { label: 'Glutes', part: 'upper_legs' },
  gluteus_medius: { label: 'Side glutes', part: 'upper_legs' },
  quadriceps: { label: 'Quads', part: 'upper_legs' },
  hamstrings: { label: 'Hamstrings', part: 'upper_legs' },
  adductors: { label: 'Inner thighs', part: 'upper_legs' },
  abductors: { label: 'Outer hips', part: 'upper_legs' },
  gastrocnemius: { label: 'Calves', part: 'lower_legs' },
  soleus: { label: 'Soleus', part: 'lower_legs' },
  tibialis_anterior: { label: 'Shins', part: 'lower_legs' },
};

/** An id LiferOS has no word for yet (RepDB added one): its id, read as words. */
const words = (id: string) => {
  const text = id.replace(/_/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};
export const muscleLabel = (id: string) => MUSCLES[id]?.label ?? words(id);

export type EquipmentGroup = 'free' | 'machines' | 'bodyweight' | 'bands' | 'cardio' | 'other';
export const EQUIPMENT_GROUP_LABELS: Record<EquipmentGroup, string> = {
  free: 'Free weights',
  machines: 'Machines and cables',
  bodyweight: 'Bars, benches and rings',
  bands: 'Bands, balls and ropes',
  cardio: 'Cardio machines',
  other: 'Other',
};

/** Equipment by RepDB's id: an everyday name and its group. Ids not here read as words, under Other. */
export const EQUIPMENT: Record<string, { label: string; group: EquipmentGroup }> = {
  barbell: { label: 'Barbell', group: 'free' },
  dumbbell: { label: 'Dumbbells', group: 'free' },
  kettlebell: { label: 'Kettlebell', group: 'free' },
  ez_bar: { label: 'EZ bar', group: 'free' },
  trap_bar: { label: 'Trap bar', group: 'free' },
  plates: { label: 'Weight plates', group: 'free' },
  medicine_ball: { label: 'Medicine ball', group: 'free' },
  slam_ball: { label: 'Slam ball', group: 'free' },
  wall_ball: { label: 'Wall ball', group: 'free' },
  sandbag: { label: 'Sandbag', group: 'free' },
  wrist_roller: { label: 'Wrist roller', group: 'free' },
  cable: { label: 'Cable machine', group: 'machines' },
  smith_machine: { label: 'Smith machine', group: 'machines' },
  leg_press: { label: 'Leg press', group: 'machines' },
  hack_squat: { label: 'Hack squat machine', group: 'machines' },
  leg_curl: { label: 'Leg curl machine', group: 'machines' },
  leg_extension: { label: 'Leg extension machine', group: 'machines' },
  lat_pulldown_machine: { label: 'Lat pulldown machine', group: 'machines' },
  seated_row_machine: { label: 'Seated row machine', group: 'machines' },
  chest_press_machine: { label: 'Chest press machine', group: 'machines' },
  chest_fly_machine: { label: 'Chest fly machine', group: 'machines' },
  pec_deck: { label: 'Pec deck', group: 'machines' },
  reverse_fly_machine: { label: 'Reverse fly machine', group: 'machines' },
  shoulder_press_machine: { label: 'Shoulder press machine', group: 'machines' },
  plate_loaded_lateral_raise_machine: { label: 'Lateral raise machine', group: 'machines' },
  bicep_curl_machine: { label: 'Biceps curl machine', group: 'machines' },
  preacher_curl_machine: { label: 'Preacher curl machine', group: 'machines' },
  tricep_extension_machine: { label: 'Triceps extension machine', group: 'machines' },
  dip_machine: { label: 'Dip machine', group: 'machines' },
  plate_loaded_dip_machine: { label: 'Plate-loaded dip machine', group: 'machines' },
  assisted_pullup_machine: { label: 'Assisted pull-up machine', group: 'machines' },
  ab_crunch_machine: { label: 'Ab crunch machine', group: 'machines' },
  back_extension_machine: { label: 'Back extension machine', group: 'machines' },
  glute_ham_developer: { label: 'Glute-ham developer', group: 'machines' },
  hip_thrust_machine: { label: 'Hip thrust machine', group: 'machines' },
  hip_abduction_machine: { label: 'Hip abduction machine', group: 'machines' },
  hip_adduction_machine: { label: 'Hip adduction machine', group: 'machines' },
  standing_calf_raise_machine: { label: 'Standing calf raise machine', group: 'machines' },
  seated_calf_raise_machine: { label: 'Seated calf raise machine', group: 'machines' },
  donkey_calf_raise_machine: { label: 'Donkey calf raise machine', group: 'machines' },
  shrug_machine: { label: 'Shrug machine', group: 'machines' },
  pull_up_bar: { label: 'Pull-up bar', group: 'bodyweight' },
  dip_station: { label: 'Dip station', group: 'bodyweight' },
  flat_bench: { label: 'Bench', group: 'bodyweight' },
  plyo_box: { label: 'Plyo box', group: 'bodyweight' },
  rings: { label: 'Rings', group: 'bodyweight' },
  suspension_trainer: { label: 'Suspension trainer', group: 'bodyweight' },
  ab_wheel: { label: 'Ab wheel', group: 'bodyweight' },
  climbing_rope: { label: 'Climbing rope', group: 'bodyweight' },
  resistance_band: { label: 'Resistance band', group: 'bands' },
  loop_band: { label: 'Loop band', group: 'bands' },
  stability_ball: { label: 'Exercise ball', group: 'bands' },
  bosu_ball: { label: 'Balance dome', group: 'bands' },
  battle_rope: { label: 'Battle rope', group: 'bands' },
  jump_rope: { label: 'Jump rope', group: 'bands' },
  sled: { label: 'Sled', group: 'bands' },
  treadmill: { label: 'Treadmill', group: 'cardio' },
  stationary_bike: { label: 'Exercise bike', group: 'cardio' },
  bicycle: { label: 'Bicycle', group: 'cardio' },
  air_bike: { label: 'Air bike', group: 'cardio' },
  elliptical: { label: 'Cross-trainer', group: 'cardio' },
  rower: { label: 'Rowing machine', group: 'cardio' },
  ski_erg: { label: 'Ski machine', group: 'cardio' },
  stair_climber: { label: 'Stair climber', group: 'cardio' },
};
export const equipmentLabel = (id: string | undefined) => (id ? (EQUIPMENT[id]?.label ?? words(id)) : 'No equipment');
export const equipmentGroup = (id: string): EquipmentGroup => EQUIPMENT[id]?.group ?? 'other';

// ---- Finding ----------------------------------------------------------------------------------------------------

/** Lower case without accents, so "Hip Thrust" and "hip thrüst" are one. */
export const fold = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export interface LibraryFilter {
  /** Words to find, in the name, other names, muscles and equipment. */
  words?: string;
  part?: BodyPart;
  muscle?: string;
  category?: ExerciseCategory;
  level?: ExerciseLevel;
  /** Only what can be done with this equipment (and bodyweight). Unset: anything. */
  have?: readonly string[];
  /** Only what needs nothing at all: no bar, bench, band or machine (training at home). */
  noEquipment?: boolean;
  /** Only these (the person's own, or RepDB's). */
  source?: 'repdb' | 'own';
}

/** Whether an exercise needs no equipment at all (not even a bar or a bench). */
export const needsNothing = (exercise: Exercise) => !exercise.equipment && exercise.extraEquipment.length === 0;

/** Whether an exercise can be done with what the person has: no equipment, or its own or an alternative, and whatever it needs besides. */
export function canDo(exercise: Exercise, have: readonly string[]): boolean {
  const owned = new Set(have);
  const main = !exercise.equipment || owned.has(exercise.equipment) || exercise.alternatives.some((a) => owned.has(a));
  return main && exercise.extraEquipment.every((e) => owned.has(e));
}

const scoreFor = (exercise: Exercise, terms: string[]): number => {
  if (!terms.length) return 1;
  const name = fold(exercise.name);
  const others = exercise.synonyms.map(fold);
  const rest = [...exercise.primary.map(muscleLabel), ...exercise.secondary.map(muscleLabel), equipmentLabel(exercise.equipment), CATEGORY_LABELS[exercise.category], exercise.bodyPart ? BODY_PART_LABELS[exercise.bodyPart] : ''].map(fold).join(' ');
  let score = 0;
  for (const term of terms) {
    if (name.startsWith(term)) score += 6;
    else if (name.split(/[\s/-]+/).some((w) => w.startsWith(term))) score += 4;
    else if (name.includes(term)) score += 3;
    else if (others.some((o) => o.includes(term))) score += 2;
    else if (rest.includes(term)) score += 1;
    else return 0; // every word has to be found somewhere
  }
  return score;
};

/** The exercises matching a filter, best matches first (then by name). */
export function findExercises(exercises: readonly Exercise[], filter: LibraryFilter): Exercise[] {
  const terms = fold(filter.words ?? '').split(/\s+/).filter(Boolean);
  const scored: { exercise: Exercise; score: number }[] = [];
  for (const exercise of exercises) {
    if (filter.source && exercise.source !== filter.source) continue;
    if (filter.part && exercise.bodyPart !== filter.part && !exercise.primary.some((m) => MUSCLES[m]?.part === filter.part)) continue;
    if (filter.muscle && !exercise.primary.includes(filter.muscle) && !exercise.secondary.includes(filter.muscle)) continue;
    if (filter.category && exercise.category !== filter.category) continue;
    if (filter.level && exercise.level !== filter.level) continue;
    if (filter.have && !canDo(exercise, filter.have)) continue;
    if (filter.noEquipment && !needsNothing(exercise)) continue;
    const score = scoreFor(exercise, terms);
    if (score > 0) scored.push({ exercise, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.exercise.name.localeCompare(b.exercise.name)).map((s) => s.exercise);
}

/**
 * What to do instead (a machine is taken, or the person hasn't got the equipment): versions of the same movement
 * first, then exercises for the same main muscle with the same kind of movement. With `have`, what they can do comes
 * first. At most `limit`.
 */
export function swapsFor(exercise: Exercise, exercises: readonly Exercise[], have?: readonly string[], limit = 8): Exercise[] {
  const main = exercise.primary[0];
  const ranked: { exercise: Exercise; score: number }[] = [];
  for (const other of exercises) {
    if (other.ref === exercise.ref || other.category !== exercise.category) continue;
    let score = 0;
    if (exercise.variationGroup && other.variationGroup === exercise.variationGroup) score += 10;
    if (main && other.primary[0] === main) score += 4;
    else if (main && other.primary.includes(main)) score += 2;
    if (!score) continue;
    if (other.mechanic === exercise.mechanic) score += 1;
    if (other.force === exercise.force) score += 1;
    if (other.unilateral === exercise.unilateral) score += 0.5;
    if (have && canDo(other, have)) score += 3;
    ranked.push({ exercise: other, score });
  }
  return ranked.sort((a, b) => b.score - a.score || a.exercise.name.localeCompare(b.exercise.name)).slice(0, limit).map((r) => r.exercise);
}

/** The muscles exercises work, worked out to how often each is a main or a second muscle (for a routine's summary). */
export function musclesOf(exercises: readonly Exercise[]): { muscle: string; main: number; also: number }[] {
  const counts = new Map<string, { main: number; also: number }>();
  for (const e of exercises) {
    for (const m of e.primary) counts.set(m, { main: (counts.get(m)?.main ?? 0) + 1, also: counts.get(m)?.also ?? 0 });
    for (const m of e.secondary) counts.set(m, { main: counts.get(m)?.main ?? 0, also: (counts.get(m)?.also ?? 0) + 1 });
  }
  return [...counts].map(([muscle, c]) => ({ muscle, ...c })).sort((a, b) => b.main - a.main || b.also - a.also);
}
