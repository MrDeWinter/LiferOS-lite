import { useSyncExternalStore } from 'react';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { cleanNumbers, type Player, type PlayerNumbers, type Room, type RoomData, type RoomEnd, type TogetherKind } from './together';

/**
 * The rooms of the games together, online only (game_rooms and game_players, supabase/migrations
 * 20261129000000_liferos_game_rooms.sql): the rooms this person plays in or is invited to, and everyone's numbers in
 * the rooms they play in. Changes arrive live; what was missed is read again when LiferOS comes back on screen or back
 * online, and every two minutes while it's on screen (realtime doesn't replay what it missed).
 */

export interface TogetherState {
  status: 'off' | 'loading' | 'ready' | 'missing' | 'error';
  problem: string | null;
  me: string | null;
  rooms: Room[];
  players: Record<string, Player[]>;
  /** The names of the people in this LiferOS, for what's said outside the screens (agents). */
  names: Record<string, string>;
}

const OFF: TogetherState = { status: 'off', problem: null, me: null, rooms: [], players: {}, names: {} };
let state: TogetherState = OFF;
const listeners = new Set<() => void>();
let connection: { client: SupabaseClient; me: string; channel: RealtimeChannel; stop: () => void } | null = null;
/** What this window last sent for each room, so the same numbers aren't sent twice. */
const sent = new Map<string, string>();

