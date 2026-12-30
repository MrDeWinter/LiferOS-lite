import type { PersonId } from '../../types/crm';
import { ATTRIBUTES, isSubKey, levelOf, subLabel, type SubKey } from '../temple/attributes';
import { addDays, dayKey } from '../temple/days';
import { latestEntries, numbersOf, xpOnDay, xpStreak } from '../temple/derive';
import { claimQuest, markVice, newTempleId, saveQuest, toggleHabit, undoQuestClaim } from '../temple/actions';
import { goalProgress, toggleStep } from '../temple/goals';
import { currentCleanRun, currentHabitStreak, isDone, isDue, logAt } from '../temple/habits';
import { MOODS } from '../temple/journal';
import { QUEST_REWARDS, TRACKS, questLine, questProgress, unitOf } from '../temple/quests';
import { QUEST_TRACKS, type ActivityKind, type QuestTrack, type TempleGoal, type TempleHabit, type TempleQuest, type TempleVice } from '../temple/record';
import { deleteItem, fetchJournalDay, templeState } from '../temple/store';
import { bmiOf, bmiWords } from '../temple/bodyStats';
import { energyOf } from '../temple/energy';
import { trainedDrains } from '../temple/body';
import { workoutsState } from '../training/workoutStore';
import { clockMinutes, countedWorkouts, type HealthDay } from '../temple/health';
import { bodyFacts, connectHealth, healthState } from '../temple/healthStore';
import { agentCalendarDays, calendarsOf, readCalendarDays } from '../temple/calendar';
// Plain JavaScript, shared with the server.
import { allows } from './areas.mjs';
import { Refused, clean, validDay, type ConnectorJob, type People } from './shared';
import { runTrainingTool } from './training';
import { runFoodTool } from './food';
import { runGamesTool } from './games';

/**
 * The Temple for AI apps (Settings → AI connections, area `temple`; the tools are described in tools/temple.mjs),
 * with the Temple's own rules: XP comes only from its fixed rules, so an agent suggests quests (the person accepts
 * them, in the Temple or on LiferCompanion) and records a claim, a habit or a goal's step only as the person's own
 * button would, when the person said they did it, marked as the agent's (`by`). The journal and the body are
 * private parts, read only when the person ticked them; without the body, health entries show as XP alone.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

/** At most this many suggestions wait for the person at a time. */
export const SUGGESTIONS_WAITING = 10;
const HEALTH_KINDS: ActivityKind[] = ['steps', 'workout', 'sleep', 'water'];
const REWARDS: number[] = QUEST_REWARDS.map((r) => r.xp);

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The Temple of the person this window is for, opened (TempleEverywhere connects it as the window opens). */
async function ready(personId: PersonId): Promise<void> {
  for (let waited = 0; templeState().status !== 'ready' && waited < 4000; waited += 100) await pause(100);
  const s = templeState();
  if (s.status !== 'ready') throw new Refused('LiferOS is still opening the Temple. Try again in a moment.');
  if (s.personId !== personId) throw new Refused('This LiferOS window has someone else’s Temple open.');
}

const level = (xp: number) => {
  const l = levelOf(xp);
  return { level: l.level, xp: Math.round(xp), toNextLevel: l.need - l.into };
};

// ---- Progress -------------------------------------------------------------------------------------------------

function overview(mayReadBody: boolean): Answer {
  const s = templeState();
  const today = dayKey();
  const numbers = numbersOf(s.days, s.totals);
  const weekXp = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => xpOnDay(s.days[addDays(today, -(from + i))])).reduce((a, b) => a + b, 0);
  const ranked = [...ATTRIBUTES].sort((a, b) => numbers.attributes[b.key] - numbers.attributes[a.key]);
  return {
    result: {
      today,
      character: { level: numbers.character.level, xp: numbers.total, toNextLevel: numbers.character.need - numbers.character.into },
      xpToday: xpOnDay(s.days[today]),
      xpLast7Days: weekXp(0, 6),
      xpThe7DaysBefore: weekXp(7, 13),
      streakDaysWithXp: xpStreak(s.days, today),
      strongest: ranked[0]!.label,
      weakest: ranked[ranked.length - 1]!.label,
      attributes: ATTRIBUTES.map((a) => ({
        key: a.key,
        name: a.label,
        about: a.about,
        ...level(numbers.attributes[a.key] ?? 0),
        xpToday: xpOnDay(s.days[today], a.key),
        parts: a.subs.map((sub) => ({ part: sub.key, name: sub.label, about: sub.about, ...level(numbers.subs[sub.key] ?? 0), ...(sub.counts ? { liferosCounts: sub.counts } : { liferosCounts: 'Only quests and habits.' }) })),
      })),
      rules: 'XP comes only from fixed rules for what was really done. A part’s XP in a day counts in full up to 150, half after that, 300 at most. Levels only go up.',
      latestXp: latestEntries(s.days, 20).map((l) => ({ ...entryWords(l.entry, mayReadBody), day: l.day, xp: l.xp, attribute: l.attribute })),
    },
    summary: `Read the Temple (level ${numbers.character.level})`,
  };
}

