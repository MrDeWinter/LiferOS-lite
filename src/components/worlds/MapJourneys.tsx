import { routeKindOf } from '../../lib/worlds/routes';
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ChevronDown, ChevronUp, Eye, EyeOff, Pause, Play, Plus, Route, SkipBack, SkipForward, Trash2, X } from 'lucide-react';
import { confirmAction } from '../../lib/confirm';
import { usePeople } from '../../lib/people';
import { prefersReducedMotion } from '../../lib/motion';
import { dateName, fromHours, parseDate, type DateParts } from '../../lib/worlds/calendar';
import * as J from '../../lib/worlds/journeys';
import * as M from '../../lib/worlds/maps';
import { newId, TYPE_COLOR_VAR, TYPE_COLORS, type TypeColor } from '../../lib/worlds/model';
import { openCardPage, openMap } from '../../lib/worlds/nav';
import { lineKindOf } from '../../lib/worlds/paint';
import { changeJourney as changeStored, deleteJourney as deleteStored, journeyById, saveJourney as saveStored } from '../../lib/worlds/store';
import { eventName } from '../../lib/worlds/timelines';
import type { OpenWorld } from '../../lib/worlds/useWorld';

/**
 * Journeys on a map: a card's way across the world's maps, drawn as a
 * dashed trail with numbered stops, set out in the Journeys panel (stops, dates on the world's calendar or from a
 * timeline, waits, how each leg is travelled and what it follows), and played back. The map stage (MapStage.tsx) draws
 * these in its picture and on top of it; which journey is being set out or played is kept here, outside the stage, so
 * it carries on from one map to the next.
 */

// ---- What's being set out and played, across maps ----

export interface JourneyState {
  /** The journey being set out in the panel. */
  editing: string | null;
  /** The stop chosen in it. */
  stopId: string | null;
  /** The journey playing (or paused), how far into it in hours, and how fast. */
  playing: string | null;
  t: number;
  running: boolean;
  daysPerSecond: number;
  /** A map asked to open with the Journeys tool (from a card's page). */
  openTool: boolean;
  /** The Journeys tool was the one in use, so the next map opens with it too. */
  toolOpen: boolean;
}

let state: JourneyState = { editing: null, stopId: null, playing: null, t: 0, running: false, daysPerSecond: 7, openTool: false, toolOpen: false };
const listeners = new Set<() => void>();
export const journeyState = () => state;
export function setJourneyState(patch: Partial<JourneyState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
export const useJourneyState = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );

/** Opens a journey to set out: its first stop's map (or the one given) with the Journeys tool. */
export function openJourney(ow: OpenWorld, journeyId: string, mapId?: string) {
  const j = ow.journeysById.get(journeyId);
  const target = mapId ?? j?.stops[0]?.mapId ?? ow.maps[0]?.id;
  setJourneyState({ editing: journeyId, stopId: null, openTool: true });
  if (target) openMap(target);
}

export const SPEEDS_A_SECOND = [
  { days: 1, name: 'A day a second' },
  { days: 7, name: 'A week a second' },
  { days: 30, name: 'A month a second' },
  { days: 365, name: 'A year a second' },
] as const;

export function journeyWorld(ow: OpenWorld): J.JourneyWorld {
  return { maps: ow.maps, mapsById: ow.mapsById, cardName: (id) => ow.byId.get(id)?.name, timelinesById: ow.timelinesById, calendar: ow.calendar, speeds: ow.speeds, routeKinds: ow.world.routeKinds ?? [] };
}

export function kmWords(km: number, unit: M.LengthUnit = 'km'): string {
  if (M.isSpaceUnit(unit)) return M.shortLength(km, unit);
  if (unit === 'km' && km < 1) return `${Math.round(km * 1000).toLocaleString('en-GB')} m`;
  const n = unit === 'mi' ? km / M.KM_PER_MILE : km;
  const shown = n >= 100 ? Math.round(n) : n >= 10 ? Math.round(n * 10) / 10 : Math.round(n * 100) / 100;
  return `${shown.toLocaleString('en-GB')} ${unit === 'mi' ? (shown === 1 ? 'mile' : 'miles') : 'km'}`;
}

const stopPress = (e: React.PointerEvent | React.MouseEvent) => e.stopPropagation();

/**
 * What a journey was before a change made here and what it became (null: it wasn't there, or it's gone), for the map's
 * undo. Undoing and redoing put a journey back without telling.
 */
type JourneyChange = (id: string, before: J.Journey | null, after: J.Journey | null) => void;
const journeyListeners = new Set<JourneyChange>();
export function onJourneyChange(fn: JourneyChange): () => void {
  journeyListeners.add(fn);
  return () => journeyListeners.delete(fn);
}
const told = (id: string, before: J.Journey | null, after: J.Journey | null) => journeyListeners.forEach((fn) => fn(id, before, after));

/** A journey's changes one after another, each from what the last one stored (two quick clicks are two stops). */
const turns = new Map<string, Promise<unknown>>();
const inTurn = <T,>(id: string, run: () => Promise<T>): Promise<T> => {
  const next = (turns.get(id) ?? Promise.resolve()).catch(() => undefined).then(run);
  turns.set(id, next);
  return next;
};
export function changeJourney(id: string, change: (j: J.Journey) => J.Journey): Promise<J.Journey> {
  return inTurn(id, async () => {
    let before: J.Journey | null = null;
    const after = await changeStored(id, (j) => {
      before = j;
      return change(j);
    });
    told(id, before, after);
    return after;
  });
}
const saveJourney = async (j: J.Journey) => {
  const saved = await inTurn(j.id, () => saveStored(j));
  told(j.id, null, saved);
  return saved;
};
const deleteJourney = async (id: string) => {
  const before = journeyById(id) ?? null;
  await inTurn(id, () => deleteStored(id));
  told(id, before, null);
};
/** Puts a journey back as it was (or takes it away), for Undo and Redo, without telling. */
export function restoreJourney(id: string, to: J.Journey | null): Promise<unknown> {
  return inTurn(id, async () => {
    if (to) await saveStored(to);
    else await deleteStored(id);
  });
}
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The journeys a map shows: those with a stop on it that aren't hidden, and the one being set out. */
export function journeysShown(ow: OpenWorld, mapId: string, editing: string | null): J.Journey[] {
  return ow.journeys.filter((j) => (j.id === editing || !j.hidden) && j.stops.some((s) => s.mapId === mapId));
}

