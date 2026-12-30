import React, { useEffect, useRef, useState } from 'react';
import { Check, MessageSquare, RotateCcw, Trash2, X } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { cursorColor } from '../../lib/collab/usePageRoom';
import { localRoomsOn } from '../../lib/collab/transports';
import { useWorldRoom } from '../../lib/worlds/useWorldRoom';
import * as S from '../../lib/worlds/spotComments';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { EmojiButton } from '../emoji/EmojiPicker';
import { insertAtCursor } from '../../lib/emoji';
import './spotComments.css';

/**
 * Comments pinned to spots on a map or a canvas, and the others' pointers while they're on it. The stage
 * says how its units reach the screen (`toScreen`); the comments and pointers are drawn over it at screen size.
 */

type XY = { x: number; y: number };
const stop = (e: React.SyntheticEvent) => e.stopPropagation();
const ago = (iso: string) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

export interface SpotCommentsProps {
  ow: OpenWorld;
  comments: readonly S.SpotComment[];
  toScreen: (p: XY) => XY;
  /** Commenting needs the right to change the map or canvas (viewers read). */
  canWrite: boolean;
  /** A new comment being written here (from the stage's Comment tool), or null. */
  draft: XY | null;
  onDraftDone: () => void;
  showResolved: boolean;
  change: (fn: (list: S.SpotComment[]) => S.SpotComment[]) => void;
}

export const SpotComments: React.FC<SpotCommentsProps> = ({ ow, comments, toScreen, canWrite, draft, onDraftDone, showResolved, change }) => {
  const { me, people } = usePeople();
  const [openId, setOpenId] = useState<string | null>(null);
  const nameOf = (r: Pick<S.SpotReply, 'by' | 'agent'>) => {
    const person = people.find((p) => p.id === r.by)?.name ?? (r.by === me.id ? me.name : 'Someone');
    return r.agent ? `${r.agent} (for ${person.split(' ')[0]})` : person;
  };
  const isOwner = ow.world.ownerId === me.id;
  const shown = comments.filter((c) => showResolved || !c.resolved || c.id === openId);
  const open = comments.find((c) => c.id === openId) ?? null;
  // A comment that was removed (here or elsewhere) closes.
  useEffect(() => {
    if (openId && !comments.some((c) => c.id === openId)) setOpenId(null);
  }, [comments, openId]);
  const now = () => new Date().toISOString();
  const tryChange = (fn: (list: S.SpotComment[]) => S.SpotComment[]) => {
    try {
      change(fn);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  };
  return (
    <div className="spot-comments" aria-label="Comments">
      {shown.map((c) => {
        const at = toScreen(c);
        return (
          <button
            key={c.id}
            type="button"
            className="spot-comment"
            data-resolved={c.resolved ? '' : undefined}
            data-open={openId === c.id ? '' : undefined}
            style={{ left: at.x, top: at.y, ['--spot' as string]: cursorColor(c.by) }}
            aria-label={`${nameOf(c)}: ${c.text.slice(0, 60)}${c.replies.length ? ` (${c.replies.length} ${c.replies.length === 1 ? 'reply' : 'replies'})` : ''}`}
            title={`${nameOf(c)}: ${c.text.slice(0, 80)}`}
            onPointerDown={stop}
            onClick={() => {
              onDraftDone();
              setOpenId(openId === c.id ? null : c.id);
            }}
          >
            <MessageSquare size={13} aria-hidden="true" />
            {c.replies.length > 0 && <span className="spot-comment__count">{c.replies.length + 1}</span>}
          </button>
        );
      })}
      {draft && canWrite && <NewComment at={toScreen(draft)} onCancel={onDraftDone} onPost={(text) => tryChange((l) => S.addSpotComment(l, { x: draft.x, y: draft.y, by: me.id, text, at: now() })) ?? (onDraftDone(), null)} />}
      {open && (
        <Thread
          comment={open}
          at={toScreen(open)}
          nameOf={nameOf}
          me={me.id}
          isOwner={isOwner}
          canWrite={canWrite}
          onClose={() => setOpenId(null)}
          onReply={(text) => tryChange((l) => S.replyToSpot(l, open.id, { by: me.id, text, at: now() }))}
          onResolve={(yes) => tryChange((l) => S.resolveSpot(l, open.id, yes ? me.id : null, now()))}
          onEdit={(replyId, text) => tryChange((l) => S.editSpot(l, open.id, replyId, text, now()))}
          onRemove={(replyId) => {
            tryChange((l) => S.removeSpot(l, open.id, replyId));
            if (!replyId) setOpenId(null);
          }}
        />
      )}
    </div>
  );
};

/** Where a card next to a spot goes: to its right, kept on the stage. */
const cardStyle = (at: XY): React.CSSProperties => ({ left: at.x + 16, top: Math.max(8, at.y - 18) });

const Words: React.FC<{ value: string; onChange: (v: string) => void; label: string; autoFocus?: boolean; onEnter?: () => void }> = ({ value, onChange, label, autoFocus, onEnter }) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  return (
    <div className="spot-thread__write">
      <textarea
        ref={ref}
        className="crm-input"
        aria-label={label}
        placeholder={label}
        autoFocus={autoFocus}
        rows={3}
        value={value}
        maxLength={S.SPOT_LIMITS.text}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // Escape goes up to the card, which closes.
          if (e.key !== 'Escape') e.stopPropagation();
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
      />
      <EmojiButton
        returnFocus={ref}
        onPick={(emoji) => {
          const next = insertAtCursor(ref.current, value, emoji);
          onChange(next.value);
          requestAnimationFrame(() => ref.current?.setSelectionRange(next.caret, next.caret));
        }}
      />
    </div>
  );
};

