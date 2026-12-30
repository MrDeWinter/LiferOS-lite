import React, { useId } from 'react';
import { usePeople } from '../../lib/people';
import { bodyItemId } from '../../lib/temple/healthStore';
import type { TempleBody } from '../../lib/temple/record';
import { useTemple } from '../../lib/temple/store';
import { PLACE_NAMES, gearPicture, type Place } from '../../lib/games/gear/defs';
import { glowOf, type Piece } from '../../lib/games/gear/piece';
import type { GearState } from '../../lib/games/gear/stash';
import { useMuscleDrawings } from '../temple/MuscleMap';

/**
 * What the person wears, on them: Training's body (MuscleMap's drawing, the person's own photo as the face, their figure
 * from the Temple's body) in the middle, each place's slot beside the part of the body it dresses with a line to it, and
 * the body lit where something is worn, in the piece's own glow. An empty place shows a faint outline of what goes there.
 * Everything is laid out in one 520 × 660 box (`W`, `H`): the drawings' points are moved into it by `at`.
 */

const W = 520;
const H = 660;
/** The part of MuscleMap's 1024 × 1536 drawing the figure shows, and where it goes in the box. */
const CROP = { x: 180, y: 50, w: 664, h: 1390 };
const SCALE = (H - 20) / CROP.h;
const LEFT = (W - CROP.w * SCALE) / 2;
const at = ([x, y]: readonly [number, number]) => [LEFT + (x - CROP.x) * SCALE, 10 + (y - CROP.y) * SCALE] as const;

/** Where each place sits on the figure (in the drawing's own units): the right hand is on the left as the figure faces you. */
const ANCHORS: Record<'male' | 'female', Record<Place, readonly [number, number]>> = {
  male: { head: [512, 151], neck: [512, 255], body: [512, 400], hands: [770, 720], weapon: [215, 790], offhand: [805, 790], ring1: [235, 835], ring2: [790, 835], feet: [340, 1380] },
  female: { head: [511, 126], neck: [511, 250], body: [511, 390], hands: [722, 690], weapon: [255, 760], offhand: [760, 760], ring1: [270, 800], ring2: [748, 800], feet: [380, 1380] },
};

const TILE = 76;
const EDGE = 8;
/** Each slot's column and the top of its tile, in the box; their order down each side follows the body, so no lines cross. */
const SLOTS: { place: Place; side: 'left' | 'right'; top: number }[] = [
  { place: 'head', side: 'left', top: 8 },
  { place: 'body', side: 'left', top: 138 },
  { place: 'weapon', side: 'left', top: 268 },
  { place: 'ring1', side: 'left', top: 398 },
  { place: 'feet', side: 'left', top: 528 },
  { place: 'neck', side: 'right', top: 50 },
  { place: 'hands', side: 'right', top: 190 },
  { place: 'offhand', side: 'right', top: 330 },
  { place: 'ring2', side: 'right', top: 470 },
];
/** Where a slot's line leaves its tile: the middle of its picture, on the side facing the body. */
const lineStart = (s: (typeof SLOTS)[number]) => [s.side === 'left' ? EDGE + TILE : W - EDGE - TILE, s.top + 4 + (TILE - 8) / 2] as const;

/** What goes in an empty place, drawn faintly so the person sees what's missing. */
const OUTLINE: Record<Place, string> = { head: 'iron-helm', neck: 'pendant', body: 'chain-shirt', weapon: 'short-sword', offhand: 'round-shield', hands: 'leather-gloves', feet: 'trail-boots', ring1: 'iron-band', ring2: 'iron-band' };

/** The muscles a worn piece covers, lit faintly in its rarity's colour; a helm tints the head, and what's held or on a finger lights its point. */
const LIGHTS: Partial<Record<Place, string[]>> = {
  neck: ['TRAPEZIUS'],
  body: ['CHEST', 'SHOULDERS_FRONT', 'SHOULDERS_SIDE', 'CORE', 'OBLIQUES', 'BICEPS', 'TRICEPS'],
  hands: ['FOREARMS'],
  feet: ['CALVES'],
};

export const GearDoll: React.FC<{ gear: GearState; tile: (p: Piece) => React.ReactNode }> = ({ gear, tile }) => {
  const drawings = useMuscleDrawings();
  const { me } = usePeople();
  const sex = useTemple((s) => s.items.find((i): i is TempleBody => i.kind === 'body' && i.id === bodyItemId(s.personId ?? ''))?.sex);
  const figure = sex === 'female' ? 'female' : 'male';
  const clip = `${useId().replace(/:/g, '')}-face`;
  const drawing = drawings?.[figure].front;
  const lit = new Map<string, string>();
  for (const [place, groups] of Object.entries(LIGHTS) as [Place, string[]][]) {
    const p = gear.worn[place];
    if (p) for (const g of groups) lit.set(g, glowOf(p));
  }
  const head = gear.worn.head;
  return (
    <div className="gear-doll" style={{ width: W, height: H }} role="list" aria-label="What you wear">
      <svg className="gear-doll__art" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <ellipse className="gear-doll__floor" cx={W / 2} cy={H - 14} rx={120} ry={10} />
        {drawing && (
          <g transform={`translate(${LEFT} 10) scale(${SCALE}) translate(${-CROP.x} ${-CROP.y})`}>
            <path className="gear-doll__body" d={drawing.body} />
            {drawing.muscles.map(([group, d], i) => (
              <path key={`${group}-${i}`} className="gear-doll__muscle" data-glow={lit.get(group)} d={d} />
            ))}
            {me?.picture && (
              <>
                <defs>
                  <clipPath id={clip}>
                    <ellipse cx={drawing.head.cx} cy={drawing.head.cy} rx={drawing.head.rx} ry={drawing.head.ry} />
                  </clipPath>
                </defs>
                <image
                  href={me.picture}
                  x={drawing.head.cx - drawing.head.rx}
                  y={drawing.head.cy - drawing.head.ry}
                  width={drawing.head.rx * 2}
                  height={drawing.head.ry * 2}
                  preserveAspectRatio="xMidYMid slice"
                  clipPath={`url(#${clip})`}
                />
              </>
            )}
            <ellipse className="gear-doll__face" data-glow={head ? glowOf(head) : undefined} cx={drawing.head.cx} cy={drawing.head.cy} rx={drawing.head.rx} ry={drawing.head.ry} />
          </g>
        )}
        {SLOTS.map((s) => {
          const p = gear.worn[s.place];
          const [x1, y1] = lineStart(s);
          const [x2, y2] = at(ANCHORS[figure][s.place]);
          const glow = p ? glowOf(p) : undefined;
          return (
            <g key={s.place} className="gear-doll__link" data-glow={glow} data-worn={p ? '' : undefined}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} />
              <circle cx={x2} cy={y2} r={p ? 4.5 : 3.5} />
            </g>
          );
        })}
      </svg>
      {SLOTS.map((s) => {
        const p = gear.worn[s.place];
        return (
          <div key={s.place} className="gear-doll__slot" role="listitem" data-place={s.place} style={{ top: s.top, [s.side]: EDGE }}>
            {p ? (
              tile(p)
            ) : (
              <span className="gear-doll__empty" aria-label={`${PLACE_NAMES[s.place]}: nothing worn`}>
                <img src={gearPicture(OUTLINE[s.place], true)} alt="" draggable={false} />
              </span>
            )}
            <span className="t-caption">{PLACE_NAMES[s.place]}</span>
          </div>
        );
      })}
    </div>
  );
};
