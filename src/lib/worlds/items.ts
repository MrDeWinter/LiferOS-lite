import { cleanCard, type Card, type CardType } from './model';
import { cleanMap, type WorldMap } from './maps';
import { cleanTimeline, type Timeline } from './timelines';
import { cleanTree, type RelationTree } from './trees';
import { cleanChapter, cleanStory, type Chapter, type Story } from './writing';
import { cleanCanvas, type WorldCanvas } from './canvas';
import { cleanSite, type WorldSite } from './sites';
import { cleanLanguage, type Language } from './dictionary';
import { cleanJourney, type Journey } from './journeys';

/** What's kept as a world's items, one row each: cards and maps (later timelines, trees, stories, chapters). */
export type WorldItem = Card | WorldMap | Timeline | RelationTree | Story | Chapter | WorldCanvas | WorldSite | Language | Journey;

/** Anything that claims to be one of a world's items, cleaned by its kind. */
export function cleanItem(raw: unknown, types: CardType[] = []): WorldItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const kind = (raw as { kind?: unknown }).kind;
  if (kind === 'map') return cleanMap(raw);
  if (kind === 'timeline') return cleanTimeline(raw);
  if (kind === 'tree') return cleanTree(raw);
  if (kind === 'story') return cleanStory(raw);
  if (kind === 'chapter') return cleanChapter(raw);
  if (kind === 'canvas') return cleanCanvas(raw);
  if (kind === 'site') return cleanSite(raw);
  if (kind === 'language') return cleanLanguage(raw);
  if (kind === 'journey') return cleanJourney(raw);
  if (kind === undefined || kind === 'card') return cleanCard(raw, types);
  // A kind from a later LiferOS: left alone here.
  return null;
}

export const isCard = (item: WorldItem | undefined | null): item is Card => !!item && item.kind === 'card';
export const isMap = (item: WorldItem | undefined | null): item is WorldMap => !!item && item.kind === 'map';
export const isTimeline = (item: WorldItem | undefined | null): item is Timeline => !!item && item.kind === 'timeline';
export const isTree = (item: WorldItem | undefined | null): item is RelationTree => !!item && item.kind === 'tree';
export const isStory = (item: WorldItem | undefined | null): item is Story => !!item && item.kind === 'story';
export const isChapter = (item: WorldItem | undefined | null): item is Chapter => !!item && item.kind === 'chapter';
export const isLanguage = (item: WorldItem | undefined | null): item is Language => !!item && item.kind === 'language';
export const isSite = (item: WorldItem | undefined | null): item is WorldSite => !!item && item.kind === 'site';
export const isJourney = (item: WorldItem | undefined | null): item is Journey => !!item && item.kind === 'journey';
export const isCanvas = (item: WorldItem | undefined | null): item is WorldCanvas => !!item && item.kind === 'canvas';
