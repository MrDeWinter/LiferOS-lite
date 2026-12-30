/**
 * A world's own calendar: months with their days, hours in a day, how years are
 * counted and named, and eras. Pure. Kept apart from LiferOS's real calendar (region.ts), which is for real dates.
 *
 * Years are counted by an index `y` that runs on without a gap (… −2, −1, 0, 1 …). How it's shown is the calendar's:
 * with a year zero, `y` is the year; without one (as Earth's AD), index 0 is year 1 and index −1 is year 1 "before".
 * With eras, each era's years start again from its first (the Second Age's year 1), and the era's suffix follows.
 * A moment is { y, m, d, h } (month, day and hour from 0) and becomes a number of hours (`toHours`) to be placed and
 * compared; leap years aren't kept (an invented world's year is the same every year).
 */

export interface CalendarMonth {
  name: string;
  days: number;
}

export interface Era {
  id: string;
  name: string;
  /** Written after its years ("412 AS"). */
  suffix: string;
  /** The year index its first year is. */
  start: number;
}

export interface WorldCalendar {
  preset: 'earth' | 'simple' | 'own';
  months: CalendarMonth[];
  hoursPerDay: number;
  /** Years are counted …, −1, 0, 1, … (true) or …, 2, 1, then 1, 2, … (false, as BC and AD). */
  yearZero: boolean;
  /** Written after years from the start of the count ("AD", "AS"); "" for none. */
  after: string;
  /** Written after years before it ("BC", "BS"); "" shows them as negative numbers. */
  before: string;
  /** Eras, earliest first: each counts its own years. */
  eras: Era[];
}

export type Precision = 'year' | 'month' | 'day' | 'hour';
export const PRECISIONS: Precision[] = ['year', 'month', 'day', 'hour'];

export interface DateParts {
  y: number;
  m?: number;
  d?: number;
  h?: number;
}

const EARTH_MONTHS: CalendarMonth[] = [
  ['January', 31],
  ['February', 28],
  ['March', 31],
  ['April', 30],
  ['May', 31],
  ['June', 30],
  ['July', 31],
  ['August', 31],
  ['September', 30],
  ['October', 31],
  ['November', 30],
  ['December', 31],
].map(([name, days]) => ({ name: name as string, days: days as number }));

export const CALENDAR_PRESETS: Record<'earth' | 'simple', WorldCalendar> = {
  earth: { preset: 'earth', months: EARTH_MONTHS, hoursPerDay: 24, yearZero: false, after: 'AD', before: 'BC', eras: [] },
  simple: { preset: 'simple', months: Array.from({ length: 12 }, (_x, i) => ({ name: `Month ${i + 1}`, days: 30 })), hoursPerDay: 24, yearZero: false, after: '', before: '', eras: [] },
};

/** The calendar a world has before its author sets one. */
export const DEFAULT_CALENDAR = CALENDAR_PRESETS.simple;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const int = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback);
export const YEAR_LIMIT = 10_000_000;

export function cleanCalendar(raw: unknown): WorldCalendar {
  if (!raw || typeof raw !== 'object') return DEFAULT_CALENDAR;
  const r = raw as Record<string, unknown>;
  const months: CalendarMonth[] = [];
  for (const m of Array.isArray(r.months) ? r.months : []) {
    const mm = m as Record<string, unknown>;
    const name = str(mm?.name, 40);
    if (name) months.push({ name, days: int(mm.days, 1, 1000, 30) });
  }
  const eras: Era[] = [];
  for (const e of Array.isArray(r.eras) ? r.eras : []) {
    const ee = e as Record<string, unknown>;
    const name = str(ee?.name, 60);
    if (!name || typeof ee.id !== 'string' || !/^[A-Za-z0-9_.:-]{1,80}$/.test(ee.id) || eras.some((x) => x.id === ee.id)) continue;
    eras.push({ id: ee.id, name, suffix: str(ee.suffix, 12), start: int(ee.start, -YEAR_LIMIT, YEAR_LIMIT, 0) });
  }
  eras.sort((a, b) => a.start - b.start);
  return {
    preset: r.preset === 'earth' || r.preset === 'own' ? r.preset : 'simple',
    months: (months.length ? months : DEFAULT_CALENDAR.months).slice(0, 40),
    hoursPerDay: int(r.hoursPerDay, 1, 200, 24),
    yearZero: r.yearZero === true,
    after: str(r.after, 12),
    before: str(r.before, 12),
    eras: eras.slice(0, 40),
  };
}