/** An entry as an agent reads it: health from the phone is only XP, unless this connection may read the body. */
function entryWords(entry: { kind: ActivityKind; label: string; amount?: number; by?: string }, mayReadBody: boolean) {
  const health = HEALTH_KINDS.includes(entry.kind);
  return {
    what: health && !mayReadBody ? 'Health from the phone' : entry.label,
    ...(entry.amount && !(health && !mayReadBody) ? { amount: entry.amount } : {}),
    ...(entry.by ? { recordedBy: entry.by } : {}),
  };
}

const AMOUNTS: Partial<Record<ActivityKind, string>> = {
  ritual: 'ritualMinutes',
  'focus-time': 'focusedWorkMinutes',
  'reading-time': 'readingMinutes',
  'learning-time': 'learningAppMinutes',
  words: 'wordsInPages',
  'journal-words': 'journalWords',
  cards: 'flashcards',
};
const COUNTS: Partial<Record<ActivityKind, string>> = {
  'deep-focus': 'deepFocusSessionsKeptClear',
  review: 'previewsAndReviews',
  'habit-done': 'habitsKept',
  'clean-day': 'cleanDays',
  'card-done': 'boardCardsFinished',
  'crm-stage': 'crmStagesReached',
  'crm-won': 'crmWins',
  'lead-converted': 'leadsTurnedIntoDeals',
  'puzzle-solved': 'puzzlesSolved',
  'quest-done': 'questsFinished',
  'goal-step': 'goalStepsDone',
  'goal-done': 'goalsReached',
};

function activity(args: Args, mayReadBody: boolean): Answer {
  const s = templeState();
  const today = dayKey();
  const count = Math.min(60, Math.max(1, Math.round(Number(args.days) || 14)));
  const days = Array.from({ length: count }, (_, i) => {
    const day = addDays(today, -i);
    const d = s.days[day];
    const did: Record<string, number> = {};
    for (const entry of Object.values(d?.entries ?? {})) {
      const amountKey = AMOUNTS[entry.kind];
      const countKey = COUNTS[entry.kind];
      if (amountKey) did[amountKey] = (did[amountKey] ?? 0) + (entry.amount ?? 0);
      else if (countKey) did[countKey] = (did[countKey] ?? 0) + 1;
      else if (mayReadBody && entry.kind === 'workout') did.workouts = (did.workouts ?? 0) + 1;
    }
    // Only what happened.
    for (const k of Object.keys(did)) if (!did[k]) delete did[k];
    return {
      day,
      xp: xpOnDay(d),
      byAttribute: Object.fromEntries(ATTRIBUTES.map((a) => [a.key, xpOnDay(d, a.key)]).filter(([, xp]) => (xp as number) > 0)),
      did,
    };
  });
  if (s.totals.closedThrough && addDays(today, -(count - 1)) <= s.totals.closedThrough) {
    return { result: { days, note: `Days up to ${s.totals.closedThrough} are folded into the totals: only their XP is kept, not day by day.` }, summary: `Read ${count} days of the Temple` };
  }
  return { result: { days }, summary: `Read ${count} days of the Temple` };
}

// ---- Quests ---------------------------------------------------------------------------------------------------

const quests = () => templeState().items.filter((i): i is TempleQuest => i.kind === 'quest');

function questOf(id: unknown): TempleQuest {
  const quest = quests().find((q) => q.id === clean(id, 120));
  if (!quest) throw new Refused('There’s no quest with that id. temple_list_quests lists them.');
  return quest;
}

