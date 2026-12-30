import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { PageRoom, type RoomConnector, type RoomPeer, type RoomUser } from './pageRoom';
import { localRoom, localRoomsOn, supabaseRoom } from './transports';

/** Colours for the people in a page (their cursor and the name on it): apart from each other, readable on light and dark. */
const CURSOR_COLORS = ['#5e6ad2', '#e5484d', '#30a46c', '#d9822b', '#0ea5e9', '#c4608b', '#8e4ec6', '#12a594'];

export function cursorColor(personId: string): string {
  let hash = 0;
  for (const ch of personId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return CURSOR_COLORS[hash % CURSOR_COLORS.length];
}

/** Longer than this joining, and the page is edited without a room. */
const GIVE_UP_MS = 6000;

export type RoomState = 'off' | 'joining' | 'ready' | 'unavailable';

/**
 * The room of the open page, while it's one that more than one person may be in. `enabled` is false for a page only
 * its owner can see, for sheets and slides, and for a page open to view only: they're edited as they always were.
 */
export function usePageRoom(options: { pageId: string | undefined; enabled: boolean; user: RoomUser; client: SupabaseClient | null }): { room: PageRoom | null; state: RoomState; peers: RoomPeer[] } {
  const { pageId, enabled, user, client } = options;
  const [room, setRoom] = useState<PageRoom | null>(null);
  const [, redraw] = useState(0);

  useEffect(() => {
    setRoom(null);
    if (!enabled || !pageId) return;
    const connect: RoomConnector | null = client ? supabaseRoom(client, pageId) : localRoomsOn() ? localRoom(pageId) : null;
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
    // The room is the page's: who is in it changes with the awareness, not with this effect.
  }, [pageId, enabled, client, user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const state: RoomState = !room ? 'off' : room.status === 'unavailable' || room.status === 'closed' ? 'unavailable' : room.ready ? 'ready' : 'joining';
  return { room, state, peers: room && room.status === 'live' ? room.peers() : [] };
}
