import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronUp, Clock, Flag, LocateFixed, Minus, MoreHorizontal, Pencil, Plus, Redo2, Rows3, Star, Trash2, Undo2, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { CrmDialog, DialogButtons, FormField, TextInput } from '../crm/forms';
import { confirmAction } from '../../lib/confirm';
import * as C from '../../lib/worlds/calendar';
import { mapId } from '../../lib/worlds/maps';
import { typeOf, TYPE_COLOR_VAR, TYPE_COLORS, type TypeColor } from '../../lib/worlds/model';
import { openBeside, openCardPage, openStory, openTimeline, setWorldsNav, useWorldsNav } from '../../lib/worlds/nav';
import { chapterHeads } from '../../lib/worlds/writing';
import { deleteWorldItem, saveTimeline, timelineById } from '../../lib/worlds/store';
import * as TL from '../../lib/worlds/timelines';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { CalendarDialog } from './CalendarDialog';
import { WhoPicker } from './WhoPicker';
import { CardFace } from './WorldIcon';
import * as J from '../../lib/worlds/journeys';
import { journeyWorld, openJourney, setJourneyState } from './MapJourneys';

const setJourneyStop = (stopId: string) => setJourneyState({ stopId });

/**
 * A timeline: time runs left to right in the world's own calendar. Events sit in lanes as dots with their
 * card's portrait; ages are soft bars along the bottom under the years. Plain scroll moves along, Ctrl+scroll zooms
 * from ages down to hours (the marks change with it). Drag an event along (or to another lane); double-click a lane
 * to add one there; drop a card from the sidebar on a lane or an event. `mode="block"` is the same timeline in a
 * card's text.
 */

