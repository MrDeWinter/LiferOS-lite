import { weekdayNames, weekStartDay } from '../../lib/region';

/** Weekdays in the person's own week order: [day number (0 Sunday … 6 Saturday), short name]. */
export function weekOrder(): [number, string][] {
  const names = weekdayNames('short');
  return Array.from({ length: 7 }, (_, i) => [(weekStartDay() + i) % 7, names[i]]);
}

/** A rest time in words: "No timer", "45 s", "2 min", "2 min 30 s". */
export const restWords = (s: number) => (s === 0 ? 'No timer' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`);
