import React, { useEffect, useMemo, useState } from 'react';
import { Coins, Gem, Hammer, Recycle, Shirt, Sparkles, Undo2 } from 'lucide-react';
import { CrmDialog } from '../crm/forms';
import { confirmAction } from '../../lib/confirm';
import { dateLocale } from '../../lib/region';
import { attributeOf, type AttributeKey } from '../../lib/temple/attributes';
import type { GamesData } from '../../lib/games/data';
import { JEWELLERY, PLACES, SETS, gearPicture, legendaryOf, setOf, type SetId } from '../../lib/games/gear/defs';
import { glowOf, kindOfPiece, maxDurability, meetsNeed, mendCost, needOf, pieceName, propText, propsOf, rarityWord, reforgeCost, sellPrice, wearWord, SALVAGE_SHARDS, type Piece } from '../../lib/games/gear/piece';
import { allPieces, placeOf, FOUND_DAYS, STASH_SIZE } from '../../lib/games/gear/stash';
import { mendGear, putOnGear, reforgeGear, salvageGear, sellGear, takeOffGear } from '../../lib/games/play';
import { actionSound, playSound } from '../../lib/games/sounds';
import { AttributeIcon } from '../temple/AttributeIcon';
import { GearDoll } from './GearDoll';
import { useTempleLevels } from './Traits';
import './gear.css';

/**
 * The person's gear: what they wear, on their own figure (GearDoll), the stash of 40, the Found shelf,
 * their shards and the sets they're wearing; a piece's sheet with its properties, power or set, durability and what
 * can be done with it. Rarity is always written on a piece and marked on its frame, never shown by colour alone.
 */

