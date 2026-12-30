import { useSyncExternalStore } from 'react';
import type { PersonId } from '../../types';
import { openAgentChat } from '../chat/agents';
import { resultBlock } from '../business';
import { JOURNAL_NOTE } from '../odin/voice';
import { createVoiceIO, spokenText, type VoiceIO, type VoiceNotice, type VoiceTurn } from '../voice/voiceIO';
import { addDays, dateOf, dayKey } from './days';
import { appendJournal, countWords, flushJournalWords, MOODS, noteJournalWords } from './journal';
import type { EveningReview, JournalDay, MorningPreview, TempleTraining } from './record';
import { trainingDay, trainingDayText } from '../training/progress';
import { workoutsState } from '../training/workoutStore';
import { fetchJournalDay, templeState } from './store';

/**
 * The Temple's journal companion: an agent in The Business the person can talk their day through with, or ask for
 * questions to write about. It's off until the person switches it on (Settings → The Temple); off, the journal is
 * written by hand and no AI sees it. What it may read of the journal is the person's choice too: nothing, today and
 * yesterday, or the last week. Its answers come from the agent the person picks (the Journal companion LiferOS adds
 * runs on LiferOS's fast chat adapter, about a second a turn), through Paperclip's Agent Chat: each talk starts a
 * fresh conversation ("/new") whose first message carries the brief (`companionBrief`), and the chat shows only what
 * the person said (`JOURNAL_NOTE`, odin/voice.ts' `spokenPart`).
 *
 * A talk (`createTalk`) listens and speaks with the shared voice engine (voice/voiceIO.ts) and writes the day's page
 * as it goes: the companion's questions as "› …" lines and the person's words under them, which count as journal
 * words. A reply that arrives while the person is still talking is never read out over them: it's set aside, and
 * what they say next goes with a note that they didn't hear it. Planning and reviewing end with the companion
 * filling in the morning preview or evening review from what was said, for the person to check and save.
 */

// ---- What the person chose (per person, on this device) -----------------------------------------------------------

export interface CompanionChoice {
  /** The person uses the journal companion. */
  on: boolean;
  /** The agent in The Business who answers. */
  agent?: { id: string; companyId: string; name: string };
  /** How many days of the journal it may read (0: none; 2: today and yesterday; 7: the last week). */
  readsDays: number;
  /** The language it listens and speaks in ('' = the browser's own). */
  lang?: string;
  /** Who turns speech into text and reads answers out: this computer (Whisper and Kokoro) or the browser. */
  engine?: 'local' | 'browser';
  /** Kokoro's voice. */
  speaker?: string;
  /** How long a pause ends what was said. */
  pauseMs?: number;
}

export const READ_CHOICES: { value: number; label: string }[] = [
  { value: 0, label: 'Nothing from my journal' },
  { value: 2, label: 'Today and yesterday' },
  { value: 7, label: 'The last week' },
];

export const PAUSE_CHOICES: { value: number; label: string }[] = [
  { value: 1000, label: 'Short: answers sooner' },
  { value: 1500, label: 'Medium' },
  { value: 2500, label: 'Long: room to think' },
];
export const DEFAULT_PAUSE_MS = 1500;

const keyFor = (personId: PersonId) => `liferos.temple.companion.v1.${personId}`;
const EVENT = 'liferos:temple-companion';
const DEFAULT: CompanionChoice = { on: false, readsDays: 0 };
const cache = new Map<string, { raw: string | null; value: CompanionChoice }>();

