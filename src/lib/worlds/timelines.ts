/**
 * A world's timelines: ages (spans, a soft bar along the bottom) and events (moments, above the line) in
 * lanes (a kingdom, a family, the book's own beats), dated in the world's own calendar (calendar.ts). Pure.
 *
 * An event stands for one or more cards; the one starred gives it its name and picture unless it has a name of its own.
 */

import { clampParts, cleanCalendar, toHours, type DateParts, type Precision, type WorldCalendar } from './calendar';
import { TYPE_COLORS, TYPE_ICONS, type TypeColor, type TypeIcon } from './model';

export interface TimelineLane {
  id: string;
  name: string;
}

export interface TimelineAge {
  id: string;
  name: string;
  start: DateParts;
  end: DateParts;
  color: TypeColor;
  description?: string;
  cardIds: string[];
}

export interface TimelineEvent {
  id: string;
  laneId: string;
  at: DateParts;
  /** Its own name; without one, its starred (or first) card's. */
  name?: string;
  cardIds: string[];
  starId?: string;
  color?: TypeColor;
  icon?: TypeIcon;
  description?: string;
}

export interface Timeline {
  id: string;
  worldId: string;
  kind: 'timeline';
  name: string;
  precision: Precision;
  lanes: TimelineLane[];
  ages: TimelineAge[];
  events: TimelineEvent[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  by?: string;
}

export const TIMELINE_LIMITS = { name: 120, text: 2000, lanes: 20, ages: 300, events: 3000, cards: 20 } as const;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(v);
const iso = (v: unknown, fallback: string) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : fallback);

export function cleanParts(raw: unknown): DateParts | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.y !== 'number' || !Number.isFinite(r.y)) return null;
  const out: DateParts = { y: Math.round(r.y) };
  if (typeof r.m === 'number' && Number.isFinite(r.m)) {
    out.m = Math.max(0, Math.round(r.m));
    if (typeof r.d === 'number' && Number.isFinite(r.d)) {
      out.d = Math.max(0, Math.round(r.d));
      if (typeof r.h === 'number' && Number.isFinite(r.h)) out.h = Math.max(0, Math.round(r.h));
    }
  }
  return out;
}

const cardList = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).filter(isId))].slice(0, TIMELINE_LIMITS.cards);

export function cleanTimeline(raw: unknown): Timeline | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = str(r.name, TIMELINE_LIMITS.name);
  if (!isId(r.id) || !isId(r.worldId) || !name) return null;
  const now = new Date().toISOString();
  const lanes: TimelineLane[] = [];
  for (const l of Array.isArray(r.lanes) ? r.lanes : []) {
    const ll = l as Record<string, unknown>;
    if (isId(ll?.id) && !lanes.some((x) => x.id === ll.id)) lanes.push({ id: ll.id, name: str(ll.name, 60) || 'Lane' });
  }
  if (!lanes.length) lanes.push({ id: 'lane-1', name: 'Events' });
  const laneIds = new Set(lanes.map((l) => l.id));
  const ages: TimelineAge[] = [];
  for (const a of Array.isArray(r.ages) ? r.ages : []) {
    const aa = a as Record<string, unknown>;
    const start = cleanParts(aa?.start);
    const end = cleanParts(aa?.end);
    const aname = str(aa?.name, TIMELINE_LIMITS.name);
    if (!isId(aa?.id) || !start || !end || !aname || ages.some((x) => x.id === aa.id)) continue;
    ages.push({ id: aa.id, name: aname, start, end, color: TYPE_COLORS.includes(aa.color as TypeColor) ? (aa.color as TypeColor) : 'grey', ...(str(aa.description, TIMELINE_LIMITS.text) ? { description: str(aa.description, TIMELINE_LIMITS.text) } : {}), cardIds: cardList(aa.cardIds) });
  }
  const events: TimelineEvent[] = [];
  for (const e of Array.isArray(r.events) ? r.events : []) {
    const ee = e as Record<string, unknown>;
    const at = cleanParts(ee?.at);
    if (!isId(ee?.id) || !at || events.some((x) => x.id === ee.id)) continue;
    const cardIds = cardList(ee.cardIds);
    const ename = str(ee.name, TIMELINE_LIMITS.name);
    if (!ename && !cardIds.length) continue;
    events.push({
      id: ee.id,
      laneId: isId(ee.laneId) && laneIds.has(ee.laneId) ? ee.laneId : lanes[0]!.id,
      at,
      ...(ename ? { name: ename } : {}),
      cardIds,
      ...(isId(ee.starId) && cardIds.includes(ee.starId) ? { starId: ee.starId } : {}),
      ...(TYPE_COLORS.includes(ee.color as TypeColor) ? { color: ee.color as TypeColor } : {}),
      ...(TYPE_ICONS.includes(ee.icon as TypeIcon) ? { icon: ee.icon as TypeIcon } : {}),
      ...(str(ee.description, TIMELINE_LIMITS.text) ? { description: str(ee.description, TIMELINE_LIMITS.text) } : {}),
    });
  }
  return {
    id: r.id,
    worldId: r.worldId,
    kind: 'timeline',
    name,
    precision: r.precision === 'month' || r.precision === 'day' || r.precision === 'hour' ? r.precision : 'year',
    lanes: lanes.slice(0, TIMELINE_LIMITS.lanes),
    ages: ages.slice(0, TIMELINE_LIMITS.ages),
    events: events.slice(0, TIMELINE_LIMITS.events),
    createdAt: iso(r.createdAt, now),
    createdBy: str(r.createdBy, 80),
    updatedAt: iso(r.updatedAt, now),
    updatedBy: str(r.updatedBy, 80),
    ...(str(r.by, 80) ? { by: str(r.by, 80) } : {}),
  };
}

