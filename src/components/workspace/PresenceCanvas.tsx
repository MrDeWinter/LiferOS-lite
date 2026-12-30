import React from 'react';
import { AvatarStack } from '../kibo-ui/avatar-stack';
import { Avatar, AvatarFallback } from '../ui/avatar';
import { Cursor, CursorBody, CursorName, CursorPointer } from '../kibo-ui/cursor';
import { PersonId, UserProfile } from '../../types';
import { PERSON_COLORS } from '../../lib/people';
import { PeerPresence } from '../../lib/presence';

interface PresenceCanvasProps {
  users: Record<string, UserProfile>;
  currentUserId: PersonId;
  othersOnThisDoc: PeerPresence[];
  allOnline: PeerPresence[];
}

/** Each person's cursor wears their own colour (Settings → Profile). */
const colorOf = (u: UserProfile) => PERSON_COLORS.find((c) => c.value === u.color)?.p1 ?? 'var(--accent-primary)';

// Real cross-tab presence (src/lib/presence.ts) — cursors below reflect the
// actual, live mouse position broadcast from other open tabs on this same
// device via BroadcastChannel, not a scripted animation. See that file's
// header comment for what "real" covers here (same-device) vs. what a
// networked backend would add (cross-device).
export const PresenceCanvas: React.FC<PresenceCanvasProps> = ({ users, currentUserId, othersOnThisDoc, allOnline }) => {
  const onlineIds = new Set([currentUserId, ...allOnline.map((p) => p.userId)]);
  const visibleUsers = Object.values(users).filter((u) => onlineIds.has(u.id));

  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'visible', pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', top: '0.85rem', right: '0.85rem', pointerEvents: 'auto', zIndex: 20 }}>
        <AvatarStack animate size={28}>
          {visibleUsers.map((u) => (
            <Avatar key={u.id} title={u.id === currentUserId ? `${u.name} (you)` : u.name}>
              <AvatarFallback style={{ fontSize: '0.875rem' }}>{u.avatar}</AvatarFallback>
            </Avatar>
          ))}
        </AvatarStack>
      </div>

      {othersOnThisDoc.map((peer) => {
        const u = users[peer.userId];
        if (!u) return null;
        return (
          <Cursor
            key={peer.sessionId}
            style={{
              position: 'absolute',
              top: `${peer.y}%`,
              left: `${peer.x}%`,
              transition: 'top 0.08s linear, left 0.08s linear',
              color: colorOf(u),
              zIndex: 30
            }}
          >
            <CursorPointer />
            <CursorBody style={{ background: 'rgba(10, 11, 14, 0.9)', color: 'var(--text-main)', border: `1px solid ${colorOf(u)}` }}>
              <span style={{ marginRight: '0.3rem' }}>{u.avatar}</span>
              <CursorName>{u.name}</CursorName>
            </CursorBody>
          </Cursor>
        );
      })}
    </div>
  );
};
