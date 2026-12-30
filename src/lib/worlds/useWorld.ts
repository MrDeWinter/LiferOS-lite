import { useMemo } from 'react';
import { cardTexts, linksBetween, mentionsOf, type CardText, type Mention } from './backlinks';
import { cleanCalendar, DEFAULT_CALENDAR, type WorldCalendar } from './calendar';
import { mergeLinks, type GraphLink } from './graph';
import { isCanvas, isJourney, isLanguage, isSite, isCard, isChapter, isMap, isStory, isTimeline, isTree } from './items';
import type { WorldCanvas } from './canvas';
import type { WorldSite } from './sites';
import { buildWordIndex, type Language, type WordIndex } from './dictionary';
import type { Journey } from './journeys';
import { chaptersOf, type Chapter, type Story } from './writing';
import { placesOf, type WorldMap } from './maps';
import { cardInEra, canEditWorld, canShareWorld, cleanSpeeds, DEFAULT_SPEEDS, typeColor, type Card, type TravelSpeed, type World } from './model';
import { buildNameIndex, spotNames, type NameIndex } from './names';
import { useWorldsNav } from './nav';
import { useWorlds } from './store';
import { useOwnAssets } from './ownAssets';
import { momentsOf, type Timeline } from './timelines';
import { relationsOf, treeLinks, type Relation, type RelationTree } from './trees';

/** The world open in Worlds, with what the screens work out from it once per change. */
export interface OpenWorld {
  world: World;
  /** The era it's seen in, and its cards as they are there (`all`, `cards`, `byId`); `baseById` is each card as it always is. */
  era: NonNullable<World['eras']>[number] | null;
  baseById: Map<string, Card>;
  /** Its languages, and their words for pointing them out in writing. */
  languages: Language[];
  words: WordIndex;
  /** Its cards, archived ones too (most screens use `cards`). */
  all: Card[];
  cards: Card[];
  archived: Card[];
  byId: Map<string, Card>;
  index: NameIndex;
  texts: Map<string, CardText>;
  /** Names in the world's writing that aren't cards yet, most-seen first. */
  spotted: { name: string; count: number }[];
  /** Its maps, by name. */
  maps: WorldMap[];
  mapsById: Map<string, WorldMap>;
  /** Its timelines and relation trees, by name. */
  timelines: Timeline[];
  timelinesById: Map<string, Timeline>;
  trees: RelationTree[];
  treesById: Map<string, RelationTree>;
  /** Its published sites' settings, by name. */
  sites: WorldSite[];
  /** Its journeys, by name. */
  journeys: Journey[];
  journeysById: Map<string, Journey>;
  /** Its canvases, by name. */
  canvases: WorldCanvas[];
  canvasesById: Map<string, WorldCanvas>;
  /** Its stories (by name) and every chapter. */
  stories: Story[];
  storiesById: Map<string, Story>;
  chaptersById: Map<string, Chapter>;
  /** A story's chapters in its order. */
  chaptersOf: (storyId: string) => Chapter[];
  /** The world's own calendar (the simple one until it's set). */
  calendar: WorldCalendar;
  /** Whether the author has set the calendar (the first timeline asks for it). */
  calendarSet: boolean;
  /** How fast people get about here (the world's own, or LiferOS's starting ones). */
  speeds: TravelSpeed[];
  /** Where a card is on the world's maps. */
  placesOf: (cardId: string) => ReturnType<typeof placesOf>;
  /** What a card is to others in the world's trees. */
  relationsOf: (cardId: string) => Relation[];
  /** Where a card is on the world's timelines, earliest first. */
  momentsOf: (cardId: string) => ReturnType<typeof momentsOf>;
  /** The world graph's links (worked out when first asked). */
  graphLinks: () => GraphLink[];
  canEdit: boolean;
  canShare: boolean;
  colorOf: (cardId: string) => string;
  mentionsOf: (cardId: string) => Mention[];
  /** Changes when one of the world's own map assets has been read, so maps draw it. */
  assetsVersion: number;
}

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);

export function useOpenWorld(personId: string): OpenWorld | null {
  const nav = useWorldsNav();
  const worlds = useWorlds((s) => s.worlds);
  const world = worlds.find((w) => w.id === nav.worldId) ?? worlds[0] ?? null;
  return useWorldView(personId, world, world ? nav.eras[world.id] : undefined);
}

/**
 * Any of the person's worlds as the screens see it, by its id (a page's world module, Stage 24), in the era asked
 * for or as it always is. Null when they can't open it (it isn't shared with them, or it's gone).
 */
