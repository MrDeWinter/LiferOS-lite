import { startOfWeek } from '../region';
import { ATTRIBUTES, attributeOfSub, levelOf, subLabel, type AttributeKey, type SubKey } from '../temple/attributes';
import { addDays, dateOf, dayKey } from '../temple/days';
import { latestEntries, numbersOf, xpOnDay, xpStreak } from '../temple/derive';
import { entryTime } from '../temple/entryTime';
import { learningDayInReach, recordLearning } from '../temple/learning';
import { currentCleanRun, currentHabitStreak, isDone, isDue, logAt } from '../temple/habits';
import { acceptQuest, claimQuest, dismissQuest, markVice, toggleHabit, undoQuestClaim } from '../temple/actions';
import { goalProgress, toggleStep } from '../temple/goals';
import { addJournalWords, countWords, JOURNAL_PROMPTS, journalOf, saveEvening, saveMorning, writeJournal } from '../temple/journal';
import { questLine, questProgress, unitOf } from '../temple/quests';
import { recordRitualDone, type Feel } from '../temple/ritual';
import { manualInReach, recordReading, type ReadingWhere } from '../temple/reading';
import { JOURNAL_MAX_CHARS, type BreathPattern, type EveningReview, type MorningPreview, type RitualStyle, type TempleGoal, type TempleHabit, type TempleQuest, type TempleRitual, type TempleVice, type TempleTraining } from '../temple/record';
import { dayOf, fetchJournalDay, templeState } from '../temple/store';
import type { CompanionJob } from './answers';
import { HEALTH_KINDS } from '../temple/health';
import { bodyView, type BodyView } from '../temple/body';
import { workoutsState } from '../training/workoutStore';
import { targetBestWords, targetWords, trainingDay, type TrainingDayLine } from '../training/progress';
import { bodyItem, connectHealth, healthState, saveBody, saveHealthDays, type BodyPatch } from '../temple/healthStore';
import { calendarsOf, eventWhen, eventsOnDay, readCalendarDays } from '../temple/calendar';

/**
 * The Temple on LiferCompanion: what its Overview, Journal and Goals show, and the changes made there, through
 * the same steps as the Temple's own buttons. Every change can be sent twice without counting twice (a phone that
 * couldn't reach LiferOS sends what it kept when it can): habits, days without the thing to avoid and goal steps
 * are set to a state, a quest's claim and a ritual carry the phone's own name for them, and a journal page is
 * written over only when nothing changed it since the phone read it.
 */

export interface LevelView {
  level: number;
  into: number;
  need: number;
}

export interface TempleView {
  day: string;
  character: LevelView;
  xpToday: number;
  xpWeek: number;
  streak: number;
  questsDone30: number;
  attributes: (LevelView & { key: AttributeKey; label: string; about: string; xpToday: number; subs: (LevelView & { key: SubKey; label: string; about: string; counts: string | null; later?: string })[] })[];
  habits: { id: string; title: string; attribute: AttributeKey; part: string; today: { due: boolean; done: boolean }; yesterday: { due: boolean; done: boolean }; streak: number; best: number }[];
  vices: { id: string; title: string; today: 'c' | 's' | '.'; yesterday: 'c' | 's' | '.'; run: number; best: number }[];
  quests: { id: string; title: string; line: string; attribute: AttributeKey; xp: number; count: number; target: number; unit: string; repeat: TempleQuest['repeat']; done: boolean; late: boolean; claim: boolean; claimedToday: boolean; due?: string; goalId?: string; suggested?: { by: string; why?: string } }[];
  goals: { id: string; title: string; why: string; by?: string; daysLeft: number | null; attribute: AttributeKey; status: TempleGoal['status']; share: number; steps: { id: string; text: string; done: boolean }[]; quests: string[]; target?: string }[];
  latest: { key: string; label: string; day: string; at: string; time: string; xp: number; attribute: AttributeKey | null }[];
  rituals: { id: string; title: string; style: RitualStyle; minutes: number; pattern: BreathPattern; interval: number; link?: string }[];
  journal: { written: boolean; morning: boolean; evening: boolean; words: number };
}

