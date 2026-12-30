import type { Person } from '../people';
import { PERSON_COLORS } from '../people';
import { ATTRIBUTES, levelOf, type AttributeKey } from '../temple/attributes';
import { addDays, dayKey } from '../temple/days';
import { numbersOf, xpOnDay, xpStreak } from '../temple/derive';
import { currentHabitStreak, isDone, isDue } from '../temple/habits';
import { toggleHabit } from '../temple/actions';
import { dayOf, templeState } from '../temple/store';
import type { TempleHabit } from '../temple/record';
import { answerTemple, body, pictureFor, TEMPLE_OPS } from './temple';
import { answerWorkspace, WORKSPACE_OPS } from './workspace';
import { answerWorlds, WORLDS_OPS } from './worlds';
import { answerCrm, CRM_OPS } from './crm';
import { answerMail, MAIL_OPS } from './mail';
import { answerChat, CHAT_OPS, type Everyone } from './chat';
import { answerNotices, NOTICE_OPS } from './notices';
import { answerTraining, TRAINING_OPS, trainingView } from './training';
import { answerFood, FOOD_OPS, foodToday } from './food';
import { mealsState } from '../food/mealStore';
import { workoutsState } from '../training/workoutStore';
import { crmState } from '../crm/store';
import { answerGames, GAMES_OPS, gamesGlance } from './games';
import { noticesOf } from '../crm/notices';
import { olderHere } from './host';

/**
 * What LiferCompanion's screens are told, worked out in the person's LiferOS window from the same stores its
 * own screens read, and the changes it makes through the same steps as the buttons (so every window and the
 * phone show them at once). Plain data, no HTML: the phone draws it itself.
 */

/** A question from the phone, as the window gets it (vite-plugins/relay/server.mjs, askWindow). */
export interface CompanionJob {
  id: string;
  area: 'today' | 'temple' | 'workspace' | 'crm' | 'mail' | 'chat' | 'notifications' | 'games';
  op: string;
  args: Record<string, unknown>;
  device: { id: string; name: string; access: { temple: boolean; workspace: boolean; crm: boolean; mail: boolean; chat: boolean; notifications?: boolean; games?: boolean } };
  at: string;
}

export type CompanionOutcome = { ok: true; answer: unknown } | { ok: false; error: string; code?: string };

export interface LevelView {
  level: number;
  /** XP into this level, and what it needs in all. */
  into: number;
  need: number;
}

export interface TodayTemple {
  character: LevelView;
  xpToday: number;
  /** Days in a row with XP, today included once it has some. */
  streak: number;
  attributes: (LevelView & { key: AttributeKey; label: string; xpToday: number })[];
  /** Habits due today, in the order the Temple lists them. */
  habits: { id: string; title: string; done: boolean; streak: number; attribute: AttributeKey }[];
}

export interface TodayAnswer {
  /** pictureId: their photo's fingerprint ('' for none); picture: the photo itself, only when the phone doesn't have that one. */
  person: { name: string; avatar: string; color: string; colorDark: string; pictureId: string; picture?: string };
  /** The person's today (YYYY-MM-DD) on the computer. */
  day: string;
  /** Null when the phone may not open the Temple, or it isn't ready in this window. */
  temple: TodayTemple | null;
  templeProblem?: string;
  /** A focus session running on the computer now. */
  focus: { kind: 'work' | 'deep'; minutes: number | null; elapsedMs: number; remainingMs: number | null; paused: boolean } | null;
  /** For the bell: notifications not read yet, and requests waiting for the person's answer (when the phone may see them). */
  notices?: { unread: number; waiting: number };
  /** Health from the phone, at a glance (when it sends any, and the phone may open the Temple). */
  body?: { energy: number | null; label: string; steps?: number; stepsNormal?: number; asleepMin?: number };
  /** The routine up next and whether a workout was done today (the Temple's Training), when there's a plan. */
  training?: { next: { id: string; title: string } | null; doneToday: boolean };
  /** Today's food against the targets. */
  food?: ReturnType<typeof foodToday>;
  /** The Academy's games on, a line each (when the phone may open them). */
  games?: ReturnType<typeof gamesGlance>;
}

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/** Waits a moment for the person's Temple to load in this window (it starts loading when the window opens). */
async function templeReady(personId: string): Promise<boolean> {
  for (let waited = 0; waited < 5000; waited += 100) {
    const s = templeState();
    if (s.personId === personId && s.status === 'ready') return true;
    if (s.personId === personId && s.status === 'error') return false;
    await wait(100);
  }
  return false;
}