export function companionOf(personId: PersonId): CompanionChoice {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(keyFor(personId));
  } catch {
    return DEFAULT;
  }
  const kept = cache.get(personId);
  if (kept && kept.raw === raw) return kept.value;
  let value = DEFAULT;
  try {
    const p = raw ? (JSON.parse(raw) as Partial<CompanionChoice>) : null;
    if (p && typeof p === 'object') {
      value = {
        on: p.on === true,
        ...(p.agent?.id ? { agent: { id: String(p.agent.id), companyId: String(p.agent.companyId ?? ''), name: String(p.agent.name ?? 'the companion') } } : {}),
        readsDays: READ_CHOICES.some((c) => c.value === p.readsDays) ? p.readsDays! : 0,
        ...(typeof p.lang === 'string' ? { lang: p.lang } : {}),
        ...(p.engine === 'local' || p.engine === 'browser' ? { engine: p.engine } : {}),
        ...(typeof p.speaker === 'string' && p.speaker ? { speaker: p.speaker } : {}),
        ...(PAUSE_CHOICES.some((c) => c.value === p.pauseMs) ? { pauseMs: p.pauseMs } : {}),
      };
    }
  } catch {
    value = DEFAULT;
  }
  cache.set(personId, { raw, value });
  return value;
}

export function setCompanion(personId: PersonId, choice: CompanionChoice): void {
  try {
    localStorage.setItem(keyFor(personId), JSON.stringify(choice));
  } catch {
    // Storage full or blocked: the companion stays as it was.
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useCompanion(personId: PersonId): CompanionChoice {
  return useSyncExternalStore(
    (onChange) => {
      const fromElsewhere = (e: StorageEvent) => {
        if (e.key === keyFor(personId)) onChange();
      };
      window.addEventListener(EVENT, onChange);
      window.addEventListener('storage', fromElsewhere);
      return () => {
        window.removeEventListener(EVENT, onChange);
        window.removeEventListener('storage', fromElsewhere);
      };
    },
    () => companionOf(personId),
    () => DEFAULT,
  );
}

/** Switched on, with an agent to answer. */
export const companionReady = (choice: CompanionChoice) => choice.on && Boolean(choice.agent?.id);

// ---- The brief -----------------------------------------------------------------------------------------------------

export type CompanionMode = 'talk' | 'plan' | 'review';

const OPENING: Record<CompanionMode, string> = {
  talk: 'Let’s talk.',
  plan: 'Let’s plan my day.',
  review: 'Let’s look back on my day.',
};

const GOAL: Record<CompanionMode, string> = {
  talk: 'just talking. Let me lead, and help me get to what’s really on my mind.',
  plan: 'planning my day: the one thing that matters most today, up to three things to get done, and how I want to feel. Ask about one at a time. When I’m done, LiferOS asks you to fill in my morning preview from what I said.',
  review: 'looking back on my day: what got done of this morning’s plan, what went well and why, what didn’t and what I’d do differently, something I’m grateful for, and how the day was. Ask about one at a time. When I’m done, LiferOS asks you to fill in my evening review from what I said.',
};

const clip = (text: string, max: number) => {
  const t = text.trim();
  return t.length > max ? `…${t.slice(-max).replace(/^\S*\s/, '')}` : t;
};

/** The language's name in English ("British English"). */
function languageName(lang: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(lang) ?? lang;
  } catch {
    return lang;
  }
}

function partOfDay(hour: number) {
  return hour < 5 ? 'night' : hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : hour < 22 ? 'evening' : 'night';
}

/** Who, when and in what language, for the brief. */
function aboutNow(personName: string, lang: string, now = new Date()): string {
  const when = now.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `**Me**: ${personName || 'the person'}. **Now**: ${when} (${partOfDay(now.getHours())}${zone ? `, ${zone}` : ''}). **My language**: ${languageName(lang)}; answer in it.`;
}

function dayName(day: string, today: string) {
  if (day === today) return 'Today so far';
  if (day === addDays(today, -1)) return `Yesterday, ${dateOf(day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}`;
  return dateOf(day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

function morningLine(m: MorningPreview) {
  const parts = [m.focus && `the one thing: “${m.focus}”`, m.tasks.length && `to do: ${m.tasks.map((t, i) => `${i + 1}) ${t}`).join(' ')}`, m.feel && `wanting to feel: ${m.feel}`].filter(Boolean);
  return parts.length ? `- Morning preview: ${parts.join('; ')}` : '';
}

function eveningLine(e: EveningReview, tasks: string[]) {
  const done = tasks.filter((_, i) => e.done[i]);
  const parts = [
    e.mood > 0 && `a ${MOODS[e.mood]!.toLowerCase()} day`,
    tasks.length && `done: ${done.length ? done.join(', ') : 'none of the three'}`,
    e.wins && `went well: ${e.wins}`,
    e.misses && `didn’t: ${e.misses}`,
    e.grateful && `grateful for: ${e.grateful}`,
  ].filter(Boolean);
  return parts.length ? `- Evening review: ${parts.join('; ')}` : '';
}

/** The days of the journal the companion may read, oldest first, within about 14,000 characters (newest kept). */
export async function journalContext(readsDays: number, today = dayKey()): Promise<string> {
  if (readsDays <= 0) return '';
  const days = Array.from({ length: readsDays }, (_, i) => addDays(today, -i));
  await Promise.all(days.map((d) => fetchJournalDay(d)));
  const blocks: string[] = [];
  let room = 14_000;
  // The day's training goes with the days of the journal it may read (what was done; never the body).
  const workouts = workoutsState().workouts;
  const unit = templeState().items.find((i): i is TempleTraining => i.kind === 'training')?.unit ?? 'kg';
  for (const day of days) {
    const j: JournalDay | undefined = templeState().journal[day] ?? (workouts.some((w) => w.day === day) ? { day, text: '', updatedAt: '' } : undefined);
    if (!j) continue;
    const trained = trainingDayText(trainingDay(workouts, day, unit));
    const lines = [
      j.morning ? morningLine(j.morning) : '',
      trained ? `- Training: ${trained}` : '',
      j.text.trim() ? `- Page:\n${clip(j.text, day === today ? 5000 : 2500)}` : '',
      j.evening ? eveningLine(j.evening, j.morning?.tasks ?? []) : '',
    ].filter(Boolean);
    if (!lines.length) continue;
    const block = `### ${dayName(day, today)}\n${lines.join('\n')}`;
    if (block.length > room) break;
    room -= block.length;
    blocks.unshift(block);
  }
  return blocks.length ? `**My journal** (I’m letting you read it so you can ask better questions; it’s private):\n\n${blocks.join('\n\n')}` : '**My journal**: nothing written in the days you may read yet.';
}

/** The first message of a talk: how it opens (what the chat shows), then the brief. */
export async function companionBrief(mode: CompanionMode, { personName, lang, readsDays }: { personName: string; lang: string; readsDays: number }): Promise<string> {
  const journal = await journalContext(readsDays);
  return [
    OPENING[mode],
    '',
    `${JOURNAL_NOTE}: a spoken conversation. What I say is turned into text, and your answers are read out loud.)_`,
    '',
    aboutNow(personName, lang),
    `**What we’re doing**: ${GOAL[mode]}`,
    '**How to answer**: one to three short sentences, then one question; spoken words only, no lists, Markdown, emoji or links.',
    `**Start**: greet me in a few words and ask your first question.${readsDays > 0 ? ' Where it helps, connect to what I wrote.' : ''}`,
    ...(readsDays > 0 ? ['', journal] : ['', '**My journal**: you may not read it; ask without it.']),
  ].join('\n');
}

/** What goes with words said after a reply the person didn't hear (they went on talking). */
const KEPT_TALKING = `${JOURNAL_NOTE}: I went on talking before your last reply was read out, so I haven’t heard it. Answer what I’ve said since.)_`;

function fillRequest(mode: 'plan' | 'review', tasks: string[]): string {
  if (mode === 'plan')
    return [
      'That’s all for now.',
      '',
      `${JOURNAL_NOTE}: fill in my morning preview from what I said in this conversation. Use my words; leave a field "" when I didn’t say it; at most three things to do. Answer with only this block, no other words:)_`,
      '',
      '```liferos-result',
      '{"focus": "", "tasks": [], "feel": ""}',
      '```',
    ].join('\n');
  return [
    'That’s all for now.',
    '',
    `${JOURNAL_NOTE}: fill in my evening review from what I said in this conversation. Use my words; leave a field "" when I didn’t say it. "done" lists the numbers of this morning’s things that got done (${tasks.length ? tasks.map((t, i) => `${i + 1}) ${t}`).join(' ') : 'there were none'}); "mood" is how the day was, 1 (hard) to 5 (great), 0 if I didn’t say. Answer with only this block, no other words:)_`,
    '',
    '```liferos-result',
    '{"done": [], "wins": "", "misses": "", "grateful": "", "mood": 0}',
    '```',
  ].join('\n');
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** A morning preview from the companion's answer (null when it isn't one). */
export function morningFrom(data: Record<string, unknown> | null): Omit<MorningPreview, 'at'> | null {
  if (!data) return null;
  const tasks = (Array.isArray(data.tasks) ? data.tasks : []).map((t) => text(t, 200)).filter(Boolean).slice(0, 3);
  const value = { focus: text(data.focus, 300), tasks, feel: text(data.feel, 200) };
  return value.focus || value.tasks.length || value.feel ? value : null;
}

/** An evening review from the companion's answer, for a morning with `taskCount` things (null when it isn't one). */
export function eveningFrom(data: Record<string, unknown> | null, taskCount: number): Omit<EveningReview, 'at'> | null {
  if (!data) return null;
  const numbers = (Array.isArray(data.done) ? data.done : []).map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 1 && n <= taskCount);
  const mood = Number(data.mood);
  const value = {
    done: Array.from({ length: taskCount }, (_, i) => numbers.includes(i + 1)),
    wins: text(data.wins, 2000),
    misses: text(data.misses, 2000),
    grateful: text(data.grateful, 500),
    mood: Number.isInteger(mood) && mood >= 1 && mood <= 5 ? mood : 0,
  };
  return value.wins || value.misses || value.grateful || value.mood || numbers.length ? value : null;
}