// ---- Counting ---------------------------------------------------------------------------------------------------------

export const daysInYear = (cal: WorldCalendar) => cal.months.reduce((s, m) => s + m.days, 0);
export const hoursInYear = (cal: WorldCalendar) => daysInYear(cal) * cal.hoursPerDay;
const daysBefore = (cal: WorldCalendar, m: number) => cal.months.slice(0, m).reduce((s, x) => s + x.days, 0);

/** A moment kept within its calendar (a month that isn't there becomes the last, and so on). */
export function clampParts(cal: WorldCalendar, p: DateParts): DateParts {
  const out: DateParts = { y: Math.round(Math.max(-YEAR_LIMIT, Math.min(YEAR_LIMIT, p.y))) };
  if (p.m !== undefined) {
    out.m = Math.max(0, Math.min(cal.months.length - 1, Math.round(p.m)));
    if (p.d !== undefined) {
      out.d = Math.max(0, Math.min(cal.months[out.m]!.days - 1, Math.round(p.d)));
      if (p.h !== undefined) out.h = Math.max(0, Math.min(cal.hoursPerDay - 1, Math.round(p.h)));
    }
  }
  return out;
}

/** A moment as hours from the start of year index 0. */
export function toHours(cal: WorldCalendar, p: DateParts): number {
  const c = clampParts(cal, p);
  return c.y * hoursInYear(cal) + (daysBefore(cal, c.m ?? 0) + (c.d ?? 0)) * cal.hoursPerDay + (c.h ?? 0);
}

/** Hours back to a moment, as exact as `precision`. */
export function fromHours(cal: WorldCalendar, hours: number, precision: Precision = 'hour'): DateParts {
  const perYear = hoursInYear(cal);
  const y = Math.floor(hours / perYear);
  if (precision === 'year') return { y };
  let rest = Math.floor(hours - y * perYear);
  let m = 0;
  while (m < cal.months.length - 1 && rest >= cal.months[m]!.days * cal.hoursPerDay) {
    rest -= cal.months[m]!.days * cal.hoursPerDay;
    m += 1;
  }
  if (precision === 'month') return { y, m };
  const d = Math.min(cal.months[m]!.days - 1, Math.floor(rest / cal.hoursPerDay));
  if (precision === 'day') return { y, m, d };
  return { y, m, d, h: Math.min(cal.hoursPerDay - 1, rest - d * cal.hoursPerDay) };
}

export const precisionOf = (p: DateParts): Precision => (p.h !== undefined ? 'hour' : p.d !== undefined ? 'day' : p.m !== undefined ? 'month' : 'year');

/** A moment cut to a precision (an event on a timeline that counts in years keeps its year). */
export function toPrecision(p: DateParts, precision: Precision): DateParts {
  if (precision === 'year') return { y: p.y };
  if (precision === 'month') return { y: p.y, ...(p.m !== undefined ? { m: p.m } : {}) };
  if (precision === 'day') return { y: p.y, ...(p.m !== undefined ? { m: p.m, ...(p.d !== undefined ? { d: p.d } : {}) } : {}) };
  return p;
}

// ---- Names --------------------------------------------------------------------------------------------------------------

export const eraOf = (cal: WorldCalendar, y: number): Era | undefined => {
  let found: Era | undefined;
  for (const e of cal.eras) if (y >= e.start) found = e;
  return found;
};

/** How a year index is written ("412 AS", "3 BC", "−20"). */
export function yearName(cal: WorldCalendar, y: number): string {
  const nf = (n: number) => new Intl.NumberFormat(undefined, { useGrouping: Math.abs(n) >= 10000 }).format(n);
  const era = eraOf(cal, y);
  if (era) {
    const n = y - era.start + (cal.yearZero ? 0 : 1);
    return era.suffix ? `${nf(n)} ${era.suffix}` : `${nf(n)}`;
  }
  if (cal.yearZero) {
    if (y < 0) return cal.before ? `${nf(-y)} ${cal.before}` : `−${nf(-y)}`;
    return cal.after ? `${nf(y)} ${cal.after}` : nf(y);
  }
  if (y < 0) return cal.before ? `${nf(-y)} ${cal.before}` : `−${nf(-y)}`;
  return cal.after ? `${nf(y + 1)} ${cal.after}` : nf(y + 1);
}

