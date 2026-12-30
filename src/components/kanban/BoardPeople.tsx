import React, { useMemo, useRef, useState } from 'react';
import { UserPlus, Lock, HardDrive } from 'lucide-react';
import type { ActivityEvent, ColumnConfig, KanbanCard, Partner } from '../../types/kanban';
import { gsap, EASE, prefersReducedMotion, useAnimatedPresence } from '../../lib/motion';

/**
 * Who is on this board — a facepile instead of a row of name chips.
 *
 * - Faces overlap; hovering the pile fans them out.
 * - A green dot means that person has the board open right now
 *   (src/lib/boardPresence.ts), not just that they have access.
 * - Hovering a face shows a card: their access in plain words, when they were
 *   last active and what they did, and how many cards they're on.
 * - Clicking a face shows only that person's cards; click again to clear.
 * - The + opens sharing.
 */
interface BoardPeopleProps {
  partners: Partner[];
  me: Partner;
  ownerId: string;
  isShared: boolean;
  cards: KanbanCard[];
  activities: ActivityEvent[];
  columns: ColumnConfig[];
  hereIds: string[];
  personFilter: string | null;
  onPersonFilter: (id: string | null) => void;
  onOpenShare: () => void;
  size?: 'regular' | 'small';
}

const accessLabel = (p: Partner, ownerId: string) =>
  p.id === ownerId ? 'Owner' : p.role === 'admin' ? 'Can manage the board' : p.role === 'viewer' ? 'Can view' : 'Can edit';

