import React, { useEffect, useId, useState } from 'react';
import type { BodyDrawing } from '../../lib/training/muscleMapData';
import { GUIDE_WORDS, MAP_GROUPS, WEEK_GUIDE, guideOf, type GuideMark } from '../../lib/training/progress';
import { useTip } from './TempleCharts';

/**
 * The week's muscles on a body, front and back: MuscleMap's drawings (MIT,
 * muscleMapData.ts, loaded the first time a map is shown), each muscle group coloured by its work sets against the
 * common guide of 10 to 20 a week: one colour in three strengths (under, within, over), always with its words in the
 * tooltip and the table beside it. The person's own photo is the face, on the front.
 */

type Drawings = Record<'male' | 'female', Record<'front' | 'back', BodyDrawing>>;
let loaded: Drawings | null = null;
let loading: Promise<Drawings> | null = null;
const loadDrawings = () => (loading ??= import('../../lib/training/muscleMapData').then((m) => (loaded = m.MUSCLE_MAP)));

export function useMuscleDrawings(): Drawings | null {
  const [drawings, setDrawings] = useState(loaded);
  useEffect(() => {
    if (!drawings) void loadDrawings().then(setDrawings);
  }, [drawings]);
  return drawings;
}

const LABEL = new Map(MAP_GROUPS.map((g) => [g.id, g.label]));
const setsText = (n: number) => `${n.toLocaleString('en-GB', { maximumFractionDigits: 1 })} ${n === 1 ? 'set' : 'sets'}`;

const Figure: React.FC<{ drawing: BodyDrawing; sets: Record<string, number>; view: 'front' | 'back'; picture?: string }> = ({ drawing, sets, view, picture }) => {
  const { on } = useTip();
  const clip = `${useId().replace(/:/g, '')}-face`;
  const { head } = drawing;
  return (
    <svg className="muscle-map__figure" viewBox={drawing.viewBox} role="img" aria-label={`Your muscles from the ${view}`}>
      <path className="muscle-map__body" d={drawing.body} />
      {drawing.muscles.map(([group, d], i) => {
        const n = sets[group] ?? 0;
        const mark: GuideMark = guideOf(n);
        const tip = { title: LABEL.get(group) ?? group, lines: [n ? `${setsText(n)} this week` : 'No sets this week', GUIDE_WORDS[mark]] };
        return <path key={`${group}-${i}`} className="muscle-map__muscle" data-mark={mark} d={d} {...on(tip)} />;
      })}
      {view === 'front' && picture && (
        <>
          <defs>
            <clipPath id={clip}>
              <ellipse cx={head.cx} cy={head.cy} rx={head.rx} ry={head.ry} />
            </clipPath>
          </defs>
          <image href={picture} x={head.cx - head.rx} y={head.cy - head.ry} width={head.rx * 2} height={head.ry * 2} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${clip})`} />
          <ellipse className="muscle-map__face-edge" cx={head.cx} cy={head.cy} rx={head.rx} ry={head.ry} />
        </>
      )}
    </svg>
  );
};

/** Front and back, side by side, with the guide's key under them. */
export const MuscleMap: React.FC<{ sets: Record<string, number>; figure: 'male' | 'female'; picture?: string }> = ({ sets, figure, picture }) => {
  const drawings = useMuscleDrawings();
  if (!drawings) return <div className="muscle-map muscle-map--loading" aria-busy="true" />;
  return (
    <div className="muscle-map">
      <div className="muscle-map__figures">
        <Figure drawing={drawings[figure].front} sets={sets} view="front" picture={picture} />
        <Figure drawing={drawings[figure].back} sets={sets} view="back" />
      </div>
      <ul className="muscle-map__key" aria-label="What the colours mean">
        {(['none', 'under', 'within', 'over'] as GuideMark[]).map((m) => (
          <li key={m}>
            <span className="muscle-map__swatch" data-mark={m} aria-hidden="true" />
            {m === 'none' ? 'Not trained' : m === 'under' ? `Under ${WEEK_GUIDE.low}` : m === 'within' ? `${WEEK_GUIDE.low}–${WEEK_GUIDE.high}` : `Over ${WEEK_GUIDE.high}`}
          </li>
        ))}
      </ul>
    </div>
  );
};
