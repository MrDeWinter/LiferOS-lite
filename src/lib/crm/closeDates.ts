import type { CrmRecord, CrmSpace, Deal } from '../../types/crm';

/**
 * An open deal whose expected close date has gone by. Nobody knows yet whether
 * it closed, so LiferOS asks ("Did this deal close?") on the deal, on the Deals
 * list and on the dashboard, instead of guessing, and leaves it out of the
 * forecast until someone answers.
 */

/** Today as YYYY-MM-DD in the person's own time zone (not UTC's). */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function closeDatePassed(record: CrmRecord, space: CrmSpace, today = localToday()): record is Deal {
  if (record.type !== 'deal' || !record.expectedCloseDate) return false;
  const outcome = space.statuses.deal.find((s) => s.id === record.status)?.outcome ?? 'open';
  return outcome === 'open' && record.expectedCloseDate.slice(0, 10) < today;
}

/** The deals waiting for that answer, oldest date first. */
export function dealsToCheck(records: CrmRecord[], space: CrmSpace, today = localToday()): Deal[] {
  return records
    .filter((r): r is Deal => r.spaceId === space.id && closeDatePassed(r, space, today))
    .sort((a, b) => (a.expectedCloseDate ?? '').localeCompare(b.expectedCloseDate ?? ''));
}