export interface JournalView {
  day: string;
  today: string;
  text: string;
  /** What the phone's next save says it started from (written over only if nothing changed it since). */
  updatedAt: string;
  morning: MorningPreview | null;
  evening: EveningReview | null;
  /** Words written in the journal today, on every device. */
  wordsToday: number;
  /** The last two weeks: which days have a page, a preview or a review. */
  recent: { day: string; written: boolean; morning: boolean; evening: boolean }[];
  prompts: string[];
  maxChars: number;
  /** What's on that day in the person's calendars (Settings → The Temple → Calendar), for the preview and review. */
  calendar: { has: boolean; events: { when: string; title: string; calendar: string }[] };
  /** That day's workouts recorded in LiferOS, for the evening review (training/progress.ts trainingDay). */
  training: TrainingDayLine[];
}

const view = ({ level, into, need }: LevelView): LevelView => ({ level, into, need });
const attributeOf = (sub: SubKey) => attributeOfSub(sub);

export function templeView(): TempleView {
  const s = templeState();
  const today = dayKey();
  const yesterday = addDays(today, -1);
  const numbers = numbersOf(s.days, s.totals);
  const day = dayOf(today);
  const weekFrom = dayKey(startOfWeek(dateOf(today)));
  let xpWeek = 0;
  for (let d = weekFrom; d <= today; d = addDays(d, 1)) xpWeek += xpOnDay(s.days[d]);
  const monthAgo = addDays(today, -29);
  let questsDone30 = 0;
  for (const d of Object.values(s.days)) if (d.day >= monthAgo) for (const e of Object.values(d.entries)) if (e.kind === 'quest-done') questsDone30 += 1;
  const quests = s.items.filter((i): i is TempleQuest => i.kind === 'quest');
  const unit = s.items.find((i): i is TempleTraining => i.kind === 'training')?.unit ?? 'kg';
  const todaysEntries = Object.values(day.entries);
  const journal = s.journal[today];
  return {
    day: today,
    character: view(numbers.character),
    xpToday: xpOnDay(day),
    xpWeek,
    streak: xpStreak(s.days, today),
    questsDone30,
    attributes: ATTRIBUTES.map((a) => ({
      key: a.key,
      label: a.label,
      about: a.about,
      ...view(levelOf(numbers.attributes[a.key] ?? 0)),
      xpToday: xpOnDay(day, a.key),
      subs: a.subs.map((sub) => ({ key: sub.key, label: sub.label, about: sub.about, counts: sub.counts, ...(sub.later ? { later: sub.later } : {}), ...view(levelOf(numbers.subs[sub.key] ?? 0)) })),
    })),
    habits: s.items
      .filter((i): i is TempleHabit => i.kind === 'habit')
      .map((h) => ({
        id: h.id,
        title: h.title,
        attribute: attributeOf(h.sub),
        part: subLabel(h.sub),
        today: { due: isDue(h, today), done: isDone(h, today) },
        yesterday: { due: isDue(h, yesterday), done: isDone(h, yesterday) },
        streak: currentHabitStreak(h, today),
        best: h.best,
      })),
    vices: s.items
      .filter((i): i is TempleVice => i.kind === 'vice')
      .map((v) => ({ id: v.id, title: v.title, today: mark(logAt(v.log, today)), yesterday: mark(logAt(v.log, yesterday)), run: currentCleanRun(v, today), best: v.best })),
    quests: quests
      .map((q) => {
        const p = questProgress(q, s.days, today);
        return {
          id: q.id,
          title: q.title,
          line: questLine(q),
          attribute: attributeOf(q.sub),
          xp: q.xp,
          count: p.count,
          target: p.target,
          unit: unitOf(q, p.target),
          repeat: q.repeat,
          done: p.done,
          late: p.late,
          claim: q.track === 'claim',
          claimedToday: todaysEntries.some((e) => e.kind === 'quest-step' && e.ref === q.id),
          ...(q.due ? { due: q.due } : {}),
          ...(q.goalId ? { goalId: q.goalId } : {}),
          ...(q.suggested ? { suggested: { by: q.suggested.by, ...(q.suggested.why ? { why: q.suggested.why } : {}) } } : {}),
        };
      })
      // One-off quests finished more than a week ago are behind the person.
      .filter((q) => !(q.done && quests.find((x) => x.id === q.id)?.repeat === 'none' && (quests.find((x) => x.id === q.id)?.doneAt ?? today) < addDays(today, -7))),
    goals: s.items
      .filter((i): i is TempleGoal => i.kind === 'goal' && i.status !== 'dropped')
      .map((g) => {
        const p = goalProgress(g, quests, s.days, today);
        return {
          id: g.id,
          title: g.title,
          why: g.why,
          ...(g.by ? { by: g.by } : {}),
          daysLeft: p.daysLeft,
          attribute: attributeOf(g.sub),
          status: g.status,
          share: p.share,
          steps: g.steps.map((st) => ({ id: st.id, text: st.text, done: Boolean(st.doneAt) })),
          quests: p.quests.map((l) => l.quest.id),
          // Reached by itself by a workout: what, and the closest so far (training/progress.ts).
          ...(g.target ? { target: [targetWords(g.target, unit), targetBestWords(g.target, workoutsState().workouts, unit)].filter(Boolean).join(" · ") } : {}),
        };
      }),
    latest: latestEntries(s.days, 12).map((l) => ({ key: l.key, label: l.entry.label, day: l.day, at: l.entry.at, time: entryTime(l.entry, l.day), xp: l.xp, attribute: l.attribute })),
    rituals: s.items
      .filter((i): i is TempleRitual => i.kind === 'ritual')
      .map((r) => ({ id: r.id, title: r.title, style: r.style, minutes: r.minutes, pattern: r.pattern, interval: r.interval ?? 0, ...(r.link ? { link: r.link } : {}) })),
    journal: { written: Boolean(journal?.text.trim()), morning: Boolean(journal?.morning), evening: Boolean(journal?.evening), words: wordsToday() },
  };
}

