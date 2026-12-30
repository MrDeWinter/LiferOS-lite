import type { CrmLocation, EmployeeRange, Money, Temperature } from '../../types/crm';
import { dateLocale } from '../region';

/** €38,000 — whole units; money in the CRM is shown in its own currency (EUR by default). */
export function formatMoney(money: Money | undefined): string {
  if (!money || !Number.isFinite(money.amount)) return '';
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: money.currency || 'EUR', maximumFractionDigits: 0 }).format(money.amount);
  } catch {
    return `${money.amount.toLocaleString()} ${money.currency}`;
  }
}

/** €64.5K — for tight spaces such as column totals. */
export function formatMoneyCompact(money: Money | undefined): string {
  if (!money || !Number.isFinite(money.amount)) return '';
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: money.currency || 'EUR', notation: 'compact', maximumFractionDigits: 1 }).format(money.amount);
  } catch {
    return formatMoney(money);
  }
}

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

/** "3 days ago", "in 2 weeks", "just now". */
export function formatRelative(iso: string | undefined): string {
  if (!iso) return '';
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time)) return '';
  const seconds = (time - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  for (const [unit, size] of RELATIVE_UNITS) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return 'just now';
}

/** A calendar date ("2026-10-18") as "Oct 18" this year, "Oct 18, 2027" otherwise. */
export function formatDay(day: string | undefined): string {
  if (!day) return '';
  const date = new Date(`${day.slice(0, 10)}T12:00:00`);
  if (!Number.isFinite(date.getTime())) return '';
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

export function formatFullDate(iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? date.toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : '';
}

export function formatLocation(location: CrmLocation | undefined): string {
  if (!location) return '';
  return [location.city, location.region, location.country].filter(Boolean).join(', ');
}

export function formatEmployees(range: EmployeeRange | undefined): string {
  return range ? `${range} people` : '';
}

export const TEMPERATURE_LABEL: Record<Temperature, string> = {
  cold: 'Cold',
  warm: 'Warm',
  hot: 'Hot',
};

/** Plain-language meaning, shown as a tooltip. */
export const TEMPERATURE_HINT: Record<Temperature, string> = {
  cold: 'Not showing much interest yet',
  warm: 'Interested, worth following up',
  hot: 'Very interested — likely to buy',
};

export function displayUrl(url: string | undefined): string {
  if (!url) return '';
  return url.replace(/^[a-z]+:\/\//i, '').replace(/^www\./, '').replace(/\/$/, '');
}

export function hrefFor(url: string): string {
  return /^[a-z]+:\/\//i.test(url) ? url : `https://${url}`;
}