const NewComment: React.FC<{ at: XY; onCancel: () => void; onPost: (text: string) => string | null }> = ({ at, onCancel, onPost }) => {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const post = () => {
    const p = onPost(text);
    if (p) setProblem(p);
  };
  return (
    <>
      <span className="spot-comment spot-comment--draft" style={{ left: at.x, top: at.y }} aria-hidden="true">
        <MessageSquare size={13} />
      </span>
      <div className="menu-surface spot-thread" role="dialog" aria-label="A new comment" style={cardStyle(at)} onPointerDown={stop} onWheel={stop} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
        <Words value={text} onChange={setText} label="Your comment" autoFocus onEnter={post} />
        {problem && <p className="world-problem">{problem}</p>}
        <div className="spot-thread__row">
          <button type="button" className="btn-modern-primary" disabled={!text.trim()} onClick={post}>
            Comment
          </button>
          <button type="button" className="btn-modern-ghost" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </>
  );
};

const Thread: React.FC<{
  comment: S.SpotComment;
  at: XY;
  nameOf: (r: Pick<S.SpotReply, 'by' | 'agent'>) => string;
  me: string;
  isOwner: boolean;
  canWrite: boolean;
  onClose: () => void;
  onReply: (text: string) => string | null;
  onResolve: (yes: boolean) => string | null;
  onEdit: (replyId: string | null, text: string) => string | null;
  onRemove: (replyId: string | null) => void;
}> = ({ comment, at, nameOf, me, isOwner, canWrite, onClose, onReply, onResolve, onEdit, onRemove }) => {
  const [reply, setReply] = useState('');
  const [editing, setEditing] = useState<{ id: string | null; text: string } | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    setReply('');
    setEditing(null);
    setProblem('');
  }, [comment.id]);
  const entry = (r: S.SpotReply, replyId: string | null) => {
    const may = S.maySpot(r, me, isOwner);
    const key = replyId ?? 'head';
    return (
      <div key={key} className="spot-thread__entry">
        <div className="spot-thread__who">
          <span className="spot-thread__dot" style={{ background: cursorColor(r.by) }} aria-hidden="true" />
          <strong>{nameOf(r)}</strong>
          <span className="t-footnote">
            {ago(r.at)}
            {r.editedAt ? ' · changed' : ''}
          </span>
        </div>
        {editing && editing.id === replyId ? (
          <>
            <Words value={editing.text} onChange={(text) => setEditing({ id: replyId, text })} label="Its words" autoFocus />
            <div className="spot-thread__row">
              <button type="button" className="btn-modern-primary" onClick={() => { const p = onEdit(replyId, editing.text); if (p) setProblem(p); else setEditing(null); }}>
                Save
              </button>
              <button type="button" className="btn-modern-ghost" onClick={() => setEditing(null)}>
                Cancel
              </button>
            </div>
          </>
        ) : (
          <p className="spot-thread__text">{r.text}</p>
        )}
        {canWrite && !editing && (may.edit || may.remove) && (
          <div className="spot-thread__acts">
            {may.edit && (
              <button type="button" className="btn-modern-ghost" onClick={() => setEditing({ id: replyId, text: r.text })}>
                Change
              </button>
            )}
            {may.remove && (
              <button type="button" className="btn-modern-ghost" aria-label={replyId ? 'Delete this reply' : 'Delete the comment'} onClick={() => onRemove(replyId)}>
                <Trash2 size={12} /> Delete
              </button>
            )}
          </div>
        )}
      </div>
    );
  };
  return (
    <div className="menu-surface spot-thread" role="dialog" aria-label="A comment" style={cardStyle(at)} onPointerDown={stop} onWheel={stop} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div className="spot-thread__head">
        {comment.resolved ? <span className="t-footnote">Resolved by {nameOf({ by: comment.resolved.by })}</span> : <span className="t-footnote">A comment here</span>}
        <span style={{ flex: 1 }} />
        {canWrite &&
          (comment.resolved ? (
            <button type="button" className="btn-modern-ghost" onClick={() => onResolve(false)}>
              <RotateCcw size={12} /> Open again
            </button>
          ) : (
            <button type="button" className="btn-modern-ghost" onClick={() => onResolve(true)}>
              <Check size={12} /> Resolve
            </button>
          ))}
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      <div className="spot-thread__list">
        {entry(comment, null)}
        {comment.replies.map((r) => entry(r, r.id))}
      </div>
      {canWrite && (
        <>
          <Words
            value={reply}
            onChange={setReply}
            label="Reply"
            onEnter={() => {
              const p = onReply(reply);
              if (p) setProblem(p);
              else setReply('');
            }}
          />
          <div className="spot-thread__row">
            <button
              type="button"
              className="btn-modern-primary"
              disabled={!reply.trim()}
              onClick={() => {
                const p = onReply(reply);
                if (p) setProblem(p);
                else setReply('');
              }}
            >
              Reply
            </button>
          </div>
        </>
      )}
      {problem && <p className="world-problem">{problem}</p>}
    </div>
  );
};