const mark = (m: string): 'c' | 's' | '.' => (m === 'c' || m === 's' ? m : '.');

function wordsToday(): number {
  let n = 0;
  for (const e of Object.values(dayOf(dayKey()).entries)) if (e.kind === 'journal-words') n += e.amount ?? 0;
  return n;
}

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** The journal day as the phone shows it (an older day is read from where the Temple keeps it first). */
async function journalView(day: string): Promise<JournalView> {
  const today = dayKey();
  if (!templeState().journal[day]) await fetchJournalDay(day);
  const j = journalOf(day);
  const kept = templeState().journal;
  return {
    day,
    today,
    text: j.text,
    updatedAt: j.updatedAt ?? '',
    morning: j.morning ?? null,
    evening: j.evening ?? null,
    wordsToday: wordsToday(),
    recent: Array.from({ length: 14 }, (_, i) => {
      const d = addDays(today, -i);
      const k = kept[d];
      return { day: d, written: Boolean(k?.text.trim()), morning: Boolean(k?.morning), evening: Boolean(k?.evening) };
    }),
    prompts: JOURNAL_PROMPTS,
    maxChars: JOURNAL_MAX_CHARS,
    calendar: await dayCalendar(day),
    training: workoutsState().personId === templeState().personId ? trainingDay(workoutsState().workouts, day, templeState().items.find((i): i is TempleTraining => i.kind === 'training')?.unit ?? 'kg') : [],
  };
}

/** A day's events for the phone, given four seconds at most (the phone waits for the whole answer). */
async function dayCalendar(day: string): Promise<JournalView['calendar']> {
  const personId = templeState().personId;
  const calendars = personId ? calendarsOf(personId) : [];
  if (!calendars.length) return { has: false, events: [] };
  const read = await Promise.race([readCalendarDays(calendars, day, day), new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000))]);
  const events = read ? eventsOnDay(read.events, day) : [];
  return { has: true, events: events.slice(0, 20).map((e) => ({ when: eventWhen(e), title: e.title, calendar: e.calendar })) };
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/**
 * A short fingerprint of a page's text (FNV-1a over its UTF-16 code units, as the phone works it out: TempleData.kt
 * textHash), so a save can say which text it started from without sending it again.
 */
