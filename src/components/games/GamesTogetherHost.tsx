import { useEffect } from 'react';
import { useLeader } from '../../lib/leader';
import { usePeople } from '../../lib/people';
import { notifyGameInvite } from '../../lib/crm/store';
import { onMealsChange } from '../../lib/food/mealStore';
import { onHealthChange } from '../../lib/temple/healthStore';
import { onTempleChange } from '../../lib/temple/store';
import { bossName } from '../../lib/games/together';
import { raceLengthOf } from '../../lib/games/race';
import { syncTogether } from '../../lib/games/togetherPlay';
import { connectTogether, onTogetherChange, setTogetherNames, togetherState } from '../../lib/games/togetherStore';

/**
 * The games together, wherever LiferOS is open online: the rooms followed live, and in one window per person their
 * side of each game brought up to now as their record changes (their numbers sent, a game that ended settled and paid
 * once), and an invitation put in their notifications. Nothing runs without something to do: it answers changes,
 * and looks again every ten minutes while LiferOS is on screen (a life rule's day can end with nothing changing).
 */
export function GamesTogetherHost() {
  const people = usePeople();
  const online = people.mode === 'online';
  const me = people.me.id;
  const client = online ? people.client : null;
  const leader = useLeader(`liferos-games-together-${me}`);

  useEffect(() => {
    connectTogether(client, online ? me : null);
  }, [client, online, me]);

  useEffect(() => {
    setTogetherNames(Object.fromEntries(people.people.map((p) => [p.id, p.name || 'Someone'])));
  }, [people.people]);

  // Only once the rooms are connected does anything happen (syncTogether waits for them).
  useEffect(() => {
    if (!leader) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const soon = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        syncTogether();
        tellInvites(me);
      }, 1500);
    };
    const offs = [onTogetherChange(soon), onTempleChange(soon), onHealthChange(soon), onMealsChange(soon)];
    const every = setInterval(() => document.visibilityState === 'visible' && soon(), 10 * 60_000);
    const back = () => document.visibilityState === 'visible' && soon();
    document.addEventListener('visibilitychange', back);
    soon();
    return () => {
      if (timer) clearTimeout(timer);
      clearInterval(every);
      document.removeEventListener('visibilitychange', back);
      offs.forEach((off) => off());
    };
  }, [leader, me]);

  return null;
}

/** An invitation is told once, in the person's own notifications. */
function tellInvites(me: string) {
  for (const room of togetherState().rooms) {
    if (!room.invitedIds.includes(me) || room.data.startedAt !== undefined) continue;
    const text = room.kind === 'raid' ? 'invites you to a Boss Raid together' : 'invites you to a Foot Race together';
    const excerpt =
      room.kind === 'raid'
        ? `${room.data.boss ? bossName(room.data.boss) : 'This week’s boss'}, for a week. You play with your own Power and level.`
        : `${raceLengthOf(room.data.length ?? 'day').label}, ${room.data.open ? 'in raw XP' : 'each at their own pace'}. You play with your own Power and level.`;
    notifyGameInvite(me, room.createdBy, room.id, text, excerpt);
  }
}
