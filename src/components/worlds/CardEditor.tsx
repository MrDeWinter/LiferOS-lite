import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { BookA, Clock, EyeOff, Link2Off, Map as MapIcon, MessageSquarePlus, Network, Sparkles, Wand2 } from 'lucide-react';
import { isChangeOrigin } from '@tiptap/extension-collaboration';
import type { PageRoom } from '../../lib/collab/pageRoom';
import {
  EditorBubbleMenu,
  EditorClearFormatting,
  EditorFormatBold,
  EditorFormatItalic,
  EditorFormatStrike,
  EditorFormatUnderline,
  EditorLinkSelector,
  EditorNodeBulletList,
  EditorNodeHeading1,
  EditorNodeHeading2,
  EditorNodeOrderedList,
  EditorNodeQuote,
  EditorNodeText,
  EditorProvider,
  EditorSelector,
} from '../kibo-ui/editor';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { newId, typeOf, type Card } from '../../lib/worlds/model';
import { openBeside } from '../../lib/worlds/nav';
import { saveCard } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { refreshWorldLinks, WorldLinks, type PickItem, type PickerState, type WorldLinksSource } from '../../lib/worlds/worldLinks';
import { CardFace, TypeGlyph } from './WorldIcon';
import { BLOCK_NODE, WorldMapBlock, WorldTimelineBlock, WorldTreeBlock, type BlockKind } from './worldMapBlock';
import { BookStyle } from '../../lib/worlds/bookStyle';
import { WorldSpoiler } from '../../lib/worlds/spoiler';
import { WorldWords, refreshWorldWords } from '../../lib/worlds/worldWords';
import { ConversationLine, WorldConversation, insertConversation } from './conversationBlock';
import { WorldMemo, insertMemo } from './memoBlock';
import { KIND_NAMES, inLetters } from '../../lib/worlds/dictionary';
import { openLanguage, openView } from '../../lib/worlds/nav';
import ImageExtension from '@tiptap/extension-image';

/** Pictures kept in the text (a manuscript's, a card's), as Pages keeps them; without this the editor dropped them. */
const WorldImage = ImageExtension.configure({ allowBase64: true });
import { BOOK_STYLE_NAMES, BOOK_STYLES } from '../../lib/worlds/writing';

/**
 * A card's text: the Pages editor's text tools, with the world's names linking by themselves, hover cards, the @
 * picker, Make a card from selected words and Don't link here. Saves through `onChange` (the page waits a moment).
 */

interface Props {
  open: OpenWorld;
  /** What's being written: a card's text, or a chapter's draft (its id, text and the names kept plain in it). */
  card: Pick<Card, 'id' | 'html' | 'unlinked'>;
  onChange: (html: string) => void;
  onUnlinkName: (name: string) => void;
  /** Written together live: the room the text lives in while it's ready (the first one in puts the saved text in). */
  live?: { room: PageRoom; user: { name: string; color: string } } | null;
  /** Selected words become a note (chapters). */
  onNote?: (quote: string) => void;
  /** Paragraphs can be set apart as a letter, a message, an email… (chapters: they show so in the book). */
  bookStyles?: boolean;
  /** Words typed here (not pastes, not what others type in a live room), for the Temple. */
  onWords?: (added: number) => void;
  placeholder?: string;
  className?: string;
}

interface Peek {
  cardId?: string;
  spot?: string;
  /** A word of the world's languages (lower case). */
  word?: string;
  auto: boolean;
  rect: DOMRect;
  el: HTMLElement;
}

function fuzzyScore(name: string, query: string): number {
  const n = name.toLowerCase();
  const q = query.toLowerCase().trim();
  if (!q) return 1;
  if (n.startsWith(q)) return 4;
  if (n.split(/\s+/).some((w) => w.startsWith(q))) return 3;
  if (n.includes(q)) return 2;
  // Every word of the query somewhere, or one letter wrong.
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length > 1 && words.every((w) => n.includes(w))) return 2;
  if (q.length >= 4) {
    for (let i = 0; i < q.length; i += 1) if (n.includes(q.slice(0, i) + q.slice(i + 1))) return 1;
  }
  return 0;
}