/** A piece as a tile: its picture over its rarity's glow, its rarity in words, and how worn it is. */
export const PieceTile: React.FC<{ piece: Piece; selected?: boolean; dim?: boolean; onPick?: () => void; size?: 'small' | 'big' }> = ({ piece, selected, dim, onPick, size = 'small' }) => {
  const share = piece.d / maxDurability(piece);
  const wear = wearWord(piece);
  const body = (
    <>
      <span className="gear-tile__art" data-glow={glowOf(piece)}>
        <img src={gearPicture(piece.k, size === 'small')} alt="" loading="lazy" draggable={false} />
      </span>
      <span className="gear-tile__rarity">{rarityWord(piece)}</span>
      <span className="gear-tile__dur" aria-hidden="true" data-wear={wear ?? undefined}>
        <span style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%` }} />
      </span>
    </>
  );
  const label = `${pieceName(piece)}, ${rarityWord(piece)}, durability ${piece.d} of ${maxDurability(piece)}${wear ? `, ${wear}` : ''}`;
  return onPick ? (
    <button type="button" className="gear-tile" data-size={size} data-glow={glowOf(piece)} aria-pressed={selected} data-dim={dim ? '' : undefined} onClick={onPick} aria-label={label} title={pieceName(piece)}>
      {body}
    </button>
  ) : (
    <span className="gear-tile" data-size={size} data-glow={glowOf(piece)} data-dim={dim ? '' : undefined} role="img" aria-label={label}>
      {body}
    </span>
  );
};

/** What a set gives, with what the worn pieces have switched on. */
const SetBonuses: React.FC<{ set: SetId; worn: number }> = ({ set, worn }) => {
  const def = setOf(set);
  return (
    <div className="gear-set">
      <span className="t-subheadline gear-set__name">
        {def.name} <span className="t-caption tabular">{worn} of {def.pieces.length} worn</span>
      </span>
      <ul>
        {def.bonus.map((b) => (
          <li key={b.n} data-on={worn >= b.n ? '' : undefined}>
            <span className="tabular">{b.n}</span> {b.says}
          </li>
        ))}
      </ul>
    </div>
  );
};

/** A piece's sheet: everything it is, and what can be done with it. */
const PieceSheet: React.FC<{ piece: Piece; data: GamesData; levels: Partial<Record<AttributeKey, number>> | undefined; onDone: () => void }> = ({ piece, data, levels, onDone }) => {
  const props = propsOf(piece);
  const need = needOf(piece);
  const met = meetsNeed(piece, levels);
  const place = placeOf(data.gear, piece.id);
  const legendary = piece.r === 'legendary' && !piece.set ? legendaryOf(piece.k) : undefined;
  const cost = mendCost(piece);
  const worn = piece.d < maxDurability(piece);
  const wear = wearWord(piece);
  const setWorn = piece.set ? PLACES.filter((p) => data.gear.worn[p]?.set === piece.set).length : 0;
  const act = (ok: boolean, sound: string) => {
    if (ok) playSound(actionSound(sound));
  };
  const salvageIt = async () => {
    if (piece.r !== 'common' && !(await confirmAction({ title: `Salvage ${pieceName(piece)}?`, description: `It breaks into ${SALVAGE_SHARDS[glowOf(piece)]} shards and is gone.`, confirmLabel: 'Salvage' }))) return;
    act(salvageGear(piece.id), 'gear-salvage');
    onDone();
  };
  const sellIt = async () => {
    if (piece.r !== 'common' && !(await confirmAction({ title: `Sell ${pieceName(piece)}?`, description: `It sells for ${sellPrice(piece)} gold and is gone.`, confirmLabel: 'Sell' }))) return;
    act(sellGear(piece.id), 'gear-sell');
    onDone();
  };
  return (
    <section className="gear-sheet" aria-label={pieceName(piece)}>
      <PieceTile piece={piece} size="big" />
      <div className="gear-sheet__body">
        <span className="t-caption gear-sheet__kicker" data-glow={glowOf(piece)}>
          {rarityWord(piece)}
          {piece.set ? ` · ${setOf(piece.set).name}` : ''} · item level {piece.il}
        </span>
        <h3 className="t-title3">{pieceName(piece)}</h3>
        <p className="t-footnote gear-sheet__need" data-unmet={met ? undefined : ''}>
          <AttributeIcon attribute={need.attr} size={12} /> Needs {attributeOf(need.attr).label} level {need.level}
          {met ? '' : ': it waits until your Temple catches up, and does nothing worn until then.'}
        </p>
        <ul className="gear-props">
          {props.map((prop, i) => (
            <li key={i} data-built-in={prop.builtIn ? '' : undefined}>
              {propText(prop)}
              {!prop.builtIn && (piece.r === 'magic' || piece.r === 'rare') && (
                <button
                  type="button"
                  className="gear-link"
                  disabled={data.gear.shards < reforgeCost(piece)}
                  title={`Roll this property again for ${reforgeCost(piece)} shards`}
                  onClick={() => act(reforgeGear(piece.id, i - 1), 'gear-mend')}
                >
                  Reforge ({reforgeCost(piece)} shards)
                </button>
              )}
            </li>
          ))}
        </ul>
        {legendary && (
          <p className="t-subheadline gear-sheet__power">
            <Sparkles size={13} aria-hidden="true" /> {legendary.power}
          </p>
        )}
        {piece.set && <SetBonuses set={piece.set} worn={setWorn} />}
        <p className="t-footnote">
          Durability {piece.d} of {maxDurability(piece)}
          {wear ? `: ${wear}, mend it soon.` : '.'} {piece.k === 'ten-thousand' ? 'It never wears.' : JEWELLERY.includes(kindOfPiece(piece).slot) ? 'Jewellery never wears.' : ''}
        </p>
        {piece.src && (
          <p className="t-caption">
            Found {new Date(piece.at).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })}: {piece.src}.
          </p>
        )}
        <div className="gear-actions">
          {place ? (
            <button type="button" className="btn-modern-secondary" onClick={() => act(takeOffGear(place), 'gear-on')} disabled={data.gear.stash.length >= STASH_SIZE} title={data.gear.stash.length >= STASH_SIZE ? 'Your stash is full' : undefined}>
              <Undo2 size={14} /> Take off
            </button>
          ) : (
            <button type="button" className="btn-modern-primary" onClick={() => act(putOnGear(piece.id), 'gear-on')} disabled={piece.d <= 0}>
              <Shirt size={14} /> Put on
            </button>
          )}
          {worn && (
            <button
              type="button"
              className="btn-modern-secondary"
              disabled={data.gold < cost.gold || data.gear.shards < cost.shards}
              title={data.gold < cost.gold ? 'Not enough gold' : data.gear.shards < cost.shards ? 'Not enough shards' : undefined}
              onClick={() => act(mendGear(piece.id), 'gear-mend')}
            >
              <Hammer size={14} /> Mend: {cost.gold} gold{cost.shards ? `, ${cost.shards} shards` : ''}
            </button>
          )}
          <button type="button" className="btn-modern-ghost" onClick={salvageIt}>
            <Recycle size={14} /> Salvage ({SALVAGE_SHARDS[glowOf(piece)]} shards)
          </button>
          <button type="button" className="btn-modern-ghost" onClick={sellIt}>
            <Coins size={14} /> Sell ({sellPrice(piece)} gold)
          </button>
        </div>
      </div>
    </section>
  );
};

export const GearDialog: React.FC<{ open: boolean; data: GamesData; onClose: () => void }> = ({ open, data, onClose }) => {
  const levels = useTempleLevels();
  const gear = data.gear;
  const [chosen, setChosen] = useState<string | null>(null);
  const piece = chosen ? allPieces(gear).find((p) => p.id === chosen) ?? null : null;
  useEffect(() => {
    if (!open) setChosen(null);
  }, [open]);
  const sets = useMemo(() => {
    const worn: Partial<Record<SetId, number>> = {};
    for (const place of PLACES) {
      const p = gear.worn[place];
      if (p?.set) worn[p.set] = (worn[p.set] ?? 0) + 1;
    }
    return SETS.filter((s) => worn[s.id]).map((s) => ({ set: s.id, n: worn[s.id]! }));
  }, [gear.worn]);
  const tile = (p: Piece) => <PieceTile key={p.id} piece={p} selected={chosen === p.id} dim={!meetsNeed(p, levels)} onPick={() => setChosen(chosen === p.id ? null : p.id)} />;
  return (
    <CrmDialog open={open} onOpenChange={(o) => !o && onClose()} title="Your gear" description="What you wear counts in every Boss Raid, from the moment it’s on." width={1040} footer={<button type="button" className="btn-modern-primary" onClick={onClose}>Done</button>}>
      <div className="gear">
        <div className="gear__worn">
          <GearDoll gear={gear} tile={tile} />
          <p className="t-footnote gear__wallet">
            <Coins size={13} aria-hidden="true" /> <span className="tabular">{data.gold}</span> gold · <Gem size={13} aria-hidden="true" /> <span className="tabular">{gear.shards}</span> shards
          </p>
          {sets.map((s) => (
            <SetBonuses key={s.set} set={s.set} worn={s.n} />
          ))}
        </div>
        <div className="gear__stash">
          {piece && <PieceSheet piece={piece} data={data} levels={levels} onDone={() => setChosen(null)} />}
          <span className="t-headline">
            Stash <span className="t-caption tabular">{gear.stash.length} of {STASH_SIZE}</span>
          </span>
          {gear.stash.length ? <div className="gear-stash">{gear.stash.map(tile)}</div> : <p className="t-footnote">A raid’s boss drops gear when you bring it down. It waits here.</p>}
          {gear.found.length > 0 && (
            <>
              <span className="t-headline">Found, waiting for room</span>
              <p className="t-caption">Your stash is full: these wait {FOUND_DAYS} days for room, then they’re gone.</p>
              <div className="gear-stash">{gear.found.map(tile)}</div>
            </>
          )}
        </div>
      </div>
    </CrmDialog>
  );
};
