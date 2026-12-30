import { createClient } from '@liveblocks/client';
import { createRoomContext } from '@liveblocks/react';

// Cross-device presence layer (set VITE_LIVEBLOCKS_PUBLIC_KEY in .env.local). Purely additive:
// src/lib/presence.ts's BroadcastChannel path keeps working same-device with
// zero config; this only activates once a real Liveblocks public key is
// provided, and only adds the ability for peers on OTHER devices to show up.
export const LIVEBLOCKS_PUBLIC_KEY = import.meta.env.VITE_LIVEBLOCKS_PUBLIC_KEY as string | undefined;
export const liveblocksEnabled = Boolean(LIVEBLOCKS_PUBLIC_KEY);

export interface LiveblocksPresence {
  userId: string;
  x: number;
  y: number;
  [key: string]: string | number;
}

const client = liveblocksEnabled
  ? createClient({ publicApiKey: LIVEBLOCKS_PUBLIC_KEY! })
  : null;

// createRoomContext() throws if called with a null client, so this only runs
// (and only gets imported by LiveblocksBridge) when a key is actually set.
export const { RoomProvider, useMyPresence, useOthers } = client
  ? createRoomContext<LiveblocksPresence, Record<string, never>>(client)
  : ({} as ReturnType<typeof createRoomContext<LiveblocksPresence, Record<string, never>>>);