export function newTimeline(input: { id: string; worldId: string; name: string; precision?: Precision; by: string; at: string }): Timeline {
  return { id: input.id, worldId: input.worldId, kind: 'timeline', name: input.name, precision: input.precision ?? 'year', lanes: [{ id: 'lane-1', name: 'Events' }], ages: [], events: [], createdAt: input.at, createdBy: input.by, updatedAt: input.at, updatedBy: input.by };
}

/** An event's name as shown: its own, else its starred card's, else its first card's. */
export function eventName(e: Pick<TimelineEvent, 'name' | 'starId' | 'cardIds'>, cardName: (id: string) => string | undefined): string {
  return e.name || (e.starId && cardName(e.starId)) || (e.cardIds[0] && cardName(e.cardIds[0])) || 'An event';
}

/** The card that gives an event its face: the starred one, else the first. */
export const faceOf = (e: Pick<TimelineEvent, 'starId' | 'cardIds'>) => e.starId ?? e.cardIds[0];

/** An age kept the right way round (start before end). */
export function orderedAge(cal: WorldCalendar, a: TimelineAge): TimelineAge {
  return toHours(cal, a.start) <= toHours(cal, a.end) ? a : { ...a, start: a.end, end: a.start };
}

/** The stretch of time a timeline covers, in hours, with a margin; null when it's empty. */
export function timelineSpan(cal: WorldCalendar, t: Timeline): { from: number; to: number } | null {
  const hours: number[] = [];
  for (const e of t.events) hours.push(toHours(cal, e.at));
  for (const a of t.ages) hours.push(toHours(cal, a.start), toHours(cal, a.end));
  if (!hours.length) return null;
  const from = Math.min(...hours);
  const to = Math.max(...hours);
  const pad = Math.max((to - from) * 0.08, cal.hoursPerDay * 30);
  return { from: from - pad, to: to + pad };
}

/**
 * Rows within a lane so events whose names would overlap don't: each event's place (in pixels) and its width; the
 * first row that's free there takes it.
 */
export function stackRows<T extends { x: number; w: number }>(items: T[], gap = 8): (T & { row: number })[] {
  const ends: number[] = [];
  return [...items]
    .sort((a, b) => a.x - b.x)
    .map((it) => {
      let row = ends.findIndex((end) => end + gap <= it.x);
      if (row < 0) row = ends.length;
      ends[row] = it.x + it.w;
      return { ...it, row };
    });
}

/** Where a card is on a world's timelines (events and ages that name it), earliest first. */
export function momentsOf(cal: WorldCalendar, timelines: Timeline[], cardId: string): { timeline: Timeline; kind: 'event' | 'age'; id: string; at: DateParts; end?: DateParts }[] {
  const out: { timeline: Timeline; kind: 'event' | 'age'; id: string; at: DateParts; end?: DateParts }[] = [];
  for (const t of timelines) {
    for (const e of t.events) if (e.cardIds.includes(cardId)) out.push({ timeline: t, kind: 'event', id: e.id, at: e.at });
    for (const a of t.ages) if (a.cardIds.includes(cardId)) out.push({ timeline: t, kind: 'age', id: a.id, at: a.start, end: a.end });
  }
  return out.sort((a, b) => toHours(cal, a.at) - toHours(cal, b.at));
}

export { cleanCalendar, clampParts };
