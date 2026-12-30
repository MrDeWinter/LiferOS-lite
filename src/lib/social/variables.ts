import { dateLocale } from '../region';
import { PROVIDERS } from './providers';
import type { SocialAccount, SocialVariable } from './types';

/**
 * Variables: words in a post written between double curly brackets, like {{weekday}} or {{shop}}, that become
 * their value when the post goes out, for each account on its own. Some LiferOS knows (the day, the account's name…);
 * the rest the person writes once (Social → Library → Variables). A variable LiferOS doesn't know is said in words
 * before the post can go out, never posted as it stands.
 */

export const BUILTIN_VARIABLES = {
  date: 'The day it goes out, like 3 November',
  weekday: 'The weekday it goes out, like Tuesday',
  month: 'The month it goes out, like November',
  year: 'The year it goes out, like 2026',
  time: 'The time it goes out, like 09:30',
  account: 'The name of the account it goes to',
  handle: 'The handle of the account it goes to',
  network: 'The network it goes to, like Mastodon',
} as const;

export const BUILTIN_NAMES = Object.keys(BUILTIN_VARIABLES);

const PATTERN = /\{\{\s*([A-Za-z][A-Za-z0-9_]{0,29})\s*\}\}/g;

/** What a variable can be called: letters, digits and underscores, starting with a letter. */
export const isVariableName = (name: string) => /^[a-z][a-z0-9_]{0,29}$/.test(name) && !BUILTIN_NAMES.includes(name);

/** A name as typed, made into one a variable can have: lower case, spaces and dashes to underscores. */
export const variableNameFrom = (typed: string) => typed.trim().toLowerCase().replace(/[\s-]+/g, '_').replace(/[^a-z0-9_]/g, '').replace(/^[^a-z]+/, '').slice(0, 30);

/** The variables a text uses, lower case, each once, in order. */
export function variablesIn(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(PATTERN)) {
    const name = m[1]!.toLowerCase();
    if (!found.includes(name)) found.push(name);
  }
  return found;
}

/** The variables in a text that are neither LiferOS's own nor the person's. */
export function unknownVariables(text: string, custom: Pick<SocialVariable, 'name'>[]): string[] {
  const known = new Set([...BUILTIN_NAMES, ...custom.map((v) => v.name)]);
  return variablesIn(text).filter((name) => !known.has(name));
}

export interface VariableContext {
  custom: Pick<SocialVariable, 'name' | 'value'>[];
  /** The moment it goes out (or now, for a post with no time yet). */
  when: Date;
  /** Language and date order of the person; undefined for the browser's. */
  locale?: string;
}

/** The context for a post: the person's own variables, and the time it goes out. */
export function contextFor(custom: SocialVariable[], scheduledAt: string | undefined, now = Date.now()): VariableContext {
  return { custom, when: new Date(scheduledAt ? Date.parse(scheduledAt) : now), locale: dateLocale() };
}

/** What a built-in variable says for this account. */
function builtin(name: string, account: Pick<SocialAccount, 'provider' | 'name' | 'handle'> | undefined, context: VariableContext): string | undefined {
  const { when, locale } = context;
  switch (name) {
    case 'date':
      return when.toLocaleDateString(locale, { day: 'numeric', month: 'long' });
    case 'weekday':
      return when.toLocaleDateString(locale, { weekday: 'long' });
    case 'month':
      return when.toLocaleDateString(locale, { month: 'long' });
    case 'year':
      return String(when.getFullYear());
    case 'time':
      return `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
    case 'account':
      return account?.name;
    case 'handle':
      return account?.handle;
    case 'network':
      return account ? PROVIDERS[account.provider].name : undefined;
    default:
      return undefined;
  }
}

/** A text with its variables filled in for one account. A variable that isn't known stays as it was written. */
export function resolveText(text: string, account: Pick<SocialAccount, 'provider' | 'name' | 'handle'> | undefined, context: VariableContext): string {
  if (!text.includes('{{')) return text;
  return text.replace(PATTERN, (whole, raw: string) => {
    const name = raw.toLowerCase();
    return builtin(name, account, context) ?? context.custom.find((v) => v.name === name)?.value ?? whole;
  });
}