const twoDigits = (n: number) => String(n).padStart(2, '0');

/** A moment in words, as exact as it is ("3 Frostmoon 412 AS, 14:00"). */
export function dateName(cal: WorldCalendar, p: DateParts): string {
  const c = clampParts(cal, p);
  const year = yearName(cal, c.y);
  if (c.m === undefined) return year;
  const month = cal.months[c.m]!.name;
  if (c.d === undefined) return `${month} ${year}`;
  const day = `${c.d + 1} ${month} ${year}`;
  if (c.h === undefined) return day;
  return cal.hoursPerDay === 24 ? `${day}, ${twoDigits(c.h)}:00` : `${day}, hour ${c.h + 1}`;
}

/**
 * A date as people write it: "412 AS", "Frostmoon 412", "3 Frostmoon 412 AS", "3 BC", "-20", "412 AS 14:00", or "Year
 * 3 of the Second Age". Months by name (or the start of one), eras by name or suffix. Null when it isn't a date.
 */
export function parseDate(cal: WorldCalendar, text: string): DateParts | null {
  let t = text.replace(/−/g, '-').replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  let h: number | undefined;
  const time = /\s(\d{1,3}):(\d{2})$|\shour\s(\d{1,3})$/i.exec(` ${t}`);
  if (time) {
    h = time[1] !== undefined ? Number(time[1]) : Number(time[3]) - 1;
    t = ` ${t}`.slice(0, time.index).trim();
  }
  // "Year 3 of the Second Age"
  const ofEra = /^year\s+(-?\d+)\s+(?:of\s+)?(?:the\s+)?(.+)$/i.exec(t);
  if (ofEra) {
    const era = cal.eras.find((e) => e.name.toLowerCase().replace(/^the\s+/, '') === ofEra[2]!.toLowerCase().replace(/^the\s+/, ''));
    if (!era) return null;
    return { y: era.start + Number(ofEra[1]) - (cal.yearZero ? 0 : 1) };
  }
  const words = t.split(' ');
  // The year: the last number, with what follows it as its suffix.
  let yi = -1;
  for (let i = words.length - 1; i >= 0; i -= 1) {
    if (/^-?\d[\d.]*$/.test(words[i]!.replace(/[. ]/g, ''))) {
      yi = i;
      break;
    }
  }
  if (yi < 0) return null;
  const raw = Number(words[yi]!.replace(/[. ]/g, ''));
  if (!Number.isFinite(raw)) return null;
  const suffix = words.slice(yi + 1).join(' ').toLowerCase();
  let y: number;
  const era = suffix ? cal.eras.find((e) => e.suffix.toLowerCase() === suffix || e.name.toLowerCase() === suffix) : undefined;
  if (era) y = era.start + raw - (cal.yearZero ? 0 : 1);
  else if (suffix && cal.before && suffix === cal.before.toLowerCase()) y = cal.yearZero ? -raw : -raw;
  else if (suffix && !(cal.after && suffix === cal.after.toLowerCase())) return null;
  else if (raw < 0) y = raw;
  else y = cal.yearZero ? raw : raw - 1;
  // Before the year: a month, and a day before that.
  const before = words.slice(0, yi);
  const out: DateParts = { y };
  if (before.length) {
    const monthWord = before[before.length - 1]!.toLowerCase();
    const m = cal.months.findIndex((x) => x.name.toLowerCase() === monthWord);
    const m2 = m >= 0 ? m : monthWord.length >= 3 ? cal.months.findIndex((x) => x.name.toLowerCase().startsWith(monthWord)) : -1;
    if (m2 < 0) return null;
    out.m = m2;
    if (before.length >= 2) {
      const d = Number(before[before.length - 2]!.replace(/(st|nd|rd|th)$/i, ''));
      if (!Number.isInteger(d) || d < 1) return null;
      out.d = d - 1;
      if (h !== undefined) out.h = h;
    }
    if (before.length > 2) return null;
  }
  return clampParts(cal, out);
}

// ---- The scale along a timeline -----------------------------------------------------------------------------------------

export interface Tick {
  hours: number;
  label: string;
  /** A bigger mark (a year among months, a month among days). */
  major: boolean;
}

const YEAR_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10_000, 20_000, 50_000, 100_000, 250_000, 500_000, 1_000_000];

