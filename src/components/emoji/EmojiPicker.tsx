import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Search, Smile } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { inTone, loadEmoji, recentEmoji, rememberEmoji, searchEmoji, setSkinTone, skinTone, type EmojiSet, type PickerEmoji } from '../../lib/emoji';
import './emoji.css';

/**
 * Emoji for anything people write (lib/emoji.ts): a smiley button that opens a
 * panel with search, recently used emoji, every group and the skin tone. Each
 * emoji picked goes to `onPick` and the panel stays open for more; closing it
 * puts the cursor back in the text box.
 */

const COLUMNS = 8;
const TONES = ['✋', '✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿'];
const TONE_NAMES = ['No skin tone', 'Light skin tone', 'Medium-light skin tone', 'Medium skin tone', 'Medium-dark skin tone', 'Dark skin tone'];

interface Section {
  key: string;
  label: string;
  icon: React.ReactNode;
  emoji: { char: string; item: PickerEmoji }[];
}

const EmojiPanel: React.FC<{ onPick: (emoji: string) => void; searchRef: React.RefObject<HTMLInputElement> }> = ({ onPick, searchRef }) => {
  const [set, setSet] = useState<EmojiSet | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [tone, setTone] = useState(skinTone);
  // Recently used as they were when the panel opened, so nothing moves while picking.
  const [recent] = useState(recentEmoji);
  const [named, setNamed] = useState<PickerEmoji | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    loadEmoji().then(
      (loaded) => alive && setSet(loaded),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, []);

  const sections = useMemo<Section[]>(() => {
    if (!set) return [];
    const term = query.trim();
    if (term) return [{ key: 'results', label: 'Results', icon: null, emoji: searchEmoji(set, term).map((item) => ({ char: inTone(item, tone), item })) }];
    const used = recent.flatMap((char) => {
      const item = set.byChar.get(char);
      return item ? [{ char, item }] : [];
    });
    return [
      ...(used.length ? [{ key: 'recent', label: 'Recently used', icon: <Clock size={14} />, emoji: used }] : []),
      ...set.groups.map((g) => ({ key: g.key, label: g.label, icon: g.icon, emoji: g.emoji.map((item) => ({ char: inTone(item, tone), item })) })),
    ];
  }, [set, query, tone, recent]);

  const current = active ?? sections[0]?.key ?? null;
  const cells = () => [...(gridRef.current?.querySelectorAll<HTMLButtonElement>('button[data-emoji]') ?? [])];

  const pick = (char: string) => {
    rememberEmoji(char);
    onPick(char);
  };

  const jump = (key: string) => {
    const grid = gridRef.current;
    const section = grid?.querySelector<HTMLElement>(`[data-section="${key}"]`);
    if (!grid || !section) return;
    grid.scrollTop = section.offsetTop;
    setActive(key);
  };

  // The tab of the group in view follows the scrolling.
  const onScroll = () => {
    const grid = gridRef.current;
    if (!grid || query.trim()) return;
    let inView: string | null = null;
    for (const section of grid.querySelectorAll<HTMLElement>('[data-section]')) {
      if (section.offsetTop <= grid.scrollTop + 8) inView = section.dataset.section ?? null;
    }
    if (inView && inView !== current) setActive(inView);
  };

  // Arrow keys move between emoji (the grid is one stop for Tab); Enter or Space picks.
  const onGridKey = (e: React.KeyboardEvent) => {
    const list = cells();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLUMNS, ArrowUp: -COLUMNS };
    let next = at;
    if (e.key in step) next = at + step[e.key]!;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = list.length - 1;
    else return;
    e.preventDefault();
    if (next < 0) {
      searchRef.current?.focus();
      return;
    }
    const target = list[Math.min(next, list.length - 1)];
    target?.focus();
    target?.scrollIntoView({ block: 'nearest' });
  };

  const nameOf = (button: HTMLElement | null) => {
    const char = button?.closest<HTMLElement>('button[data-emoji]')?.dataset.emoji;
    return char && set ? set.byChar.get(char) ?? null : null;
  };

  let first = true;
  return (
    <div className="emoji-panel">
      <label className="emoji-panel__search">
        <Search size={14} aria-hidden="true" />
        <input
          ref={searchRef}
          type="search"
          value={query}
          placeholder="Search emoji"
          aria-label="Search emoji"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(null);
            if (gridRef.current) gridRef.current.scrollTop = 0;
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              cells()[0]?.focus();
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              const best = sections[0]?.emoji[0];
              if (query.trim() && best) pick(best.char);
            }
          }}
        />
      </label>
      {!query.trim() && sections.length > 0 && (
        <div className="emoji-panel__tabs" role="tablist" aria-label="Emoji groups">
          {sections.map((s) => (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={current === s.key}
              tabIndex={-1}
              className="emoji-panel__tab"
              title={s.label}
              aria-label={s.label}
              onClick={() => jump(s.key)}
            >
              {s.icon}
            </button>
          ))}
        </div>
      )}
      <div
        ref={gridRef}
        className="emoji-panel__grid"
        onScroll={onScroll}
        onKeyDown={onGridKey}
        onClick={(e) => {
          const char = (e.target as HTMLElement).closest<HTMLElement>('button[data-emoji]')?.dataset.emoji;
          if (char) pick(char);
        }}
        onMouseOver={(e) => setNamed(nameOf(e.target as HTMLElement))}
        onFocus={(e) => setNamed(nameOf(e.target as HTMLElement))}
      >
        {failed ? (
          <p className="emoji-panel__empty">The emoji couldn’t be loaded. Close this and try again.</p>
        ) : !set ? (
          <p className="emoji-panel__empty">Loading emoji…</p>
        ) : sections[0]?.emoji.length === 0 ? (
          <p className="emoji-panel__empty">No emoji called “{query.trim()}”.</p>
        ) : (
          sections.map((s) => (
            <section key={s.key} data-section={s.key} aria-label={s.label}>
              <h4 className="emoji-panel__heading">{s.label}</h4>
              <div className="emoji-panel__cells">
                {s.emoji.map(({ char, item }) => {
                  // One emoji is the grid's stop for Tab; the arrow keys go from there.
                  const stop = first;
                  first = false;
                  return (
                    <button key={char} type="button" className="emoji-panel__cell" data-emoji={char} aria-label={item.label} tabIndex={stop ? 0 : -1}>
                      {char}
                    </button>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>
      <footer className="emoji-panel__foot">
        <span className="emoji-panel__name">
          {named ? (
            <>
              <span aria-hidden="true">{inTone(named, tone)}</span> {named.label}
            </>
          ) : (
            'Pick as many as you like'
          )}
        </span>
        <span className="emoji-panel__tones" role="radiogroup" aria-label="Skin tone">
          {TONES.map((hand, i) => (
            <button
              key={hand}
              type="button"
              role="radio"
              aria-checked={tone === i}
              aria-label={TONE_NAMES[i]}
              title={TONE_NAMES[i]}
              className="emoji-panel__tone"
              onClick={() => {
                setTone(i);
                setSkinTone(i);
              }}
            >
              {hand}
            </button>
          ))}
        </span>
      </footer>
    </div>
  );
};

interface EmojiButtonProps {
  /** Each emoji picked (the panel stays open for more). */
  onPick: (emoji: string) => void;
  /** Where the cursor goes back to when the panel closes: the text box. */
  returnFocus?: React.RefObject<HTMLElement | null>;
  disabled?: boolean;
  side?: 'top' | 'bottom';
  align?: 'start' | 'center' | 'end';
  /** The button's look, to match the buttons next to it. */
  className?: string;
}

/** A smiley button that opens the emoji panel. */
export const EmojiButton: React.FC<EmojiButtonProps> = ({ onPick, returnFocus, disabled, side = 'top', align = 'start', className = 'crm-icon-btn' }) => {
  const [open, setOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  return (
    <Popover
      open={open}
      onOpenChange={(next, details) => {
        setOpen(next);
        // Escape puts the cursor back in the text at once, not after the panel has faded, so nothing typed is lost.
        if (!next && details.reason === 'escape-key') returnFocus?.current?.focus();
      }}
    >
      <PopoverTrigger render={<button type="button" className={`${className} emoji-trigger`} aria-label="Emoji" title="Emoji" disabled={disabled} />}>
        <Smile size={16} />
      </PopoverTrigger>
      <PopoverContent side={side} align={align} className="crm-popover emoji-popover" initialFocus={searchRef} finalFocus={returnFocus ?? true}>
        <EmojiPanel onPick={onPick} searchRef={searchRef} />
      </PopoverContent>
    </Popover>
  );
};
