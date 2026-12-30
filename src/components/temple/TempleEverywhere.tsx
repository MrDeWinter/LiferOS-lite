import React, { useEffect, useRef } from 'react';
import type { AttributeKey } from '../../types';
import { usePeople, type ProfilePatch } from '../../lib/people';
import { useLeader } from '../../lib/leader';
import { useMyCrm } from '../../lib/crm/useMyCrm';
import { notifyCrossedPaths, useCrmValue } from '../../lib/crm/store';
import { connectTemple, foldOldDays, onTempleChange, refreshTemple, templeState, useTemple } from '../../lib/temple/store';
import { flushWords, scanBoards, scanCrm } from '../../lib/temple/sources';
import { finishReadyQuests } from '../../lib/temple/actions';
import { carryOverEarlier } from '../../lib/temple/carryOver';
import { numbersOf } from '../../lib/temple/derive';
import { ATTRIBUTE_KEYS } from '../../lib/temple/attributes';
import { COMPUTER_TIME_CHANGED, syncComputerTime } from '../../lib/temple/computer';
import { connectHealth, onHealthChange, syncHealthXp } from '../../lib/temple/healthStore';
import { useGamemasterRunner } from '../../lib/temple/gamemaster';
import { connectWorkouts, onWorkoutsChange, refreshWorkouts } from '../../lib/training/workoutStore';
import { connectTracks, sendPendingTracks } from '../../lib/training/trackStore';
import { syncTrainingXp } from '../../lib/training/sync';
import { takeOutCopies } from '../../lib/training/tidyCopies';
import { remindWornGear } from '../../lib/training/gearReminder';
import { connectSharing, loadSharing, publishPending, tellCrossings, useSharing } from '../../lib/training/sharingStore';
import { connectMeals, onMealsChange, refreshMeals } from '../../lib/food/mealStore';
import { syncFoodXp } from '../../lib/food/sync';

/** Boards say they changed with this event (kanbanStore.ts), and other windows through storage. */
const BOARDS_CHANGED = 'liferos:kanban:changed';

/**
 * The Temple's record kept up to date while LiferOS is open, in every window:
 * each window shows the person's Temple; one of them (the leader) counts what
 * the person did in LiferOS's own tools and their focus sessions on this
 * computer, finishes quests that reached their target, folds days older than the
 * record keeps, saves the summary that the profile menu and Settings read, and asks
 * the Gamemaster for quests (gamemaster.ts: each week, when all are done, after
 * the morning preview and evening review) when the person has one.
 */
export const TempleEverywhere: React.FC = () => {
  const { me } = usePeople();
  const ready = useTempleConnection();
  // Words typed before the record was ready go in once it is.
  useEffect(() => {
    if (ready) flushWords();
  }, [ready]);

  const leader = useLeader(`liferos-temple:${me.id}`);
  return ready && leader ? <TempleWork personId={me.id} /> : null;
};

/**
 * The person's Temple record, health days and workouts, connected in this window and caught up when it comes back (on its
 * own, without the leader's work: LiferCompanion's own LiferOS, CompanionApp.tsx, answers the phone with just this).
 * Answers whether the record is ready.
 */
export function useTempleConnection(): boolean {
  const { me, mode, client } = usePeople();
  const online = mode === 'online' && client !== null;

  useEffect(() => {
    void connectTemple(me.id, online && client ? { kind: 'online', client } : { kind: 'local' });
    void connectHealth(me.id, online ? client : null);
    void connectWorkouts(me.id, online ? client : null);
    void connectTracks(me.id, online ? client : null);
    void connectSharing(me.id, online ? client : null);
    void connectMeals(me.id, online ? client : null);
  }, [me.id, online, client]);

  // Online, live changes don't replay what was missed while LiferOS was away or offline.
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === 'visible') {
        void refreshTemple();
        void refreshWorkouts();
        void sendPendingTracks();
        void loadSharing();
        void refreshMeals();
      }
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('online', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('online', back);
    };
  }, []);

  return useTemple((s) => s.status === 'ready' && s.personId === me.id);
}

