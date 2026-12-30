import { useSyncExternalStore } from 'react';
import { businessStatus, readBusinessTask, resultBlock } from '../business';
import { startBusiness } from '../chat/agents';
import { isWebEdition } from '../edition';
import { cleanFoodItem, looksLikeDrink, MEAL_SLOTS, recentMeals, SLOT_LABELS, slotIn, type FoodItem, type Meal, type MealSlot } from './meal';
import { mealsState } from './mealStore';

/**
 * Reading food from a photo or a line of text, always through The Business: a task for the person's Food reader (an agent on LiferOS's fast chat adapter, one vision call through
 * OpenRouter with their key) carrying the photos as attachments. The task is made without waking the agent, the photos
 * go on it, and only then is it woken, so the agent never runs before its photos are there. Its answer is a
 * `liferos-result` comment on the task (skills/liferos-business/food-reader/AGENTS.md). The Business runs on the
 * computer only, so with the computer off a photo waits on the phone until it's back.
 */

export interface Reading {
  title: string;
  items: FoodItem[];
  sure: 'high' | 'medium' | 'low';
  note?: string;
  /** The meal it was, when the person said (their words, or the reader's answer). */
  slot?: MealSlot;
  /** The agent that read it. */
  by: string;
}

export interface ReaderChoice {
  agent?: { id: string; companyId: string; name: string };
}

/**
 * How carefully the Food reader reads: the model its agent answers with (OpenRouter's names). A photo is about 5,000
 * tokens in and 1,000 to 2,000 out, so the prices are rough, per photo, at OpenRouter's prices of 2026-12-03.
 */
export const READING_MODELS = [
  { value: 'quick', model: 'anthropic/claude-haiku-5.5', label: 'Quick', name: 'Claude Haiku 5.5', cost: 'about a tenth of a cent a photo', says: 'Answers in a few seconds; a rougher guess at amounts.' },
  { value: 'careful', model: 'anthropic/claude-sonnet-5.5', label: 'Careful', name: 'Claude Sonnet 5.5', cost: 'about 2 cents a photo', says: 'Better at judging amounts and what’s in a dish; a few seconds more.' },
  { value: 'thorough', model: 'anthropic/claude-opus-5.5', label: 'Most careful', name: 'Claude Opus 5.5', cost: 'about 5 cents a photo', says: 'The closest reading of mixed plates and labels; the slowest.' },
] as const;
export type ReadingModel = (typeof READING_MODELS)[number]['value'];
export const readingModelOf = (model: string | null | undefined) => READING_MODELS.find((m) => m.model === model);

const keyFor = (personId: string) => `liferos.food.reader.v1.${personId}`;
const EVENT = 'liferos:food-reader';
const cache = new Map<string, { raw: string | null; value: ReaderChoice }>();

export function readerOf(personId: string): ReaderChoice {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(keyFor(personId));
  } catch {
    return {};
  }
  const kept = cache.get(personId);
  if (kept && kept.raw === raw) return kept.value;
  let value: ReaderChoice = {};
  try {
    const p = raw ? (JSON.parse(raw) as ReaderChoice) : null;
    if (p?.agent?.id && p.agent.companyId) value = { agent: { id: String(p.agent.id), companyId: String(p.agent.companyId), name: String(p.agent.name ?? 'Food reader') } };
  } catch {
    value = {};
  }
  cache.set(personId, { raw, value });
  return value;
}

