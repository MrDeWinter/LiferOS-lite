import { PARTY_ITEMS, type Mine, type TogetherEvent, type TogetherKind } from './together';

/**
 * A moment of a game together in words, the same on the computer (TogetherViews.tsx) and the phone
 * (companion/games.ts): who did it, how much, and for the person's own moves only, what earned it.
 */

/** Says what an event was, for its bubble: who did it, how much, and (for the person's own) what earned it. */
export function wordsOf(e: TogetherEvent, mine: Mine, name: (id: string) => string, kind: TogetherKind): { who: string; verb: string; cause: string; amount: string | null } {
  const who = e.who ? name(e.who) : 'The boss';
  const own = e.who && e.move && name(e.who) === 'You' ? mine.labels[e.move] ?? '' : '';
  const round = (n?: number) => Math.round(n ?? 0).toLocaleString();
  const item = e.item ? PARTY_ITEMS[e.item].name : '';
  const target = e.target ? name(e.target) : '';
  switch (e.kind) {
    case 'hit':
      return { who, verb: name(e.who) === 'You' ? 'hit' : 'hits', cause: own, amount: `−${round(e.amount)}` };
    case 'good':
      return { who, verb: name(e.who) === 'You' ? 'land a bonus hit' : 'lands a bonus hit', cause: own || 'A whole day with nothing missed', amount: `−${round(e.amount)}` };
    case 'rally': {
      const cause = e.who === '' ? '' : name(e.who) === 'You' ? own || 'A miss of yours' : `A miss of ${name(e.who)}’s`;
      // Guards soak part of every rally.
      return { who: 'The boss', verb: 'rallies', cause: e.soaked ? `${cause}${cause ? ' · ' : ''}the Guards soak ${round(e.soaked)}` : cause, amount: `+${round(e.amount)} HP` };
    }
    case 'won':
      return { who: 'The party', verb: 'brings it down', cause: '', amount: null };
    case 'escaped':
      return { who: 'The boss', verb: 'gets away', cause: 'The week is over', amount: null };
    case 'run':
      return { who, verb: name(e.who) === 'You' ? 'run' : 'runs', cause: own, amount: `+${round(e.amount)}` };
    case 'boost':
      return { who, verb: name(e.who) === 'You' ? 'get a boost' : 'gets a boost', cause: own || 'A whole day with nothing missed', amount: `+${round(e.amount)}` };
    case 'stumble':
      return { who, verb: name(e.who) === 'You' ? 'stumble' : 'stumbles', cause: name(e.who) === 'You' ? own : 'A miss', amount: `−${round(e.amount)}` };
    case 'blocked':
      // In a raid: a rally held back, by a Warden or by the person's own ward or gear.
      if (kind === 'raid') {
        const whose = name(e.who) === 'You' ? 'A miss of yours' : `A miss of ${name(e.who)}’s`;
        const cause = target ? `${whose}: ${target === 'You' ? 'you hold' : `${target} holds`} it back (Warden)` : name(e.who) === 'You' ? own || `${whose}: your ward or gear holds it back` : `${whose}: their ward or gear holds it back`;
        return { who: 'The boss', verb: 'fails to rally', cause, amount: 'held back' };
      }
      return { who, verb: name(e.who) === 'You' ? 'block it' : 'blocks it', cause: target ? `${target}’s item hits a Shield` : 'A Shield holds off a stumble', amount: 'blocked' };
    case 'snared':
      return { who, verb: name(e.who) === 'You' ? 'are snared' : 'is snared', cause: 'That move doesn’t count', amount: '0' };
    case 'treadmill':
      return { who, verb: name(e.who) === 'You' ? 'go backwards' : 'goes backwards', cause: 'A Treadmill', amount: `−${round(e.amount)}` };
    case 'trapped':
      return { who, verb: name(e.who) === 'You' ? 'step on a Treadmill' : 'steps on a Treadmill', cause: `${target}’s trap: the next move goes backwards`, amount: null };
    case 'lassoed':
      return { who, verb: name(e.who) === 'You' ? 'are pulled along' : 'is pulled along', cause: `Lassoed to ${target}`, amount: `+${round(e.amount)}` };
    case 'item':
      return name(e.who) === 'You' ? { who, verb: `pick up ${item}`, cause: PARTY_ITEMS[e.item!].says, amount: null } : { who, verb: 'picks up an item', cause: '', amount: null };
    case 'use':
      return { who, verb: `${name(e.who) === 'You' ? 'use' : 'uses'} ${item}`, cause: target ? `On ${target}` : PARTY_ITEMS[e.item!].says, amount: null };
    case 'fizzle':
      return { who, verb: `${name(e.who) === 'You' ? 'use' : 'uses'} ${item}`, cause: 'Nobody to use it on', amount: null };
    case 'finished':
      return { who, verb: name(e.who) === 'You' ? 'cross the line' : 'crosses the line', cause: e.amount === 1 ? 'First' : `In place ${e.amount}`, amount: null };
  }
  return { who, verb: '', cause: '', amount: null };
}
