import { boardsReady } from '../kanbanStore';
import { crmState } from '../crm/store';
import { scanBoards, scanCrm } from './sources';
import { finishReadyQuests } from './actions';
import { carryOverEarlier } from './carryOver';
import { refreshTemple, templeState } from './store';

/** The page stays open while the computer can't be reached, and hears only live changes: read again when older. */
const FRESH_MS = 2 * 60_000;

/** At most this often (the phone asks again every few seconds while a tab is open; a scan takes milliseconds). */
const EVERY_MS = 10_000;
/** A page that has just opened may not have the boards or the CRM yet: once more after this. */
const AGAIN_MS = 15_000;

let lastAt = 0;
let again: ReturnType<typeof setTimeout> | null = null;

function countNow(personId: string): void {
  scanBoards(personId);
  scanCrm(personId);
  finishReadyQuests();
}

/**
 * The Temple's counting on LiferCompanion's own LiferOS (CompanionApp.tsx, the phone's page while the computer can't
 * be reached), done only when the phone asks about the Temple or the games, so their XP and the hits it powers are up
 * to date there without the page counting all day (it runs no Temple leader, to spare the battery). It does what the
 * leader does (TempleEverywhere.tsx): earlier progress carried in once, then what LiferOS's own tools did: cards in
 * Done, the CRM's stages and wins, and quests that reached their target. Health, workouts, food,
 * reading and learning are counted as the phone sends them. Every entry has its own key, so the computer counting the
 * same later adds nothing twice.
 */
export async function catchUpTempleForPhone(personId: string, earlierQuestIds: string[]): Promise<void> {
  // What changed elsewhere while the live connection wasn't listening (a sleeping phone, a dropped network), first,
  // so the answer and the counting start from the whole Temple.
  await refreshTemple(FRESH_MS);
  if (Date.now() - lastAt < EVERY_MS) return;
  const s = templeState();
  if (s.status !== 'ready' || s.personId !== personId) return;
  lastAt = Date.now();
  // Earlier progress first (once), so nothing is counted before it.
  if (!s.totals.carried) await carryOverEarlier(earlierQuestIds);
  countNow(personId);
  if ((boardsReady() && crmState().status === 'ready') || again) return;
  again = setTimeout(() => {
    again = null;
    if (templeState().personId === personId) countNow(personId);
  }, AGAIN_MS);
}