export type CompanionDraft = { kind: 'morning'; day: string; value: Omit<MorningPreview, 'at'> } | { kind: 'evening'; day: string; value: Omit<EveningReview, 'at'> };

// ---- Talking to the agent (Paperclip's Agent Chat) -----------------------------------------------------------------

type ChatComment = { id: string; body: string; authorType?: string; authorAgentId?: string | null; createdAt: string; deletedAt?: string | null };
const byAgent = (c: ChatComment) => c.authorType === 'agent' || Boolean(c.authorAgentId);

/** The chat's newest comments, oldest first. */
async function newestComments(issueId: string, limit: number): Promise<ChatComment[]> {
  const response = await fetch(`/api/issues/${issueId}/comments?order=desc&limit=${limit}`);
  if (!response.ok) throw new Error(`The Business answered ${response.status}.`);
  const list = (await response.json()) as ChatComment[];
  return list
    .slice()
    .reverse()
    .filter((c) => !c.deletedAt && c.body?.trim());
}

async function post(issueId: string, body: string): Promise<ChatComment> {
  const clientRequestId = crypto.randomUUID();
  const response = await fetch(`/api/issues/${issueId}/comments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ body, clientRequestId }) });
  const data = (await response.json().catch(() => null)) as (ChatComment & { error?: string }) | null;
  if (!response.ok || !data?.id) throw new Error(data?.error ?? `The Business answered ${response.status}.`);
  return data;
}

/** The chat's state: 'active' while the agent is answering (or has more to answer). */
async function conversationState(issueId: string): Promise<string> {
  const response = await fetch(`/api/issues/${issueId}`);
  if (!response.ok) return '';
  return String(((await response.json()) as { conversationState?: string | null }).conversationState ?? '');
}

/** Why the agent's latest run since `since` failed, in words (null: none failed). */
async function failedRun(issueId: string, since: string, agentName: string): Promise<string | null> {
  const response = await fetch(`/api/issues/${issueId}/runs`).catch(() => null);
  if (!response?.ok) return null;
  const runs = ((await response.json().catch(() => [])) as { runId: string; status: string; createdAt: string; errorCode?: string | null }[]).filter((r) => r.createdAt >= since).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latest = runs[0];
  if (!latest || !['failed', 'timed_out', 'cancelled', 'error'].includes(latest.status)) return null;
  const run = (await fetch(`/api/heartbeat-runs/${latest.runId}`)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)) as { error?: string | null; errorMessage?: string | null; errorCode?: string | null } | null;
  const said = run?.error || run?.errorMessage || '';
  const code = run?.errorCode || latest.errorCode || '';
  if (code === 'missing_api_key') return `${agentName} has no OpenRouter key. Set it again in Settings → The Temple.`;
  if (code === 'budget_exceeded' || /budget/i.test(said)) return `${agentName} is over its budget in The Business.`;
  if (said) return `${agentName} couldn’t answer: ${said}`;
  return `${agentName} couldn’t answer (${latest.status.replace(/_/g, ' ')}). What happened is in The Business.`;
}

/** Waits for the agent's next comment (not in `seen`); throws with why when its run fails or it takes too long. */
async function nextAnswer(issueId: string, seen: Set<string>, { since, agentName, timeoutMs = 60_000, signal }: { since: string; agentName: string; timeoutMs?: number; signal?: AbortSignal }): Promise<ChatComment> {
  const started = Date.now();
  let lastRunCheck = Date.now();
  for (;;) {
    if (signal?.aborted) throw new Error('Stopped.');
    const fresh = (await newestComments(issueId, 12).catch(() => [])).filter((c) => !seen.has(c.id));
    for (const c of fresh) seen.add(c.id);
    const answer = fresh.find(byAgent);
    if (answer) return answer;
    if (Date.now() - lastRunCheck > 1500) {
      lastRunCheck = Date.now();
      const failed = await failedRun(issueId, since, agentName);
      if (failed) throw new Error(failed);
    }
    if (Date.now() - started > timeoutMs) throw new Error(`${agentName} hasn’t answered. Is it paused in The Business?`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** Opens the chat with the companion and starts a fresh conversation. Answers the chat and the comments it has. */
async function freshConversation(agent: NonNullable<CompanionChoice['agent']>): Promise<{ issueId: string; seen: Set<string> }> {
  let issueId: string;
  try {
    issueId = await openAgentChat({ id: agent.id, companyId: agent.companyId });
  } catch (error) {
    throw new Error(`The chat with ${agent.name} couldn’t be opened (${error instanceof Error ? error.message : String(error)}). Is The Business running?`);
  }
  const seen = new Set((await newestComments(issueId, 50)).map((c) => c.id));
  seen.add((await post(issueId, '/new')).id);
  return { issueId, seen };
}

/** Three questions to write about (with the journal when the person allowed it). */
export async function askForQuestions(choice: CompanionChoice, personName: string): Promise<string[]> {
  const agent = choice.agent;
  if (!agent) throw new Error('Choose who answers in Settings → The Temple.');
  const lang = choice.lang || navigator.language || 'en-GB';
  const journal = await journalContext(choice.readsDays);
  const { issueId, seen } = await freshConversation(agent);
  const since = new Date().toISOString();
  const sent = await post(
    issueId,
    [
      'Give me something to write about.',
      '',
      `${JOURNAL_NOTE}: questions to write about.)_`,
      '',
      aboutNow(personName, lang),
      `Give me three questions to write about in my journal right now: short, open, each one making me think about something different.${choice.readsDays > 0 ? ' Base them on my journal below: follow up on what I wrote this morning or the days before.' : ''} Write them in my language. Answer with only this block, no other words:`,
      '',
      '```liferos-result',
      '{"questions": ["", "", ""]}',
      '```',
      ...(choice.readsDays > 0 ? ['', journal] : []),
    ].join('\n'),
  );
  seen.add(sent.id);
  const answer = await nextAnswer(issueId, seen, { since, agentName: agent.name, timeoutMs: 60_000 });
  const data = resultBlock(answer.body);
  const questions = (Array.isArray(data?.questions) ? data!.questions : [])
    .map((q) => text(q, 240))
    .filter(Boolean)
    .slice(0, 5);
  if (!questions.length) throw new Error(`${agent.name} answered, but not with questions. Try again.`);
  return questions;
}