function describeQuest(q: TempleQuest, today: string) {
  const p = questProgress(q, templeState().days, today);
  return {
    id: q.id,
    title: q.title,
    part: q.sub,
    partName: subLabel(q.sub),
    when: questLine(q).split(' · ')[0],
    counts: q.track,
    target: q.target,
    unit: unitOf(q, q.target),
    reward: q.xp,
    ...(q.suggested
      ? { state: 'suggested: waiting for the person to accept it', suggestedBy: q.suggested.by, ...(q.suggested.why ? { why: q.suggested.why } : {}) }
      : { state: p.done ? (q.repeat === 'none' ? 'finished' : `done this ${q.repeat}`) : p.late ? 'open, past its last day' : 'open', soFar: Math.min(p.count, q.target) }),
    ...(q.due ? { due: q.due } : {}),
    ...(q.goalId ? { goalId: q.goalId } : {}),
  };
}

function listQuests(args: Args): Answer {
  const today = dayKey();
  const weekAgo = addDays(today, -7);
  const list = quests()
    .filter((q) => args.withFinished || !(q.repeat === 'none' && q.doneAt && q.doneAt.slice(0, 10) < weekAgo))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((q) => describeQuest(q, today));
  return {
    result: {
      quests: list,
      tracks: TRACKS.map((t) => ({ track: t.value, counts: t.label, unit: t.unit[1] })),
      rewards: QUEST_REWARDS.map((r) => ({ xp: r.xp, size: r.label })),
    },
    summary: `Listed ${list.length} quest${list.length === 1 ? '' : 's'}`,
  };
}

function questFields(args: Args, base: Partial<TempleQuest>): Partial<TempleQuest> {
  const out: Partial<TempleQuest> = {};
  if (args.title !== undefined) {
    const title = clean(args.title, 120);
    if (!title) throw new Refused('A quest needs a title.');
    out.title = title;
  }
  if (args.part !== undefined) {
    const part = clean(args.part, 60);
    if (!isSubKey(part)) throw new Refused(`There’s no part called ${part}. temple_overview lists them (e.g. vitality.conditioning).`);
    out.sub = part as SubKey;
  }
  if (args.track !== undefined) {
    const track = clean(args.track, 40);
    if (!QUEST_TRACKS.includes(track as QuestTrack)) throw new Refused(`A quest counts one of: ${QUEST_TRACKS.join(', ')}.`);
    out.track = track as QuestTrack;
  }
  if (args.target !== undefined) out.target = Math.min(100_000, Math.max(1, Math.round(Number(args.target) || 1)));
  if (args.repeat !== undefined) {
    if (!['none', 'week', 'month'].includes(String(args.repeat))) throw new Refused('repeat is none, week or month.');
    out.repeat = args.repeat as TempleQuest['repeat'];
  }
  if (args.reward !== undefined) {
    const xp = Math.round(Number(args.reward));
    if (!REWARDS.includes(xp)) throw new Refused(`A quest’s reward is one of ${REWARDS.join(', ')} XP.`);
    out.xp = xp;
  }
  if (args.due !== undefined) {
    if (args.due === '' || args.due === null) out.due = undefined;
    else {
      const due = validDay(args.due);
      if (!due) throw new Refused('due is a date written YYYY-MM-DD.');
      out.due = due;
    }
  }
  if (args.goalId !== undefined) {
    const goalId = clean(args.goalId, 120);
    if (goalId && !templeState().items.some((i) => i.kind === 'goal' && i.id === goalId)) throw new Refused('There’s no goal with that id. temple_list_goals lists them.');
    out.goalId = goalId || undefined;
  }
  const repeatNow = out.repeat ?? base.repeat;
  if (repeatNow && repeatNow !== 'none') out.due = undefined;
  return out;
}

