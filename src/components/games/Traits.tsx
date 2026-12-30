import React, { useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import { GAME_ATTRS, type GameAttr } from '../../lib/games/attrs';
import { attributeColor, attributeOf, levelOf, type AttributeKey } from '../../lib/temple/attributes';
import { numbersOf } from '../../lib/temple/derive';
import { useTemple } from '../../lib/temple/store';
import { ROUNDED, tagWords, traitLines, traitsOf, traitsSummary, type HitTag, type Traits, type Weakness } from '../../lib/games/traits';
import { AttributeIcon } from '../temple/AttributeIcon';

/**
 * The Temple's traits on screen: an attribute as a chip (its colour, icon and name, so it never rests on colour alone),
 * a boss's weakness, and the traits a raid fights with.
 */

/** An attribute: its icon and name in its own colour, with what the hit did to the boss if anything. */
export const AttrChip: React.FC<{ attr: AttributeKey; tag?: HitTag; small?: boolean }> = ({ attr, tag, small }) => (
  <span className="games-attrchip" data-small={small ? '' : undefined} style={{ '--attr': attributeColor(attr) } as React.CSSProperties}>
    <AttributeIcon attribute={attr} size={small ? 11 : 12} />
    {attributeOf(attr).label}
    {tag && <span className="games-attrchip__tag"> · {tagWords(tag)}</span>}
  </span>
);

/** "Weak to [Knowledge] · resists [Vitality]" */
export const WeaknessLine: React.FC<{ weak: Weakness }> = ({ weak }) => (
  <p className="games-weakness t-footnote">
    Weak to <AttrChip attr={weak.weak} small />, so those hits land harder. Resists <AttrChip attr={weak.resists} small />.
  </p>
);

/** The traits, strongest first, with each signature, and Rounded for an even Temple. */
export const TraitsList: React.FC<{ traits: Traits }> = ({ traits }) => (
  <ul className="games-traits">
    {traitLines(traits).map((t) => (
      <li key={t.attr} style={{ '--attr': attributeColor(t.attr) } as React.CSSProperties}>
        <AttributeIcon attribute={t.attr} size={15} />
        <div>
          <span className="t-subheadline games-traits__name">
            {t.name} <span className="tabular">×{t.strength.toFixed(2).replace(/\.?0+$/, '')}</span>
            <span className="t-caption"> · {attributeOf(t.attr).label}</span>
          </span>
          <span className="t-footnote">{t.says}</span>
          {t.signature && (
            <span className="t-footnote games-traits__signature">
              <Sparkles size={11} aria-hidden="true" /> Signature: {t.signature}
            </span>
          )}
        </div>
      </li>
    ))}
    {traits.rounded && (
      <li data-rounded="">
        <Sparkles size={15} aria-hidden="true" />
        <div>
          <span className="t-subheadline games-traits__name">{ROUNDED.name}</span>
          <span className="t-footnote">{ROUNDED.says}</span>
        </div>
      </li>
    )}
  </ul>
);

/** The attributes' levels now (none while the Temple isn't read). */
export function useTempleLevels(): Record<GameAttr, number> | undefined {
  const days = useTemple((s) => s.days);
  const totals = useTemple((s) => s.totals);
  const status = useTemple((s) => s.status);
  return useMemo(() => {
    if (status !== 'ready') return undefined;
    const attributes = numbersOf(days, totals).attributes;
    return Object.fromEntries(GAME_ATTRS.map((k) => [k, levelOf(attributes[k]).level])) as Record<GameAttr, number>;
  }, [days, totals, status]);
}

/** The traits the person's Temple gives right now (what a new raid would fight with). */
export function useTraitsNow(): Traits | null {
  const levels = useTempleLevels();
  return useMemo(() => (levels ? traitsOf(levels) : null), [levels]);
}

/** In the raid's lobby: what the Temple gives, read when a raid starts. */
export const TraitsCard: React.FC = () => {
  const traits = useTraitsNow();
  if (!traits) return null;
  return (
    <section className="surface-card games-traits-card" aria-label="Your traits">
      <span className="t-headline">What your Temple gives you</span>
      <p className="t-subheadline">
        Each attribute gives a trait, as strong as its level against your own average across the five. {traitsSummary(traits)}
      </p>
      <TraitsList traits={traits} />
      <p className="t-footnote">Read when a raid starts and kept for it: raising an attribute counts from your next one. Every hit also carries its attribute, and each week’s boss is weak to one and resists another.</p>
    </section>
  );
};
