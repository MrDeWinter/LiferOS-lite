import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { Check, MoreHorizontal, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import type { DocComment, DocCommentReply, PersonId, UserProfile } from '../../types';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { EmojiButton } from '../emoji/EmojiPicker';
import { insertAtCursor } from '../../lib/emoji';
import { initialsOf } from '../../lib/people';
import { dateLocale } from '../../lib/region';

/**
 * A document's comments in the margin beside the words they're about, as in Google Docs and Word: each thread sits
 * level with its words, the one you're on lines up exactly and the others make room above and below it. A thread
 * opens to show all its replies and a box to reply in; its writer can change or delete what they wrote, and the
 * page's owner can delete any comment. Resolving puts it away (it stays in Tools → All comments, to reopen).
 */

export interface PendingComment {
  from: number;
  to: number;
  text: string;
}

interface Props {
  editor: Editor | null;
  comments: DocComment[];
  activeId: string | null;
  onActivate: (id: string | null) => void;
  pending: PendingComment | null;
  onCancelPending: () => void;
  onSubmitPending: (text: string) => void;
  me: { id: PersonId; name: string };
  people: Record<string, UserProfile>;
  canComment: boolean;
  isPageOwner: boolean;
  onChange: (comments: DocComment[]) => void;
  onDelete: (id: string) => void;
  /** Anything else that moves the words (zoom, fonts, the window's width): the threads are placed again. */
  layoutKey: string;
}

const GAP = 8;
const PENDING = '__pending__';

export function whenWritten(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay ? d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

function Avatar({ personId, name, people }: { personId?: string; name: string; people: Record<string, UserProfile> }) {
  const person = personId ? people[personId] : undefined;
  return (
    <span className="person-avatar cm-avatar" data-person={person?.id} aria-hidden="true">
      {person?.avatar || initialsOf(name.replace(/\s*\(for .*\)$/, '')) || '?'}
    </span>
  );
}

/** A text box that grows with what's written; Ctrl+Enter sends, Escape lets go. */
function Composer({ initial = '', placeholder, sendLabel, onSend, onCancel, autoFocus = true }: { initial?: string; placeholder: string; sendLabel: string; onSend: (text: string) => void; onCancel: () => void; autoFocus?: boolean }) {
  const [text, setText] = useState(initial);
  const box = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(220, el.scrollHeight)}px`;
  }, [text]);
  useEffect(() => {
    if (autoFocus) {
      box.current?.focus();
      box.current?.setSelectionRange(initial.length, initial.length);
    }
    // Only as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const send = () => {
    if (text.trim()) onSend(text.trim());
  };
  return (
    <div className="cm-composer" onClick={(e) => e.stopPropagation()}>
      <textarea
        ref={box}
        className="cm-input"
        value={text}
        rows={1}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            send();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
      />
      <div className="cm-composer-actions">
        <EmojiButton
          className="cm-icon-btn"
          side="bottom"
          returnFocus={box}
          onPick={(emoji) => {
            const next = insertAtCursor(box.current, text, emoji);
            setText(next.value);
            requestAnimationFrame(() => box.current?.setSelectionRange(next.caret, next.caret));
          }}
        />
        <span style={{ flex: 1 }} />
        <button type="button" className="btn-modern-ghost cm-btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn-modern-primary cm-btn" onClick={send} disabled={!text.trim()} title="Ctrl+Enter">
          {sendLabel}
        </button>
      </div>
    </div>
  );
}

export function CommentsMargin({ editor, comments, activeId, onActivate, pending, onCancelPending, onSubmitPending, me, people, canComment, isPageOwner, onChange, onDelete, layoutKey }: Props) {
  const marginRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  const [tops, setTops] = useState<Record<string, number>>({});
  const [height, setHeight] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [replyOpen, setReplyOpen] = useState<string | null>(null);

  const open = comments.filter((c) => !c.resolved);
  const mine = (authorId: string | undefined, author: string) => (authorId ? authorId === me.id : author === me.name);

  /** Where each thread's words are, measured from the margin's top. */
  const measure = useCallback(() => {
    const margin = marginRef.current;
    if (!margin || !editor || editor.isDestroyed) return;
    const base = margin.getBoundingClientRect().top;
    const want: { id: string; top: number; order: number }[] = [];
    const dom = editor.view.dom as HTMLElement;
    open.forEach((c, order) => {
      const anchor = dom.querySelector(`[data-comment-id="${CSS.escape(c.id)}"]`);
      if (anchor) want.push({ id: c.id, top: anchor.getBoundingClientRect().top - base, order });
    });
    if (pending) {
      try {
        want.push({ id: PENDING, top: editor.view.coordsAtPos(Math.min(pending.from, editor.state.doc.content.size)).top - base, order: -1 });
      } catch {
        // The selection is gone: the box waits at the top.
        want.push({ id: PENDING, top: 0, order: -1 });
      }
    }
    want.sort((a, b) => a.top - b.top || a.order - b.order);
    const h = (id: string) => cardRefs.current.get(id)?.offsetHeight ?? 64;
    const placed: Record<string, number> = {};
    const focus = pending ? PENDING : activeId;
    const a = want.findIndex((w) => w.id === focus);
    if (a >= 0) {
      placed[want[a].id] = want[a].top;
      for (let i = a - 1; i >= 0; i--) placed[want[i].id] = Math.min(want[i].top, placed[want[i + 1].id] - h(want[i].id) - GAP);
      for (let i = a + 1; i < want.length; i++) placed[want[i].id] = Math.max(want[i].top, placed[want[i - 1].id] + h(want[i - 1].id) + GAP);
    }
    // Nothing chosen, or the ones above it would run off the top: each in turn, below the last.
    if (a < 0 || (want.length && placed[want[0].id] < 0)) {
      let floor = 0;
      for (const w of want) {
        placed[w.id] = Math.max(w.top, floor);
        floor = placed[w.id] + h(w.id) + GAP;
      }
    }
    setTops((prev) => {
      const same = Object.keys(placed).length === Object.keys(prev).length && Object.entries(placed).every(([k, v]) => Math.abs((prev[k] ?? -1) - v) < 0.5);
      return same ? prev : placed;
    });
    setHeight(Math.max(0, ...want.map((w) => placed[w.id] + h(w.id))));
    // open is rebuilt each render; what it holds is in comments.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, comments, pending, activeId]);

  useLayoutEffect(() => {
    measure();
  });

  // Placed again as the words move: typing, pictures loading, the window or the page changing size.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    editor.on('update', later);
    const observer = new ResizeObserver(later);
    observer.observe(editor.view.dom);
    cardRefs.current.forEach((el) => observer.observe(el));
    window.addEventListener('resize', later);
    return () => {
      cancelAnimationFrame(frame);
      editor.off('update', later);
      observer.disconnect();
      window.removeEventListener('resize', later);
    };
  }, [editor, measure, layoutKey, comments.length]);

  const patch = (id: string, change: (c: DocComment) => DocComment) => onChange(comments.map((c) => (c.id === id ? change(c) : c)));

  const resolve = (c: DocComment) => {
    patch(c.id, (x) => ({ ...x, resolved: true, resolvedBy: me.name, resolvedAt: new Date().toISOString() }));
    onActivate(null);
  };

  const addReply = (c: DocComment, text: string) => {
    const reply: DocCommentReply = { id: `cr-${Date.now()}`, text, author: me.name, authorId: me.id, createdAt: new Date().toISOString() };
    patch(c.id, (x) => ({ ...x, replies: [...(x.replies ?? []), reply] }));
    setReplyOpen(null);
  };

  // Only threads whose words are on the page (the rest are in Tools → All comments).
  const shown = open.filter((c) => tops[c.id] !== undefined);

  return (
    <div ref={marginRef} className="cm-margin" style={{ height }} aria-label="Comments" role="complementary">
      {pending && (
        <div
          ref={(el) => {
            if (el) cardRefs.current.set(PENDING, el);
            else cardRefs.current.delete(PENDING);
          }}
          className="cm-thread"
          data-active=""
          style={{ top: tops[PENDING] ?? 0 }}
        >
          <header className="cm-head">
            <Avatar personId={me.id} name={me.name} people={people} />
            <span className="cm-name">{me.name}</span>
          </header>
          <Composer placeholder="Comment" sendLabel="Comment" onSend={onSubmitPending} onCancel={onCancelPending} />
        </div>
      )}
      {shown.map((c) => {
        const active = activeId === c.id;
        const replies = c.replies ?? [];
        const canEdit = canComment && mine(c.authorId, c.author);
        const canDelete = canComment && (isPageOwner || mine(c.authorId, c.author));
        return (
          <div
            key={c.id}
            ref={(el) => {
              if (el) cardRefs.current.set(c.id, el);
              else cardRefs.current.delete(c.id);
            }}
            className="cm-thread"
            data-active={active ? '' : undefined}
            style={{ top: tops[c.id] }}
            tabIndex={0}
            onClick={() => !active && onActivate(c.id)}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === 'Enter') onActivate(c.id);
              if (e.key === 'Escape') onActivate(null);
            }}
            aria-label={`Comment by ${c.author}: ${c.text}`}
          >
            <header className="cm-head">
              <Avatar personId={c.authorId} name={c.author} people={people} />
              <span className="cm-name">
                {c.author}
                <span className="cm-when">
                  {whenWritten(c.createdAt)}
                  {c.editedAt ? ' · edited' : ''}
                </span>
              </span>
              {canComment && (
                <button type="button" className="cm-icon-btn" title="Resolve (put it away)" aria-label="Resolve" onClick={(e) => { e.stopPropagation(); resolve(c); }}>
                  <Check size={14} />
                </button>
              )}
              {(canEdit || canDelete) && (
                <span onClick={(e) => e.stopPropagation()}>
                  <DropdownMenu>
                    <DropdownMenuTrigger render={<button type="button" className="cm-icon-btn" aria-label="More for this comment" />}>
                      <MoreHorizontal size={14} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {canEdit && (
                        <DropdownMenuItem onClick={() => { onActivate(c.id); setEditing(c.id); }}>
                          <Pencil size={13} /> Edit
                        </DropdownMenuItem>
                      )}
                      {canDelete && (
                        <DropdownMenuItem variant="destructive" onClick={() => onDelete(c.id)}>
                          <Trash2 size={13} /> Delete thread
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </span>
              )}
            </header>
            {editing === c.id ? (
              <Composer
                initial={c.text}
                placeholder="Comment"
                sendLabel="Save"
                onCancel={() => setEditing(null)}
                onSend={(text) => {
                  patch(c.id, (x) => ({ ...x, text, editedAt: new Date().toISOString() }));
                  setEditing(null);
                }}
              />
            ) : (
              <p className="cm-text">{c.text}</p>
            )}
            {!active && replies.length > 0 && <div className="cm-more">{replies.length === 1 ? '1 reply' : `${replies.length} replies`}</div>}
            {active &&
              replies.map((r) => {
                const own = canComment && mine(r.authorId, r.author);
                return (
                  <div key={r.id} className="cm-reply">
                    <header className="cm-head">
                      <Avatar personId={r.authorId} name={r.author} people={people} />
                      <span className="cm-name">
                        {r.author}
                        <span className="cm-when">
                          {whenWritten(r.createdAt)}
                          {r.editedAt ? ' · edited' : ''}
                        </span>
                      </span>
                      {(own || (canComment && isPageOwner)) && (
                        <span onClick={(e) => e.stopPropagation()}>
                          <DropdownMenu>
                            <DropdownMenuTrigger render={<button type="button" className="cm-icon-btn" aria-label="More for this reply" />}>
                              <MoreHorizontal size={14} />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {own && (
                                <DropdownMenuItem onClick={() => setEditing(r.id)}>
                                  <Pencil size={13} /> Edit
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem variant="destructive" onClick={() => patch(c.id, (x) => ({ ...x, replies: (x.replies ?? []).filter((y) => y.id !== r.id) }))}>
                                <Trash2 size={13} /> Delete reply
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </span>
                      )}
                    </header>
                    {editing === r.id ? (
                      <Composer
                        initial={r.text}
                        placeholder="Reply"
                        sendLabel="Save"
                        onCancel={() => setEditing(null)}
                        onSend={(text) => {
                          patch(c.id, (x) => ({ ...x, replies: (x.replies ?? []).map((y) => (y.id === r.id ? { ...y, text, editedAt: new Date().toISOString() } : y)) }));
                          setEditing(null);
                        }}
                      />
                    ) : (
                      <p className="cm-text">{r.text}</p>
                    )}
                  </div>
                );
              })}
            {active && canComment && editing === null && (
              replyOpen === c.id ? (
                <Composer placeholder="Reply" sendLabel="Reply" onSend={(text) => addReply(c, text)} onCancel={() => setReplyOpen(null)} />
              ) : (
                <button type="button" className="cm-reply-start" onClick={(e) => { e.stopPropagation(); setReplyOpen(c.id); }}>
                  Reply…
                </button>
              )
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Tools → All comments: every thread, open or resolved, with those whose words were taken out of the page. */
export function AllComments({ comments, anchored, onJump, onReopen, onResolve, onDelete, canComment, filter, setFilter, people }: {
  comments: DocComment[];
  anchored: Set<string>;
  onJump: (id: string) => void;
  onReopen: (id: string) => void;
  onResolve: (id: string) => void;
  onDelete: (id: string) => void;
  canComment: boolean;
  filter: 'open' | 'resolved' | 'all';
  setFilter: (f: 'open' | 'resolved' | 'all') => void;
  people: Record<string, UserProfile>;
}) {
  const shown = comments.filter((c) => (filter === 'all' ? true : filter === 'open' ? !c.resolved : c.resolved));
  return (
    <div className="cm-all">
      <div className="cm-all-filter" role="tablist" aria-label="Which comments">
        {(['open', 'resolved', 'all'] as const).map((f) => (
          <button key={f} type="button" role="tab" aria-selected={filter === f} data-on={filter === f ? '' : undefined} onClick={() => setFilter(f)}>
            {f === 'open' ? `Open (${comments.filter((c) => !c.resolved).length})` : f === 'resolved' ? `Resolved (${comments.filter((c) => c.resolved).length})` : 'All'}
          </button>
        ))}
      </div>
      {shown.length === 0 && <div className="cm-all-empty">{filter === 'resolved' ? 'Nothing resolved yet.' : 'No comments yet. Select some words and press Ctrl+Alt+M, or the comment button, to start one.'}</div>}
      {shown.map((c) => (
        <div key={c.id} className="cm-all-row" data-resolved={c.resolved ? '' : undefined}>
          <button type="button" className="cm-all-main" onClick={() => onJump(c.id)} disabled={!anchored.has(c.id)}>
            <span className="cm-all-quote">{anchored.has(c.id) ? `“${c.anchorText}”` : 'Its words were taken out of the page'}</span>
            <span className="cm-all-text">{c.text}</span>
            <span className="cm-all-meta">
              <Avatar personId={c.authorId} name={c.author} people={people} /> {c.author} · {whenWritten(c.createdAt)}
              {(c.replies?.length ?? 0) > 0 && ` · ${c.replies!.length} ${c.replies!.length === 1 ? 'reply' : 'replies'}`}
              {c.resolved && c.resolvedBy ? ` · resolved by ${c.resolvedBy}` : ''}
            </span>
          </button>
          {canComment && (
            <span className="cm-all-actions">
              {c.resolved ? (
                <button type="button" className="cm-icon-btn" title="Reopen" aria-label="Reopen" onClick={() => onReopen(c.id)}>
                  <RotateCcw size={13} />
                </button>
              ) : (
                <button type="button" className="cm-icon-btn" title="Resolve" aria-label="Resolve" onClick={() => onResolve(c.id)}>
                  <Check size={13} />
                </button>
              )}
              <button type="button" className="cm-icon-btn" title="Delete" aria-label="Delete" onClick={() => onDelete(c.id)}>
                <Trash2 size={13} />
              </button>
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