const levelView = ({ level, into, need }: { level: number; into: number; need: number }): LevelView => ({ level, into, need });

function templeToday(): TodayTemple {
  const s = templeState();
  const today = dayKey();
  const numbers = numbersOf(s.days, s.totals);
  const day = dayOf(today);
  const habits = s.items
    .filter((i): i is TempleHabit => i.kind === 'habit' && isDue(i, today))
    .map((h) => ({ id: h.id, title: h.title, done: isDone(h, today), streak: currentHabitStreak(h, today), attribute: h.sub.split('.')[0] as AttributeKey }));
  return {
    character: levelView(numbers.character),
    xpToday: xpOnDay(day),
    streak: xpStreak(s.days, today),
    attributes: ATTRIBUTES.map((a) => ({ key: a.key, label: a.label, ...levelView(levelOf(numbers.attributes[a.key] ?? 0)), xpToday: xpOnDay(day, a.key) })),
    habits,
  };
}

/** A focus session running on the computer (the watch answers each person only about their own). */
async function focusNow(personId: string): Promise<TodayAnswer['focus']> {
  try {
    const response = await fetch('/api/liferos/activity/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ person: personId }) });
    if (!response.ok) return null;
    const status = (await response.json()) as { session?: { kind: 'work' | 'deep'; minutes: number | null; elapsedMs: number; remainingMs: number | null; paused: boolean } | null };
    const s = status.session;
    return s ? { kind: s.kind, minutes: s.minutes, elapsedMs: s.elapsedMs, remainingMs: s.remainingMs, paused: s.paused } : null;
  } catch {
    return null;
  }
}

async function today(me: Person, job: CompanionJob): Promise<TodayAnswer> {
  const colors = PERSON_COLORS.find((c) => c.value === me.color) ?? PERSON_COLORS[0];
  const answer: TodayAnswer = {
    person: { name: me.name, avatar: me.avatar, color: colors.p1, colorDark: colors.p2, ...pictureFor(me.picture, job.args.pictureId) },
    day: dayKey(),
    temple: null,
    focus: await focusNow(me.id),
  };
  const crm = crmState();
  if (job.device.access.notifications && crm.status === 'ready') {
    const { list, unread } = noticesOf(crm, me.id);
    answer.notices = { unread, waiting: list.filter((n) => n.approval?.state === 'waiting').length };
  }
  if (!job.device.access.temple) return answer;
  if (await templeReady(me.id)) {
    answer.temple = templeToday();
    const b = body();
    if (workoutsState().personId === me.id && workoutsState().status === 'ready') {
      const t = trainingView(me.id);
      if (t.routines.length) answer.training = { next: t.next, doneToday: t.doneToday };
    }
    if (mealsState().personId === me.id && mealsState().status === 'ready') answer.food = foodToday(me.id);
    if (job.device.access.games !== false) {
      const g = gamesGlance(me.id);
      if (g) answer.games = g;
    }
    if (b.connected) answer.body = { energy: b.energy.now, label: b.energy.label, ...(b.today.steps !== undefined ? { steps: b.today.steps } : {}), ...(b.today.stepsNormal !== undefined ? { stepsNormal: b.today.stepsNormal } : {}), ...(b.sleep ? { asleepMin: b.sleep.asleepMin } : {}) };
  } else answer.templeProblem = templeState().problem ?? 'Your Temple is still loading. Try again in a moment.';
  return answer;
}

/** A habit marked kept or not, for today or yesterday (as the Temple's own check allows). */
async function markHabit(me: Person, job: CompanionJob): Promise<TodayAnswer> {
  if (!(await templeReady(me.id))) throw new Error('Your Temple is still loading. Try again in a moment.');
  const id = String(job.args.id ?? '');
  const day = String(job.args.day ?? dayKey());
  const done = job.args.done === true;
  if (day !== dayKey() && day !== addDays(dayKey(), -1)) throw new Error('Only today and yesterday can be marked.');
  const habit = templeState().items.find((i): i is TempleHabit => i.kind === 'habit' && i.id === id);
  if (!habit) throw new Error('That habit isn’t in your Temple any more.');
  if (isDone(habit, day) !== done) toggleHabit(habit, day);
  return today(me, job);
}

/** Answers one question from the phone with the person's own rights (and the phone's, checked again here). `people`: everyone's names, as the CRM shows them. */
export async function answerCompanion(me: Person, job: CompanionJob, people: Everyone = {}): Promise<CompanionOutcome> {
  try {
    const allowed = job.area === 'today' || Boolean(job.device.access[job.area]);
    if (!allowed) return { ok: false, code: 'off', error: 'That’s turned off for this phone in LiferOS (Settings → Phone).' };
    if (job.area === 'today' && job.op === 'summary') return { ok: true, answer: await today(me, job) };
    // A person's photo (the phone keeps it by its fingerprint): only people in this LiferOS.
    if (job.area === 'today' && job.op === 'picture') {
      const who = String(job.args.person ?? me.id);
      const p = who === me.id ? { picture: me.picture } : people[who];
      if (!p) throw new Error('That person isn’t in this LiferOS.');
      return { ok: true, answer: { person: who, ...pictureFor(p.picture, null) } };
    }
    if (job.area === 'temple' && job.op === 'habit') return { ok: true, answer: await markHabit(me, job) };
    if (job.area === 'workspace' && WORKSPACE_OPS.has(job.op)) return { ok: true, answer: await answerWorkspace(job, me.id) };
    if (job.area === 'workspace' && WORLDS_OPS.has(job.op)) return { ok: true, answer: await answerWorlds(job, me.id) };
    if (job.area === 'crm' && CRM_OPS.has(job.op)) return { ok: true, answer: await answerCrm(job, me.id, people) };
    if (job.area === 'mail' && MAIL_OPS.has(job.op)) return { ok: true, answer: await answerMail(job, me.id) };
    if (job.area === 'chat' && CHAT_OPS.has(job.op)) return { ok: true, answer: await answerChat(job, me.id, people) };
    if (job.area === 'games' && GAMES_OPS.has(job.op)) {
      if (!(await templeReady(me.id))) throw Object.assign(new Error('Your Temple is still loading: the games read it. Try again in a moment.'), { code: 'closed' });
      return { ok: true, answer: await answerGames(job, me.id, people) };
    }
    if (job.area === 'notifications' && NOTICE_OPS.has(job.op)) return { ok: true, answer: await answerNotices(job, me.id, people) };
    if (job.area === 'temple' && TRAINING_OPS.has(job.op)) {
      if (!(await templeReady(me.id))) throw Object.assign(new Error('Your Temple is still loading. Try again in a moment.'), { code: 'closed' });
      return { ok: true, answer: await answerTraining(job, me.id, me.picture, people) };
    }
    if (job.area === 'temple' && FOOD_OPS.has(job.op)) {
      if (!(await templeReady(me.id))) throw Object.assign(new Error('Your Temple is still loading. Try again in a moment.'), { code: 'closed' });
      return { ok: true, answer: await answerFood(job, me.id) };
    }
    if (job.area === 'temple' && TEMPLE_OPS.has(job.op)) {
      if (!(await templeReady(me.id))) throw new Error('Your Temple is still loading. Try again in a moment.');
      return { ok: true, answer: await answerTemple(job) };
    }
    return { ok: false, code: 'unknown', error: olderHere() };
  } catch (error) {
    // An error can say it's only for now (code 'closed': the phone keeps what it sent and tries again).
    const code = (error as { code?: unknown } | null)?.code;
    return { ok: false, error: error instanceof Error ? error.message : String(error), ...(code === 'closed' ? { code } : {}) };
  }
}