export const CardEditor: React.FC<Props> = ({ open, card, onChange, onUnlinkName, live, onNote, onWords, placeholder, className, bookStyles }) => {
  const words = useRef<number | null>(null);
  const latest = useRef<{ open: OpenWorld; card: Pick<Card, 'id' | 'html' | 'unlinked'> }>({ open, card });
  latest.current = { open, card };
  const editorRef = useRef<Editor | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [picker, setPicker] = useState<PickerState | null>(null);
  const [peek, setPeek] = useState<Peek | null>(null);
  const [mapPick, setMapPick] = useState<{ rect: DOMRect; kind: BlockKind } | null>(null);
  const peekTimer = useRef<number | undefined>(undefined);

  // The world, as the editor's links ask for it: always the latest, through the ref, so the extension is made once.
  const extensions = useMemo(() => {
    const source: WorldLinksSource = {
      index: () => latest.current.open.index,
      colorOf: (id) => latest.current.open.colorOf(id),
      unlinked: () => new Set((latest.current.card.unlinked ?? []).map((n) => n.toLowerCase())),
      selfId: () => latest.current.card.id,
      spotted: () => latest.current.open.spotted.map((s) => s.name),
      pick: (query) => {
        const { open: o, card: self } = latest.current;
        const found = o.cards
          .filter((c) => c.id !== self.id)
          .map((c) => ({ c, score: Math.max(fuzzyScore(c.name, query), ...c.aliases.map((a) => fuzzyScore(a, query))) }))
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name))
          .slice(0, 7)
          .map<PickItem>(({ c }) => ({ kind: 'card', cardId: c.id, name: c.name, hint: typeOf(o.world, c.typeId)?.name ?? '' }));
        const name = query.trim();
        if (name && o.canEdit && !o.cards.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
          for (const t of o.world.types.filter((t) => !t.parentId).slice(0, 3)) found.push({ kind: 'make', name, typeId: t.id, typeName: t.name });
        }
        return found;
      },
      onPicker: setPicker,
      make: (name, typeId) => {
        const { open: o } = latest.current;
        if (!o.canEdit) return null;
        const id = newId('card');
        void saveCard({ id, worldId: o.world.id, name, typeId, html: typeOf(o.world, typeId)?.template ?? '', aliases: [], values: {} }).catch(() => {});
        return id;
      },
    };
    return [WorldLinks.configure({ source }), WorldWords.configure({ index: () => latest.current.open.words }), WorldMapBlock, WorldTimelineBlock, WorldTreeBlock, BookStyle, WorldImage, WorldSpoiler, WorldConversation, ConversationLine, WorldMemo];
  }, []);

  // The world's names changed: draw the text's links again.
  useEffect(() => {
    refreshWorldLinks(editorRef.current?.view as never);
  }, [open.index, open.spotted, card.unlinked]);
  useEffect(() => {
    refreshWorldWords(editorRef.current?.view as never);
  }, [open.words]);

  // A change made elsewhere (another window, an agent) reaches an editor that isn't being typed in.
  useEffect(() => {
    const ed = editorRef.current;
    // In a live room the others' writing arrives through the room, not through saves.
    if (!ed || ed.isFocused || live) return;
    if (ed.getHTML() !== card.html) ed.commands.setContent(card.html || '', { emitUpdate: false });
  }, [card.html, live]);

  useEffect(() => () => window.clearTimeout(peekTimer.current), []);

  const showPeekFor = (target: HTMLElement) => {
    const el = target.closest<HTMLElement>('[data-world-card], [data-spot], [data-world-word]');
    window.clearTimeout(peekTimer.current);
    if (!el) {
      peekTimer.current = window.setTimeout(() => setPeek(null), 250);
      return;
    }
    if (peek?.el === el) return;
    peekTimer.current = window.setTimeout(() => {
      setPeek({ cardId: el.dataset.worldCard, spot: el.dataset.spot, word: el.dataset.worldWord, auto: el.hasAttribute('data-auto'), rect: el.getBoundingClientRect(), el });
    }, 280);
  };

  const unlinkPeek = () => {
    if (!peek) return;
    const ed = editorRef.current;
    if (peek.auto) onUnlinkName(peek.el.textContent ?? '');
    else if (ed) {
      try {
        const from = ed.view.posAtDOM(peek.el, 0);
        const to = from + (peek.el.textContent ?? '').length;
        ed.chain().focus().setTextSelection({ from, to }).unsetMark('worldLink').run();
      } catch {
        // the words moved meanwhile
      }
    }
    setPeek(null);
  };

  const makeFromSelection = (typeId: string) => {
    const ed = editorRef.current;
    if (!ed) return;
    const { from, to } = ed.state.selection;
    const name = ed.state.doc.textBetween(from, to, ' ').replace(/\s+/g, ' ').trim();
    if (!name || name.length > 120) return;
    const existing = open.cards.find((c) => c.name.toLowerCase() === name.toLowerCase());
    const id = existing?.id ?? newId('card');
    if (!existing) void saveCard({ id, worldId: open.world.id, name, typeId, html: typeOf(open.world, typeId)?.template ?? '', aliases: [], values: {} }).catch(() => {});
    ed.chain().focus().setTextSelection({ from, to }).setMark('worldLink', { cardId: id }).run();
  };

  const peekCard = peek?.cardId ? open.byId.get(peek.cardId) : undefined;
  const peekType = peekCard ? typeOf(open.world, peekCard.typeId) : undefined;
  const topTypes = open.world.types.filter((t) => !t.parentId);

  return (
    <div
      ref={boxRef}
      className={`world-editor${className ? ` ${className}` : ''}`}
      onMouseOver={(e) => showPeekFor(e.target as HTMLElement)}
      onMouseLeave={() => {
        window.clearTimeout(peekTimer.current);
        peekTimer.current = window.setTimeout(() => setPeek(null), 250);
      }}
      onClick={(e) => {
        const el = (e.target as HTMLElement).closest<HTMLElement>('[data-world-card], [data-spot]');
        if (!el || !window.getSelection()?.isCollapsed) return;
        if (el.dataset.worldCard) openBeside(el.dataset.worldCard);
        else if (el.dataset.spot) openBeside(`spot:${el.dataset.spot}`);
      }}
    >
      <EditorProvider
        key={`${card.id}${live ? ':live' : ''}`}
        content={live ? undefined : card.html || ''}
        collaboration={live ? { doc: live.room.doc, awareness: live.room.awareness, user: live.user } : undefined}
        editable={open.canEdit}
        extensions={extensions}
        placeholder={placeholder ?? 'Write about them. Names in this world link by themselves; @ links one by hand; / adds a map, a timeline or a tree.'}
        className="world-editor__text"
        onCreate={({ editor }) => {
          editorRef.current = editor as unknown as Editor;
          // The first one in a live room puts the saved text in; everyone after opens on it.
          if (live?.room.needsSeed) {
            editor.commands.setContent(card.html || '', { emitUpdate: false });
            live.room.markSeeded();
          }
          words.current = editor.storage.characterCount.words();
          (editor.storage as unknown as Record<string, { ask: (() => void) | null }>).worldConversation!.ask = () => insertConversation(editor as never);
          (editor.storage as unknown as Record<string, { ask: (() => void) | null }>).worldMemo!.ask = () => insertMemo(editor as never);
          for (const kind of ['map', 'timeline', 'tree'] as const) {
            (editor.storage as unknown as Record<string, { ask: (() => void) | null }>)[BLOCK_NODE[kind]]!.ask = () => {
              const at = editor.view.coordsAtPos(editor.state.selection.from);
              setMapPick({ rect: new DOMRect(at.left, at.bottom, 0, 0), kind });
            };
          }
        }}
        onDestroy={() => {
          editorRef.current = null;
        }}
        onUpdate={({ editor, transaction }) => {
          const now = editor.storage.characterCount.words();
          if (onWords && words.current !== null && !(live && isChangeOrigin(transaction))) onWords(now - words.current);
          words.current = now;
          onChange(editor.getHTML());
        }}
      >
        {open.canEdit && (
          <EditorBubbleMenu shouldShow={({ editor, state, from, to }) => editor.isEditable && editor.isFocused && from !== to && !(state.selection instanceof NodeSelection)}>
            <EditorSelector title="Text">
              <EditorNodeText />
              <EditorNodeHeading1 />
              <EditorNodeHeading2 />
              <EditorNodeBulletList />
              <EditorNodeOrderedList />
              <EditorNodeQuote />
            </EditorSelector>
            <EditorFormatBold hideName />
            <EditorFormatItalic hideName />
            <EditorFormatUnderline hideName />
            <EditorFormatStrike hideName />
            <EditorLinkSelector />
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className="world-bubble-btn" title="Make these words a card" aria-label="Make a card" />}>
                <Wand2 size={14} /> Make a card
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Make it a…</DropdownMenuLabel>
                  {topTypes.map((t) => (
                    <DropdownMenuItem key={t.id} onClick={() => makeFromSelection(t.id)}>
                      <TypeGlyph icon={t.icon} /> {t.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            {bookStyles && (
              <DropdownMenu>
                <DropdownMenuTrigger render={<button type="button" className="world-bubble-btn" title="Set this passage apart in the book" aria-label="Set apart as" />}>
                  Set apart
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>In the book, this is…</DropdownMenuLabel>
                    {BOOK_STYLES.map((st) => (
                      <DropdownMenuItem key={st} onClick={() => editorRef.current?.chain().focus().updateAttributes('paragraph', { bookStyle: st }).run()}>
                        {BOOK_STYLE_NAMES[st]}
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuItem onClick={() => editorRef.current?.chain().focus().updateAttributes('paragraph', { bookStyle: null }).run()}>Ordinary text</DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className="world-bubble-btn" title="Find or add these words in one of the world’s languages" aria-label="Dictionary" />}>
                <BookA size={14} /> Dictionary
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuGroup>
                  {open.languages.length ? (
                    open.languages.map((l) => {
                      const ask = (what: 'find' | 'add') => {
                        const ed = editorRef.current;
                        if (!ed) return;
                        const { from, to } = ed.state.selection;
                        const words = ed.state.doc.textBetween(from, to, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
                        if (!words) return;
                        sessionStorage.setItem('liferos.worlds.word-ask', JSON.stringify({ language: l.id, [what]: words }));
                        openLanguage(l.id);
                      };
                      return (
                        <React.Fragment key={l.id}>
                          <DropdownMenuLabel>{l.name}</DropdownMenuLabel>
                          <DropdownMenuItem onClick={() => ask('find')}>Find it in {l.name}</DropdownMenuItem>
                          {open.canEdit && <DropdownMenuItem onClick={() => ask('add')}>Add it to {l.name}</DropdownMenuItem>}
                        </React.Fragment>
                      );
                    })
                  ) : (
                    <DropdownMenuItem onClick={() => openView('languages')}>Start a language for this world…</DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className="world-bubble-btn" title="A spoiler for readers of published sites" aria-label="Spoiler" />}>
                <EyeOff size={14} /> Spoiler
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>For readers of published sites</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => editorRef.current?.chain().focus().setSpoiler('blur').run()}>Blur it until they tap it</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => editorRef.current?.chain().focus().setSpoiler('hide').run()}>Hide it from them</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => editorRef.current?.chain().focus().unsetSpoiler().run()}>Not a spoiler</DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            {onNote && (
              <button
                type="button"
                className="world-bubble-btn"
                title="A note on these words"
                onClick={() => {
                  const ed = editorRef.current;
                  if (!ed) return;
                  const { from, to } = ed.state.selection;
                  onNote(ed.state.doc.textBetween(from, to, ' ').replace(/\s+/g, ' ').trim());
                }}
              >
                <MessageSquarePlus size={14} /> Note
              </button>
            )}
            <EditorClearFormatting />
          </EditorBubbleMenu>
        )}
      </EditorProvider>

      {peek &&
        createPortal(
          <div
            className="menu-surface world-peek"
            style={{ left: Math.min(window.innerWidth - 290, Math.max(8, peek.rect.left + peek.rect.width / 2 - 140)), top: peek.rect.top - 8 }}
            onMouseEnter={() => window.clearTimeout(peekTimer.current)}
            onMouseLeave={() => {
              peekTimer.current = window.setTimeout(() => setPeek(null), 200);
            }}
          >
            {peekCard ? (
              <>
                <button type="button" className="world-peek__main" onClick={() => { openBeside(peekCard.id); setPeek(null); }}>
                  <CardFace card={peekCard} type={peekType} size={36} />
                  <span>
                    <strong>{peekCard.name}</strong>
                    <span className="t-footnote">{peekType?.name}</span>
                    {open.texts.get(peekCard.id)?.text && <span className="world-peek__line">{open.texts.get(peekCard.id)!.text.split('\n').find((l) => l.trim().length > 20)?.slice(0, 140)}</span>}
                  </span>
                </button>
                {open.canEdit && (
                  <button type="button" className="btn-modern-ghost world-peek__unlink" onClick={unlinkPeek}>
                    <Link2Off size={12} /> Don’t link here
                  </button>
                )}
              </>
            ) : peek.word ? (
              <div className="world-peek__words">
                {(open.words.byLower.get(peek.word) ?? []).map(({ language, entry }) => (
                  <button key={`${language.id}-${entry.id}`} type="button" className="world-peek__main" onClick={() => { sessionStorage.setItem('liferos.worlds.word-ask', JSON.stringify({ language: language.id, find: entry.word })); openLanguage(language.id); setPeek(null); }}>
                    <span>
                      <strong>
                        {entry.word} <span className="world-script">{inLetters(language.script, entry.word) !== entry.word ? inLetters(language.script, entry.word) : ''}</span>
                      </strong>
                      <span className="t-footnote">
                        {language.name}
                        {entry.kind ? ` · ${KIND_NAMES[entry.kind]}` : ''}
                        {entry.pronunciation ? ` · /${entry.pronunciation}/` : ''}
                      </span>
                      <span className="world-peek__line">{entry.meaning}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : peek.spot ? (
              <button type="button" className="world-peek__main" onClick={() => { openBeside(`spot:${peek.spot}`); setPeek(null); }}>
                <span className="world-face world-face--spot" style={{ width: 36, height: 36 }} aria-hidden="true">
                  <Sparkles size={14} />
                </span>
                <span>
                  <strong>{peek.spot}</strong>
                  <span className="t-footnote">Not a card yet · click to make one</span>
                </span>
              </button>
            ) : null}
          </div>,
          document.body,
        )}

      {mapPick &&
        createPortal(
          <MapPicker
            open={open}
            at={mapPick.rect}
            kind={mapPick.kind}
            onClose={() => setMapPick(null)}
            onPick={(itemId) => {
              editorRef.current?.chain().focus().insertContent({ type: BLOCK_NODE[mapPick.kind], attrs: { itemId } }).run();
              setMapPick(null);
            }}
          />,
          document.body,
        )}

      {picker &&
        picker.items.length > 0 &&
        createPortal(
          <div className="menu-surface world-picker" role="listbox" aria-label="Link a card" style={{ left: Math.min(window.innerWidth - 300, picker.rect?.left ?? 0), top: (picker.rect?.bottom ?? 0) + 6 }}>
            {picker.items.map((item, i) => (
              <button
                key={item.kind === 'card' ? item.cardId : `make-${item.typeId}`}
                type="button"
                role="option"
                aria-selected={i === picker.selected}
                className="menu-item"
                data-highlighted={i === picker.selected ? '' : undefined}
                onMouseDown={(e) => {
                  e.preventDefault();
                  picker.choose(item);
                }}
              >
                {item.kind === 'card' ? (
                  <>
                    <CardFace card={open.byId.get(item.cardId) ?? { name: item.name }} type={typeOf(open.world, open.byId.get(item.cardId)?.typeId ?? '')} size={22} />
                    <span style={{ flex: 1, minWidth: 0 }}>{item.name}</span>
                    <span className="menu-item__sub">{item.hint}</span>
                  </>
                ) : (
                  <>
                    <Wand2 size={14} />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      Make “{item.name}”
                    </span>
                    <span className="menu-item__sub">{item.typeName}</span>
                  </>
                )}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
};

/** Which of the world's maps, timelines or trees goes into the text. */
const MapPicker: React.FC<{ open: OpenWorld; at: DOMRect; kind: BlockKind; onClose: () => void; onPick: (id: string) => void }> = ({ open, at, kind, onClose, onPick }) => {
  const items = kind === 'map' ? open.maps : kind === 'timeline' ? open.timelines : open.trees;
  const Icon = kind === 'map' ? MapIcon : kind === 'timeline' ? Clock : Network;
  const none = kind === 'map' ? 'This world has no maps yet: Maps → New map.' : kind === 'timeline' ? 'This world has no timelines yet: Timelines → New timeline.' : 'This world has no relation trees yet: Relations → New tree.';
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="menu-surface world-picker" role="listbox" aria-label={`Show a ${kind}`} style={{ left: Math.min(window.innerWidth - 300, at.left), top: at.top + 6 }}>
      {items.length ? (
        items.map((m) => (
          <button key={m.id} type="button" role="option" aria-selected="false" className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(m.id)}>
            <Icon size={14} />
            <span style={{ flex: 1, minWidth: 0 }}>{m.name}</span>
          </button>
        ))
      ) : (
        <div className="menu-label">{none}</div>
      )}
    </div>
  );
};