export function textHash(value: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}
/**
 * A person's photo for the phone: its fingerprint always, the photo itself only when the phone said it has another
 * (it keeps the one it has), so a minute's Today doesn't carry 10 KB each time.
 */
export function pictureFor(picture: string | undefined, has: unknown): { pictureId: string; picture?: string } {
  if (!picture) return { pictureId: '' };
  const pictureId = textHash(picture);
  return has === pictureId ? { pictureId } : { pictureId, picture };
}

const STYLES: RitualStyle[] = ['meditation', 'breathwork', 'stillness'];
const FEELS: Feel[] = ['calmer', 'same', 'tense'];

/** One of the Temple's questions or changes from the phone. */
export async function answerTemple(job: CompanionJob): Promise<unknown> {
  const a = job.args;
  const s = templeState();
  const today = dayKey();
  switch (job.op) {
    case 'overview':
      return { temple: templeView() };
    case 'vice': {
      const vice = s.items.find((i): i is TempleVice => i.kind === 'vice' && i.id === a.id);
      if (!vice) throw new Error('That isn’t in your Temple any more.');
      const day = a.day === addDays(today, -1) ? (a.day as string) : today;
      const want = a.mark === 'c' || a.mark === 's' ? a.mark : '.';
      if (mark(logAt(vice.log, day)) !== want) markVice(vice, day, want);
      return { temple: templeView() };
    }
    case 'habit-set': {
      const habit = s.items.find((i): i is TempleHabit => i.kind === 'habit' && i.id === a.id);
      if (!habit) throw new Error('That habit isn’t in your Temple any more.');
      const day = a.day === addDays(today, -1) ? (a.day as string) : today;
      if (isDone(habit, day) !== (a.done === true)) toggleHabit(habit, day);
      return { temple: templeView() };
    }
    case 'quest-claim': {
      const quest = s.items.find((i): i is TempleQuest => i.kind === 'quest' && i.id === a.id);
      if (!quest) throw new Error('That quest isn’t in your Temple any more.');
      if (quest.track !== 'claim') throw new Error('LiferOS counts that quest by itself.');
      const at = typeof a.at === 'string' && !Number.isNaN(Date.parse(a.at)) ? new Date(a.at).toISOString() : new Date().toISOString();
      claimQuest(quest, at);
      return { temple: templeView() };
    }
    case 'quest-accept':
    case 'quest-dismiss': {
      // A suggestion answered twice (the phone sends again what it kept) is answered once: the second finds none.
      const quest = s.items.find((i): i is TempleQuest => i.kind === 'quest' && i.id === a.id);
      if (quest?.suggested) (job.op === 'quest-accept' ? acceptQuest : dismissQuest)(quest);
      return { temple: templeView() };
    }
    case 'quest-undo': {
      const quest = s.items.find((i): i is TempleQuest => i.kind === 'quest' && i.id === a.id);
      if (!quest) throw new Error('That quest isn’t in your Temple any more.');
      undoQuestClaim(quest);
      return { temple: templeView() };
    }
    case 'goal-step': {
      const goal = s.items.find((i): i is TempleGoal => i.kind === 'goal' && i.id === a.goal);
      const step = goal?.steps.find((st) => st.id === a.step);
      if (!goal || !step) throw new Error('That step isn’t in your Temple any more.');
      if (goal.status !== 'active') throw new Error('That goal is finished or put aside.');
      if (Boolean(step.doneAt) !== (a.done === true)) toggleStep(goal, step.id);
      return { temple: templeView() };
    }
    case 'ritual': {
      const id = text(a.id, 60).replace(/[^A-Za-z0-9_-]/g, '');
      const startedAt = Number(a.startedAt);
      const finishedAt = Number(a.finishedAt);
      const minutes = Math.floor(Number(a.minutes));
      if (!id || !Number.isFinite(startedAt) || !Number.isFinite(finishedAt) || finishedAt < startedAt) throw new Error('That ritual didn’t come through whole.');
      // It can't have lasted longer than it ran.
      const ran = Math.floor((finishedAt - startedAt) / 60_000);
      const style = STYLES.includes(a.style as RitualStyle) ? (a.style as RitualStyle) : 'meditation';
      const counted = recordRitualDone({
        key: `ritual-phone-${id}`,
        title: text(a.title, 80),
        style,
        minutes: Math.max(0, Math.min(minutes, ran, 180)),
        startedAt,
        finishedAt,
        feel: FEELS.includes(a.feel as Feel) ? (a.feel as Feel) : undefined,
      });
      return { temple: templeView(), counted };
    }
    case 'reading': {
      // A reading session from the phone: on the phone (the stretches a reading app was in front) or on another device.
      const id = text(a.id, 60).replace(/[^A-Za-z0-9_-]/g, '');
      const startedAt = Number(a.startedAt);
      const finishedAt = Number(a.finishedAt);
      if (!id || !Number.isFinite(startedAt) || !Number.isFinite(finishedAt) || finishedAt < startedAt || finishedAt > Date.now() + 5 * 60_000) throw new Error('That reading session didn’t come through whole.');
      const manual = a.manual === true;
      // Added by hand: only within the last week, and never as more than the session's own cap.
      if (manual && !manualInReach(startedAt)) throw new Error('Reading can be added by hand for the last 7 days only.');
      const where: ReadingWhere = manual || a.where === 'other' ? 'other' : 'phone';
      const spans = (Array.isArray(a.spans) ? a.spans : [])
        .slice(0, 2000)
        .map((p) => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] : [NaN, NaN]) as [number, number])
        .filter(([from, to]) => Number.isFinite(from) && Number.isFinite(to) && to > from);
      const counted = recordReading(`reading:phone-${id}`, { id, title: text(a.title, 120), where, startedAt, finishedAt, pausedMs: Math.max(0, Number(a.pausedMs) || 0), spans: manual ? [] : spans, manual });
      return { temple: templeView(), reading: counted };
    }
    case 'learning': {
      // A day of time in learning apps on the phone (Duolingo and others): the stretches only, never which apps.
      const day = typeof a.day === 'string' ? a.day : '';
      if (!learningDayInReach(day, today)) throw new Error('Learning time can be sent for the last 7 days only.');
      const spans = (Array.isArray(a.spans) ? a.spans : [])
        .slice(0, 2000)
        .map((p) => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] : [NaN, NaN]) as [number, number])
        .filter(([from, to]) => Number.isFinite(from) && Number.isFinite(to) && to > from && to <= Date.now() + 5 * 60_000);
      const at = Number.isFinite(Number(a.at)) && Number(a.at) <= Date.now() + 5 * 60_000 ? new Date(Number(a.at)).toISOString() : new Date().toISOString();
      const counted = recordLearning(`learning:phone-${job.device.id}`, day, spans, at);
      return { temple: templeView(), learning: counted };
    }
    case 'journal': {
      const day = isDay(a.day) && a.day <= today ? a.day : today;
      return { journal: await journalView(day) };
    }
    case 'journal-save': {
      const day = isDay(a.day) && a.day <= today ? a.day : today;
      if (!templeState().journal[day]) await fetchJournalDay(day);
      const now = journalOf(day);
      const wanted = text(a.text, JOURNAL_MAX_CHARS);
      // The text the phone started from: its fingerprint (or, from an older phone, when the page last changed).
      const changed = typeof a.baseHash === 'string' ? textHash(now.text) !== a.baseHash : (now.updatedAt ?? '') !== (typeof a.base === 'string' ? a.base : '');
      // Changed elsewhere since the phone read it: nothing is written over; the phone shows both.
      if (changed && now.text !== wanted) return { conflict: true, journal: await journalView(day) };
      writeJournal(day, wanted);
      // Words typed on the phone (it leaves pastes out, as the page does); counted toward today.
      const typed = Math.max(0, Math.min(Math.floor(Number(a.typed) || 0), countWords(wanted), 3000));
      if (typed > 0) addJournalWords(typed, `journal:phone-${job.device.id}`);
      return { journal: await journalView(day) };
    }
    case 'review': {
      const day = a.day === addDays(today, -1) ? (a.day as string) : isDay(a.day) && a.day <= today ? a.day : today;
      if (!templeState().journal[day]) await fetchJournalDay(day);
      if (a.kind === 'morning') {
        const m = (a.morning ?? {}) as Partial<MorningPreview>;
        saveMorning(day, { focus: text(m.focus, 300), tasks: (Array.isArray(m.tasks) ? m.tasks : []).map((t) => text(t, 200)).slice(0, 3), feel: text(m.feel, 200) });
      } else if (a.kind === 'evening') {
        const e = (a.evening ?? {}) as Partial<EveningReview>;
        saveEvening(day, {
          done: (Array.isArray(e.done) ? e.done : []).map(Boolean).slice(0, 3),
          wins: text(e.wins, 2000),
          misses: text(e.misses, 2000),
          grateful: text(e.grateful, 2000),
          mood: Math.max(0, Math.min(5, Math.floor(Number(e.mood) || 0))),
        });
      } else throw new Error('Which review that was wasn’t said.');
      return { journal: await journalView(day) };
    }
    case 'health-sync': {
      // The days the phone read from Health Connect (a month the first time, then the last few days), and what it may read.
      const personId = s.personId!;
      await healthReady(personId);
      const known = new Set(HEALTH_KINDS.map((k) => k.key));
      const granted = (Array.isArray(a.granted) ? a.granted : []).filter((k): k is string => typeof k === 'string' && known.has(k));
      const kept = await saveHealthDays(personId, Array.isArray(a.days) ? a.days : [], { device: job.device.id, name: job.device.name, at: new Date().toISOString(), granted, background: a.background === true });
      return { body: body(), kept: kept.length };
    }
    case 'health':
      await healthReady(s.personId!);
      return { body: body() };
    case 'body-set': {
      // Height, weight, sex and birth year, as typed on the phone (null takes one out); the same as the Body tab here.
      await healthReady(s.personId!);
      const patch: BodyPatch = {};
      const n = (v: unknown) => (v === null ? undefined : typeof v === 'number' && Number.isFinite(v) ? v : undefined);
      if ('heightCm' in a) patch.heightCm = n(a.heightCm);
      if ('weightKg' in a) patch.weightKg = n(a.weightKg);
      if ('birthYear' in a) patch.birthYear = n(a.birthYear);
      if ('sex' in a) patch.sex = a.sex === 'female' || a.sex === 'male' || a.sex === 'other' ? a.sex : undefined;
      saveBody(s.personId!, patch);
      return { body: body() };
    }
    default:
      return undefined;
  }
}

const weekStartOf = (day: string) => dayKey(startOfWeek(dateOf(day)));

/** TempleEverywhere connects the person's health data as the window opens (online too): a moment's wait for that, else here. */
async function healthReady(personId: string): Promise<void> {
  for (let waited = 0; healthState().personId === personId && healthState().status === 'loading' && waited < 5000; waited += 100) await new Promise((r) => setTimeout(r, 100));
  if (healthState().personId !== personId) await connectHealth(personId, null);
}

/** The Body tab as the phone draws it: the same numbers as the computer's (body.ts). */
export function body(): BodyView {
  const h = healthState();
  const s = templeState();
  const w = workoutsState();
  return bodyView(h.days, s.days, h.phone, weekStartOf, new Date(), s.personId ? bodyItem(s.personId) : undefined, w.personId === s.personId ? w.workouts : []);
}

export const TEMPLE_OPS = new Set(['overview', 'vice', 'habit-set', 'quest-claim', 'quest-accept', 'quest-dismiss', 'quest-undo', 'goal-step', 'ritual', 'reading', 'learning', 'journal', 'journal-save', 'review', 'health-sync', 'health', 'body-set']);