function suggestQuest(args: Args, agent: string): Answer {
  const waiting = quests().filter((q) => q.suggested);
  if (waiting.length >= SUGGESTIONS_WAITING) throw new Refused(`${SUGGESTIONS_WAITING} suggestions are already waiting for the person. Let them answer those first, or take one back (temple_remove_quest).`);
  const fields = questFields(args, {});
  if (!fields.title || !fields.sub || !fields.track || !fields.xp || !fields.repeat) throw new Refused('A suggestion needs a title, part, track, target, repeat and reward.');
  const today = dayKey();
  const same = quests().find((q) => q.title.toLowerCase() === fields.title!.toLowerCase() && !(q.repeat === 'none' && questProgress(q, templeState().days, today).done));
  if (same) throw new Refused(`The person already has “${same.title}”${same.suggested ? ' waiting as a suggestion' : ''}.`);
  const why = clean(args.why, 400);
  if (!why) throw new Refused('Say why it fits (why): the person reads it before deciding.');
  const at = new Date().toISOString();
  const quest: TempleQuest = {
    kind: 'quest',
    id: newTempleId('quest'),
    title: fields.title,
    sub: fields.sub,
    xp: fields.xp,
    target: fields.target ?? 1,
    repeat: fields.repeat,
    track: fields.track,
    ...(fields.due ? { due: fields.due } : {}),
    ...(fields.goalId ? { goalId: fields.goalId } : {}),
    createdAt: at,
    suggested: { by: agent, why, at },
  };
  saveQuest(quest);
  return { result: { suggested: true, quest: describeQuest(quest, today), message: 'It waits for the person’s Accept or Not now, in the Temple and on their phone.' }, summary: `Suggested the quest “${quest.title}”` };
}

function updateQuest(args: Args): Answer {
  const quest = questOf(args.id);
  const fields = questFields(args, quest);
  if (!quest.suggested) {
    const theirs = (['sub', 'track', 'target', 'repeat', 'xp'] as const).filter((k) => fields[k] !== undefined && fields[k] !== quest[k]);
    if (theirs.length) throw new Refused('The person accepted this quest: its part, what it counts, its target, repeat and reward are theirs to change. Suggest a new one instead.');
  }
  const why = args.why !== undefined && quest.suggested ? clean(args.why, 400) : undefined;
  const next: TempleQuest = { ...quest, ...fields, ...(quest.suggested && why ? { suggested: { ...quest.suggested, why } } : {}) };
  if (!next.due) delete next.due;
  if (!next.goalId) delete next.goalId;
  saveQuest(next);
  return { result: { quest: describeQuest(next, dayKey()) }, summary: `Changed the quest “${next.title}”` };
}

function saidOf(args: Args): string {
  const said = clean(args.said, 400);
  if (said.length < 3) throw new Refused('Only when the person told you they did it: put what they said in said.');
  return said;
}

function claim(args: Args, agent: string): Answer {
  const quest = questOf(args.id);
  saidOf(args);
  if (quest.suggested) throw new Refused('That quest is still a suggestion: the person accepts it first.');
  if (args.undo === true) {
    if (!undoQuestClaim(quest)) throw new Refused('Nothing was claimed on it today.');
    return { result: { undone: true, quest: describeQuest(quest, dayKey()) }, summary: `Took back today’s claim on “${quest.title}”` };
  }
  if (quest.track !== 'claim') throw new Refused('LiferOS counts that quest by itself from what the person does; it can’t be claimed.');
  const today = dayKey();
  const before = questProgress(quest, templeState().days, today);
  if (before.done) throw new Refused(quest.repeat === 'none' ? 'That quest is already finished.' : `That quest is already done this ${quest.repeat}.`);
  claimQuest(quest, new Date().toISOString(), agent);
  const now = questProgress(quests().find((q) => q.id === quest.id) ?? quest, templeState().days, today);
  return {
    result: { counted: true, soFar: Math.min(now.count, quest.target), target: quest.target, finished: now.done, ...(now.done ? { xp: quest.xp, part: subLabel(quest.sub) } : {}) },
    summary: now.done ? `Claimed “${quest.title}” for the person (+${quest.xp} XP)` : `Counted one toward “${quest.title}” (${now.count} of ${quest.target})`,
  };
}

function removeQuest(args: Args, job: ConnectorJob): Answer {
  const quest = questOf(args.id);
  const access = job.connection.access;
  if (quest.suggested ? !allows(access, 'temple', 'quests.create') : !allows(access, 'temple', 'quests.delete')) {
    throw new Refused(quest.suggested ? 'This connection may not suggest quests, so it can’t take suggestions back either.' : 'This connection may not delete quests the person accepted.');
  }
  deleteItem(quest.id);
  return { result: { removed: true }, summary: quest.suggested ? `Took back the suggestion “${quest.title}”` : `Deleted the quest “${quest.title}”` };
}

