import { useEffect, useRef, useState } from 'react';
import { PersonId, UserProfile } from '../types';

/**
 * Real cross-tab presence, not a simulation: uses the browser's native
 * BroadcastChannel to share actual cursor positions between open tabs/windows
 * of this app on the same device (same-origin, same browser). Open the same
 * document in two tabs signed in as different personas and you'll see each
 * other's real, live mouse position — not a random animation.
 *
 * Scope: same-device only. BroadcastChannel does not cross devices, so
 * sharing a document with someone on their own machine still needs a real
 * realtime backend (websocket/CRDT server) — this is the local building
 * block that a networked layer would sit behind.
 */

const CHANNEL_NAME = 'liferos-presence';
const STALE_MS = 4000;
const THROTTLE_MS = 40;

interface PresenceMessage {
  type: 'move' | 'leave';
  sessionId: string;
  userId: PersonId;
  docId: string;
  x: number;
  y: number;
  ts: number;
}

export interface PeerPresence {
  sessionId: string;
  userId: PersonId;
  docId: string;
  x: number;
  y: number;
  ts: number;
}

const sessionId = Math.random().toString(36).slice(2);

export function usePresence(docId: string, currentUser: UserProfile) {
  const [peers, setPeers] = useState<Record<string, PeerPresence>>({});
  const channelRef = useRef<BroadcastChannel | null>(null);
  const lastSentRef = useRef(0);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channelRef.current = channel;

    channel.onmessage = (event: MessageEvent<PresenceMessage>) => {
      const msg = event.data;
      if (msg.type === 'leave') {
        setPeers((prev) => {
          const next = { ...prev };
          delete next[msg.sessionId];
          return next;
        });
        return;
      }
      setPeers((prev) => ({
        ...prev,
        [msg.sessionId]: { sessionId: msg.sessionId, userId: msg.userId, docId: msg.docId, x: msg.x, y: msg.y, ts: msg.ts }
      }));
    };

    const prune = setInterval(() => {
      const now = Date.now();
      setPeers((prev) => {
        const next: Record<string, PeerPresence> = {};
        let changed = false;
        for (const [id, p] of Object.entries(prev)) {
          if (now - p.ts < STALE_MS) {
            next[id] = p;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 1000);

    const handleUnload = () => {
      channel.postMessage({ type: 'leave', sessionId, userId: currentUser.id, docId, x: 0, y: 0, ts: Date.now() } satisfies PresenceMessage);
    };
    window.addEventListener('beforeunload', handleUnload);

    return () => {
      handleUnload();
      clearInterval(prune);
      window.removeEventListener('beforeunload', handleUnload);
      channel.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, currentUser.id]);

  const broadcastMove = (x: number, y: number) => {
    const now = Date.now();
    if (now - lastSentRef.current < THROTTLE_MS) return;
    lastSentRef.current = now;
    channelRef.current?.postMessage({
      type: 'move',
      sessionId,
      userId: currentUser.id,
      docId,
      x,
      y,
      ts: now
    } satisfies PresenceMessage);
  };

  const othersOnThisDoc = Object.values(peers).filter((p) => p.sessionId !== sessionId && p.docId === docId);
  const allOnline = Object.values(peers).filter((p) => p.sessionId !== sessionId);

  return { broadcastMove, othersOnThisDoc, allOnline };
}
