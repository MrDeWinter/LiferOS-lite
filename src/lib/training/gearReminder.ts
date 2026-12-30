import { dayKey } from '../temple/days';
import { templeState } from '../temple/store';
import { notifyGearWorn } from '../crm/store';
import { workoutsState } from './workoutStore';
import { distanceUnitFor } from './activityView';
import { distanceWords, type TempleGear } from './activity';
import { actsOf, gearHistory } from './history';

/**
 * Shoes or a bike that reached the distance the person set to replace them at: a
 * notification once for that distance, from the Temple's leader window once the person's CRM is open (the bell is
 * the CRM's). Gear that reached it more than 90 days ago (added already worn, say) isn't news.
 */
export function remindWornGear(personId: string, today = dayKey()): void {
  const temple = templeState();
  const workouts = workoutsState();
  if (temple.status !== 'ready' || temple.personId !== personId || workouts.personId !== personId || workouts.status !== 'ready') return;
  const gear = temple.items.filter((i): i is TempleGear => i.kind === 'gear' && !i.retired && Boolean(i.replaceAtM));
  if (!gear.length) return;
  const unit = distanceUnitFor(personId);
  const since = new Date(Date.parse(`${today}T12:00:00`) - 90 * 86_400_000).toISOString().slice(0, 10);
  for (const h of gearHistory(gear, actsOf(workouts.workouts), today, 1)) {
    const g = gear.find((x) => x.id === h.id)!;
    if (!h.wornOn || h.wornOn < since) continue;
    const kind = g.type === 'bike' ? 'it' : 'they';
    notifyGearWorn(personId, g.id, g.replaceAtM!, `${g.title} reached ${distanceWords(g.replaceAtM!, unit, 0)}: time to think about new ones.`, `${kind === 'it' ? 'It has' : 'They have'} done ${distanceWords(h.total, unit, 0)}. Retire ${kind === 'it' ? 'it' : 'them'} in the Temple’s activities, or set a new distance.`);
  }
}