// ---- Goals ----------------------------------------------------------------------------------------------------

const goals = () => templeState().items.filter((i): i is TempleGoal => i.kind === 'goal');

function listGoals(args: Args): Answer {
  const today = dayKey();
  const list = goals()
    .filter((g) => args.withFinished || g.status === 'active')
    .map((g) => {
      const p = goalProgress(g, quests(), templeState().days, today);
      return {
        id: g.id,
        title: g.title,
        why: g.why,
        ...(g.by ? { by: g.by, daysLeft: p.daysLeft } : {}),
        part: g.sub,
        partName: subLabel(g.sub),
        state: g.status === 'done' ? 'reached' : g.status === 'dropped' ? 'put aside' : 'working on it',
        alongPercent: Math.round(p.share * 100),
        steps: g.steps.map((st) => ({ id: st.id, text: st.text, done: Boolean(st.doneAt) })),
        quests: p.quests.map((l) => ({ id: l.quest.id, title: l.quest.title, done: l.progress.done })),
      };
    });
  return { result: { goals: list }, summary: `Listed ${list.length} goal${list.length === 1 ? '' : 's'}` };
}

function tickStep(args: Args, agent: string): Answer {
  saidOf(args);
  const goal = goals().find((g) => g.id === clean(args.goalId, 120));
  const step = goal?.steps.find((st) => st.id === clean(args.stepId, 120));
  if (!goal || !step) throw new Refused('There’s no such goal or step. temple_list_goals lists them.');
  if (goal.status !== 'active') throw new Refused('That goal is reached or put aside.');
  const done = args.done !== false;
  if (Boolean(step.doneAt) !== done) toggleStep(goal, step.id, agent);
  return { result: { goal: goal.title, step: step.text, done }, summary: `${done ? 'Ticked' : 'Unticked'} “${step.text}” (${goal.title})` };
}

// ---- Habits ---------------------------------------------------------------------------------------------------

function listHabits(): Answer {
  const s = templeState();
  const today = dayKey();
  const yesterday = addDays(today, -1);
  const NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const habits = s.items
    .filter((i): i is TempleHabit => i.kind === 'habit')
    .map((h) => ({
      id: h.id,
      title: h.title,
      partName: subLabel(h.sub),
      dueOn: h.days.length === 7 ? 'every day' : h.days.map((d) => NAMES[d]).join(', '),
      today: isDue(h, today) ? (isDone(h, today) ? 'kept' : 'not yet') : 'not due',
      yesterday: isDue(h, yesterday) ? (isDone(h, yesterday) ? 'kept' : 'missed') : 'not due',
      streak: currentHabitStreak(h, today),
      best: h.best,
      last14Days: Array.from({ length: 14 }, (_, i) => addDays(today, -13 + i)).map((d) => (!isDue(h, d) ? '-' : isDone(h, d) ? '✓' : '✗')).join(''),
    }));
  const words: Record<string, string> = { c: 'clean', s: 'slipped', '.': 'not said' };
  const avoid = s.items
    .filter((i): i is TempleVice => i.kind === 'vice')
    .map((v) => ({ id: v.id, title: v.title, today: words[logAt(v.log, today)] ?? 'not said', yesterday: words[logAt(v.log, yesterday)] ?? 'not said', cleanRun: currentCleanRun(v, today), best: v.best }));
  return { result: { habits, thingsToAvoid: avoid, note: 'last14Days: ✓ kept, ✗ not, - not due; oldest first.' }, summary: `Listed ${habits.length} habits and ${avoid.length} things to avoid` };
}

