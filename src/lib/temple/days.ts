/**
 * Days as the Temple counts them: YYYY-MM-DD by this computer's calendar, so
 * "today" is the person's today and clock changes never shift a day.
 */

const pad = (n: number) => String(n).padStart(2, '0');

/** A day as YYYY-MM-DD, by this computer's calendar. */
export const dayKey = (date: Date = new Date()): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export const isDayKey = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** Midnight of a YYYY-MM-DD day. */
export function dateOf(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export function daysBetween(a: string, b: string): number {
  const utc = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(b) - utc(a)) / 86_400_000);
}

export function addDays(key: string, days: number): string {
  const date = dateOf(key);
  date.setDate(date.getDate() + days);
  return dayKey(date);
}

/** The day an ISO time falls on, here. */
export const dayOfTime = (iso: string): string => dayKey(new Date(iso));

/** The month a day is in, as YYYY-MM. */
export const monthOf = (key: string): string => key.slice(0, 7);