const TempleWork: React.FC<{ personId: string }> = ({ personId }) => {
  const { me, updateMe } = usePeople();
  const crmSource = useMyCrm();
  const crmSize = useCrmValue((s) => (s.status === 'ready' ? `${s.spaces.length}:${s.activities.length}` : ''));
  const [started, setStarted] = React.useState(false);
  useGamemasterRunner(personId, me.name);

  // Earlier progress first (once), so nothing is counted before it; then everything the tools have.
  useEffect(() => {
    let cancelled = false;
    void carryOverEarlier(me.earlierQuestIds).finally(() => {
      if (cancelled) return;
      scanBoards(personId);
      finishReadyQuests();
      void foldOldDays();
      setStarted(true);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personId]);

  // Boards changed (here or in another window).
  useEffect(() => {
    if (!started) return;
    const run = () => scanBoards(personId);
    const onStorage = (e: StorageEvent) => {
      if (e.key?.startsWith('liferos') && e.key.includes('kanban')) run();
    };
    window.addEventListener(BOARDS_CHANGED, run);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(BOARDS_CHANGED, run);
      window.removeEventListener('storage', onStorage);
    };
  }, [personId, started]);

  // The CRM changed: new stages, wins and conversions.
  useEffect(() => {
    if (started && crmSource) scanCrm(personId);
  }, [personId, started, crmSource, crmSize]);

  // Time on this computer: every two minutes while LiferOS is on screen, and when counting or a label changes.
  useEffect(() => {
    if (!started) return;
    const run = () => {
      if (document.visibilityState !== 'hidden') void syncComputerTime(personId).catch(() => undefined);
    };
    run();
    const timer = setInterval(run, 2 * 60_000);
    window.addEventListener(COMPUTER_TIME_CHANGED, run);
    document.addEventListener('visibilitychange', run);
    return () => {
      clearInterval(timer);
      window.removeEventListener(COMPUTER_TIME_CHANGED, run);
      document.removeEventListener('visibilitychange', run);
    };
  }, [personId, started]);

  // Health data from the phone (it comes to whichever window answers the phone, and every tab hears of it): its XP.
  useEffect(() => {
    if (!started) return;
    const run = () => syncHealthXp(personId);
    run();
    const stop = onHealthChange(run);
    // A workout recorded with LiferCompanion (or changed): its XP, and Health Connect's copy of it no longer counted.
    const trained = () => {
      // Health Connect's extra copies of an activity first (a walk Google Fit saved again as it grew): taking them out
      // changes the workouts, which counts again.
      void takeOutCopies(personId);
      syncTrainingXp(personId);
      syncHealthXp(personId);
    };
    trained();
    const stopTraining = onWorkoutsChange(trained);
    // The food log's XP: when meals change, and with health (water) and training (the water goal) too.
    const fed = () => syncFoodXp(personId);
    fed();
    const stopMeals = onMealsChange(fed);
    const stopFoodHealth = onHealthChange(fed);
    const stopFoodTraining = onWorkoutsChange(fed);
    // A new day: what's new today, and steps measured against the normal.
    const timer = setInterval(() => {
      run();
      syncTrainingXp(personId);
      fed();
    }, 10 * 60_000);
    return () => {
      stop();
      stopTraining();
      stopMeals();
      stopFoodHealth();
      stopFoodTraining();
      clearInterval(timer);
    };
  }, [personId, started]);

  // Shoes or a bike past the distance to replace them at: a notification once, when the CRM (the bell's) is open.
  const gearKey = useTemple((s) => s.items.filter((i) => i.kind === 'gear').map((i) => JSON.stringify(i)).join('|'));
  useEffect(() => {
    if (!started || !crmSource) return;
    const run = () => remindWornGear(personId);
    run();
    const stop = onWorkoutsChange(run);
    return () => {
      stop();
    };
  }, [personId, started, crmSource, gearKey]);

  // Sharing (Stage 4, online only and opt-in): new activities' marks and heatmap lines published, and crossed paths
  // told once each (the bell is the CRM's, so once it's open); again when workouts or the zones change, and every 10 min.
  const { people } = usePeople();
  const sharingOnline = useSharing((s) => s.online);
  const names = useRef<(id: string) => string>(() => 'Someone');
  names.current = (id: string) => people.find((p) => p.id === id)?.name.split(' ')[0] || 'Someone';
  const zonesKey = useTemple((s) => JSON.stringify(s.items.find((i) => i.kind === 'training')?.['sharing' as never] ?? null));
  useEffect(() => {
    if (!started || !crmSource || !sharingOnline) return;
    const run = () => {
      void publishPending(personId).then(() => tellCrossings(personId, (id) => names.current(id), notifyCrossedPaths));
    };
    run();
    const stop = onWorkoutsChange(run);
    const timer = setInterval(run, 10 * 60_000);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, [personId, started, crmSource, sharingOnline, zonesKey]);

  // The plan changed (a routine's days count toward a week with every session done).
  // The weekly distance counts too (30 XP on the day it's reached): set or changed, its XP is worked out again.
  const plan = useTemple((s) => s.items.filter((i) => i.kind === 'routine' || i.kind === 'training').map((i) => `${i.id}:${'days' in i ? i.days.join('') : ''}:${'schedule' in i ? i.schedule : ''}:${'weekGoal' in i ? JSON.stringify(i.weekGoal ?? null) : ''}`).join('|'));
  useEffect(() => {
    if (started) syncTrainingXp(personId);
  }, [personId, started, plan]);

  // Food settings and meal plans changed (the targets and the plan followed).
  const food = useTemple((s) => s.items.filter((i) => i.kind === 'food' || i.kind === 'mealplan').map((i) => JSON.stringify(i)).join('|'));
  useEffect(() => {
    if (started) syncFoodXp(personId);
  }, [personId, started, food]);

  // Quests that reached their target, and the summary the rest of LiferOS shows, a moment after each change.
  const saved = useRef(me.templeXp);
  saved.current = me.templeXp;
  const save = useRef(updateMe);
  save.current = updateMe;
  useEffect(() => {
    if (!started) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const settle = () => {
      timer = null;
      const s = templeState();
      if (s.status !== 'ready' || s.personId !== personId) return;
      finishReadyQuests();
      if (!s.totals.carried) return;
      const attributes = numbersOf(s.days, s.totals).attributes;
      if (ATTRIBUTE_KEYS.every((k) => saved.current?.[k] === attributes[k])) return;
      saved.current = attributes;
      void save.current({ progress: { templeXp: attributes as Record<AttributeKey, number> } } satisfies ProfilePatch);
    };
    const later = () => {
      timer ??= setTimeout(settle, 1500);
    };
    later();
    const stop = onTempleChange(later);
    // A new day: what the tools did since, quests that repeat, and days to fold.
    const daily = setInterval(() => {
      scanBoards(personId);
      void foldOldDays();
      later();
    }, 10 * 60_000);
    return () => {
      stop();
      clearInterval(daily);
      if (timer) clearTimeout(timer);
    };
  }, [personId, started]);

  return null;
};