// ---- A talk ---------------------------------------------------------------------------------------------------------

export type TalkPhase = 'starting' | 'thinking' | 'speaking' | 'listening' | 'resting' | 'filling' | 'ended' | 'failed';

export interface TalkState {
  phase: TalkPhase;
  /** Who is talking now. */
  turn: VoiceTurn;
  /** The voice is being downloaded or started. */
  loading: string | null;
  /** What the person is saying, as it's heard. */
  soFar: string;
  /** What the person said last. */
  heard: string;
  /** The companion's last words. */
  reply: string;
  /** Something about the microphone or the voice. */
  notice: VoiceNotice | null;
  /** Something went wrong with the companion (the talk may go on). */
  problem: string | null;
  /** Since when the companion's answer is awaited. */
  waitingSince: number | null;
}

export interface Talk {
  start(): Promise<void>;
  /** Ends the talk: for planning and reviewing, the companion fills in the preview or review first (onFilled). */
  finish(): Promise<void>;
  /** Ends it at once (leaving the journal, say). */
  stop(): void;
  /** Pauses listening (true) or goes on (false). */
  rest(on: boolean): void;
  /** Stops the companion mid-sentence. */
  hush(): void;
  /** How loud it is now (0–1), for the screen. */
  level(): number;
  get(): TalkState;
  subscribe(listener: () => void): () => void;
}