type Sel = { kind: 'event' | 'age'; id: string } | null;
type Drag = { kind: 'event' | 'age' | 'age-start' | 'age-end'; id: string; dh: number; laneId?: string };
const ROW = 36;
/** Room above a lane's events for its name, and below them. */
const LANE_TOP = 26;
const LANE_BOTTOM = 10;
const AXIS = 34;
const AGE_ROW = 30;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** `onCard`: where a click on an event's card goes (a page's world module keeps it in place). */
export const TimelineStage: React.FC<{ ow: OpenWorld; timeline: TL.Timeline; mode?: 'stage' | 'block'; onCard?: (cardId: string) => void }> = ({ ow, timeline, mode = 'stage', onCard }) => {
  const nav = useWorldsNav();
  const block = mode === 'block';
  const editable = ow.canEdit && !block;
  const cal = ow.calendar;
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [view, setView] = useState<{ t0: number; px: number } | null>(null);
  const [sel, setSel] = useState<Sel>(null);
  const [drag, setDragState] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const [ask, setAsk] = useState<{ at: { x: number; y: number }; hours: number; laneId: string } | null>(null);
  const [problem, setProblem] = useState('');
  const [dialog, setDialog] = useState<null | 'rename' | 'calendar'>(null);
  const [lanesOpen, setLanesOpen] = useState(false);
  const history = useRef<{ past: TL.Timeline[]; future: TL.Timeline[] }>({ past: [], future: [] });
  const down = useRef<{ x: number; y: number; hit: { kind: string; id: string } | null; moved: boolean; t0: number } | null>(null);
  const lastClick = useRef<{ t: number; x: number } | null>(null);
  const cardName = (id: string) => ow.byId.get(id)?.name;

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = useCallback(() => {
    if (!width) return;
    // The stories' dated chapters and the journeys' stops shown here count too, so fitting shows them.
    const shownToo: C.DateParts[] = [
      ...ow.stories.filter((st) => st.timelineId === timeline.id).flatMap((st) => ow.chaptersOf(st.id).flatMap((c) => (c.when ? [c.when] : []))),
      ...ow.journeys
        .filter((j) => j.timelineId === timeline.id)
        .flatMap((j) => J.journeyTimes(j, journeyWorld(ow)).stops.flatMap((t) => (t.given ?? t.expected) !== undefined ? [C.fromHours(cal, (t.given ?? t.expected)!, 'day')] : [])),
    ];
    const all = shownToo.length ? { ...timeline, events: [...timeline.events, ...shownToo.map((at, i) => ({ id: `shown-${i}`, laneId: '', at, cardIds: [] }))] } : timeline;
    const span = TL.timelineSpan(cal, all) ?? { from: C.toHours(cal, { y: 0 }), to: C.toHours(cal, { y: 100 }) };
    setView({ t0: span.from, px: width / Math.max(1, span.to - span.from) });
  }, [width, cal, timeline, ow]);

  const placed = useRef<string | null>(null);
  useEffect(() => {
    if (!width || placed.current === timeline.id) return;
    placed.current = timeline.id;
    fit();
  }, [width, timeline.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Asked to show an event or age (a card's "On timelines").
  useEffect(() => {
    if (block || !nav.focusId || nav.view !== 'timeline' || !width || !view) return;
    const e = timeline.events.find((x) => x.id === nav.focusId);
    const a = timeline.ages.find((x) => x.id === nav.focusId);
    const at = e ? C.toHours(cal, e.at) : a ? C.toHours(cal, a.start) : null;
    if (at !== null) {
      setView((v) => (v ? { ...v, t0: at - width / 2 / v.px } : v));
      setSel({ kind: e ? 'event' : 'age', id: nav.focusId });
    }
    setWorldsNav({ focusId: null });
  }, [nav.focusId, width, !!view]); // eslint-disable-line react-hooks/exhaustive-deps

  const v = view ?? { t0: 0, px: 1 };
  const xOf = (hours: number) => (hours - v.t0) * v.px;
  const hoursAt = (x: number) => v.t0 + x / v.px;

  // Plain scroll moves along; Ctrl (or ⌘) zooms around the pointer. In a card's text only Ctrl does anything.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const zoom = e.ctrlKey || e.metaKey;
      if (block && !zoom) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left;
      setView((cur) => {
        if (!cur) return cur;
        if (zoom) {
          const px = Math.min(400, Math.max(1e-9, cur.px * Math.exp(-e.deltaY * 0.0018)));
          const at = cur.t0 + x / cur.px;
          return { t0: at - x / px, px };
        }
        const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        return { ...cur, t0: cur.t0 + d / cur.px };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [block]);

  const zoomBy = (factor: number) => setView((cur) => (cur ? { t0: cur.t0 + width / 2 / cur.px - width / 2 / (cur.px * factor), px: Math.min(400, cur.px * factor) } : cur));

  // ---- Changes ----
  const commit = useCallback(
    (change: (t: TL.Timeline) => TL.Timeline) => {
      const before = timelineById(timeline.id);
      if (!before) return;
      let after: TL.Timeline;
      try {
        after = change(before);
      } catch (e) {
        setProblem(errorText(e));
        return;
      }
      if (after === before) return;
      setProblem('');
      history.current = { past: [...history.current.past.slice(-49), before], future: [] };
      saveTimeline(after).catch((e) => setProblem(errorText(e)));
    },
    [timeline.id],
  );
  const undo = () => {
    const prev = history.current.past.pop();
    const now = timelineById(timeline.id);
    if (!prev || !now) return;
    history.current.future.push(now);
    void saveTimeline(prev).catch((e) => setProblem(errorText(e)));
  };
  const redo = () => {
    const next = history.current.future.pop();
    const now = timelineById(timeline.id);
    if (!next || !now) return;
    history.current.past.push(now);
    void saveTimeline(next).catch((e) => setProblem(errorText(e)));
  };
  const snapTo = (hours: number) => C.fromHours(cal, hours, timeline.precision);

  // ---- Layout: lanes with their rows, then the years, then the ages ----
  const shown = useMemo(() => {
    const d = drag;
    const events = timeline.events.map((e) => {
      if (!d || d.kind !== 'event' || d.id !== e.id) return e;
      return { ...e, at: snapTo(C.toHours(cal, e.at) + d.dh), laneId: d.laneId ?? e.laneId };
    });
    const ages = timeline.ages.map((a) => {
      if (!d || d.id !== a.id || d.kind === 'event') return a;
      const s = C.toHours(cal, a.start);
      const en = C.toHours(cal, a.end);
      if (d.kind === 'age') return { ...a, start: snapTo(s + d.dh), end: snapTo(en + d.dh) };
      if (d.kind === 'age-start') return { ...a, start: snapTo(s + d.dh) };
      return { ...a, end: snapTo(en + d.dh) };
    });
    return { events, ages };
  }, [timeline, drag, cal]); // eslint-disable-line react-hooks/exhaustive-deps

  // A story whose chapters show here has its own lane of beats (its dated chapters), read-only.
  const storyLanes = ow.stories
    .filter((s) => s.timelineId === timeline.id)
    .map((s) => {
      const chapters = ow.chaptersOf(s.id);
      const heads = chapterHeads(chapters);
      const beats = chapters
        .filter((c) => c.when)
        .map((c) => ({ id: c.id, laneId: `story:${s.id}`, at: c.when!, name: `${heads.get(c.id)}: ${c.title}`, cardIds: [] as string[] }));
      return { lane: { id: `story:${s.id}`, name: `${s.name} (the story)` }, beats, storyId: s.id };
    });
  // A journey shown here has its own lane of stops: their dates, given or expected by the legs before, read-only.
  const jw = journeyWorld(ow);
  const journeyLanes = ow.journeys
    .filter((j) => j.timelineId === timeline.id)
    .map((j) => {
      const times = J.journeyTimes(j, jw);
      const beats = j.stops.flatMap((s, i) => {
        const t = times.stops[i]!;
        const hours = t.given ?? t.expected;
        if (hours === undefined) return [];
        return [{ id: `${j.id}|${s.id}`, laneId: `journey:${j.id}`, at: C.fromHours(cal, hours, s.when?.h !== undefined ? 'hour' : 'day'), name: `${i + 1}. ${J.stopName(s, jw, i)}${t.given === undefined ? ' (expected)' : ''}`, cardIds: j.cardId ? [j.cardId] : [], color: j.color }];
      });
      return { lane: { id: `journey:${j.id}`, name: `${j.name} (the journey)` }, beats, storyId: `journey:${j.id}` };
    });
  const lanes = [
    ...timeline.lanes.map((lane) => ({ lane, beats: null as null | TL.TimelineEvent[], storyId: null as string | null })),
    ...storyLanes.map((l) => ({ lane: l.lane, beats: l.beats as TL.TimelineEvent[], storyId: l.storyId as string | null })),
    ...journeyLanes.map((l) => ({ lane: l.lane, beats: l.beats as TL.TimelineEvent[], storyId: l.storyId as string | null })),
  ].map(({ lane, beats, storyId }) => {
    const items = (beats ?? shown.events)
      .filter((e) => e.laneId === lane.id)
      .map((e) => {
        const name = TL.eventName(e, cardName);
        return { e, name, x: xOf(C.toHours(cal, e.at)) - 13, w: Math.min(240, 44 + name.length * 6.8) };
      });
    const rows = TL.stackRows(items, 10);
    const height = Math.max(1, ...rows.map((r) => r.row + 1)) * ROW + LANE_TOP + LANE_BOTTOM;
    return { lane, rows, height, storyId };
  });
  const laneTops: number[] = [];
  let y = 0;
  for (const l of lanes) {
    laneTops.push(y);
    y += l.height;
  }
  const lanesHeight = y;
  const ages = TL.stackRows(
    shown.ages.map((a) => {
      const o = TL.orderedAge(cal, a);
      const x1 = xOf(C.toHours(cal, o.start));
      const x2 = xOf(C.toHours(cal, o.end));
      return { a: o, x: x1, w: Math.max(6, x2 - x1) };
    }),
    2,
  );
  const ageRows = Math.max(1, ...ages.map((r) => r.row + 1));
  const ticks = view && width ? C.ticksFor(cal, v.t0, v.t0 + width / v.px, v.px, 90) : [];
  /** The timeline's own lane at a height (a story's lane of beats isn't one to put events in). */
  const laneAt = (yy: number) => {
    for (let i = lanes.length - 1; i >= 0; i -= 1) if (yy >= laneTops[i]! && !lanes[i]!.storyId) return lanes[i]!.lane.id;
    for (let i = lanes.length - 1; i >= 0; i -= 1) if (!lanes[i]!.storyId) return lanes[i]!.lane.id;
    return timeline.lanes[0]!.id;
  };

  // ---- Pointer ----
  /** A spot on the drawing (lanes start at 0, whatever's scrolled). */
  const local = (e: { clientX: number; clientY: number }) => {
    const r = (canvasRef.current ?? boxRef.current!).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  /** The same spot within the timeline's frame (for what floats over it). */
  const onFrame = (e: { clientX: number; clientY: number }) => {
    const r = boxRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !view) return;
    const h = (e.target as Element).closest<HTMLElement>('[data-hit]');
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    down.current = { ...local(e), hit: h ? { kind: h.dataset.hit ?? '', id: h.dataset.id ?? '' } : null, moved: false, t0: view.t0 };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = down.current;
    if (!d) return;
    const p = local(e);
    if (!d.moved && Math.hypot(p.x - d.x, p.y - d.y) < 4) return;
    d.moved = true;
    const dh = (p.x - d.x) / v.px;
    if (editable && d.hit && (d.hit.kind === 'event' || d.hit.kind.startsWith('age'))) {
      setDrag({ kind: d.hit.kind as Drag['kind'], id: d.hit.id, dh, ...(d.hit.kind === 'event' ? { laneId: laneAt(p.y) } : {}) });
      return;
    }
    setView((cur) => (cur ? { ...cur, t0: d.t0 - (p.x - d.x) / cur.px } : cur));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = down.current;
    down.current = null;
    if (!d) return;
    const p = local(e);
    if (d.moved) {
      const dr = dragRef.current;
      setDrag(null);
      if (!dr) return;
      const dh = (p.x - d.x) / v.px;
      commit((t) => ({
        ...t,
        events: t.events.map((ev) => (dr.kind === 'event' && ev.id === dr.id ? { ...ev, at: snapTo(C.toHours(cal, ev.at) + dh), laneId: laneAt(p.y) } : ev)),
        ages: t.ages.map((a) => {
          if (a.id !== dr.id || dr.kind === 'event') return a;
          const s = C.toHours(cal, a.start);
          const en = C.toHours(cal, a.end);
          if (dr.kind === 'age') return { ...a, start: snapTo(s + dh), end: snapTo(en + dh) };
          return dr.kind === 'age-start' ? { ...a, start: snapTo(s + dh) } : { ...a, end: snapTo(en + dh) };
        }),
      }));
      return;
    }
    const was = lastClick.current;
    const double = !!was && e.timeStamp - was.t < 450 && Math.abs(d.x - was.x) < 8;
    lastClick.current = double ? null : { t: e.timeStamp, x: d.x };
    const hit = d.hit;
    if (hit?.kind === 'beat') {
      const ch = ow.chaptersById.get(hit.id);
      if (ch && !block) openStory(ch.storyId, ch.id);
      return;
    }
    if (hit?.kind === 'stop') {
      // A journey's stop: its map, with the journey open there and the stop chosen.
      const [journeyId, stopId] = hit.id.split('|');
      const j = journeyId ? ow.journeysById.get(journeyId) : undefined;
      const stop = j?.stops.find((s) => s.id === stopId);
      if (j && stop && !block) {
        openJourney(ow, j.id, stop.mapId);
        setJourneyStop(stop.id);
      }
      return;
    }
    if (hit?.kind === 'event') {
      const ev = timeline.events.find((x) => x.id === hit.id);
      const face = ev && TL.faceOf(ev);
      if (double && face && !block) return openCardPage(face);
      setSel({ kind: 'event', id: hit.id });
      if (face) (onCard ?? openBeside)(face);
      return;
    }
    if (hit?.kind.startsWith('age')) {
      setSel({ kind: 'age', id: hit.id });
      return;
    }
    if (double && editable && p.y < lanesHeight) {
      setAsk({ at: onFrame(e), hours: hoursAt(p.x), laneId: laneAt(p.y) });
      return;
    }
    setSel(null);
  };

  const onDrop = (e: React.DragEvent) => {
    if (!editable) return;
    const cardId = e.dataTransfer.getData('application/x-liferos-world-card');
    if (!cardId || !ow.byId.has(cardId)) return;
    e.preventDefault();
    const onEvent = (e.target as Element).closest<HTMLElement>('[data-hit="event"]')?.dataset.id;
    if (onEvent) {
      commit((t) => ({ ...t, events: t.events.map((ev) => (ev.id === onEvent && !ev.cardIds.includes(cardId) ? { ...ev, cardIds: [...ev.cardIds, cardId].slice(0, TL.TIMELINE_LIMITS.cards) } : ev)) }));
      setSel({ kind: 'event', id: onEvent });
      return;
    }
    const p = local(e);
    const id = mapId('event');
    commit((t) => ({ ...t, events: [...t.events, { id, laneId: laneAt(p.y), at: snapTo(hoursAt(p.x)), cardIds: [cardId] }] }));
    setSel({ kind: 'event', id });
  };

  const newEvent = (who: { cardId: string } | { name: string }, hours: number, laneId: string) => {
    const id = mapId('event');
    commit((t) => ({ ...t, events: [...t.events, { id, laneId, at: snapTo(hours), ...('cardId' in who ? { cardIds: [who.cardId] } : { name: who.name, cardIds: [] }) }] }));
    setSel({ kind: 'event', id });
  };
  const newAge = () => {
    const id = mapId('age');
    const mid = hoursAt(width / 2);
    const half = width / 6 / v.px;
    commit((t) => ({ ...t, ages: [...t.ages, { id, name: 'A new age', start: snapTo(mid - half), end: snapTo(mid + half), color: TYPE_COLORS[t.ages.length % TYPE_COLORS.length]!, cardIds: [] }] }));
    setSel({ kind: 'age', id });
  };

  // ---- Keys ----
  const keys = useRef({ sel, ask });
  keys.current = { sel, ask };
  useEffect(() => {
    if (block) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!boxRef.current?.isConnected || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) || document.querySelector('[role="dialog"][aria-modal="true"], .crm-dialog, .confirm-dialog')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && editable) {
        e.preventDefault();
        return e.shiftKey ? redo() : undo();
      }
      if (e.key === 'Escape') return keys.current.ask ? setAsk(null) : setSel(null);
      const s = keys.current.sel;
      if ((e.key === 'Delete' || e.key === 'Backspace') && s && editable) {
        e.preventDefault();
        commit((tt) => (s.kind === 'event' ? { ...tt, events: tt.events.filter((x) => x.id !== s.id) } : { ...tt, ages: tt.ages.filter((x) => x.id !== s.id) }));
        setSel(null);
      }
      if (e.key === '0') fit();
      if (e.key === '+' || e.key === '=') zoomBy(1.5);
      if (e.key === '-') zoomBy(1 / 1.5);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const selEvent = sel?.kind === 'event' ? timeline.events.find((x) => x.id === sel.id) : undefined;
  const selAge = sel?.kind === 'age' ? timeline.ages.find((x) => x.id === sel.id) : undefined;
  const total = lanesHeight + AXIS + ageRows * AGE_ROW + 16;
  const empty = !timeline.events.length && !timeline.ages.length;

  return (
    <div className={`world-timeline${block ? ' world-timeline--block' : ''}`}>
      <div
        ref={boxRef}
        className="world-timeline__surface"
        role="application"
        aria-label={`${timeline.name}, a timeline`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          down.current = null;
          setDrag(null);
        }}
        onDragOver={(e) => {
          if (editable && e.dataTransfer.types.includes('application/x-liferos-world-card')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'link';
          }
        }}
        onDrop={onDrop}
      >
        <div ref={canvasRef} className="world-timeline__canvas" style={{ height: total }}>
          {ticks.map((t) => (
            <span key={`g${t.hours}`} className="world-timeline__grid" data-major={t.major ? '' : undefined} style={{ left: xOf(t.hours), height: lanesHeight + AXIS }} />
          ))}
          {lanes.map((l, i) => (
            <div key={l.lane.id} className="world-timeline__lane" data-story={l.storyId ? '' : undefined} data-journey={l.storyId?.startsWith('journey:') ? '' : undefined} style={{ top: laneTops[i], height: l.height }} data-lane={l.lane.id}>
              <span className="world-timeline__lanename">{l.lane.name}</span>
              {l.rows.map(({ e, name, x, row }) => {
                const face = TL.faceOf(e);
                const card = face ? ow.byId.get(face) : undefined;
                const type = card ? typeOf(ow.world, card.typeId) : undefined;
                const tone = TYPE_COLOR_VAR[e.color ?? type?.color ?? 'indigo'];
                return (
                  <div
                    key={e.id}
                    className="world-timeline__event"
                    data-hit={l.storyId?.startsWith('journey:') ? 'stop' : l.storyId ? 'beat' : 'event'}
                    data-id={e.id}
                    data-selected={sel?.kind === 'event' && sel.id === e.id ? '' : undefined}
                    style={{ left: x, top: LANE_TOP + row * ROW, ['--world-tone' as string]: tone }}
                    title={`${name} · ${C.dateName(cal, e.at)}`}
                  >
                    {card ? <CardFace card={card} type={type} size={26} /> : <span className="world-timeline__pip" aria-hidden="true" />}
                    <span className="world-timeline__eventtext">
                      <strong>{name}</strong>
                      <small>{C.dateName(cal, e.at)}</small>
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
          <div className="world-timeline__axis" style={{ top: lanesHeight }}>
            {ticks.map((t) => (
              <span key={t.hours} className="world-timeline__tick" data-major={t.major ? '' : undefined} style={{ left: xOf(t.hours) }}>
                {t.label}
              </span>
            ))}
          </div>
          {ages.map(({ a, x, w, row }) => {
            const chosen = sel?.kind === 'age' && sel.id === a.id;
            return (
              <div
                key={a.id}
                className="world-timeline__age"
                data-hit="age"
                data-id={a.id}
                data-selected={chosen ? '' : undefined}
                style={{ left: x, width: w, top: lanesHeight + AXIS + row * AGE_ROW, ['--world-tone' as string]: TYPE_COLOR_VAR[a.color] }}
                title={`${a.name} · ${C.dateName(cal, a.start)} to ${C.dateName(cal, a.end)} (${C.spanName(cal, C.toHours(cal, a.end) - C.toHours(cal, a.start))})`}
              >
                {editable && chosen && <span className="world-timeline__ageedge world-timeline__ageedge--start" data-hit="age-start" data-id={a.id} aria-hidden="true" />}
                <span className="world-timeline__agename">{a.name}</span>
                {editable && chosen && <span className="world-timeline__ageedge world-timeline__ageedge--end" data-hit="age-end" data-id={a.id} aria-hidden="true" />}
              </div>
            );
          })}
        </div>
        {empty && (
          <div className="world-timeline__empty">
            <Clock size={20} aria-hidden="true" />
            <p className="t-callout">{editable ? 'Double-click a lane to add an event there, or drag a card onto it from the sidebar. Ages (+ Age) are the long spans along the bottom.' : 'Nothing on this timeline yet.'}</p>
          </div>
        )}
      </div>

      {ask && <WhoPicker ow={ow} at={ask.at} placeholder="What happened? (a card, or its name)" nameLabel="An event called" onClose={() => setAsk(null)} onChoose={(who) => { newEvent(who, ask.hours, ask.laneId); setAsk(null); }} />}

      {block ? (
        <div className="world-map__blockbar">
          <button type="button" className="icon-btn" aria-label="Zoom in" onClick={() => zoomBy(1.5)}>
            <Plus size={14} />
          </button>
          <button type="button" className="icon-btn" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.5)}>
            <Minus size={14} />
          </button>
          <button type="button" className="icon-btn" aria-label="Show it all" onClick={fit}>
            <LocateFixed size={14} />
          </button>
          <button type="button" className="btn-modern-secondary world-map__open" onClick={() => openTimeline(timeline.id)}>
            <Clock size={13} /> Open {timeline.name}
          </button>
        </div>
      ) : (
        <>
          <div className="world-map__topright">
            <button type="button" className="btn-modern-secondary world-map__btn" aria-expanded={lanesOpen} onClick={() => setLanesOpen((o) => !o)}>
              <Rows3 size={13} /> Lanes
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className="icon-btn world-map__btn" aria-label="More for this timeline" />}>
                <MoreHorizontal size={14} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{timeline.name}</DropdownMenuLabel>
                  {editable && (
                    <DropdownMenuItem onClick={() => setDialog('rename')}>
                      <Pencil size={13} /> Rename…
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={() => setDialog('calendar')}>
                    <CalendarDays size={13} /> The world’s calendar…
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                {editable && (
                  <DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>Dates as exact as</DropdownMenuLabel>
                    {(['year', 'month', 'day', 'hour'] as const).map((p) => (
                      <DropdownMenuItem key={p} onClick={() => commit((t) => ({ ...t, precision: p }))}>
                        {timeline.precision === p ? '✓ ' : ''}
                        {p === 'year' ? 'Years' : p === 'month' ? 'Months' : p === 'day' ? 'Days' : 'Hours'}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                )}
                {editable && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={async () => {
                        if (!(await confirmAction({ title: `Delete ${timeline.name}?`, description: 'Its events, ages and lanes go, for everyone in this world. Its cards stay.', confirmLabel: 'Delete timeline' }))) return;
                        await deleteWorldItem(timeline.id).catch((e) => setProblem(errorText(e)));
                        setWorldsNav({ view: 'timelines', timelineId: null });
                      }}
                    >
                      <Trash2 size={13} /> Delete timeline…
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {lanesOpen && <LanesPanel timeline={timeline} editable={editable} commit={commit} onClose={() => setLanesOpen(false)} />}

          {editable && (selEvent || selAge) && (
            <MomentInspector ow={ow} cal={cal} timeline={timeline} event={selEvent} age={selAge} commit={commit} onClose={() => setSel(null)} />
          )}

          <div className="world-map__tools glass" role="toolbar" aria-label="Timeline tools">
            {editable && (
              <>
                <button type="button" className="world-map__tool world-map__tool--text" title="Add an event in the middle" onClick={() => setAsk({ at: { x: width / 2, y: 40 }, hours: hoursAt(width / 2), laneId: timeline.lanes[0]!.id })}>
                  <Flag size={15} /> Event
                </button>
                <button type="button" className="world-map__tool world-map__tool--text" title="Add an age (a span of time)" onClick={newAge}>
                  <Rows3 size={15} /> Age
                </button>
                <span className="world-map__tools-sep" aria-hidden="true" />
                <button type="button" className="world-map__tool" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!history.current.past.length} onClick={undo}>
                  <Undo2 size={16} />
                </button>
                <button type="button" className="world-map__tool" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!history.current.future.length} onClick={redo}>
                  <Redo2 size={16} />
                </button>
              </>
            )}
            <button type="button" className="world-map__tool" aria-label="Zoom out" title="Zoom out (−, or Ctrl+scroll)" onClick={() => zoomBy(1 / 1.5)}>
              <Minus size={16} />
            </button>
            <span className="world-map__zoom" title="What’s showing">{view && width ? C.spanName(cal, width / v.px) : ''}</span>
            <button type="button" className="world-map__tool" aria-label="Zoom in" title="Zoom in (+, or Ctrl+scroll)" onClick={() => zoomBy(1.5)}>
              <Plus size={16} />
            </button>
            <button type="button" className="world-map__tool" aria-label="Show it all" title="Show it all (0)" onClick={fit}>
              <LocateFixed size={16} />
            </button>
          </div>

          {problem && (
            <div className="world-map__problem" role="alert">
              {problem}
              <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setProblem('')}>
                <X size={12} />
              </button>
            </div>
          )}

          <RenameTimeline open={dialog === 'rename'} name={timeline.name} onOpenChange={(o) => !o && setDialog(null)} onSave={(name) => commit((t) => ({ ...t, name }))} />
          <CalendarDialog open={dialog === 'calendar'} onOpenChange={(o) => !o && setDialog(null)} ow={ow} />
        </>
      )}
    </div>
  );
};

// ---- Lanes ------------------------------------------------------------------------------------------------------------

const LanesPanel: React.FC<{ timeline: TL.Timeline; editable: boolean; commit: (c: (t: TL.Timeline) => TL.Timeline) => void; onClose: () => void }> = ({ timeline, editable, commit, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  useEffect(() => {
    const away = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && !(e.target as Element).closest?.('.world-map__topright') && onClose();
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [onClose]);
  const move = (i: number, by: -1 | 1) =>
    commit((t) => {
      const j = i + by;
      if (j < 0 || j >= t.lanes.length) return t;
      const lanes = [...t.lanes];
      [lanes[i], lanes[j]] = [lanes[j]!, lanes[i]!];
      return { ...t, lanes };
    });
  return (
    <div ref={ref} className="menu-surface world-map__layers" role="group" aria-label="Lanes">
      <div className="menu-label">Lanes · threads that run side by side</div>
      {timeline.lanes.map((l, i) => (
        <div key={l.id} className="world-map__layer">
          {renaming === l.id ? (
            <input
              className="crm-input world-map__layer-input"
              autoFocus
              aria-label="Lane name"
              value={draft}
              maxLength={60}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              onBlur={() => {
                if (draft.trim()) commit((t) => ({ ...t, lanes: t.lanes.map((x) => (x.id === l.id ? { ...x, name: draft.trim() } : x)) }));
                setRenaming(null);
              }}
            />
          ) : (
            <span className="world-map__layer-name">
              {l.name}
              <span className="t-footnote"> · {timeline.events.filter((e) => e.laneId === l.id).length}</span>
            </span>
          )}
          {editable && (
            <>
              <button type="button" className="icon-btn" aria-label={`Move ${l.name} up`} onClick={() => move(i, -1)}>
                <ChevronUp size={13} />
              </button>
              <button type="button" className="icon-btn" aria-label={`Move ${l.name} down`} onClick={() => move(i, 1)}>
                <ChevronDown size={13} />
              </button>
              <button type="button" className="icon-btn" aria-label={`Rename ${l.name}`} onClick={() => (setRenaming(l.id), setDraft(l.name))}>
                <Pencil size={12} />
              </button>
              {timeline.lanes.length > 1 && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Delete ${l.name}`}
                  onClick={() =>
                    commit((t) => {
                      const rest = t.lanes.filter((x) => x.id !== l.id);
                      const into = rest[Math.max(0, i - 1)]!.id;
                      return { ...t, lanes: rest, events: t.events.map((e) => (e.laneId === l.id ? { ...e, laneId: into } : e)) };
                    })
                  }
                >
                  <Trash2 size={12} />
                </button>
              )}
            </>
          )}
        </div>
      ))}
      {editable && timeline.lanes.length < TL.TIMELINE_LIMITS.lanes && (
        <button
          type="button"
          className="menu-item"
          onClick={() => {
            const id = mapId('lane');
            commit((t) => ({ ...t, lanes: [...t.lanes, { id, name: `Lane ${t.lanes.length + 1}` }] }));
            setRenaming(id);
            setDraft(`Lane ${timeline.lanes.length + 1}`);
          }}
        >
          <Plus size={13} /> New lane
        </button>
      )}
    </div>
  );
};

// ---- The chosen event or age ------------------------------------------------------------------------------------------

/** A date typed as it's written in the world ("3 Thaw 412 SA"), checked against its calendar as it's typed. */
export const DateBox: React.FC<{ cal: C.WorldCalendar; value: C.DateParts; label: string; onChange: (p: C.DateParts) => void }> = ({ cal, value, label, onChange }) => {
  const [draft, setDraft] = useState(C.dateName(cal, value));
  useEffect(() => setDraft(C.dateName(cal, value)), [cal, value]);
  const parsed = C.parseDate(cal, draft);
  return (
    <label className="world-map__field world-map__field--wrap">
      <span>{label}</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <input
          className="crm-input"
          aria-label={label}
          aria-invalid={!parsed}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            // What can't be read stays for the person to mend, with the reason under it; nothing is saved.
            if (parsed && C.dateName(cal, parsed) !== C.dateName(cal, value)) onChange(parsed);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') {
              e.stopPropagation();
              setDraft(C.dateName(cal, value));
            }
          }}
          style={{ width: '100%' }}
        />
        {!parsed && <span className="t-footnote">Not a date in this world’s calendar (e.g. “{C.dateName(cal, { y: value.y, m: 0, d: 0 })}”).</span>}
      </span>
    </label>
  );
};

const MomentInspector: React.FC<{ ow: OpenWorld; cal: C.WorldCalendar; timeline: TL.Timeline; event?: TL.TimelineEvent; age?: TL.TimelineAge; commit: (c: (t: TL.Timeline) => TL.Timeline) => void; onClose: () => void }> = ({ ow, cal, timeline, event, age, commit, onClose }) => {
  const item = event ?? age!;
  const [name, setName] = useState(item.name ?? '');
  const [about, setAbout] = useState(item.description ?? '');
  useEffect(() => {
    setName(item.name ?? '');
    setAbout(item.description ?? '');
  }, [item.id, item.name, item.description]);
  const set = (patch: Partial<TL.TimelineEvent & TL.TimelineAge>) =>
    commit((t) => (event ? { ...t, events: t.events.map((e) => (e.id === event.id ? ({ ...e, ...patch } as TL.TimelineEvent) : e)) } : { ...t, ages: t.ages.map((a) => (a.id === age!.id ? ({ ...a, ...patch } as TL.TimelineAge) : a)) }));
  const cards = item.cardIds.map((id) => ow.byId.get(id)).filter((c): c is NonNullable<typeof c> => !!c);
  const remove = () => {
    commit((t) => (event ? { ...t, events: t.events.filter((e) => e.id !== event.id) } : { ...t, ages: t.ages.filter((a) => a.id !== age!.id) }));
    onClose();
  };
  return (
    <div className="world-map__inspector hud-panel" role="group" aria-label={event ? 'Event' : 'Age'} onPointerDown={(e) => e.stopPropagation()}>
      <div className="world-map__inspector-head">
        <strong>{event ? 'Event' : 'Age'}</strong>
        <span style={{ flex: 1 }} />
        <button type="button" className="icon-btn" aria-label={event ? 'Remove this event' : 'Remove this age'} title="Remove (Delete)" onClick={remove}>
          <Trash2 size={13} />
        </button>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      <input
        className="crm-input"
        aria-label={event ? 'Its name' : 'The age’s name'}
        placeholder={event ? TL.eventName({ ...event, name: undefined }, (id) => ow.byId.get(id)?.name) : 'The age’s name'}
        value={name}
        maxLength={TL.TIMELINE_LIMITS.name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => {
          if (name.trim() === (item.name ?? '')) return;
          if (age && !name.trim()) return setName(age.name);
          set({ name: name.trim() || undefined });
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {event && <DateBox cal={cal} value={event.at} label="When" onChange={(at) => set({ at: C.toPrecision(at, C.precisionOf(at)) })} />}
      {age && (
        <>
          <DateBox cal={cal} value={age.start} label="From" onChange={(start) => set({ start })} />
          <DateBox cal={cal} value={age.end} label="To" onChange={(end) => set({ end })} />
          <p className="t-footnote" style={{ margin: 0 }}>{C.spanName(cal, Math.abs(C.toHours(cal, age.end) - C.toHours(cal, age.start)))}. Drag the ends to change it.</p>
        </>
      )}
      {event && timeline.lanes.length > 1 && (
        <label className="world-map__field">
          <span>Lane</span>
          <select className="world-plain-select" aria-label="Lane" value={event.laneId} onChange={(e) => set({ laneId: e.target.value })}>
            {timeline.lanes.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="world-map__field world-map__field--wrap">
        <span>Cards</span>
        <div className="world-chiprow" style={{ flex: 1 }}>
          {cards.map((c) => (
            <span key={c.id} className="crm-chip">
              {event && (
                <button type="button" aria-label={`Name it after ${c.name}`} aria-pressed={TL.faceOf(event) === c.id} title={TL.faceOf(event) === c.id ? 'Gives the event its name and picture' : 'Give the event its name and picture'} onClick={() => set({ starId: c.id })}>
                  <Star size={11} fill={TL.faceOf(event) === c.id ? 'currentColor' : 'none'} />
                </button>
              )}
              <button type="button" className="world-refs__open" onClick={() => openBeside(c.id)}>
                {c.name}
              </button>
              <button type="button" aria-label={`Take ${c.name} off`} onClick={() => set({ cardIds: item.cardIds.filter((x) => x !== c.id), ...(event?.starId === c.id ? { starId: undefined } : {}) })}>
                <X size={11} />
              </button>
            </span>
          ))}
          <select className="world-plain-select" aria-label="Add a card" value="" onChange={(e) => e.target.value && set({ cardIds: [...item.cardIds, e.target.value].slice(0, TL.TIMELINE_LIMITS.cards) })}>
            <option value="">+ a card</option>
            {ow.cards
              .filter((c) => !item.cardIds.includes(c.id))
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </div>
      </div>
      <div className="world-map__field">
        <span>Colour</span>
        <div className="world-map__swatches" role="radiogroup" aria-label="Colour">
          {event && <button type="button" role="radio" aria-checked={!event.color} className="world-map__swatch world-map__swatch--auto" aria-label="Its card’s type colour" title="Its card’s type colour" onClick={() => set({ color: undefined })} />}
          {TYPE_COLORS.map((c: TypeColor) => (
            <button key={c} type="button" role="radio" aria-checked={item.color === c} aria-label={c} className="world-map__swatch" style={{ background: TYPE_COLOR_VAR[c] }} onClick={() => set({ color: c })} />
          ))}
        </div>
      </div>
      <textarea className="crm-input crm-textarea" rows={3} aria-label="What happened" placeholder="A line about it" value={about} maxLength={TL.TIMELINE_LIMITS.text} onChange={(e) => setAbout(e.target.value)} onBlur={() => about.trim() !== (item.description ?? '') && set({ description: about.trim() || undefined })} />
    </div>
  );
};

const RenameTimeline: React.FC<{ open: boolean; name: string; onOpenChange: (o: boolean) => void; onSave: (name: string) => void }> = ({ open, name, onOpenChange, onSave }) => {
  const [draft, setDraft] = useState(name);
  useEffect(() => {
    if (open) setDraft(name);
  }, [open, name]);
  return (
    <CrmDialog open={open} onOpenChange={onOpenChange} title="Rename the timeline" width={420} onSubmit={() => {
      if (!draft.trim()) return;
      onSave(draft.trim());
      onOpenChange(false);
    }} footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Rename" disabled={!draft.trim()} />}>
      <FormField label="Name" wide>
        <TextInput autoFocus value={draft} maxLength={TL.TIMELINE_LIMITS.name} onChange={(e) => setDraft(e.target.value)} />
      </FormField>
    </CrmDialog>
  );
};