/** The marks for a stretch of time `from`–`to` (hours) drawn at `pxPerHour`, at least `gap` px apart. */
export function ticksFor(cal: WorldCalendar, from: number, to: number, pxPerHour: number, gap = 80): Tick[] {
  const perYear = hoursInYear(cal);
  const out: Tick[] = [];
  const yearPx = perYear * pxPerHour;
  if (yearPx < gap * 1.2 || cal.months.length < 2) {
    const step = YEAR_STEPS.find((s) => s * yearPx >= gap) ?? YEAR_STEPS[YEAR_STEPS.length - 1]!;
    const first = Math.floor(Math.floor(from / perYear) / step) * step;
    for (let y = first; y * perYear <= to && out.length < 400; y += step) out.push({ hours: y * perYear, label: yearName(cal, y), major: y % (step * 5) === 0 });
    return out;
  }
  const dayPx = cal.hoursPerDay * pxPerHour;
  const shortestMonth = Math.min(...cal.months.map((m) => m.days));
  if (shortestMonth * dayPx < gap * 1.1) {
    // Months, every one or every few.
    const every = [1, 2, 3, 4, 6].find((k) => (k * daysInYear(cal) * dayPx) / cal.months.length >= gap) ?? 6;
    for (let y = Math.floor(from / perYear); y * perYear <= to && out.length < 400; y += 1) {
      for (let m = 0; m < cal.months.length; m += every) {
        const at = toHours(cal, { y, m });
        if (at < from - perYear || at > to) continue;
        out.push({ hours: at, label: m === 0 ? yearName(cal, y) : cal.months[m]!.name, major: m === 0 });
      }
    }
    return out;
  }
  if (dayPx >= gap * 1.5 && cal.hoursPerDay > 1) {
    // Hours.
    const every = [1, 2, 3, 4, 6, 8, 12].find((k) => k * pxPerHour >= gap) ?? cal.hoursPerDay;
    const start = Math.floor(from / cal.hoursPerDay) * cal.hoursPerDay;
    for (let at = start; at <= to && out.length < 400; at += every) {
      const p = fromHours(cal, at, 'hour');
      const midnight = (p.h ?? 0) === 0;
      out.push({ hours: at, label: midnight ? `${(p.d ?? 0) + 1} ${cal.months[p.m ?? 0]!.name}` : cal.hoursPerDay === 24 ? `${twoDigits(p.h ?? 0)}:00` : `hour ${(p.h ?? 0) + 1}`, major: midnight });
    }
    return out;
  }
  // Days.
  const every = [1, 2, 5, 10, 15].find((k) => k * dayPx >= gap) ?? 15;
  const startDay = Math.floor(from / cal.hoursPerDay);
  for (let day = startDay; day * cal.hoursPerDay <= to && out.length < 400; day += 1) {
    const p = fromHours(cal, day * cal.hoursPerDay, 'day');
    const first = (p.d ?? 0) === 0;
    if (!first && (p.d ?? 0) % every !== 0) continue;
    out.push({ hours: day * cal.hoursPerDay, label: first ? `${cal.months[p.m ?? 0]!.name}${p.m === 0 ? ` ${yearName(cal, p.y)}` : ''}` : String((p.d ?? 0) + 1), major: first });
  }
  return out;
}

/** How long a stretch is, in plain words ("about 340 years", "3 months"). */
export function spanName(cal: WorldCalendar, hours: number): string {
  const perYear = hoursInYear(cal);
  const nf = (n: number, digits = 0) => new Intl.NumberFormat(undefined, { maximumFractionDigits: digits }).format(n);
  if (hours >= perYear) {
    const y = hours / perYear;
    return `${y >= 10 ? 'about ' : ''}${nf(y, y < 10 ? 1 : 0)} ${Math.round(y * 10) / 10 === 1 ? 'year' : 'years'}`;
  }
  const perMonth = perYear / Math.max(1, cal.months.length);
  if (hours >= perMonth) {
    const m = Math.round(hours / perMonth);
    return `about ${m} ${m === 1 ? 'month' : 'months'}`;
  }
  const d = Math.round(hours / cal.hoursPerDay);
  if (d >= 1) return `${d} ${d === 1 ? 'day' : 'days'}`;
  return `${Math.max(1, Math.round(hours))} hours`;
}
