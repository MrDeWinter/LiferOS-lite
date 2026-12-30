import React, { useEffect } from 'react';
import { liveblocksEnabled, RoomProvider, useMyPresence, useOthers } from '../../lib/liveblocks';
import { PeerPresence } from '../../lib/presence';
import { PersonId, UserProfile } from '../../types';

interface LiveblocksBridgeProps {
  docId: string;
  currentUser: UserProfile;
  localPosition: { x: number; y: number } | null;
  onPeersChange: (peers: PeerPresence[]) => void;
}

// Cross-device layer: only mounted (and so only calls Liveblocks' hooks —
// which require a RoomProvider ancestor) when a real public key is present.
// When it isn't, LiveblocksBridge renders nothing and src/lib/presence.ts's
// BroadcastChannel path is the only transport, exactly as before this file
// existed — this is strictly additive.
const BridgeInner: React.FC<LiveblocksBridgeProps> = ({ docId, currentUser, localPosition, onPeersChange }) => {
  const [, updateMyPresence] = useMyPresence();
  const others = useOthers();

  useEffect(() => {
    if (localPosition) {
      updateMyPresence({ userId: currentUser.id, x: localPosition.x, y: localPosition.y });
    }
  }, [localPosition, currentUser.id, updateMyPresence]);

  useEffect(() => {
    const peers: PeerPresence[] = others
      .filter((o) => o.presence.userId)
      .map((o) => ({
        sessionId: `lb-${o.connectionId}`,
        userId: o.presence.userId as PersonId,
        docId,
        x: Number(o.presence.x) || 0,
        y: Number(o.presence.y) || 0,
        ts: Date.now()
      }));
    onPeersChange(peers);
  }, [others, onPeersChange, docId]);

  return null;
};

export const LiveblocksBridge: React.FC<LiveblocksBridgeProps> = ({ docId, currentUser, localPosition, onPeersChange }) => {
  if (!liveblocksEnabled) return null;

  return (
    <RoomProvider id={`liferos-doc-${docId}`} initialPresence={{ userId: currentUser.id, x: 0, y: 0 }}>
      <BridgeInner docId={docId} currentUser={currentUser} localPosition={localPosition} onPeersChange={onPeersChange} />
    </RoomProvider>
  );
};