export function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '';
  const min = Math.round(ms / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

export function describeActivity(a: ActivityEvent, columns: ColumnConfig[]): string {
  const col = (id?: string) => columns.find((c) => c.id === id)?.title ?? id ?? '';
  const t = a.cardTitle ? `“${a.cardTitle}”` : '';
  switch (a.action) {
    case 'create':
      return `Added ${t}`;
    case 'move':
      return `Moved ${t} to ${col(a.toColumn)}`;
    case 'comment':
      return `Commented on ${t}`;
    case 'handover':
      return 'Left a handover note';
    case 'delete':
    case 'archive':
      return `Removed ${t}`;
    case 'restore':
      return `Brought back ${t}`;
    case 'assignee':
      return `Changed who is on ${t}`;
    case 'deadline':
      return `Set a deadline on ${t}`;
    case 'vetting':
      return `Ticked the ready check on ${t}`;
    case 'column':
      return a.details || 'Changed the columns';
    default:
      return t ? `Updated ${t}` : a.details || 'Made a change';
  }
}

const idsOf = (c: KanbanCard) => (Array.isArray(c.assigneeIds) ? c.assigneeIds : c.assigneeId ? [c.assigneeId] : []);

export const BoardPeople: React.FC<BoardPeopleProps> = ({
  partners,
  me,
  ownerId,
  isShared,
  cards,
  activities,
  columns,
  hereIds,
  personFilter,
  onPersonFilter,
  onOpenShare,
  size = 'regular',
}) => {
  const pileRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const card = useAnimatedPresence<HTMLDivElement>(Boolean(hovered), { origin: 'top right' });
  const [shownId, setShownId] = useState<string | null>(null);
  if (hovered && hovered !== shownId) setShownId(hovered);

  // You first, then people here now, then everyone else.
  const people = useMemo(() => {
    const list = partners.length ? partners : [me];
    return [...list].sort((a, b) => {
      const rank = (p: Partner) => (p.id === me.id ? 0 : hereIds.includes(p.id) ? 1 : 2);
      return rank(a) - rank(b);
    });
  }, [partners, me, hereIds]);

  const fan = (open: boolean) => {
    const faces = pileRef.current?.querySelectorAll<HTMLElement>('[data-face]');
    if (!faces || faces.length < 2) return;
    const rest = Array.from(faces).slice(1);
    const vars = { marginLeft: open ? 4 : size === 'small' ? -7 : -9 };
    if (prefersReducedMotion()) gsap.set(rest, vars);
    else gsap.to(rest, { ...vars, duration: 0.28, ease: EASE.out, stagger: open ? 0.025 : 0, overwrite: 'auto' });
  };

  const show = (id: string) => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setHovered(id), 140);
  };
  const hide = () => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setHovered(null), 120);
  };

  const person = people.find((p) => p.id === shownId);
  const personCards = person ? cards.filter((c) => idsOf(c).includes(person.id)) : [];
  const lastActivity = person ? activities.find((a) => a.partnerId === person.id) : undefined;
  const isHere = person ? hereIds.includes(person.id) : false;

  return (
    <div className="bp" data-size={size}>
      {!isShared && (
        <span className="bp-private" title="Only you can see this board">
          <Lock size={12} /> Only you
        </span>
      )}
      <div
        ref={pileRef}
        className="bp-pile"
        onMouseEnter={() => fan(true)}
        onMouseLeave={() => {
          fan(false);
          hide();
        }}
        role="group"
        aria-label="People on this board"
      >
        {people.map((p, i) => {
          const here = hereIds.includes(p.id);
          const active = personFilter === p.id;
          return (
            <button
              key={p.id}
              type="button"
              data-face
              className="bp-face"
              data-active={active || undefined}
              style={{ marginLeft: i === 0 ? 0 : size === 'small' ? -7 : -9, zIndex: people.length - i }}
              onMouseEnter={() => show(p.id)}
              onFocus={() => show(p.id)}
              onBlur={hide}
              onClick={() => onPersonFilter(active ? null : p.id)}
              aria-pressed={active}
              aria-label={`${p.name}${p.id === me.id ? ' (you)' : ''}${here ? ', here now' : ''}. Show only their cards`}
            >
              <span className="person-avatar" data-person={p.id}>{p.avatar}</span>
              {here && <span className="bp-live" aria-hidden="true" />}
            </button>
          );
        })}
        <button type="button" className="bp-add" onClick={onOpenShare} title={isShared ? 'Share settings' : 'Share this board'} aria-label="Share this board">
          <UserPlus size={size === 'small' ? 12 : 13} />
        </button>

        {card.mounted && person && (
          <div
            ref={card.ref}
            className="bp-card menu-surface"
            role="tooltip"
            style={{ right: -6 }}
            onMouseEnter={() => show(person.id)}
            onMouseLeave={hide}
          >
            <div className="bp-card__head">
              <span className="person-avatar bp-card__avatar" data-person={person.id}>{person.avatar}</span>
              <div style={{ minWidth: 0 }}>
                <div className="t-headline">
                  {person.name}
                  {person.id === me.id && <span className="bp-you"> (you)</span>}
                </div>
                <div className="t-footnote">{accessLabel(person, ownerId)}</div>
              </div>
            </div>
            <div className="bp-card__row">
              {isHere ? (
                <span className="bp-status" data-here>
                  <span className="bp-dot" /> Here now
                </span>
              ) : (
                <span className="bp-status">
                  <span className="bp-dot" /> {lastActivity ? `Last active ${timeAgo(lastActivity.timestamp)}` : 'Not active on this board yet'}
                </span>
              )}
            </div>
            {lastActivity && <div className="bp-card__activity">{describeActivity(lastActivity, columns)}</div>}
            <div className="bp-card__foot">
              <span>
                On {personCards.length} card{personCards.length === 1 ? '' : 's'}
              </span>
              <span>{personFilter === person.id ? 'Click to show everyone' : 'Click to show only theirs'}</span>
            </div>
          </div>
        )}
      </div>
      <span
        className="bp-sync"
        title="Saved on this computer. Syncing between people's devices starts when LiferOS's shared Workspace goes online."
        aria-label="Saved on this computer"
      >
        <HardDrive size={size === 'small' ? 12 : 13} />
      </span>
    </div>
  );
};