export function setReader(personId: string, choice: ReaderChoice): void {
  try {
    localStorage.setItem(keyFor(personId), JSON.stringify(choice));
  } catch {
    // storage blocked: it stays as it was
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useReader(personId: string): ReaderChoice {
  return useSyncExternalStore(
    (onChange) => {
      const fromElsewhere = (e: StorageEvent) => e.key === keyFor(personId) && onChange();
      window.addEventListener(EVENT, onChange);
      window.addEventListener('storage', fromElsewhere);
      return () => {
        window.removeEventListener(EVENT, onChange);
        window.removeEventListener('storage', fromElsewhere);
      };
    },
    () => readerOf(personId),
    () => ({}),
  );
}

const round = (n: number) => Math.round(n);

/**
 * The person's own recent meals, as lines for the reader: what they ate and the numbers they checked before saving, so
 * the same food reads the same way each time (newest first, each title once, at most `limit`, within `maxChars`).
 */
export function knownMealsLines(meals: readonly Meal[], limit = 12, maxChars = 2500): string[] {
  const lines: string[] = [];
  let used = 0;
  for (const meal of recentMeals(meals.filter((m) => m.items.length), limit)) {
    const items = meal.items
      .slice(0, 8)
      .map((i) => `${i.name}${i.grams ? ` ${round(i.grams)} ${i.drink ? 'ml' : 'g'}` : i.serving ? ` (${i.serving})` : ''}: ${round(i.kcal)} kcal, P ${round(i.protein)} C ${round(i.carbs)} F ${round(i.fat)}`)
      .join('; ');
    const line = `- ${meal.title}: ${items}`;
    if (used + line.length > maxChars) break;
    lines.push(line);
    used += line.length;
  }
  return lines;
}

/** The task's words: what to read, and how many photos to wait for. */
export function readingBrief(input: { photos: number; text?: string; slot?: MealSlot; known?: readonly string[] }): { title: string; description: string } {
  const what = input.photos ? `${input.photos === 1 ? 'A photo' : `${input.photos} photos`} of food or drink` : 'A description of food or drink';
  return {
    title: 'Read a meal',
    description: [
      `${what} for the person’s food log. Read it as your instructions say and answer with the liferos-result block only.`,
      // Said with every task, so a Food reader added before these were in its instructions knows them too.
      'Be exact about amounts: first write in "seen" what shows the scale (plate, bowl, glass, cutlery, packaging) and how much each food covers; split a plate into its parts (meat, potato or rice, each vegetable, sauce or dressing), one item each; weigh each in grams from that scale (photos make food look smaller, so when unsure take the larger amount); count the butter, oil, cream and dressing you can’t see; use a label’s or a known brand’s own numbers when there is one; and check that kcal ≈ 4 × protein + 4 × carbs + 9 × fat.',
      'Mark each drink that counts as water with "drink": true and its amount in ml as "grams" (water, tea, coffee, milk, juice, soft drinks; not alcohol, not soup).',
      `If the person says which meal it was, add "slot": "breakfast", "lunch", "dinner" or "snack". Otherwise leave it out${input.slot ? ` (by the clock it’s ${SLOT_LABELS[input.slot].toLowerCase()}, and they can change it)` : ''}. Don’t mention which meal it is in "note".`,
      input.text?.trim() ? `The person says: “${input.text.trim().slice(0, 600)}”` : '',
      input.known?.length
        ? `The person’s own recent meals, with the numbers they checked before saving (P protein, C carbs, F fat, in grams). If this is the same food, keep its numbers per gram like theirs; the amount still comes from this photo or their words:\n${input.known.join('\n')}`
        : '',
      `Photos attached: ${input.photos}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  };
}

/** What the agent answered, as items the person checks (nothing it said that isn't food). */
export function readingOf(data: Record<string, unknown>, by: string, text?: string): Reading {
  // A drink the agent didn't mark either way is guessed from its name (the person ticks or unticks it).
  const items = (Array.isArray(data.items) ? data.items : [])
    .map((raw) => {
      const item = cleanFoodItem(raw);
      if (!item || typeof (raw as { drink?: unknown }).drink === 'boolean') return item;
      return looksLikeDrink(item.name) ? { ...item, drink: true } : item;
    })
    .filter((i): i is FoodItem => i !== null)
    .slice(0, 20);
  const title = typeof data.title === 'string' && data.title.trim() ? data.title.trim().slice(0, 120) : items.map((i) => i.name).join(', ').slice(0, 120);
  const sure = data.sure === 'high' || data.sure === 'low' ? data.sure : 'medium';
  const note = typeof data.note === 'string' && data.note.trim() ? data.note.trim().slice(0, 300) : undefined;
  // The person's own words decide first ("…for breakfast"); else the reader's answer, if it's a meal LiferOS knows.
  const slot = slotIn(text) ?? (MEAL_SLOTS.includes(data.slot as MealSlot) ? (data.slot as MealSlot) : undefined);
  return { title, items, sure, ...(note ? { note } : {}), ...(slot ? { slot } : {}), by };
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const json = async <T,>(r: Response): Promise<T> => {
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `The Business answered ${r.status}.`);
  }
  return r.json() as Promise<T>;
};

/** A data address (or a Blob) as a file The Business takes. */
async function asFile(photo: Blob | string, i: number): Promise<File> {
  const blob = typeof photo === 'string' ? await (await fetch(photo)).blob() : photo;
  const type = /^image\/(jpeg|png|webp)$/.test(blob.type) ? blob.type : 'image/jpeg';
  return new File([blob], `meal-${i + 1}.${type.split('/')[1]}`, { type });
}

export class NoReader extends Error {
  constructor(message: string, readonly code: 'no-business' | 'no-reader') {
    super(message);
  }
}

/** How long a reading may take before it's given up (a fast model answers in seconds; The Business may be starting). */
const READ_MS = 120_000;

/** Reads food from photos and/or words through the person's Food reader. */
/** How long The Business may take to start for a reading (after an update or a restart it can take a few minutes). */
const START_MS = 180_000;

export async function readFood(
  personId: string,
  input: { photos: (Blob | string)[]; text?: string; slot?: MealSlot },
  { onTask, onStage }: { onTask?: (issueId: string) => void; onStage?: (stage: 'starting' | 'reading') => void } = {},
): Promise<Reading> {
  const agent = readerOf(personId).agent;
  if (!agent) throw new NoReader('Set up photo reading first: Settings → The Temple → Food.', 'no-reader');
  if (isWebEdition) throw new NoReader('Photos are read by The Business on your computer, which can’t be reached right now.', 'no-business');
  // The person asked for this reading, so The Business is started when it isn't running, and waited for: it was
  // given only a minute before, and after LiferOS updated (2026-11-20) it took longer, so the reading gave up empty.
  let status = await businessStatus(agent.companyId).catch(() => null);
  if (!status?.running) {
    onStage?.('starting');
    await startBusiness().catch(() => undefined);
    for (let waited = 0; !status?.running && waited < START_MS; waited += 2000) {
      await pause(2000);
      status = await businessStatus(agent.companyId).catch(() => null);
    }
  }
  if (!status?.running) throw new NoReader('The Business didn’t start on your computer within three minutes, so the Food reader couldn’t read it. Try again in a moment.', 'no-business');
  onStage?.('reading');
  if (!input.photos.length && !input.text?.trim()) throw new Error('Take a photo or say what it was first.');
  // The meals this window has for the person (the Temple connects them wherever readings start).
  const meals = mealsState();
  const known = meals.personId === personId ? knownMealsLines(meals.meals) : [];
  const brief = readingBrief({ photos: Math.min(4, input.photos.length), text: input.text, slot: input.slot, known });
  // Made without waking the agent (backlog), so it never runs before its photos are on it.
  const issue = await json<{ id: string }>(
    await fetch(`/api/companies/${agent.companyId}/issues`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...brief, status: 'backlog', priority: 'medium', assigneeAgentId: agent.id }) }),
  );
  onTask?.(issue.id);
  for (const [i, photo] of input.photos.slice(0, 4).entries()) {
    const form = new FormData();
    form.append('file', await asFile(photo, i));
    await json(await fetch(`/api/companies/${agent.companyId}/issues/${issue.id}/attachments`, { method: 'POST', body: form }));
  }
  await json(await fetch(`/api/issues/${issue.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'todo' }) }));
  const started = Date.now();
  while (Date.now() - started < READ_MS) {
    await pause(1500);
    const task = await readBusinessTask(issue.id).catch(() => null);
    if (!task) throw new Error('The reading’s task was deleted in The Business.');
    for (const comment of task.comments) {
      const data = resultBlock(comment);
      if (data && Array.isArray(data.items)) return readingOf(data, agent.name, input.text);
    }
    if (task.status === 'cancelled') throw new Error('The reading was stopped in The Business.');
  }
  throw new Error(`${agent.name} didn’t answer within two minutes. Try again, or type it in.`);
}