function markHabit(args: Args, agent: string): Answer {
  saidOf(args);
  const today = dayKey();
  const day = args.day === 'yesterday' ? addDays(today, -1) : today;
  const id = clean(args.id, 120);
  const item = templeState().items.find((i) => (i.kind === 'habit' || i.kind === 'vice') && i.id === id) as TempleHabit | TempleVice | undefined;
  if (!item) throw new Refused('There’s no habit or thing to avoid with that id. temple_list_habits lists them.');
  if (item.kind === 'habit') {
    if (typeof args.done !== 'boolean') throw new Refused('For a habit, say done: true (kept) or false.');
    if (args.done && !isDue(item, day)) throw new Refused(`“${item.title}” isn’t due ${args.day === 'yesterday' ? 'yesterday' : 'today'}.`);
    if (isDone(item, day) !== args.done) toggleHabit(item, day, agent);
    const now = templeState().items.find((i): i is TempleHabit => i.kind === 'habit' && i.id === item.id) ?? item;
    return { result: { habit: item.title, day, kept: args.done, streak: currentHabitStreak(now, today) }, summary: `${args.done ? 'Ticked' : 'Unticked'} “${item.title}” for ${day === today ? 'today' : 'yesterday'}` };
  }
  const mark = args.mark === 'clean' ? 'c' : args.mark === 'slipped' ? 's' : args.mark === 'unsaid' ? '.' : null;
  if (!mark) throw new Refused('For a thing to avoid, say mark: clean, slipped or unsaid.');
  if (logAt(item.log, day) !== mark) markVice(item, day, mark, agent);
  return { result: { thingToAvoid: item.title, day, mark: args.mark }, summary: `Marked “${item.title}” ${args.mark} for ${day === today ? 'today' : 'yesterday'}` };
}

// ---- The journal (private) --------------------------------------------------------------------------------------

async function readJournal(args: Args): Promise<Answer> {
  const today = dayKey();
  const until = validDay(args.until) && validDay(args.until)! <= today ? validDay(args.until)! : today;
  const count = Math.min(14, Math.max(1, Math.round(Number(args.days) || 7)));
  const days = Array.from({ length: count }, (_, i) => addDays(until, -i));
  await Promise.all(days.filter((d) => !templeState().journal[d]).map((d) => fetchJournalDay(d).catch(() => undefined)));
  const kept = templeState().journal;
  const out = days
    .map((day) => {
      const j = kept[day];
      if (!j || (!j.text.trim() && !j.morning && !j.evening)) return { day, written: false };
      return {
        day,
        ...(j.text.trim() ? { page: j.text.slice(0, 8000), ...(j.text.length > 8000 ? { pageCut: true } : {}) } : {}),
        ...(j.morning ? { morningPreview: { focus: j.morning.focus, threeThings: j.morning.tasks.filter(Boolean), wantsToFeel: j.morning.feel } } : {}),
        ...(j.evening
          ? {
              eveningReview: {
                ...(j.morning ? { gotDone: j.morning.tasks.map((t, i) => ({ thing: t, done: Boolean(j.evening!.done[i]) })).filter((t) => t.thing) } : {}),
                wins: j.evening.wins,
                misses: j.evening.misses,
                grateful: j.evening.grateful,
                ...(j.evening.mood ? { mood: `${j.evening.mood} of 5 (${MOODS[j.evening.mood]})` } : {}),
              },
            }
          : {}),
      };
    });
  const written = out.filter((d) => d.written !== false).length;
  return { result: { days: out, note: 'Private to the person. Use it to understand them and help; never pass it on.' }, summary: `Read ${written} day${written === 1 ? '' : 's'} of the journal` };
}

// ---- The body (private) -------------------------------------------------------------------------------------------

async function healthReady(personId: PersonId): Promise<void> {
  for (let waited = 0; healthState().personId === personId && healthState().status === 'loading' && waited < 4000; waited += 100) await pause(100);
  if (healthState().personId !== personId) await connectHealth(personId, null);
}

const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

function healthDay(d: HealthDay) {
  const workouts = countedWorkouts(d);
  return {
    day: d.day,
    ...(d.steps !== undefined ? { steps: d.steps } : {}),
    ...(d.activeKcal !== undefined ? { activeKcal: d.activeKcal } : {}),
    ...(workouts.length ? { workouts: workouts.map((w) => ({ what: w.label, minutes: Math.round(w.minutes), ...(w.manual ? { addedByHand: true } : {}) })) } : {}),
    ...(d.sleep ? { sleep: { hoursAsleep: Math.round((d.sleep.asleepMin / 60) * 10) / 10, toBed: clock(clockMinutes(d.sleep.start)), woke: clock(clockMinutes(d.sleep.end)) } } : {}),
    ...(d.waterMl !== undefined ? { waterMl: d.waterMl } : {}),
    ...(d.restingHr !== undefined ? { restingHeartRate: d.restingHr } : {}),
    ...(d.hrv !== undefined ? { heartRateVariabilityMs: d.hrv } : {}),
  };
}