/** Five quiet minutes pause listening (the microphone and the voice aren't left on for nothing). */
const QUIET_REST_MS = 5 * 60_000;

export function createTalk({
  choice,
  mode,
  day,
  personName,
  onFilled,
}: {
  choice: CompanionChoice;
  mode: CompanionMode;
  day: string;
  personName: string;
  onFilled: (draft: CompanionDraft) => void;
}): Talk {
  const agent = choice.agent!;
  const lang = choice.lang || navigator.language || 'en-GB';
  const pauseMs = choice.pauseMs ?? DEFAULT_PAUSE_MS;
  let state: TalkState = { phase: 'starting', turn: 'idle', loading: null, soFar: '', heard: '', reply: '', notice: null, problem: null, waitingSince: null };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<TalkState>) => {
    state = { ...state, ...patch };
    for (const l of listeners) l();
  };

  let live = true;
  let issueId = '';
  const seen = new Set<string>();
  let voiceReady = false;
  // Messages sent since the last reply that was read out; a reply set aside while the person talked (read out after
  // all if what they said turns out to be no words); a reply that came before the voice was ready.
  let sentSinceReply = 0;
  let aside: ChatComment | null = null;
  let asideTimer = 0;
  let early: ChatComment | null = null;
  let waitingFrom = '';
  let pollTimer = 0;
  let lastRunCheck = 0;
  let quietTimer = 0;
  let pageFull = false;

  const io: VoiceIO = createVoiceIO({
    lang,
    engine: choice.engine ?? 'local',
    speaker: choice.speaker,
    pauseMs,
    settingsPlace: 'Settings → The Temple',
    onHeard: (said) => void heardThis(said),
    onSoFar: (soFar) => set({ soFar }),
    onTurn: (turn) => {
      set({ turn });
      window.clearTimeout(asideTimer);
      if (turn === 'user') restartQuiet();
      else if (aside) asideTimer = window.setTimeout(sayAside, pauseMs + 1500);
    },
    onNotice: (notice) => {
      set({ notice });
      if (notice?.tone === 'error') end('failed');
    },
    onLoading: (loading) => set({ loading }),
  });

  /** Writes to the day's page; a full page is said once. */
  function write(lines: string) {
    if (pageFull) return;
    if (!appendJournal(day, lines)) {
      pageFull = true;
      set({ problem: 'Today’s page is full, so the rest of this talk isn’t written down.' });
    }
  }

  function restartQuiet() {
    window.clearTimeout(quietTimer);
    quietTimer = window.setTimeout(() => {
      if (!live || state.phase !== 'listening') return;
      io.rest(true);
      set({ phase: 'resting', notice: { title: 'Paused', text: 'Nothing was said for five minutes, so listening paused. Go on whenever you like.', tone: 'hint' } });
    }, QUIET_REST_MS);
  }

  // ---- The companion's side ----

  /** Looks for the answer to what was just sent, every 200 ms. */
  function waitForReply() {
    waitingFrom = new Date(Date.now() - 1000).toISOString();
    set({ waitingSince: Date.now(), ...(state.phase === 'listening' || state.phase === 'starting' ? { phase: voiceReady ? 'thinking' : state.phase } : {}) });
    window.clearTimeout(pollTimer);
    pollTimer = window.setTimeout(() => void poll(), 200);
  }

  function stopPolling() {
    window.clearTimeout(pollTimer);
    waitingFrom = '';
    set({ waitingSince: null });
  }

  async function poll() {
    if (!live || !issueId) return;
    try {
      const fresh = (await newestComments(issueId, 12)).filter((c) => !seen.has(c.id));
      for (const c of fresh) seen.add(c.id);
      const replies = fresh.filter(byAgent);
      if (replies.length) await gotReply(replies[replies.length - 1]!);
      else if (waitingFrom && Date.now() - lastRunCheck > 1500) {
        lastRunCheck = Date.now();
        const failed = await failedRun(issueId, waitingFrom, agent.name);
        if (failed && live) set({ problem: failed, phase: state.phase === 'thinking' ? 'listening' : state.phase });
      }
    } catch {
      // The Business busy or restarting: look again shortly.
    }
    if (live && state.waitingSince) pollTimer = window.setTimeout(() => void poll(), 200);
  }

  /** Whether the agent has more to answer (it's at work on messages sent after the one this reply answered). */
  async function moreComing(): Promise<boolean> {
    for (let i = 0; i < 4; i++) {
      if ((await conversationState(issueId)) !== 'active') return false;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    return true;
  }

  async function gotReply(reply: ChatComment) {
    // Said while the person is talking: set aside, never read out over them.
    if (state.turn === 'user' || state.soFar) {
      aside = reply;
      return;
    }
    // Messages went out after the one it answered: only the reply to the latest is read out.
    if (sentSinceReply >= 2 && (await moreComing())) {
      sentSinceReply = 1;
      return;
    }
    await sayNow(reply);
  }

  /** What they said was no words after all (a cough, a door): the reply set aside is read out. */
  function sayAside() {
    if (!aside || !live || state.turn === 'user' || state.soFar) return;
    const reply = aside;
    aside = null;
    void sayNow(reply);
  }

  async function sayNow(reply: ChatComment) {
    sentSinceReply = 0;
    aside = null;
    stopPolling();
    set({ problem: null });
    if (!voiceReady) {
      early = reply;
      return;
    }
    await sayReply(reply.body);
  }

  async function sayReply(body: string) {
    if (!live) return;
    const words = spokenText(body);
    // Nothing to say out loud (only a code block, say): the person's turn, not a wait for ever.
    if (!words) {
      set({ phase: 'listening', problem: `${agent.name} answered with nothing to say out loud. Go on, or look at your chat with it.` });
      return;
    }
    write(`› ${words}`);
    set({ phase: 'speaking', reply: words });
    await io.say(words);
    if (!live) return;
    if (state.phase === 'speaking') set({ phase: 'listening' });
    restartQuiet();
  }

  // ---- The person's side ----

  async function heardThis(said: string) {
    if (!live || state.phase === 'filling' || !issueId) return;
    restartQuiet();
    window.clearTimeout(asideTimer);
    write(said);
    noteJournalWords(countWords(said), { spoken: true });
    // They went on before hearing the reply (it came while they talked, or hasn't come yet).
    const note = aside || state.waitingSince ? `\n\n${KEPT_TALKING}` : '';
    aside = null;
    set({ heard: said, soFar: '' });
    try {
      const sent = await post(issueId, `${said}${note}`);
      seen.add(sent.id);
      sentSinceReply += 1;
      waitForReply();
    } catch (error) {
      set({ problem: `${agent.name} couldn’t be asked: ${error instanceof Error ? error.message : String(error)}` });
    }
  }

  // ---- The talk ----

  async function start() {
    // The conversation opens while the voice gets ready (downloading it the first time).
    const conversation = (async () => {
      const brief = companionBrief(mode, { personName, lang, readsDays: choice.readsDays });
      const opened = await freshConversation(agent);
      issueId = opened.issueId;
      for (const id of opened.seen) seen.add(id);
      const sent = await post(issueId, await brief);
      seen.add(sent.id);
      sentSinceReply = 1;
      if (live) waitForReply();
    })();
    const [chat, voice] = await Promise.allSettled([conversation, io.start()]);
    const failed = [chat, voice].find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) {
      end('failed');
      set({ problem: failed.reason instanceof Error ? failed.reason.message : String(failed.reason) });
      return;
    }
    if (!live) return;
    voiceReady = true;
    restartQuiet();
    if (early) {
      const reply = early;
      early = null;
      await sayReply(reply.body);
    } else if (state.phase === 'starting') set({ phase: state.waitingSince ? 'thinking' : 'listening' });
  }

  async function finish() {
    if (!live) return;
    if (mode === 'talk' || !issueId) {
      end('ended');
      return;
    }
    io.rest(true);
    io.hush();
    stopPolling();
    window.clearTimeout(asideTimer);
    set({ phase: 'filling', problem: null, soFar: '' });
    const tasks = templeState().journal[day]?.morning?.tasks ?? [];
    try {
      const since = new Date(Date.now() - 1000).toISOString();
      const sent = await post(issueId, fillRequest(mode, tasks));
      seen.add(sent.id);
      // Answers to what was said before may still come first: the fill is the first answer that parses.
      let draft: CompanionDraft | null = null;
      for (let i = 0; i < 4 && !draft && live; i++) {
        const answer = await nextAnswer(issueId, seen, { since, agentName: agent.name, timeoutMs: 45_000 });
        const data = resultBlock(answer.body);
        if (mode === 'plan') {
          const value = morningFrom(data);
          if (value) draft = { kind: 'morning', day, value };
        } else {
          const value = eveningFrom(data, tasks.length);
          if (value) draft = { kind: 'evening', day, value };
        }
      }
      if (!live) return;
      end('ended');
      if (draft) onFilled(draft);
      else set({ problem: `${agent.name} couldn’t fill it in from this talk. Open it and fill it in yourself.` });
    } catch (error) {
      end('ended');
      set({ problem: `${error instanceof Error ? error.message : String(error)} Open it and fill it in yourself.` });
    }
  }

  function end(phase: 'ended' | 'failed') {
    const wasLive = live;
    live = false;
    window.clearTimeout(pollTimer);
    window.clearTimeout(quietTimer);
    window.clearTimeout(asideTimer);
    if (wasLive) {
      io.stop();
      flushJournalWords();
    }
    set({ phase, waitingSince: null, soFar: '', turn: 'idle' });
  }

  function rest(on: boolean) {
    if (!live) return;
    io.rest(on);
    if (on) set({ phase: 'resting', soFar: '' });
    else {
      set({ phase: state.waitingSince ? 'thinking' : 'listening', notice: null });
      restartQuiet();
    }
  }

  return {
    start,
    finish,
    stop: () => {
      if (live) end('ended');
    },
    rest,
    hush: () => io.hush(),
    level: () => io.level(),
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