function set(patch: Partial<TogetherState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const togetherState = () => state;

/** Who's who, from the people this window knows. */
export function setTogetherNames(names: Record<string, string>): void {
  if (JSON.stringify(names) !== JSON.stringify(state.names)) state = { ...state, names };
}
export const useTogether = (): TogetherState => useSyncExternalStore(subscribe, () => state, () => state);
export const onTogetherChange = (l: () => void) => subscribe(l);

const MISSING = 'Games together aren’t set up online yet. The owner copies the setup again in Settings → Online setup and runs it in Supabase.';

function plain(error: { code?: string; message: string }): Error {
  if (error.code === '42P01' || error.code === 'PGRST205' || error.code === 'PGRST202' || /does not exist|Could not find the (table|function)/i.test(error.message)) return Object.assign(new Error(MISSING), { missing: true });
  if (/Failed to fetch|NetworkError/i.test(error.message)) return new Error('You’re offline: it goes when you’re back online.');
  if (/game_rooms_people/i.test(error.message)) return new Error('A game is four people at most.');
  if (/game_players_size/i.test(error.message)) return new Error('This game’s numbers got too big to send.');
  if (/row-level security/i.test(error.message)) return new Error('You’re not in this game.');
  if (/game_rooms_kind/i.test(error.message)) return Object.assign(new Error(MISSING), { missing: true });
  return new Error(error.message);
}

type Row = Record<string, unknown>;
const roomOf = (r: Row): Room => ({
  id: String(r.id),
  kind: r.kind === 'race' ? 'race' : 'raid',
  createdBy: String(r.created_by),
  memberIds: (r.member_ids as string[]) ?? [],
  invitedIds: (r.invited_ids as string[]) ?? [],
  data: (r.data ?? {}) as RoomData,
  updatedAt: String(r.updated_at ?? ''),
});

async function reload(): Promise<void> {
  if (!connection) return;
  const { client, me } = connection;
  const rooms = await client.from('game_rooms').select('*');
  if (rooms.error) {
    const e = plain(rooms.error);
    set({ status: (e as { missing?: boolean }).missing ? 'missing' : 'error', problem: e.message });
    return;
  }
  const list = (rooms.data ?? []).map(roomOf);
  const playing = list.filter((r) => r.memberIds.includes(me)).map((r) => r.id);
  const players: Record<string, Player[]> = {};
  if (playing.length) {
    const rows = await client.from('game_players').select('room_id, person_id, data').in('room_id', playing);
    if (rows.error) {
      set({ status: 'error', problem: plain(rows.error).message });
      return;
    }
    for (const r of rows.data ?? []) {
      const numbers = cleanNumbers(r.data);
      if (numbers) (players[String(r.room_id)] ??= []).push({ id: String(r.person_id), numbers });
    }
  }
  if (connection?.me !== me) return;
  set({ status: 'ready', problem: null, rooms: list, players });
}

/** Starts (or stops, with no client) the games together for the signed-in person. */
export function connectTogether(client: SupabaseClient | null, me: string | null): void {
  if (connection && (connection.client !== client || connection.me !== me)) {
    connection.stop();
    connection = null;
    sent.clear();
    state = { ...OFF, names: state.names };
    listeners.forEach((l) => l());
  }
  if (!client || !me || connection) return;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      void reload().catch(() => undefined);
    }, 250);
  };
  const channel = client
    .channel(`liferos-games-together-${me}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'game_rooms' }, soon)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'game_players' }, soon)
    .subscribe();
  const onBack = () => {
    if (document.visibilityState === 'visible') soon();
  };
  const every = setInterval(() => {
    if (document.visibilityState === 'visible') soon();
  }, 120_000);
  document.addEventListener('visibilitychange', onBack);
  window.addEventListener('online', onBack);
  connection = {
    client,
    me,
    channel,
    stop: () => {
      if (timer) clearTimeout(timer);
      clearInterval(every);
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('online', onBack);
      void client.removeChannel(channel);
    },
  };
  set({ status: 'loading', me });
  void reload().catch((e) => set({ status: 'error', problem: e instanceof Error ? e.message : String(e) }));
}

function need(): { client: SupabaseClient; me: string } {
  if (!connection) throw new Error('Games together need LiferOS online: sign in with the online account.');
  return connection;
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { client } = need();
  const { data, error } = await client.rpc(name, args);
  if (error) throw plain(error);
  await reload();
  return data as T;
}

/** Sets up a room in the person's name, inviting people in this LiferOS. */
export async function createRoom(room: { id: string; kind: TogetherKind; invited: string[]; data: RoomData }): Promise<void> {
  const { client, me } = need();
  const { error } = await client.from('game_rooms').insert({ id: room.id, kind: room.kind, created_by: me, member_ids: [me], invited_ids: room.invited.filter((id) => id !== me), data: room.data });
  if (error) throw plain(error);
  await reload();
}

export const inviteToRoom = (roomId: string, people: string[]) => rpc<void>('game_room_invite', { rid: roomId, people });
export const joinRoom = (roomId: string) => rpc<void>('game_room_join', { rid: roomId });
export const leaveRoom = (roomId: string) => rpc<void>('game_room_leave', { rid: roomId });
export const startRoom = (roomId: string, days: number) => rpc<RoomData>('game_room_start', { rid: roomId, days });
export const settleRoom = (roomId: string, ended: RoomEnd) => rpc<RoomData>('game_room_settle', { rid: roomId, ended });
/** Sends the person's numbers for a room (only when they changed since this window last sent them). */
export async function sendNumbers(roomId: string, numbers: PlayerNumbers): Promise<void> {
  const { client, me } = need();
  const text = JSON.stringify(numbers);
  if (sent.get(roomId) === text) return;
  sent.set(roomId, text);
  const { error } = await client.from('game_players').upsert({ room_id: roomId, person_id: me, data: numbers, updated_at: new Date().toISOString() }, { onConflict: 'room_id,person_id' });
  if (error) {
    sent.delete(roomId);
    throw plain(error);
  }
  // This window's own copy shows the change at once; the live update brings the same.
  const players = (state.players[roomId] ?? []).filter((p) => p.id !== me);
  set({ players: { ...state.players, [roomId]: [...players, { id: me, numbers }] } });
}

export const roomById = (id: string) => state.rooms.find((r) => r.id === id) ?? null;
export const playersIn = (id: string) => state.players[id] ?? [];

/** Read the rooms again now (after the window was away, or to check). */
export const refreshTogether = () => reload();