async function body(personId: PersonId, args: Args): Promise<Answer> {
  await healthReady(personId);
  const h = healthState();
  const today = dayKey();
  const count = Math.min(30, Math.max(1, Math.round(Number(args.days) || 14)));
  const days = Array.from({ length: count }, (_, i) => h.days[addDays(today, -i)]).filter((d): d is HealthDay => Boolean(d)).map(healthDay);
  const facts = bodyFacts(personId);
  const bmi = bmiOf(facts);
  const w = workoutsState();
  const energy = energyOf(h.days, today, new Date(), w.personId === personId ? trainedDrains(w.workouts, facts, today) : []);
  return {
    result: {
      days,
      ...(days.length ? {} : { note: 'Nothing from the phone in these days: LiferCompanion sends Health Connect’s data once it’s connected (the Temple → Body on the phone).' }),
      energy: energy.morning === null ? { note: 'Not enough to go on today (it needs last night’s sleep or heart data).' } : { thisMorning: energy.morning, now: energy.now, words: energy.label, reasons: energy.reasons.map((r) => r.text), notAMedicalMeasure: true },
      ...(facts.heightCm ? { heightCm: facts.heightCm } : {}),
      ...(facts.weightKg ? { weightKg: facts.weightKg } : {}),
      ...(bmi !== null ? { bmi, bmiMeans: `${bmiWords(bmi)} (the WHO’s ranges; a rough guide that doesn’t tell muscle from fat)` } : {}),
    },
    summary: `Read ${days.length} day${days.length === 1 ? '' : 's'} of the body`,
  };
}

// ---- The calendar (private) ----------------------------------------------------------------------------------------

async function calendar(personId: PersonId): Promise<Answer> {
  const calendars = calendarsOf(personId);
  if (!calendars.length) return { result: { events: [], note: 'They haven’t added a calendar to the Temple (Settings → The Temple → Calendar).' }, summary: 'Read the calendar (none added)' };
  const { from, to } = agentCalendarDays();
  const read = await readCalendarDays(calendars, from, to);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return {
    result: { from, to, timeZone, events: read.events, ...(read.problems.length ? { couldNotRead: read.problems } : {}) },
    summary: `Read the calendar (${read.events.length} event${read.events.length === 1 ? '' : 's'})`,
  };
}

/** Runs one of the Temple's tools (its rights are checked by the caller, mayUse). */
export async function runTempleTool(personId: PersonId, _people: People, job: ConnectorJob): Promise<Answer> {
  const args = job.args ?? {};
  const agent = clean(job.agent?.name, 80) || 'An agent';
  const mayReadBody = allows(job.connection.access, 'temple', 'body.read');
  await ready(personId);
  // Training's tools (connector/training.ts).
  const training = await runTrainingTool(personId, job, agent);
  if (training) return training;
  // The food log's tools (connector/food.ts).
  const fed = await runFoodTool(personId, job, agent);
  if (fed) return fed;
  // The Academy's games (connector/games.ts).
  const played = await runGamesTool(personId, job, agent);
  if (played) return played;
  switch (job.tool) {
    case 'temple_overview':
      return overview(mayReadBody);
    case 'temple_activity':
      return activity(args, mayReadBody);
    case 'temple_list_quests':
      return listQuests(args);
    case 'temple_suggest_quest':
      return suggestQuest(args, agent);
    case 'temple_update_quest':
      return updateQuest(args);
    case 'temple_claim_quest':
      return claim(args, agent);
    case 'temple_remove_quest':
      return removeQuest(args, job);
    case 'temple_list_goals':
      return listGoals(args);
    case 'temple_tick_goal_step':
      return tickStep(args, agent);
    case 'temple_list_habits':
      return listHabits();
    case 'temple_mark_habit':
      return markHabit(args, agent);
    case 'temple_read_journal':
      return readJournal(args);
    case 'temple_body':
      return body(personId, args);
    case 'temple_calendar':
      return calendar(personId);
    default:
      throw new Refused(`LiferOS doesn’t know ${job.tool}.`);
  }
}
