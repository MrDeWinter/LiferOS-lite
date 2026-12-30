import type { SubKey } from './attributes';
import { dayKey } from './days';
import type { TempleEntry } from './record';
import { markCarried, record, templeState } from './store';

/**
 * Earlier progress, carried into the Temple's record once: the starter quests
 * the first Temple had (its XP went to one overall level, and its attribute
 * points to Strength, Knowledge, Wisdom, Dexterity and Endurance). Their XP
 * goes to the sub-attribute that fits each now. Academy puzzles solved earlier
 * come in through the Academy scan (sources.ts).
 */

const EARLIER_QUESTS: { id: string; title: string; sub: SubKey; xp: number }[] = [
  { id: 'q1', title: 'Complete 45 min Strength & Hypertrophy Session', sub: 'vitality.conditioning', xp: 150 },
  { id: 'q2', title: 'Audit & Launch the World Brief Automation', sub: 'dexterity.output', xp: 200 },
  { id: 'q3', title: 'Run SkillSpector Security Scan on Newly Forked Repos', sub: 'spirit.planning', xp: 180 },
  { id: 'q4', title: 'Review Weekly Financial & Geopolitical Digest', sub: 'spirit.planning', xp: 120 },
  { id: 'q5', title: 'Run MiniMind locally for offline reasoning', sub: 'dexterity.output', xp: 220 },
];

/** Carries the earlier quests the person finished into today (once). */
export async function carryOverEarlier(finishedQuestIds: string[]): Promise<void> {
  if (templeState().totals.carried) return;
  const at = new Date().toISOString();
  const add: Record<string, TempleEntry> = {};
  for (const quest of EARLIER_QUESTS) {
    if (!finishedQuestIds.includes(quest.id)) continue;
    add[`carried:quest:${quest.id}`] = { kind: 'carried', label: `Earlier quest: ${quest.title}`, at, xp: { [quest.sub]: quest.xp } };
  }
  if (Object.keys(add).length) record({ day: dayKey(), add });
  await markCarried();
}
