import type { PersonId } from '../../types/crm';
import { LAYOUT_NAMES, siteCards } from '../worlds/sites';
import { siteLink } from '../worlds/sitePublish';
import { canShareWorld } from '../worlds/model';
import { cardsOf, mapById, sitesOf, storyById, timelineById, treeById, worldById, worldsState } from '../worlds/store';
import { Refused, clean } from './shared';

/**
 * Worlds' published sites for AI apps (area `worlds`, part `sites`, read only; tools in tools/worlds.mjs): what each
 * site carries and where readers find it. Publishing, passwords and taking a site down are the person's own (they
 * put the world in front of people outside LiferOS), so agents have no tool for them.
 */

type Args = Record<string, unknown>;

export const SITE_TOOLS = new Set(['worlds_list_sites']);

export function runSiteTool(personId: PersonId, tool: string, args: Args): { result: unknown; summary: string } {
  if (tool !== 'worlds_list_sites') throw new Refused(`LiferOS doesn’t know ${tool}.`);
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
  const world = worldById(clean(args.worldId, 80));
  if (!world) throw new Refused('There’s no world with that id here. worlds_list lists them.');
  const cards = cardsOf(world.id).filter((c) => !c.archived);
  const list = sitesOf(world.id).map((s) => {
    const carried = siteCards(s, world, cards);
    return {
      id: s.id,
      name: s.name,
      address: s.address,
      link: siteLink(s.address) ?? `/w/${s.address}`,
      look: LAYOUT_NAMES[s.layout].name,
      cards: carried.length,
      leftOut: cards.filter((c) => s.leaveOut.includes(c.id)).map((c) => c.name),
      maps: s.maps.map((id) => mapById(id)?.name).filter(Boolean),
      timelines: s.timelines.map((id) => timelineById(id)?.name).filter(Boolean),
      trees: s.trees.map((id) => treeById(id)?.name).filter(Boolean),
      stories: s.stories.map((x) => storyById(x.storyId)?.name).filter(Boolean),
    };
  });
  return {
    result: { sites: list, keptOutOfEverySite: cards.filter((c) => c.secret).map((c) => c.name), youMayPublish: canShareWorld(world, personId), note: 'Publishing, passwords and taking a site down are done by the person in Worlds → Publish.' },
    summary: `Listed ${list.length} site${list.length === 1 ? '' : 's'} of ${world.name}`,
  };
}
