import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ClipboardPaste, Layers, Pencil, Plus, Search, Settings2, Trash2 } from 'lucide-react';
import { CrmDialog, DialogButtons, FormField, TextArea, TextInput } from '../crm/forms';
import { Sheet } from '../ui/Sheet';
import { confirmAction } from '../../lib/confirm';
import { CAUGHT_UP_XP, DEFAULT_NEW_PER_DAY, GRADES, addCards, deckToday, editCard, inWords, newCard, nextTimes, noteCaughtUp, parseCards, removeCard, removeDeck, reviewCard, reviewXp, saveDeck } from '../../lib/temple/cards';
import { addDays, dayKey } from '../../lib/temple/days';
import { newTempleId } from '../../lib/temple/actions';
import { CARD_MAX_CHARS, type TempleCard, type TempleDeck } from '../../lib/temple/record';
import { templeState, useTemple } from '../../lib/temple/store';
import '../crm/crm.css';
import './flashcards.css';

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** Cards to review today across every deck (the Academy's switch shows it). */
export function useCardsDue(): number {
  const items = useTemple((s) => s.items);
  const cards = useTemple((s) => s.cards);
  return useMemo(() => items.filter((i): i is TempleDeck => i.kind === 'deck').reduce((n, d) => n + deckToday(d, cards).queue.length, 0), [items, cards]);
}

/**
 * The Academy's flashcards: decks of cards, reviewed just before they'd be
 * forgotten (FSRS). Each deck shows what's due today; new cards come a few a
 * day. Reviews count in the Temple, toward Knowledge · Remembering.
 */
export const AcademyFlashcards: React.FC<{ switcher: React.ReactNode }> = ({ switcher }) => {
  const items = useTemple((s) => s.items);
  const cards = useTemple((s) => s.cards);
  const days = useTemple((s) => s.days);
  const ready = useTemple((s) => s.status === 'ready');
  const decks = useMemo(() => items.filter((i): i is TempleDeck => i.kind === 'deck').sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [items]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [deckDialog, setDeckDialog] = useState<{ deck: TempleDeck | null } | null>(null);
  const [reviewDecks, setReviewDecks] = useState<string[] | null>(null);
  const today = dayKey();
  const open = decks.find((d) => d.id === openId) ?? null;
  const perDeck = decks.map((deck) => ({ deck, today: deckToday(deck, cards) }));
  const dueAll = perDeck.reduce((n, d) => n + d.today.queue.length, 0);
  const reviewedToday = Object.entries(days[today]?.entries ?? {})
    .filter(([key]) => key.startsWith('cards:') && key !== 'cards:caught-up')
    .reduce((n, [, e]) => n + (e.amount ?? 0), 0);
  // Days in a row with reviews (today not done yet doesn't break it).
  let streak = 0;
  for (let d = reviewedToday ? today : addDays(today, -1); Object.keys(days[d]?.entries ?? {}).some((k) => k.startsWith('cards:')); d = addDays(d, -1)) streak += 1;

  return (
    <div className="wing-content-clean cards-wing">
      <header className="cards-banner">
        <div className="cards-banner__who">
          <span className="cards-banner__icon" aria-hidden="true">
            <Layers size={16} />
          </span>
          <div>
            <div className="cards-banner__title">{open ? open.title : 'Flashcards'}</div>
            <div className="cards-banner__sub">
              {open
                ? `${plural(cards.filter((c) => c.deckId === open.id).length, 'card', 'cards')}`
                : 'Cards come back just before you’d forget them. Each one you remember counts in the Temple, toward Knowledge.'}
            </div>
          </div>
        </div>
        {switcher}
      </header>

      {!ready ? (
        <p className="cards-empty">Opening your flashcards…</p>
      ) : open ? (
        <DeckDetail deck={open} cards={cards.filter((c) => c.deckId === open.id)} onBack={() => setOpenId(null)} onReview={() => setReviewDecks([open.id])} onSettings={() => setDeckDialog({ deck: open })} />
      ) : (
        <>
          <div className="cards-toolbar">
            <p className="cards-summary">
              {decks.length
                ? `${dueAll ? `${plural(dueAll, 'card', 'cards')} to review today` : 'All caught up for today'} · ${plural(reviewedToday, 'review', 'reviews')} today · ${plural(streak, 'day', 'days')} in a row`
                : `Clearing the day’s reviews earns ${CAUGHT_UP_XP} XP more.`}
            </p>
            <div className="cards-actions">
              {dueAll > 0 && (
                <button type="button" className="btn-modern-primary" onClick={() => setReviewDecks(perDeck.filter((d) => d.today.queue.length).map((d) => d.deck.id))}>
                  <Layers size={14} /> Review all ({dueAll})
                </button>
              )}
              <button type="button" className="btn-modern-secondary" onClick={() => setDeckDialog({ deck: null })}>
                <Plus size={14} /> New deck
              </button>
            </div>
          </div>

          {decks.length === 0 ? (
            <div className="cards-first">
              <Layers size={22} aria-hidden="true" />
              <p>No decks yet. Make one for anything you want to remember: a language, a course, names, facts for work.</p>
              <button type="button" className="btn-modern-primary" onClick={() => setDeckDialog({ deck: null })}>
                <Plus size={14} /> Make your first deck
              </button>
            </div>
          ) : (
            <div className="cards-grid">
              {perDeck.map(({ deck, today: t }) => (
                <article key={deck.id} className="surface-card cards-deck">
                  <button type="button" className="cards-deck__open" onClick={() => setOpenId(deck.id)}>
                    <span className="cards-deck__icon" aria-hidden="true">
                      <Layers size={18} />
                    </span>
                    <span className="cards-deck__title">{deck.title}</span>
                    <span className="cards-deck__counts tabular">
                      {plural(t.total, 'card', 'cards')} · {t.due} due · {t.fresh} new today
                    </span>
                  </button>
                  {t.queue.length ? (
                    <button type="button" className="btn-modern-primary" onClick={() => setReviewDecks([deck.id])}>
                      Review {t.queue.length}
                    </button>
                  ) : (
                    <span className="cards-deck__rest">{t.total ? 'Nothing due' : 'Add cards to start'}</span>
                  )}
                </article>
              ))}
            </div>
          )}
        </>
      )}

      <DeckDialog open={deckDialog !== null} deck={deckDialog?.deck ?? null} onClose={() => setDeckDialog(null)} onCreated={(id) => setOpenId(id)} onRemoved={() => setOpenId(null)} />
      <ReviewSession deckIds={reviewDecks} onClose={() => setReviewDecks(null)} />
    </div>
  );
};

// ---- One deck ------------------------------------------------------------------------------------

const DeckDetail: React.FC<{ deck: TempleDeck; cards: TempleCard[]; onBack: () => void; onReview: () => void; onSettings: () => void }> = ({ deck, cards, onBack, onReview, onSettings }) => {
  const [query, setQuery] = useState('');
  const [cardDialog, setCardDialog] = useState<{ card: TempleCard | null } | null>(null);
  const [paste, setPaste] = useState(false);
  const t = deckToday(deck, cards);
  const now = Date.now();
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...cards].filter((c) => !q || c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [cards, query]);

  return (
    <section aria-label={deck.title}>
      <div className="cards-toolbar">
        <div className="cards-toolbar__left">
          <button type="button" className="btn-modern-ghost" onClick={onBack}>
            <ArrowLeft size={13} /> All decks
          </button>
          <p className="cards-summary">
            {t.due} due · {t.fresh} new today ({deck.newPerDay} new a day at most)
          </p>
        </div>
        <div className="cards-actions">
          <button type="button" className="icon-btn" onClick={onSettings} aria-label="Deck settings" title="Deck settings">
            <Settings2 size={15} />
          </button>
          <button type="button" className="btn-modern-secondary" onClick={() => setPaste(true)}>
            <ClipboardPaste size={13} /> Paste cards
          </button>
          <button type="button" className="btn-modern-secondary" onClick={() => setCardDialog({ card: null })}>
            <Plus size={13} /> Add a card
          </button>
          {t.queue.length > 0 && (
            <button type="button" className="btn-modern-primary" onClick={onReview}>
              Review {t.queue.length}
            </button>
          )}
        </div>
      </div>

      {cards.length > 6 && (
        <label className="cards-search">
          <Search size={14} aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a card" aria-label="Find a card" />
        </label>
      )}

      {cards.length === 0 ? (
        <p className="cards-empty">No cards yet. Add one, or paste many at once (one per line, front and back split by a tab, ; or |).</p>
      ) : (
        <ul className="cards-list">
          {shown.map((card) => (
            <li key={card.id} className="surface-card cards-row">
              <span className="cards-row__front">{card.front}</span>
              <span className="cards-row__back">{card.back}</span>
              <span className="cards-row__due">{card.state === 0 ? 'New' : new Date(card.due).getTime() <= now ? 'Due now' : `In ${inWords(new Date(card.due).getTime() - now)}`}</span>
              <button type="button" className="icon-btn" onClick={() => setCardDialog({ card })} aria-label="Edit card" title="Edit">
                <Pencil size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <CardDialog open={cardDialog !== null} deck={deck} card={cardDialog?.card ?? null} onClose={() => setCardDialog(null)} />
      <PasteDialog open={paste} deck={deck} onClose={() => setPaste(false)} />
    </section>
  );
};

// ---- Forms ---------------------------------------------------------------------------------------

const DeckDialog: React.FC<{ open: boolean; deck: TempleDeck | null; onClose: () => void; onCreated?: (id: string) => void; onRemoved?: () => void }> = ({ open, deck, onClose, onCreated, onRemoved }) => {
  const [title, setTitle] = useState('');
  const [perDay, setPerDay] = useState(String(DEFAULT_NEW_PER_DAY));
  useEffect(() => {
    if (!open) return;
    setTitle(deck?.title ?? '');
    setPerDay(String(deck?.newPerDay ?? DEFAULT_NEW_PER_DAY));
  }, [open, deck]);
  const submit = () => {
    if (!title.trim()) return;
    const id = deck?.id ?? newTempleId('deck');
    saveDeck({ kind: 'deck', id, title: title.trim().slice(0, 80), newPerDay: Math.min(200, Math.max(0, Math.round(Number(perDay) || 0))), createdAt: deck?.createdAt ?? new Date().toISOString() });
    onClose();
    if (!deck) onCreated?.(id);
  };
  const remove = async () => {
    if (!deck) return;
    const count = templeState().cards.filter((c) => c.deckId === deck.id).length;
    if (await confirmAction({ title: 'Delete this deck?', description: `“${deck.title}” and its ${plural(count, 'card', 'cards')} go. XP they already gave stays.`, confirmLabel: 'Delete Deck' })) {
      removeDeck(deck);
      onClose();
      onRemoved?.();
    }
  };
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={deck ? 'Deck settings' : 'New deck'}
      onSubmit={submit}
      width={480}
      footer={
        <>
          {deck && (
            <button type="button" className="btn-modern-ghost crm-dialog__left" onClick={() => void remove()}>
              <Trash2 size={13} /> Delete
            </button>
          )}
          <DialogButtons onCancel={onClose} submitLabel={deck ? 'Save' : 'Make Deck'} disabled={!title.trim()} />
        </>
      }
    >
      <FormField label="Name" required wide>
        <TextInput autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="Spanish words" />
      </FormField>
      <FormField label="New cards a day" hint="So learning never piles up. 0 pauses new cards." wide>
        <TextInput type="number" min={0} max={200} value={perDay} onChange={(e) => setPerDay(e.target.value)} />
      </FormField>
    </CrmDialog>
  );
};

const CardDialog: React.FC<{ open: boolean; deck: TempleDeck; card: TempleCard | null; onClose: () => void }> = ({ open, deck, card, onClose }) => {
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [added, setAdded] = useState(0);
  useEffect(() => {
    if (!open) return;
    setFront(card?.front ?? '');
    setBack(card?.back ?? '');
    setAdded(0);
  }, [open, card]);
  const ready = front.trim() && back.trim();
  const save = (another: boolean) => {
    if (!ready) return;
    if (card) editCard(card, front, back);
    else addCards([newCard(deck.id, front, back)]);
    if (another && !card) {
      setFront('');
      setBack('');
      setAdded((n) => n + 1);
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.cards-form textarea')?.focus());
    } else {
      onClose();
    }
  };
  const remove = async () => {
    if (!card) return;
    if (await confirmAction({ title: 'Delete this card?', description: `“${card.front}” goes.`, confirmLabel: 'Delete Card' })) {
      removeCard(card);
      onClose();
    }
  };
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={card ? 'Edit card' : `Add a card to ${deck.title}`}
      description={!card && added ? `${plural(added, 'card', 'cards')} added.` : undefined}
      onSubmit={() => save(!card)}
      width={560}
      footer={
        <>
          {card && (
            <button type="button" className="btn-modern-ghost crm-dialog__left" onClick={() => void remove()}>
              <Trash2 size={13} /> Delete
            </button>
          )}
          {!card && (
            <button type="button" className="btn-modern-ghost crm-dialog__left" onClick={() => save(false)} disabled={!ready}>
              Add and close
            </button>
          )}
          <DialogButtons onCancel={onClose} submitLabel={card ? 'Save' : 'Add, then another'} disabled={!ready} />
        </>
      }
    >
      <div className="cards-form" data-wide="">
        <FormField label="Front: the question" wide>
          <TextArea autoFocus value={front} onChange={(e) => setFront(e.target.value)} rows={3} maxLength={CARD_MAX_CHARS} />
        </FormField>
        <FormField label="Back: the answer" wide>
          <TextArea value={back} onChange={(e) => setBack(e.target.value)} rows={3} maxLength={CARD_MAX_CHARS} />
        </FormField>
      </div>
    </CrmDialog>
  );
};

const PasteDialog: React.FC<{ open: boolean; deck: TempleDeck; onClose: () => void }> = ({ open, deck, onClose }) => {
  const [text, setText] = useState('');
  useEffect(() => {
    if (open) setText('');
  }, [open]);
  const parsed = parseCards(text);
  const submit = () => {
    if (!parsed.cards.length) return;
    const now = new Date();
    // Created a millisecond apart, so they're introduced in the order pasted.
    addCards(parsed.cards.map((c, i) => newCard(deck.id, c.front.slice(0, CARD_MAX_CHARS), c.back.slice(0, CARD_MAX_CHARS), new Date(now.getTime() + i))));
    onClose();
  };
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={`Paste cards into ${deck.title}`}
      description="One card per line: the front, then a tab, ; or | , then the back. Copying two columns from a spreadsheet works."
      onSubmit={submit}
      width={620}
      footer={<DialogButtons onCancel={onClose} submitLabel={parsed.cards.length ? `Add ${plural(parsed.cards.length, 'card', 'cards')}` : 'Add'} disabled={!parsed.cards.length} />}
    >
      <FormField label="Cards" wide hint={text.trim() ? `${plural(parsed.cards.length, 'card', 'cards')} found${parsed.skipped ? `; ${plural(parsed.skipped, 'line', 'lines')} without a back left out` : ''}.` : undefined}>
        <TextArea autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={10} placeholder={'hola ; hello\ngracias ; thank you'} />
      </FormField>
    </CrmDialog>
  );
};

// ---- Reviewing -----------------------------------------------------------------------------------

/** Cards answered "Again" come back in the same session when they're due within this long. */
const AGAIN_WITHIN_MS = 15 * 60_000;

/** A review session: each card's front, then its back and how well it was remembered (keys 1–4, Space to turn it). */
export const ReviewSession: React.FC<{ deckIds: string[] | null; onClose: () => void }> = ({ deckIds, onClose }) => {
  const [queue, setQueue] = useState<TempleCard[]>([]);
  const [shownBack, setShownBack] = useState(false);
  const [stats, setStats] = useState({ reviewed: 0, remembered: 0, xp: 0 });

  useEffect(() => {
    if (!deckIds) return;
    const s = templeState();
    const decks = s.items.filter((i): i is TempleDeck => i.kind === 'deck' && deckIds.includes(i.id));
    setQueue(decks.flatMap((d) => deckToday(d, s.cards).queue));
    setShownBack(false);
    setStats({ reviewed: 0, remembered: 0, xp: 0 });
  }, [deckIds]);

  const card = queue[0];
  const times = card ? nextTimes(card) : null;

  const answer = (grade: (typeof GRADES)[number]['grade']) => {
    if (!card || !shownBack) return;
    const saved = reviewCard(card, grade);
    setStats((s) => ({ reviewed: s.reviewed + 1, remembered: s.remembered + (grade >= 3 ? 1 : 0), xp: s.xp + reviewXp(grade) }));
    const comesBack = new Date(saved.due).getTime() - Date.now() <= AGAIN_WITHIN_MS;
    const rest = queue.slice(1);
    const next = comesBack ? [...rest, saved] : rest;
    setQueue(next);
    setShownBack(false);
    if (!next.length) noteCaughtUp();
  };

  useEffect(() => {
    if (!deckIds || !card) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea')) return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (!shownBack) setShownBack(true);
        else answer(3);
      }
      const g = GRADES.find((x) => x.key === e.key);
      if (g && shownBack) {
        e.preventDefault();
        answer(g.grade);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const done = deckIds !== null && !card;
  return (
    <Sheet open={deckIds !== null} onClose={onClose} title="Review" subtitle={card ? `${plural(queue.length, 'card', 'cards')} left` : undefined} width={640}>
      <div className="cards-review">
        {card ? (
          <>
            <div className="cards-face">
              <p className="cards-face__front">{card.front}</p>
              {shownBack && (
                <>
                  <hr />
                  <p className="cards-face__back">{card.back}</p>
                </>
              )}
            </div>
            {shownBack ? (
              <div className="cards-grades" role="group" aria-label="How well did you remember it?">
                {GRADES.map((g) => (
                  <button key={g.grade} type="button" className="cards-grade" data-grade={g.grade} onClick={() => answer(g.grade)}>
                    <span className="cards-grade__label">{g.label}</span>
                    <span className="cards-grade__when">{times?.[g.grade]}</span>
                    <kbd>{g.key}</kbd>
                  </button>
                ))}
              </div>
            ) : (
              <button type="button" className="btn-modern-primary cards-show" onClick={() => setShownBack(true)} data-autofocus="">
                Show the answer <kbd>Space</kbd>
              </button>
            )}
          </>
        ) : done ? (
          <div className="cards-done">
            <p className="cards-done__big">{stats.reviewed ? 'All done' : 'Nothing to review'}</p>
            <p>
              {stats.reviewed
                ? `${plural(stats.reviewed, 'review', 'reviews')}, ${Math.round((stats.remembered / stats.reviewed) * 100)}% remembered · +${stats.xp} XP, Knowledge · Remembering`
                : 'Cards come back when they’re due.'}
            </p>
            <button type="button" className="btn-modern-primary" onClick={onClose}>
              Done
            </button>
          </div>
        ) : null}
      </div>
    </Sheet>
  );
};