// ---- The others' pointers ----

/**
 * The world's room for one map or canvas (`roomKey`), while the world is shared online (or between windows here when
 * that's switched on), and only to say where each person's pointer is: what they change reaches the others as it's
 * saved. Answers the others and a way to say where one's own pointer is (in the stage's units), or null.
 */
export function useLivePointers(ow: OpenWorld, roomKey: string, enabled: boolean) {
  const { me, mode, client } = usePeople();
  const online = mode === 'online' ? client : null;
  const shared = online ? ow.world.members.length > 0 : localRoomsOn();
  const user = { id: me.id, name: me.name.split(' ')[0] || me.name, color: cursorColor(me.id) };
  const { room, state, peers } = useWorldRoom({ worldId: ow.world.id, roomKey, enabled: enabled && shared, user, client: online });
  const last = useRef(0);
  const pending = useRef<XY | null | undefined>(undefined);
  const timer = useRef(0);
  const say = (p: XY | null) => {
    if (!room || state !== 'ready') return;
    pending.current = p ? { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 } : null;
    const wait = Math.max(0, 60 - (Date.now() - last.current));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      last.current = Date.now();
      if (pending.current !== undefined) room.setPointer(pending.current);
      pending.current = undefined;
    }, wait);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { peers: state === 'ready' ? peers : [], say, live: state === 'ready', state };
}

export const LivePointers: React.FC<{ peers: { clientId: number; user: { name: string; color: string }; pointer?: XY }[]; toScreen: (p: XY) => XY }> = ({ peers, toScreen }) => (
  <div className="live-pointers" aria-hidden="true">
    {peers
      .filter((p) => p.pointer)
      .map((p) => {
        const at = toScreen(p.pointer!);
        return (
          <div key={p.clientId} className="live-pointer" style={{ left: at.x, top: at.y, ['--who' as string]: p.user.color }}>
            <svg width="16" height="18" viewBox="0 0 16 18">
              <path d="M1 1 L15 9 L8.5 10.5 L5.5 17 Z" fill="var(--who)" stroke="#ffffff" strokeWidth="1.4" strokeLinejoin="round" />
            </svg>
            <span>{p.user.name}</span>
          </div>
        );
      })}
  </div>
);

/** Who else is here, as small dots with their names (shown while the room is live and anyone else is in it). */
export const LiveHere: React.FC<{ peers: { clientId: number; user: { name: string; color: string } }[] }> = ({ peers }) =>
  peers.length ? (
    <div className="live-here glass" role="status" aria-label={`Here with you: ${peers.map((p) => p.user.name).join(', ')}`} onPointerDown={stop}>
      {peers.slice(0, 5).map((p) => (
        <span key={p.clientId} className="live-here__who" style={{ background: p.user.color }} title={p.user.name}>
          {p.user.name.slice(0, 1).toUpperCase()}
        </span>
      ))}
      <span className="t-footnote">{peers.length === 1 ? `${peers[0]!.user.name} is here` : `${peers.length} others here`}</span>
    </div>
  ) : null;