/** Each journey's legs drawn on this map, in the picture's pixels. */
export function legsOn(ow: OpenWorld, journeys: J.Journey[], mapId: string) {
  const w = journeyWorld(ow);
  return journeys.map((j) => ({
    journey: j,
    legs: j.legs.map((_, i) => ({ index: i, way: J.legWay(j, i, w) })).flatMap((l) => l.way.parts.filter((p) => p.mapId === mapId).map((p) => ({ index: l.index, points: p.points, crosses: l.way.crosses }))),
  }));
}

// ---- Drawn in the picture ----

export const JourneyPaths: React.FC<{ drawn: ReturnType<typeof legsOn>; editing: string | null }> = ({ drawn, editing }) => (
  <g className="world-journeys" pointerEvents="none">
    {drawn.map(({ journey, legs }) => (
      <g key={journey.id} style={{ ['--journey' as string]: TYPE_COLOR_VAR[journey.color] }} data-editing={journey.id === editing ? '' : undefined}>
        {legs.map((l, k) => {
          const pts = l.points.map((p) => `${p.x},${p.y}`).join(' ');
          return (
            <React.Fragment key={`${l.index}-${k}`}>
              <polyline className="world-journey__under" points={pts} vectorEffect="non-scaling-stroke" />
              <polyline className="world-journey__trail" points={pts} vectorEffect="non-scaling-stroke" data-journey={journey.id} data-leg={l.index} />
            </React.Fragment>
          );
        })}
      </g>
    ))}
  </g>
);

// ---- Drawn on top, at screen size: arrows, stops, ways into other maps, the traveller ----

