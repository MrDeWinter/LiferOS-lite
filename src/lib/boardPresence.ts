import { useEffect, useMemo, useRef, useState } from 'react';

/**
 * Who is looking at a board right now, and which card they have open — real
 * presence, not a simulation. Like src/lib/presence.ts (document cursors) it
 * uses the browser's BroadcastChannel, so it covers every LiferOS tab and
 * window on this computer (e.g. one per person). Other devices join once the
 * shared Workspace sync exists; the API here stays the same.
 */
const CHANNEL = 'liferos-board-presence';
const HEARTBEAT_MS = 2000;
const STALE_MS = 6500;

interface PresenceMessage {
  type: 'here' | 'leave';
  sessionId: string;
  userId: string;
  boardId: string;
  cardId: string | null;
  ts: number;
}

export interface BoardPresence {
  /** People with this board open (always includes you). */
  hereIds: string[];
  /** Cards other people have open, with who has them open. */
  viewersByCard: Record<string, string[]>;
}

export function useBoardPresence(boardId: string | null | undefined, meId: string, openCardId: string | null): BoardPresence {
  const sessionId = useRef(Math.random().toString(36).slice(2)).current;
  const [peers, setPeers] = useState<Record<string, PresenceMessage>>({});
  const channelRef = useRef<BroadcastChannel | null>(null);
  const latest = useRef({ boardId, meId, openCardId });
  latest.current = { boardId, meId, openCardId };

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(CHANNEL);
    channelRef.current = channel;

    const announce = (type: PresenceMessage['type'] = 'here') => {
      const { boardId: b, meId: u, openCardId: c } = latest.current;
      if (!b) return;
      channel.postMessage({ type, sessionId, userId: u, boardId: b, cardId: c, ts: Date.now() } satisfies PresenceMessage);
    };

    channel.onmessage = (event: MessageEvent<PresenceMessage>) => {
      const msg = event.data;
      if (!msg || msg.sessionId === sessionId) return;
      setPeers((prev) => {
        const next = { ...prev };
        if (msg.type === 'leave') delete next[msg.sessionId];
        else {
          // A newcomer announces itself; answer so it sees us straight away.
          if (!prev[msg.sessionId]) queueMicrotask(() => announce());
          next[msg.sessionId] = msg;
        }
        return next;
      });
    };

    announce();
    const beat = setInterval(() => announce(), HEARTBEAT_MS);
    const prune = setInterval(() => {
      const now = Date.now();
      setPeers((prev) => {
        const kept = Object.fromEntries(Object.entries(prev).filter(([, p]) => now - p.ts < STALE_MS));
        return Object.keys(kept).length === Object.keys(prev).length ? prev : kept;
      });
    }, 1000);
    const leave = () => announce('leave');
    window.addEventListener('beforeunload', leave);

    return () => {
      leave();
      clearInterval(beat);
      clearInterval(prune);
      window.removeEventListener('beforeunload', leave);
      channel.close();
      channelRef.current = null;
    };
  }, [sessionId]);

  // Tell the others at once when the board, person or open card changes.
  useEffect(() => {
    if (!boardId || !channelRef.current) return;
    channelRef.current.postMessage({ type: 'here', sessionId, userId: meId, boardId, cardId: openCardId, ts: Date.now() } satisfies PresenceMessage);
  }, [boardId, meId, openCardId, sessionId]);

  return useMemo(() => {
    const onBoard = Object.values(peers).filter((p) => p.boardId === boardId);
    const hereIds = [...new Set([meId, ...onBoard.map((p) => p.userId)])];
    const viewersByCard: Record<string, string[]> = {};
    for (const p of onBoard) {
      if (!p.cardId) continue;
      viewersByCard[p.cardId] = [...new Set([...(viewersByCard[p.cardId] || []), p.userId])];
    }
    return { hereIds, viewersByCard };
  }, [peers, boardId, meId]);
}