export function useWorldById(personId: string, worldId: string | null | undefined, eraId?: string | null): OpenWorld | null {
  const worlds = useWorlds((s) => s.worlds);
  const world = (worldId && worlds.find((w) => w.id === worldId)) || null;
  return useWorldView(personId, world, eraId ?? undefined);
}

function useWorldView(personId: string, world: World | null, eraId: string | undefined): OpenWorld | null {
  const items = useWorlds((s) => s.items);
  const assetsVersion = useOwnAssets(world);
  return useMemo(() => {
    if (!world) return null;
    const era = (world.eras ?? []).find((e) => e.id === eraId) ?? null;
    const base = items.filter((c): c is Card => isCard(c) && c.worldId === world.id);
    const baseById = new Map(base.map((c) => [c.id, c]));
    // In an era, each card is its version there; one gone in that era isn't among its cards.
    const all = era ? base.filter((c) => !c.eras?.[era.id]?.gone).map((c) => cardInEra(c, era.id)) : base;
    const languages = items.filter((t): t is Language => isLanguage(t) && t.worldId === world.id).sort(byName);
    const maps = items.filter((m): m is WorldMap => isMap(m) && m.worldId === world.id).sort(byName);
    const timelines = items.filter((t): t is Timeline => isTimeline(t) && t.worldId === world.id).sort(byName);
    const trees = items.filter((t): t is RelationTree => isTree(t) && t.worldId === world.id).sort(byName);
    const stories = items.filter((t): t is Story => isStory(t) && t.worldId === world.id).sort(byName);
    const canvases = items.filter((t): t is WorldCanvas => isCanvas(t) && t.worldId === world.id).sort(byName);
    const sites = items.filter((t): t is WorldSite => isSite(t) && t.worldId === world.id).sort(byName);
    const journeys = items.filter((t): t is Journey => isJourney(t) && t.worldId === world.id).sort(byName);
    const chapters = items.filter((t): t is Chapter => isChapter(t) && t.worldId === world.id);
    const storiesById = new Map(stories.map((s) => [s.id, s]));
    const cards = all.filter((c) => !c.archived).sort(byName);
    const archived = all.filter((c) => c.archived);
    const byId = new Map(all.map((c) => [c.id, c]));
    const index = buildNameIndex(cards);
    const texts = cardTexts(cards);
    const spotted = spotNames([...texts.values()].map((t) => t.text), index).slice(0, 40);
    const calendar = world.calendar ? cleanCalendar(world.calendar) : DEFAULT_CALENDAR;
    let links: GraphLink[] | null = null;
    return {
      world,
      era,
      baseById,
      languages,
      words: buildWordIndex(languages),
      all,
      cards,
      archived,
      byId,
      index,
      texts,
      spotted,
      maps,
      mapsById: new Map(maps.map((m) => [m.id, m])),
      timelines,
      timelinesById: new Map(timelines.map((t) => [t.id, t])),
      trees,
      treesById: new Map(trees.map((t) => [t.id, t])),
      sites,
      journeys,
      journeysById: new Map(journeys.map((j) => [j.id, j])),
      canvases,
      canvasesById: new Map(canvases.map((c) => [c.id, c])),
      stories,
      storiesById,
      chaptersById: new Map(chapters.map((c) => [c.id, c])),
      chaptersOf: (storyId: string) => {
        const story = storiesById.get(storyId);
        return story ? chaptersOf(story, chapters) : [];
      },
      calendar,
      calendarSet: !!world.calendar,
      speeds: world.travel ? cleanSpeeds(world.travel) : DEFAULT_SPEEDS,
      placesOf: (cardId: string) => placesOf(maps, cardId),
      relationsOf: (cardId: string) => relationsOf(trees, cardId).filter((r) => !r.other.cardId || byId.has(r.other.cardId)),
      momentsOf: (cardId: string) => momentsOf(calendar, timelines, cardId),
      graphLinks: () => {
        if (!links) {
          const live = new Set(cards.map((c) => c.id));
          links = mergeLinks(
            linksBetween(cards, world.types, index, texts),
            treeLinks(trees).filter((l) => live.has(l.from) && live.has(l.to)),
          );
        }
        return links;
      },
      canEdit: canEditWorld(world, personId),
      canShare: canShareWorld(world, personId),
      colorOf: (cardId: string) => typeColor(world.types, byId.get(cardId)?.typeId ?? ''),
      mentionsOf: (cardId: string) => mentionsOf(cardId, cards, world.types, index, texts),
      assetsVersion,
    };
  }, [world, items, personId, eraId, assetsVersion]);
}
