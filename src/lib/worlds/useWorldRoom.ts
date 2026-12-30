import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { PageRoom, type RoomConnector, type RoomPeer, type RoomUser } from '../collab/pageRoom';
import { localRoom, localRoomsOn, topicRoom } from '../collab/transports';
import type { RoomState } from '../collab/usePageRoom';

const GIVE_UP_MS = 6000;

/**
 * The live room of what's being written in a world (a chapter's draft, a card's text), while more than one person may
 * write it: online in a shared world (the private channel world:<world>:<key>, migration
 * 20261125000000_liferos_world_rooms.sql), or between windows here when live editing is switched on for this computer.
 * The same engine as shared pages (src/lib/collab/pageRoom.ts): the first one in puts the saved text in, the others take
 * it from them, and each person's cursor shows.
 */
export function useWorldRoom(options: { worldId: string; roomKey: string | null; enabled: boolean; user: RoomUser; client: SupabaseClient | null }): { room: PageRoom | null; state: RoomState; peers: RoomPeer[] } {
  const { worldId, roomKey, enabled, user, client } = options;
  const [room, setRoom] = useState<PageRoom | null>(null);
  const [, redraw] = useState(0);
  useEffect(() => {
    setRoom(null);
    if (!enabled || !roomKey) return;
    const topic = `world:${worldId}:${roomKey}`;
    const connect: RoomConnector | null = client ? topicRoom(client, topic) : localRoomsOn() ? localRoom(topic) : null;
    if (!connect) return;
    const made = new PageRoom(connect, user);
    const stop = made.subscribe(() => redraw((n) => n + 1));
    const giveUp = setTimeout(() => {
      if (made.status === 'joining') made.abandon('It took too long to join.');
    }, GIVE_UP_MS);
    setRoom(made);
    return () => {
      clearTimeout(giveUp);
      stop();
      made.destroy();
    };
  }, [worldId, roomKey, enabled, client, user.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const state: RoomState = !room ? 'off' : room.status === 'unavailable' || room.status === 'closed' ? 'unavailable' : room.ready ? 'ready' : 'joining';
  return { room, state, peers: room && room.status === 'live' ? room.peers() : [] };
}
