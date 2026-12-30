import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Check } from 'lucide-react';
import { FONT_GROUPS, FONTSHARE_FONTS, type FontGroup, type FontshareFont } from '../../data/fontshareFonts';
import { fontStack, loadFont } from '../../lib/fonts';
import './fonts.css';

interface FontListProps {
  /** Selected font slug; null = LiferOS's default font. */
  value: string | null;
  onChange: (slug: string | null) => void;
  /** Shown in each font, so you see it before choosing. */
  sample?: string;
  /** Which group to open on. */
  initialGroup?: FontGroup | 'All';
  compact?: boolean;
  defaultLabel?: string;
}

/** One row: the font's name set in the font itself, loaded when it scrolls into view. */
const FontRow: React.FC<{ font: FontshareFont; selected: boolean; sample?: string; compact?: boolean; onPick: () => void }> = ({
  font,
  selected,
  sample,
  compact,
  onPick,
}) => {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          loadFont(font.slug);
          io.disconnect();
        }
      },
      { rootMargin: '120px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [font.slug]);

  return (
    <button ref={ref} type="button" role="option" aria-selected={selected} className="font-row" data-compact={compact || undefined} onClick={onPick}>
      <span className="font-row__main">
        <span className="font-row__name" style={{ fontFamily: fontStack(font.slug) }}>
          {font.name}
        </span>
        {!compact && sample && (
          <span className="font-row__sample" style={{ fontFamily: fontStack(font.slug) }}>
            {sample}
          </span>
        )}
        {!compact && <span className="font-row__feel">{font.feel}</span>}
      </span>
      {selected ? <Check size={15} className="font-row__check" /> : <span className="font-row__group">{font.group}</span>}
    </button>
  );
};

export const FontList: React.FC<FontListProps> = ({ value, onChange, sample, initialGroup = 'All', compact, defaultLabel = 'LiferOS default' }) => {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<FontGroup | 'All'>(initialGroup);

  const fonts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FONTSHARE_FONTS.filter(
      (f) => (group === 'All' || f.group === group) && (!q || f.name.toLowerCase().includes(q) || f.feel.toLowerCase().includes(q) || f.group.toLowerCase().includes(q)),
    );
  }, [query, group]);

  return (
    <div className="font-list" data-compact={compact || undefined}>
      <label className="font-list__search">
        <Search size={14} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search fonts, or a feel like “elegant”" aria-label="Search fonts" />
      </label>
      <div className="font-list__groups" role="tablist" aria-label="Font style">
        {(['All', ...FONT_GROUPS] as const).map((g) => (
          <button key={g} type="button" role="tab" aria-selected={group === g} className="font-chip" onClick={() => setGroup(g)}>
            {g === 'Script' ? 'Handwritten' : g}
          </button>
        ))}
      </div>
      <div className="font-list__rows" role="listbox" aria-label="Fonts">
        {!query && (group === 'All' || compact) && (
          <button type="button" role="option" aria-selected={value === null} className="font-row" data-compact={compact || undefined} onClick={() => onChange(null)}>
            <span className="font-row__main">
              <span className="font-row__name">{defaultLabel}</span>
              {!compact && <span className="font-row__feel">The system font LiferOS uses everywhere else</span>}
            </span>
            {value === null ? <Check size={15} className="font-row__check" /> : null}
          </button>
        )}
        {fonts.map((font) => (
          <FontRow key={font.slug} font={font} selected={value === font.slug} sample={sample} compact={compact} onPick={() => onChange(font.slug)} />
        ))}
        {fonts.length === 0 && <div className="font-list__empty">No fonts match “{query}”.</div>}
      </div>
    </div>
  );
};
