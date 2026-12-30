import { DEFAULT_REGION, type PersonRegion } from './people';

/**
 * The signed-in person's Language & region choices (Settings → Language &
 * region), for code that formats dates, starts weeks or picks a currency
 * outside React. App keeps it in step with whoever is using LiferOS.
 */

let current: PersonRegion = DEFAULT_REGION;

export function setActiveRegion(region: PersonRegion): void {
  current = region;
}

export const activeRegion = (): PersonRegion => current;

/** The locale dates are written in: the person's chosen order, or the browser's own. */
export function dateLocale(): string | undefined {
  switch (current.dateOrder) {
    case 'dmy':
      return 'en-GB';
    case 'mdy':
      return 'en-US';
    case 'ymd':
      return 'en-CA';
    default:
      return undefined;
  }
}

/** 0 = Sunday, 1 = Monday, 6 = Saturday (as Date.getDay counts). */
export function weekStartDay(): number {
  return current.weekStart === 'sunday' ? 0 : current.weekStart === 'saturday' ? 6 : 1;
}

/** How many days `date` is past the first day of its week (0…6). */
export const daysIntoWeek = (date: Date): number => (date.getDay() - weekStartDay() + 7) % 7;

/** Midnight on the first day of the week that holds `date`. */
export function startOfWeek(date: Date): Date {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  start.setDate(start.getDate() - daysIntoWeek(start));
  return start;
}

/** Short weekday names in week order, starting on the person's first day. */
export function weekdayNames(style: 'short' | 'narrow' | 'long' = 'short'): string[] {
  const sunday = new Date(2026, 0, 4); // a Sunday
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(sunday);
    d.setDate(sunday.getDate() + ((weekStartDay() + i) % 7));
    return d.toLocaleDateString(dateLocale(), { weekday: style });
  });
}

/** The person's currency first, then the usual ones. */
export function currencyChoices(common: readonly string[]): string[] {
  return [...new Set([current.currency, ...common])];
}
