import type { CvDate } from '../../types/crm';

/**
 * Dates as CVs write them ("Mar 2021 – present", "03/2021 - 05/2023", "2019–2021", "jan 2020 – nu"), read the same
 * way by the CV check and by splitting a CV into parts. A month that isn't given stays unknown ("2021").
 */

const YEAR = '(19[5-9]\\d|20[0-3]\\d)';
const MONTH_BEFORE = '(?:(\\d{1,2})[./-]\\s*|([A-Za-zÀ-ÿ]{3,9})\\.?\\s+)?';
const MONTH_AFTER = '(?:[-/.](0?[1-9]|1[0-2])(?!\\d))?';
const NOW = '(present|now|current|today|ongoing|date|nu|nå|idag|i dag|pågående|nuvarande|nuværende|dato|heute|jetzt|aktuell|heden|présent|actualidad|actual)';
const DASH = '\\s*(?:-|–|—|to|till|til|bis|tot|à|a|until)\\s*';

/** A date range in a line. Its groups: start month as a number or a name, start year, start month after the year, the same for the end, or "now". */
export const RANGE = new RegExp(`${MONTH_BEFORE}${YEAR}${MONTH_AFTER}${DASH}(?:${MONTH_BEFORE}${YEAR}${MONTH_AFTER}|${NOW})`, 'i');
export const RANGES = new RegExp(RANGE.source, 'gi');
const ONE = new RegExp(`^${MONTH_BEFORE}${YEAR}${MONTH_AFTER}$`, 'i');

const MONTHS: Record<string, number> = {
  jan: 1, ene: 1, feb: 2, fév: 2, mar: 3, mär: 3, mrt: 3, apr: 4, avr: 4, abr: 4, may: 5, maj: 5, mai: 5, mei: 5, jun: 6, jul: 7, aug: 8, ago: 8,
  sep: 9, set: 9, okt: 10, oct: 10, nov: 11, dec: 12, dez: 12, des: 12, déc: 12, dic: 12,
};
export const monthOf = (number: string | undefined, name: string | undefined): number | undefined => {
  if (number) {
    const n = Number(number);
    return n >= 1 && n <= 12 ? n : undefined;
  }
  return name ? MONTHS[name.toLowerCase().slice(0, 3)] : undefined;
};

const asDate = (year: string, month: number | undefined): CvDate => (month ? `${year}-${String(month).padStart(2, '0')}` : year);

export interface ReadRange {
  start: CvDate;
  /** Left out when it's ongoing. */
  end?: CvDate;
  present: boolean;
  /** The words the range was written with. */
  text: string;
}

/** The first date range a line names. */
export function readRange(line: string): ReadRange | null {
  const m = RANGE.exec(line);
  if (!m) return null;
  const [text, sNum, sName, sYear, sAfter, eNum, eName, eYear, eAfter, now] = m;
  const start = asDate(sYear, monthOf(sNum, sName) ?? (sAfter ? Number(sAfter) : undefined));
  if (now) return { start, present: true, text };
  return { start, end: asDate(eYear, monthOf(eNum, eName) ?? (eAfter ? Number(eAfter) : undefined)), present: false, text };
}

/** One date ("Mar 2021", "2021-03", "03/2021", "2021", "2021-03-15"), or undefined. */
export function readDate(value: string | undefined | null): CvDate | undefined {
  const text = String(value ?? '').trim();
  if (!text) return undefined;
  const iso = /^(19[5-9]\d|20[0-3]\d)(?:-(0[1-9]|1[0-2])(?:-\d{2})?)?$/.exec(text);
  if (iso) return iso[2] ? `${iso[1]}-${iso[2]}` : iso[1];
  const m = ONE.exec(text);
  if (m) return asDate(m[3], monthOf(m[1], m[2]) ?? (m[4] ? Number(m[4]) : undefined));
  const year = /\b(19[5-9]\d|20[0-3]\d)\b/.exec(text);
  return year ? year[1] : undefined;
}

/** Months since year 0 for a date: a missing month counts as January (or December, for an end). */
export function monthsOf(date: CvDate, end = false): number {
  const [y, m] = date.split('-').map(Number);
  return y * 12 + (m ? m - 1 : end ? 11 : 0);
}