export const JourneyMarks: React.FC<{
  ow: OpenWorld;
  map: M.WorldMap;
  view: M.View;
  drawn: ReturnType<typeof legsOn>;
  editable: boolean;
  onProblem: (s: string) => void;
}> = ({ ow, map, view, drawn, editable, onProblem }) => {
  const js = useJourneyState();
  const w = useMemo(() => journeyWorld(ow), [ow]);
  const [moving, setMovingState] = useState<{ journeyId: string; stopId: string; at: M.XY; moved: boolean } | null>(null);
  // The drag as it is this instant (a pointer let go before the last move was drawn still lands where it was let go).
  const movingRef = useRef(moving);
  const setMoving = (m: typeof moving) => {
    movingRef.current = m;
    setMovingState(m);
  };
  const playingJ = js.playing ? ow.journeysById.get(js.playing) : undefined;
  const run = useMemo(() => (playingJ ? J.playSegments(playingJ, w) : null), [playingJ, w]);
  const here = run ? J.positionAt(run, js.t) : null;
  const svgPoint = (e: React.PointerEvent) => {
    const r = (e.currentTarget as SVGElement).ownerSVGElement!.getBoundingClientRect();
    return M.toPicture(view, { x: e.clientX - r.left, y: e.clientY - r.top });
  };
  const arrow = (a: M.XY, b: M.XY, key: string) => {
    const sa = M.toScreen(view, a);
    const sb = M.toScreen(view, b);
    const len = Math.hypot(sb.x - sa.x, sb.y - sa.y);
    if (len < 40) return null;
    const mid = { x: (sa.x + sb.x) / 2, y: (sa.y + sb.y) / 2 };
    const deg = (Math.atan2(sb.y - sa.y, sb.x - sa.x) * 180) / Math.PI;
    return <path key={key} className="world-journey__arrow" d="M-5 -4 L4 0 L-5 4 Z" transform={`translate(${mid.x} ${mid.y}) rotate(${deg})`} />;
  };
  return (
    <g className="world-journeys">
      {drawn.map(({ journey, legs }) => {
        const editing = journey.id === js.editing;
        return (
          <g key={journey.id} style={{ ['--journey' as string]: TYPE_COLOR_VAR[journey.color] }} data-editing={editing ? '' : undefined}>
            {legs.map((l, k) => {
              const longest = l.points.reduce((best, p, i) => (i && M.distance(l.points[i - 1]!, p) > best.d ? { d: M.distance(l.points[i - 1]!, p), i } : best), { d: 0, i: 1 });
              return arrow(l.points[longest.i - 1]!, l.points[longest.i]!, `a-${l.index}-${k}`);
            })}
            {legs
              .filter((l) => l.crosses && l.crosses !== map.id)
              .map((l) => {
                const end = journey.stops[l.index]!.mapId === map.id ? l.points[l.points.length - 1]! : l.points[0]!;
                const s = M.toScreen(view, end);
                const name = ow.mapsById.get(l.crosses!)?.name ?? 'another map';
                return (
                  <g key={`x-${l.index}`} className="world-journey__cross" transform={`translate(${s.x + 10} ${s.y - 22})`} onPointerDown={stopPress} onClick={() => openMap(l.crosses!, { from: map.id })} role="button" aria-label={`${journey.name} goes on in ${name}`}>
                    <rect x={0} y={0} width={Math.min(200, 26 + name.length * 6.4)} height={20} rx={10} />
                    <text x={10} y={14}>→ {name}</text>
                  </g>
                );
              })}
            {journey.stops.map((s, i) => {
              if (s.mapId !== map.id) return null;
              const at = moving && moving.stopId === s.id ? moving.at : J.stopAt(s, ow.mapsById);
              // At a pin, the stop's number sits on the pin's shoulder so both can be seen and taken hold of.
              const pin = s.pinId && !(moving && moving.stopId === s.id) ? map.pins.find((x) => x.id === s.pinId) : undefined;
              const lift = pin ? M.PIN_PX[pin.size] * 0.55 : 0;
              const c = M.toScreen(view, at);
              const p = { x: c.x - lift, y: c.y - lift };
              const name = J.stopName(s, w, i);
              const hours = J.stopHours(s, w);
              const when = hours !== undefined ? dateName(ow.calendar, fromHours(ow.calendar, hours, s.when?.h !== undefined ? 'hour' : 'day')) : '';
              const chosen = editing && js.stopId === s.id;
              return (
                <g
                  key={s.id}
                  className="world-journey__stop"
                  data-chosen={chosen ? '' : undefined}
                  data-stop={s.id}
                  transform={`translate(${p.x} ${p.y})`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (!editing) {
                      setJourneyState({ editing: journey.id, stopId: s.id });
                      return;
                    }
                    if (!editable) return setJourneyState({ stopId: s.id });
                    (e.currentTarget as SVGGElement).setPointerCapture(e.pointerId);
                    setMoving({ journeyId: journey.id, stopId: s.id, at, moved: false });
                  }}
                  onPointerMove={(e) => {
                    const m = movingRef.current;
                    if (!m || m.stopId !== s.id) return;
                    const pic = svgPoint(e);
                    if (!m.moved && M.distance(M.toScreen(view, pic), M.toScreen(view, m.at)) < 4) return;
                    setMoving({ ...m, at: pic, moved: true });
                  }}
                  onPointerUp={(e) => {
                    const was = movingRef.current;
                    setMoving(null);
                    if (!was) return;
                    if (!was.moved) return setJourneyState({ stopId: s.id });
                    const m = { ...was, at: svgPoint(e) };
                    const pin = nearestPin(map, m.at, 14 / view.scale);
                    void changeJourney(journey.id, (jj) => ({ ...jj, stops: jj.stops.map((x) => (x.id === s.id ? withPlace(x, map.id, m.at, pin) : x)) })).catch((err) => onProblem(errorText(err)));
                  }}
                >
                  <title>{`${i + 1}. ${name}${when ? `, ${when}` : ''}`}</title>
                  <circle r={chosen ? 11 : 9} />
                  <text className="world-journey__num" y={4}>{i + 1}</text>
                  {editing && (
                    <text className="world-journey__stopname" x={14} y={-2}>
                      {name}
                      {when && <tspan x={14} dy={13} className="world-journey__when">{when}</tspan>}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}
      {here && here.mapId === map.id && playingJ && (() => {
        const p = M.toScreen(view, here.at);
        const who = playingJ.cardId ? ow.byId.get(playingJ.cardId)?.name : undefined;
        return (
          <g className="world-journey__traveller" transform={`translate(${p.x} ${p.y})`} style={{ ['--journey' as string]: TYPE_COLOR_VAR[playingJ.color] }} pointerEvents="none">
            <circle r={13} className="world-journey__halo" />
            <circle r={7} />
            <text x={16} y={4}>{who ?? playingJ.name}</text>
          </g>
        );
      })()}
    </g>
  );
};

function nearestPin(map: M.WorldMap, at: M.XY, within: number): M.MapPin | undefined {
  let best: { pin: M.MapPin; d: number } | undefined;
  for (const pin of map.pins) {
    const d = M.distance(pin, at);
    if (d <= within && (!best || d < best.d)) best = { pin, d };
  }
  return best?.pin;
}

function withPlace(stop: J.JourneyStop, mapId: string, at: M.XY, pin?: M.MapPin): J.JourneyStop {
  const { pinId: _p, ...rest } = stop;
  return pin ? { ...rest, mapId, x: pin.x, y: pin.y, pinId: pin.id } : { ...rest, mapId, x: Math.round(at.x * 100) / 100, y: Math.round(at.y * 100) / 100 };
}

/** A stop where the map was clicked (on a pin, or near one, it's the pin's place). */
export function stopFromClick(map: M.WorldMap, at: M.XY, scale: number, pinId?: string): J.JourneyStop {
  const pin = (pinId ? map.pins.find((p) => p.id === pinId) : undefined) ?? nearestPin(map, at, 14 / scale);
  return withPlace({ id: J.journeyPartId('stop'), mapId: map.id, x: 0, y: 0 }, map.id, at, pin);
}

// ---- The panel ----

export const JourneyPanel: React.FC<{ ow: OpenWorld; map: M.WorldMap; editable: boolean; onClose: () => void }> = ({ ow, map, editable, onClose }) => {
  const js = useJourneyState();
  const editing = js.editing ? ow.journeysById.get(js.editing) : undefined;
  return (
    <div className="world-decor world-journeys-panel hud-panel" role="group" aria-label="Journeys" onPointerDown={stopPress}>
      {editing ? <JourneyEditor ow={ow} map={map} journey={editing} editable={editable} onBack={() => setJourneyState({ editing: null, stopId: null })} onClose={onClose} /> : <JourneyList ow={ow} map={map} editable={editable} onClose={onClose} />}
    </div>
  );
};

const JourneyList: React.FC<{ ow: OpenWorld; map: M.WorldMap; editable: boolean; onClose: () => void }> = ({ ow, map, editable, onClose }) => {
  const [making, setMaking] = useState(false);
  const [problem, setProblem] = useState('');
  const here = ow.journeys.filter((j) => j.stops.some((s) => s.mapId === map.id));
  const elsewhere = ow.journeys.filter((j) => !here.includes(j));
  const row = (j: J.Journey) => {
    const who = j.cardId ? ow.byId.get(j.cardId)?.name : undefined;
    return (
      <li key={j.id} className="world-journeys__row" style={{ ['--journey' as string]: TYPE_COLOR_VAR[j.color] }}>
        <span className="world-journeys__dot" aria-hidden="true" />
        <button type="button" className="world-journeys__name" onClick={() => setJourneyState({ editing: j.id, stopId: null })}>
          <strong>{j.name}</strong>
          <span className="t-footnote">{[who, `${j.stops.length} ${j.stops.length === 1 ? 'stop' : 'stops'}`].filter(Boolean).join(' · ')}</span>
        </button>
        {editable && (
          <button type="button" className="icon-btn" aria-label={j.hidden ? `Show ${j.name} on maps` : `Hide ${j.name} on maps`} title={j.hidden ? 'Show it on maps' : 'Hide it on maps'} onClick={() => void changeJourney(j.id, (x) => ({ ...x, hidden: !x.hidden })).catch((e) => setProblem(errorText(e)))}>
            {j.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        )}
        <button type="button" className="icon-btn" aria-label={`Play ${j.name}`} title="Play it back" disabled={j.stops.length < 2} onClick={() => startPlaying(ow, j.id, map.id)}>
          <Play size={13} />
        </button>
      </li>
    );
  };
  return (
    <>
      <div className="world-map__inspector-head">
        <strong>
          <Route size={13} /> Journeys
        </strong>
        <span style={{ flex: 1 }} />
        <button type="button" className="icon-btn" aria-label="Close the journeys" onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      {here.length > 0 && (
        <>
          <span className="world-journeys__group">On this map</span>
          <ul className="world-journeys__list">{here.map(row)}</ul>
        </>
      )}
      {elsewhere.length > 0 && (
        <>
          <span className="world-journeys__group">Elsewhere in the world</span>
          <ul className="world-journeys__list">{elsewhere.map(row)}</ul>
        </>
      )}
      {!ow.journeys.length && <p className="t-footnote" style={{ margin: 0 }}>A journey is someone’s way across your maps: where they stop, when, and how they travel. It can go on from one map into another.</p>}
      {editable && (making ? <NewJourney ow={ow} onDone={() => setMaking(false)} /> : (
        <button type="button" className="btn-modern-secondary" onClick={() => setMaking(true)}>
          <Plus size={13} /> New journey
        </button>
      ))}
      {problem && <p className="world-journeys__problem" role="alert">{problem}</p>}
    </>
  );
};

/** The cards a journey can be someone's: characters, groups and things first (by type name), then the rest. */
function whoChoices(ow: OpenWorld) {
  const rank = (typeName: string) => (/character|person|people|creature|group|faction|ship|army|vehicle/i.test(typeName) ? 0 : 1);
  const typeName = (c: (typeof ow.cards)[number]) => ow.world.types.find((t) => t.id === c.typeId)?.name ?? '';
  return [...ow.cards].sort((a, b) => rank(typeName(a)) - rank(typeName(b)) || a.name.localeCompare(b.name));
}

export const NewJourney: React.FC<{ ow: OpenWorld; cardId?: string; onDone: (id?: string) => void }> = ({ ow, cardId, onDone }) => {
  const { me } = usePeople();
  const [who, setWho] = useState(cardId ?? '');
  const whoName = who ? ow.byId.get(who)?.name : undefined;
  const [name, setName] = useState('');
  const [color, setColor] = useState<TypeColor>('rose');
  const [problem, setProblem] = useState('');
  const make = async () => {
    try {
      const j = J.newJourney({ id: newId('journey'), worldId: ow.world.id, name: name.trim() || (whoName ? `${whoName}’s journey` : 'A journey'), ...(who ? { cardId: who } : {}), color, by: me.id, at: new Date().toISOString() });
      await saveJourney(j);
      setJourneyState({ editing: j.id, stopId: null });
      onDone(j.id);
    } catch (e) {
      setProblem(errorText(e));
    }
  };
  return (
    <form
      className="world-journeys__new"
      onSubmit={(e) => {
        e.preventDefault();
        void make();
      }}
    >
      <label className="world-map__field">
        <span>Whose</span>
        <select className="world-plain-select" aria-label="Whose journey it is" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">Nobody in particular</option>
          {whoChoices(ow).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="world-map__field">
        <span>Name</span>
        <input className="crm-input" aria-label="The journey’s name" value={name} placeholder={whoName ? `${whoName}’s journey` : 'The road east'} onChange={(e) => setName(e.target.value)} />
      </label>
      <ColourRow value={color} onChange={setColor} />
      <div className="world-map__row">
        <button type="submit" className="btn-modern-primary">
          Start it
        </button>
        <button type="button" className="btn-modern-secondary" onClick={() => onDone()}>
          Cancel
        </button>
      </div>
      {problem && <p className="world-journeys__problem" role="alert">{problem}</p>}
    </form>
  );
};

const ColourRow: React.FC<{ value: TypeColor; onChange: (c: TypeColor) => void; disabled?: boolean }> = ({ value, onChange, disabled }) => (
  <div className="world-map__field">
    <span>Colour</span>
    <div className="world-journeys__colours" role="radiogroup" aria-label="The trail’s colour">
      {TYPE_COLORS.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={c} disabled={disabled} data-on={value === c ? '' : undefined} style={{ ['--journey' as string]: TYPE_COLOR_VAR[c] }} onClick={() => onChange(c)} />
      ))}
    </div>
  </div>
);

/** A text box saved when it's left (Enter too), showing what's typed meanwhile. */
const Kept: React.FC<{ value: string; label: string; placeholder?: string; disabled?: boolean; onDone: (v: string) => void; className?: string }> = ({ value, label, placeholder, disabled, onDone, className }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const done = () => draft !== value && onDone(draft);
  return <input className={`crm-input ${className ?? ''}`} aria-label={label} placeholder={placeholder} disabled={disabled} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />;
};

const JourneyEditor: React.FC<{ ow: OpenWorld; map: M.WorldMap; journey: J.Journey; editable: boolean; onBack: () => void; onClose: () => void }> = ({ ow, map, journey, editable, onBack, onClose }) => {
  const js = useJourneyState();
  const w = useMemo(() => journeyWorld(ow), [ow]);
  const times = useMemo(() => J.journeyTimes(journey, w), [journey, w]);
  const [problem, setProblem] = useState('');
  const unit = ow.mapsById.get(journey.stops[0]?.mapId ?? map.id)?.scale?.unit ?? 'km';
  const change = (f: (j: J.Journey) => J.Journey) => void changeJourney(journey.id, f).catch((e) => setProblem(errorText(e)));
  const setStop = (id: string, f: (s: J.JourneyStop) => J.JourneyStop) => change((j) => ({ ...j, stops: j.stops.map((s) => (s.id === id ? f(s) : s)) }));
  const setLeg = (i: number, leg: J.JourneyLeg) => change((j) => ({ ...j, legs: j.legs.map((l, k) => (k === i ? leg : l)) }));
  const events = useMemo(
    () =>
      ow.timelines.flatMap((t) =>
        t.events.map((e) => ({ value: `${t.id}|${e.id}`, label: `${t.name} › ${eventName(e, (id) => ow.byId.get(id)?.name)} (${dateName(ow.calendar, e.at)})` })),
      ),
    [ow],
  );
  const chosenRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    chosenRef.current?.scrollIntoView({ block: 'nearest' });
  }, [js.stopId]);
  const first = times.stops.find((s) => s.given !== undefined || s.expected !== undefined);
  const lastStop = [...times.stops].reverse().find((s) => s.given !== undefined || s.expected !== undefined);
  const whenOf = (h: number | undefined) => (h === undefined ? '' : dateName(ow.calendar, fromHours(ow.calendar, h, 'day')));
  return (
    <>
      <div className="world-map__inspector-head">
        <button type="button" className="icon-btn" aria-label="Back to every journey" onClick={onBack}>
          <ArrowLeft size={13} />
        </button>
        <strong style={{ ['--journey' as string]: TYPE_COLOR_VAR[journey.color] }} className="world-journeys__title">
          {journey.name}
        </strong>
        <span style={{ flex: 1 }} />
        <button type="button" className="icon-btn" aria-label="Close the journeys" onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      <div className="world-journeys__scroll">
        {editable && (
          <>
            <label className="world-map__field">
              <span>Name</span>
              <Kept value={journey.name} label="The journey’s name" onDone={(v) => v.trim() && change((j) => ({ ...j, name: v.trim() }))} />
            </label>
            <label className="world-map__field">
              <span>Whose</span>
              <select className="world-plain-select" aria-label="Whose journey it is" value={journey.cardId ?? ''} onChange={(e) => {
                  const id = e.target.value;
                  change(({ cardId: _c, ...j }) => (id ? { ...j, cardId: id } : j));
                }}>
                <option value="">Nobody in particular</option>
                {whoChoices(ow).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <ColourRow value={journey.color} onChange={(c) => change((j) => ({ ...j, color: c }))} />
            {ow.timelines.length > 0 && (
              <label className="world-map__field">
                <span>Timeline</span>
                <select className="world-plain-select" aria-label="The timeline that shows it" value={journey.timelineId ?? ''} onChange={(e) => {
                    const id = e.target.value;
                    change(({ timelineId: _t, ...j }) => (id ? { ...j, timelineId: id } : j));
                  }}>
                  <option value="">Not on a timeline</option>
                  {ow.timelines.map((t) => (
                    <option key={t.id} value={t.id}>
                      Shown on {t.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        {!editable && journey.cardId && ow.byId.get(journey.cardId) && (
          <button type="button" className="world-inline-link" onClick={() => openCardPage(journey.cardId!)}>
            {ow.byId.get(journey.cardId)!.name}
          </button>
        )}

        <ol className="world-journeys__stops">
          {journey.stops.map((s, i) => {
            const name = J.stopName(s, w, i);
            const t = times.stops[i]!;
            const leg = journey.legs[i];
            const lt = times.legs[i];
            const way = leg ? J.legWay(journey, i, w) : null;
            const next = journey.stops[i + 1];
            const sameMap = next && next.mapId === s.mapId;
            const legMap = ow.mapsById.get(s.mapId);
            const lines = sameMap && legMap?.painted ? legMap.painted.lines : [];
            const counted = new Map<string, number>();
            const lineNames = lines.map((l) => {
              const n = (counted.get(l.kind) ?? 0) + 1;
              counted.set(l.kind, n);
              return { id: l.id, name: `${lineKindOf(l.kind).name} ${n}` };
            });
            // On a galaxy map, a leg between two star systems can follow the hyperlanes (the shortest way along them).
            if (sameMap && legMap?.lanes?.length && s.pinId && next?.pinId) {
              // Routes between the two stops' pins: each one that stops at both, and the shortest way along all of them.
              const both = legMap.lanes.filter((r) => [r.from, r.to, ...(r.via ?? []).map((p) => ('pin' in p ? p.pin : ''))].includes(s.pinId!) && [r.from, r.to, ...(r.via ?? []).map((p) => ('pin' in p ? p.pin : ''))].includes(next.pinId!));
              lineNames.unshift({ id: J.LANES, name: 'The routes (the shortest way)' }, ...both.map((r) => ({ id: `route:${r.id}`, name: r.name || routeKindOf(r.kind, ow.world.routeKinds ?? []).name })));
            }
            const problems = times.problems.filter((p) => p.index === i && p.kind !== 'distance');
            const chosen = js.stopId === s.id;
            return (
              <React.Fragment key={s.id}>
                <li className="world-journeys__stop" data-chosen={chosen ? '' : undefined} ref={chosen ? chosenRef : undefined} style={{ ['--journey' as string]: TYPE_COLOR_VAR[journey.color] }}>
                  <div className="world-journeys__stophead">
                    <span className="world-journeys__num">{i + 1}</span>
                    {editable ? <Kept value={s.name ?? ''} label={`Stop ${i + 1}’s name`} placeholder={name} onDone={(v) => setStop(s.id, ({ name: _n, ...x }) => (v.trim() ? { ...x, name: v.trim() } : x))} /> : <strong>{name}</strong>}
                    {editable && (
                      <span className="world-journeys__stopbtns">
                        <button type="button" className="icon-btn" aria-label={`Move ${name} earlier`} disabled={i === 0} onClick={() => change((j) => J.moveStop(j, i, -1))}>
                          <ChevronUp size={12} />
                        </button>
                        <button type="button" className="icon-btn" aria-label={`Move ${name} later`} disabled={i === journey.stops.length - 1} onClick={() => change((j) => J.moveStop(j, i, 1))}>
                          <ChevronDown size={12} />
                        </button>
                        <button type="button" className="icon-btn" aria-label={`Take ${name} out of the journey`} onClick={() => change((j) => J.removeStop(j, i))}>
                          <Trash2 size={12} />
                        </button>
                      </span>
                    )}
                  </div>
                  {s.mapId !== map.id && (
                    <button type="button" className="world-inline-link t-footnote" onClick={() => openMap(s.mapId, { from: map.id })}>
                      On {ow.mapsById.get(s.mapId)?.name ?? 'a map that’s gone'}
                    </button>
                  )}
                  <StopWhen ow={ow} stop={s} events={events} editable={editable} expected={t.given === undefined ? t.expected : undefined} onChange={(f) => setStop(s.id, f)} />
                  <div className="world-map__field">
                    <span>Stays</span>
                    <Kept
                      className="world-map__num"
                      label={`How many days they stay at ${name}`}
                      disabled={!editable}
                      value={s.waitHours ? String(Math.round((s.waitHours / ow.calendar.hoursPerDay) * 100) / 100) : ''}
                      placeholder="0"
                      onDone={(v) => {
                        const n = Number(v.replace(',', '.'));
                        setStop(s.id, ({ waitHours: _w, ...x }) => (n > 0 ? { ...x, waitHours: n * ow.calendar.hoursPerDay } : x));
                      }}
                    />
                    <span className="t-footnote">days</span>
                  </div>
                  {problems.map((p) => (
                    <p key={p.kind} className="world-journeys__problem">{p.says}</p>
                  ))}
                </li>
                {leg && next && (
                  <li className="world-journeys__leg" style={{ ['--journey' as string]: TYPE_COLOR_VAR[journey.color] }}>
                    <div className="world-map__field">
                      <span>Then</span>
                      <select className="world-plain-select" aria-label={`How they travel from ${name}`} disabled={!editable} value={leg.way} onChange={(e) => setLeg(i, { ...leg, way: e.target.value })}>
                        {ow.speeds.map((sp) => (
                          <option key={sp.id} value={sp.id}>
                            {sp.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    {lineNames.length > 0 && (
                      <div className="world-map__field">
                        <span>Along</span>
                        <select className="world-plain-select" aria-label={`What the way from ${name} follows`} disabled={!editable} value={leg.lineId ?? ''} onChange={(e) => setLeg(i, e.target.value ? { ...leg, lineId: e.target.value } : { way: leg.way })}>
                          <option value="">A straight line</option>
                          {lineNames.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <p className="t-footnote world-journeys__legsays">
                      {lt?.km !== undefined ? `About ${kmWords(lt.km, ow.mapsById.get(s.mapId)?.scale?.unit ?? unit)}${lt.days !== undefined ? `, ${J.daysWords(lt.days)} ${lt.by ? `by ${lt.by}` : (lt.way?.name.toLowerCase() ?? '')}` : ''}` : way?.crosses ? `Into ${ow.mapsById.get(way.crosses)?.name ?? 'another map'}: how far isn’t known.` : 'How far isn’t known: the map has no scale yet.'}
                      {way?.crosses && lt?.km !== undefined ? `, into ${ow.mapsById.get(way.crosses)?.name ?? 'another map'}` : ''}.
                    </p>
                  </li>
                )}
              </React.Fragment>
            );
          })}
        </ol>
        {editable && (
          <p className="t-footnote world-journeys__how">
            {journey.stops.length ? 'Click the map to add the next stop (on or near a pin, it’s the pin’s place). Drag a stop to move it. To go on in another map, open that map and click there.' : 'Click the map where the journey starts (on or near a pin, it’s the pin’s place).'}
          </p>
        )}

        {journey.stops.length >= 2 && (
          <div className="world-journeys__totals" role="status">
            <strong>{kmWords(times.km, unit)}</strong>
            <span>
              {J.daysWords(times.travelDays)} travelling{times.waitDays > 0 ? `, ${J.daysWords(times.waitDays)} staying` : ''}
              {times.unmeasured ? ` (${times.unmeasured} ${times.unmeasured === 1 ? 'leg' : 'legs'} not measured)` : ''}
            </span>
            {first && lastStop && first !== lastStop && <span>{whenOf(first.given ?? first.expected)} to {whenOf(lastStop.given ?? lastStop.expected)}</span>}
          </div>
        )}
        {times.problems.some((p) => p.kind === 'distance') && <p className="t-footnote">{times.problems.filter((p) => p.kind === 'distance').map((p) => p.says).join(' ')}</p>}
      </div>
      <div className="world-map__row">
        <button type="button" className="btn-modern-secondary" disabled={journey.stops.length < 2} onClick={() => startPlaying(ow, journey.id, map.id)}>
          <Play size={13} /> Play it back
        </button>
        {editable && (
          <button
            type="button"
            className="btn-modern-secondary"
            onClick={async () => {
              if (!(await confirmAction({ title: `Delete ${journey.name}?`, description: 'The journey and its stops go, for everyone in this world. The maps, pins and cards stay.', confirmLabel: 'Delete journey' }))) return;
              setJourneyState({ editing: null, stopId: null, ...(state.playing === journey.id ? { playing: null, running: false } : {}) });
              await deleteJourney(journey.id).catch((e) => setProblem(errorText(e)));
            }}
          >
            <Trash2 size={13} /> Delete
          </button>
        )}
      </div>
      {problem && <p className="world-journeys__problem" role="alert">{problem}</p>}
    </>
  );
};

const StopWhen: React.FC<{ ow: OpenWorld; stop: J.JourneyStop; events: { value: string; label: string }[]; editable: boolean; expected?: number; onChange: (f: (s: J.JourneyStop) => J.JourneyStop) => void }> = ({ ow, stop, events, editable, expected, onChange }) => {
  const [problem, setProblem] = useState('');
  const fromEvent = !!stop.event;
  const written = stop.when ? dateName(ow.calendar, stop.when) : '';
  const clear = ({ when: _w, event: _e, ...x }: J.JourneyStop): J.JourneyStop => x;
  return (
    <>
      <div className="world-map__field">
        <span>When</span>
        {events.length > 0 && editable && (
          <select className="world-plain-select world-journeys__whenkind" aria-label="Where the date comes from" value={fromEvent ? 'event' : 'written'} onChange={(e) => {
              const kind = e.target.value;
              onChange((s) => (kind === 'event' && events[0] ? { ...clear(s), event: { timelineId: events[0].value.split('|')[0]!, eventId: events[0].value.split('|')[1]! } } : clear(s)));
            }}>
            <option value="written">A date</option>
            <option value="event">A timeline’s event</option>
          </select>
        )}
        {!fromEvent && (
          <Kept
            label="When they’re there"
            disabled={!editable}
            value={written}
            placeholder={expected !== undefined ? `About ${dateName(ow.calendar, fromHours(ow.calendar, expected, 'day'))}` : 'A date on the world’s calendar'}
            onDone={(v) => {
              if (!v.trim()) {
                setProblem('');
                return onChange(clear);
              }
              const p: DateParts | null = parseDate(ow.calendar, v);
              if (!p) return setProblem(`“${v}” isn’t a date on this world’s calendar.`);
              setProblem('');
              onChange((s) => ({ ...clear(s), when: p }));
            }}
          />
        )}
      </div>
      {fromEvent && (
        <div className="world-map__field">
          <span />
          <select className="world-plain-select" aria-label="The event it’s dated by" disabled={!editable} value={`${stop.event!.timelineId}|${stop.event!.eventId}`} onChange={(e) => {
              const [timelineId, eventId] = e.target.value.split('|');
              onChange((s) => ({ ...clear(s), event: { timelineId: timelineId!, eventId: eventId! } }));
            }}>
            {!events.some((x) => x.value === `${stop.event!.timelineId}|${stop.event!.eventId}`) && <option value={`${stop.event!.timelineId}|${stop.event!.eventId}`}>An event that’s gone</option>}
            {events.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label}
              </option>
            ))}
          </select>
        </div>
      )}
      {!fromEvent && !written && expected !== undefined && <p className="t-footnote world-journeys__expected">Expected about {dateName(ow.calendar, fromHours(ow.calendar, expected, 'day'))}, by the legs before.</p>}
      {problem && <p className="world-journeys__problem">{problem}</p>}
    </>
  );
};

// ---- Playing it back ----

export function startPlaying(ow: OpenWorld, journeyId: string, mapId: string) {
  const j = ow.journeysById.get(journeyId);
  if (!j || j.stops.length < 2) return;
  setJourneyState({ playing: journeyId, t: 0, running: true });
  if (j.stops[0]!.mapId !== mapId) openMap(j.stops[0]!.mapId);
}

let bars = 0;

/** The playback bar, and the clock that moves it: frames only while it's running; with Reduce Motion, stop to stop. */
export const PlaybackBar: React.FC<{ ow: OpenWorld; map: M.WorldMap }> = ({ ow, map }) => {
  const js = useJourneyState();
  const journey = js.playing ? ow.journeysById.get(js.playing) : undefined;
  const w = useMemo(() => journeyWorld(ow), [ow]);
  const run = useMemo(() => (journey ? J.playSegments(journey, w) : null), [journey, w]);
  const starts = useMemo(() => (run ? J.stopStarts(run) : []), [run]);
  const hpd = ow.calendar.hoursPerDay;

  // The clock.
  useEffect(() => {
    if (!run || !js.running) return;
    if (prefersReducedMotion()) {
      const timer = window.setTimeout(() => {
        const next = starts.find((s) => s > state.t + 1e-6);
        setJourneyState(next === undefined ? { t: run.total, running: false } : { t: next });
      }, 1200);
      return () => window.clearTimeout(timer);
    }
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const t = state.t + dt * state.daysPerSecond * hpd;
      if (t >= run.total) return setJourneyState({ t: run.total, running: false });
      setJourneyState({ t });
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [run, js.running, prefersReducedMotion() ? js.t : 0, starts, hpd]); // eslint-disable-line react-hooks/exhaustive-deps

  // Following the traveller from map to map.
  const here = run ? J.positionAt(run, js.t) : null;
  useEffect(() => {
    if (here && here.mapId !== map.id && ow.mapsById.has(here.mapId)) openMap(here.mapId);
  }, [here?.mapId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stopped when no map shows it any more (a map going and the next coming is a moment apart).
  useEffect(() => {
    bars += 1;
    return () => {
      bars -= 1;
      window.setTimeout(() => bars === 0 && state.running && setJourneyState({ running: false }), 400);
    };
  }, []);

  if (!journey || !run) return null;
  const segment = here?.segment;
  const at = run.startsAt !== undefined ? dateName(ow.calendar, fromHours(ow.calendar, run.startsAt + js.t, 'day')) : `Day ${Math.floor(js.t / hpd) + 1}`;
  const w2 = journeyWorld(ow);
  const where = segment ? (segment.kind === 'stay' ? `At ${J.stopName(journey.stops[segment.index]!, w2, segment.index)}` : `${J.stopName(journey.stops[segment.index]!, w2, segment.index)} to ${J.stopName(journey.stops[segment.index + 1]!, w2, segment.index + 1)}`) : '';
  const step = (by: -1 | 1) => {
    const t = by > 0 ? starts.find((s) => s > js.t + 1e-6) ?? run.total : [...starts].reverse().find((s) => s < js.t - 1e-6) ?? 0;
    setJourneyState({ t, running: false });
  };
  return (
    <div className="world-journey-play glass" role="group" aria-label={`Playing ${journey.name}`} onPointerDown={stopPress} style={{ ['--journey' as string]: TYPE_COLOR_VAR[journey.color] }}>
      <span className="world-journey-play__dot" aria-hidden="true" />
      <div className="world-journey-play__text">
        <strong>{journey.name}</strong>
        <span className="t-footnote" aria-live="polite">
          {at} · {where}
        </span>
      </div>
      <button type="button" className="icon-btn" aria-label="Back a stop" onClick={() => step(-1)}>
        <SkipBack size={14} />
      </button>
      <button type="button" className="icon-btn" aria-label={js.running ? 'Pause' : 'Play'} onClick={() => setJourneyState(js.running ? { running: false } : { running: true, ...(js.t >= run.total ? { t: 0 } : {}) })}>
        {js.running ? <Pause size={14} /> : <Play size={14} />}
      </button>
      <button type="button" className="icon-btn" aria-label="On a stop" onClick={() => step(1)}>
        <SkipForward size={14} />
      </button>
      <input type="range" className="world-journey-play__scrub" min={0} max={Math.max(1, Math.round(run.total))} value={Math.round(js.t)} aria-label="How far into the journey" onChange={(e) => setJourneyState({ t: Number(e.target.value), running: false })} />
      <select className="world-plain-select" aria-label="How fast it plays" value={js.daysPerSecond} onChange={(e) => setJourneyState({ daysPerSecond: Number(e.target.value) })}>
        {SPEEDS_A_SECOND.map((s) => (
          <option key={s.days} value={s.days}>
            {s.name}
          </option>
        ))}
      </select>
      <button type="button" className="icon-btn" aria-label="Stop playing" onClick={() => setJourneyState({ playing: null, running: false, t: 0 })}>
        <X size={14} />
      </button>
    </div>
  );
};

// ---- A card's journeys, on its page ----

/** The journeys that are a card's, with how far and how long, to open on the map or to start a new one. */
export const CardJourneys: React.FC<{ ow: OpenWorld; cardId: string }> = ({ ow, cardId }) => {
  const [making, setMaking] = useState(false);
  const mine = J.journeysOf(ow.journeys, cardId);
  const w = useMemo(() => journeyWorld(ow), [ow]);
  if (!mine.length && !(ow.canEdit && ow.maps.length)) return null;
  const startMap = ow.placesOf(cardId)[0]?.map.id ?? ow.maps[0]?.id;
  return (
    <section className="surface-card world-section">
      <h2 className="world-section__title">Journeys{mine.length ? ` · ${mine.length}` : ''}</h2>
      {mine.length > 0 && (
        <ul className="world-card-journeys">
          {mine.map((j) => {
            const t = J.journeyTimes(j, w);
            const unit = ow.mapsById.get(j.stops[0]?.mapId ?? '')?.scale?.unit ?? 'km';
            const maps = [...new Set(j.stops.map((s) => s.mapId))].map((id) => ow.mapsById.get(id)?.name).filter(Boolean);
            const says = j.stops.length < 2 ? (j.stops.length ? 'One stop so far' : 'No stops yet') : `${j.stops.length} stops · ${kmWords(t.km, unit)} · ${J.daysWords(t.travelDays + t.waitDays)}${maps.length ? ` · ${maps.join(', ')}` : ''}`;
            return (
              <li key={j.id} style={{ ['--journey' as string]: TYPE_COLOR_VAR[j.color] }}>
                <span className="world-journeys__dot" aria-hidden="true" />
                <span className="world-card-journeys__text">
                  <strong>{j.name}</strong>
                  <span>{says}</span>
                  {t.problems.some((p) => p.kind !== 'distance') && <span>Something in its dates doesn’t add up: open it to see.</span>}
                </span>
                <button type="button" className="btn-modern-secondary" onClick={() => openJourney(ow, j.id)}>
                  <Route size={13} /> Open
                </button>
                {j.stops.length >= 2 && (
                  <button type="button" className="icon-btn" aria-label={`Play ${j.name}`} title="Play it back on the map" onClick={() => startPlaying(ow, j.id, '')}>
                    <Play size={13} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {ow.canEdit && ow.maps.length > 0 && (making ? (
        <NewJourney ow={ow} cardId={cardId} onDone={(id) => {
          setMaking(false);
          if (id) openJourney(ow, id, startMap);
        }} />
      ) : (
        <button type="button" className="btn-modern-secondary" style={{ alignSelf: 'flex-start', marginTop: mine.length ? '0.5rem' : 0 }} onClick={() => setMaking(true)}>
          <Plus size={13} /> New journey
        </button>
      ))}
    </section>
  );
};
