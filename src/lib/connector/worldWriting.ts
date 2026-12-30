import type { PersonId } from '../../types/crm';
import * as C from '../worlds/calendar';
import { mapId } from '../worlds/maps';
import { canEditWorld, type World } from '../worlds/model';
import { buildNameIndex, findNames } from '../worlds/names';
import { textOf } from '../worlds/backlinks';
import { cardById, cardsOf, changeChapter, changeStory, chapterById, chaptersOfStory, saveChapter, saveStory, storiesOf, storyById, worldById, worldsState } from '../worlds/store';
import * as W from '../worlds/writing';
import { htmlToMarkdown, markdownToHtml } from './markdown';
import { Refused, clean } from './shared';

/**
 * Worlds' writing for AI apps (area `worlds`, part `writing`; tools in tools/worlds.mjs): the person's stories and
 * chapters. Agents read chapters as Markdown, add stories, chapters and notes, change a chapter's title, label, date
 * and place; and their own prose for a chapter always arrives as a new draft beside the author's, never over it, for
 * the author to keep or not. Nothing is deleted.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

export const WRITING_TOOLS = new Set(['worlds_list_stories', 'worlds_get_story', 'worlds_get_chapter', 'worlds_create_story', 'worlds_add_chapter', 'worlds_write_draft', 'worlds_change_chapter', 'worlds_add_note']);

function ready(): void {
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
}
function mustEdit(world: World, personId: PersonId): void {
  if (!canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only, so it can’t be changed.`);
}
function storyOf(id: unknown): { story: W.Story; world: World } {
  ready();
  const story = storyById(clean(id, 80));
  if (!story) throw new Refused('There’s no story with that id here. worlds_list_stories lists them.');
  const world = worldById(story.worldId);
  if (!world) throw new Refused('That story’s world isn’t here any more.');
  return { story, world };
}
function chapterOf(id: unknown): { chapter: W.Chapter; story: W.Story; world: World } {
  ready();
  const chapter = chapterById(clean(id, 80));
  if (!chapter) throw new Refused('There’s no chapter with that id here. worlds_get_story lists a story’s chapters.');
  const { story, world } = storyOf(chapter.storyId);
  return { chapter, story, world };
}
const calOf = (world: World) => (world.calendar ? C.cleanCalendar(world.calendar) : C.DEFAULT_CALENDAR);
const ordered = (story: W.Story) => W.chaptersOf(story, chaptersOfStory(story.id));
function chapterIn(story: W.Story, given: unknown): W.Chapter | undefined {
  const g = clean(given, 160).toLowerCase();
  if (!g) return undefined;
  const list = ordered(story);
  const heads = W.chapterHeads(list);
  return list.find((c) => c.id.toLowerCase() === g || c.title.toLowerCase() === g || heads.get(c.id)?.toLowerCase() === g);
}

function getStory(args: Args): Answer {
  const { story, world } = storyOf(args.storyId);
  const list = ordered(story);
  const heads = W.chapterHeads(list);
  return {
    result: {
      id: story.id,
      name: story.name,
      ...(story.blurb ? { about: story.blurb } : {}),
      words: W.storyWords(list),
      chapters: list.map((c) => ({
        id: c.id,
        heading: heads.get(c.id),
        title: c.title,
        words: W.draftOf(c).words,
        drafts: c.drafts.map((d) => `${d.name}${d.id === c.draftId ? ' (being written)' : ''}${d.id === c.readerDraftId ? ' (readers see it)' : ''}`),
        ...(c.when ? { when: C.dateName(calOf(world), c.when) } : {}),
        ...(c.notes.filter((n) => !n.done).length ? { openNotes: c.notes.filter((n) => !n.done).length } : {}),
      })),
      notes: story.notes.map((n) => ({ text: n.text, ...(n.done ? { done: true } : {}) })),
    },
    summary: `Read the story ${story.name}`,
  };
}

function getChapter(args: Args): Answer {
  const { chapter, story, world } = chapterOf(args.chapterId);
  const g = clean(args.draft, 60).toLowerCase();
  const draft = g ? chapter.drafts.find((d) => d.id.toLowerCase() === g || d.name.toLowerCase() === g) : W.draftOf(chapter);
  if (!draft) throw new Refused(`That chapter has no draft called “${args.draft}”. Its drafts: ${chapter.drafts.map((d) => d.name).join(', ')}.`);
  const cards = cardsOf(world.id).filter((c) => !c.archived);
  const t = textOf(draft.html);
  const named = new Set([...findNames(t.unlinked, buildNameIndex(cards)).map((m) => m.cardId), ...t.linked]);
  return {
    result: {
      id: chapter.id,
      story: story.name,
      heading: W.chapterHeads(ordered(story)).get(chapter.id),
      title: chapter.title,
      draft: draft.name,
      drafts: chapter.drafts.map((d) => d.name),
      words: draft.words,
      text: htmlToMarkdown(draft.html),
      cardsNamed: [...named].map((id) => cardById(id)?.name).filter(Boolean),
      ...(chapter.when ? { when: C.dateName(calOf(world), chapter.when) } : {}),
      notes: chapter.notes.map((n) => ({ text: n.text, ...(n.quote ? { about: n.quote } : {}), by: n.byName ?? '', ...(n.done ? { done: true } : {}) })),
    },
    summary: `Read ${chapter.title} (${draft.name})`,
  };
}

async function createStory(personId: PersonId, args: Args, by: string): Promise<Answer> {
  ready();
  const world = worldById(clean(args.worldId, 80));
  if (!world) throw new Refused('There’s no world with that id here. worlds_list lists them.');
  mustEdit(world, personId);
  const name = clean(args.name, W.WRITING_LIMITS.name);
  if (!name) throw new Refused('A story needs a title.');
  const story = await saveStory({ ...W.newStory({ id: mapId('story'), worldId: world.id, name, by: personId, at: new Date().toISOString() }), ...(clean(args.blurb, W.WRITING_LIMITS.blurb) ? { blurb: clean(args.blurb, W.WRITING_LIMITS.blurb) } : {}) }, { by });
  return { result: { id: story.id, name: story.name }, summary: `Started the story ${story.name}` };
}

async function addChapter(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { story, world } = storyOf(args.storyId);
  mustEdit(world, personId);
  const title = clean(args.title, W.WRITING_LIMITS.name);
  if (!title) throw new Refused('A chapter needs a title.');
  const text = clean(args.text, 200_000);
  const chapter = W.newChapter({ id: mapId('chapter'), worldId: world.id, storyId: story.id, title, label: clean(args.label, W.WRITING_LIMITS.label) || undefined, html: text ? markdownToHtml(text) : '', by: personId, at: new Date().toISOString() });
  await saveChapter(chapter, { by });
  const after = args.after !== undefined ? chapterIn(story, args.after) : undefined;
  if (args.after !== undefined && !after) throw new Refused(`${story.name} has no chapter called “${args.after}”.`);
  await changeStory(
    story.id,
    (s) => {
      const order = ordered(s).map((c) => c.id).filter((id) => id !== chapter.id);
      const at = after ? order.indexOf(after.id) + 1 : order.length;
      order.splice(at, 0, chapter.id);
      return { ...s, chapterIds: order };
    },
    { by },
  );
  return { result: { id: chapter.id, title }, summary: `Added the chapter ${title} to ${story.name}` };
}

async function writeDraft(personId: PersonId, args: Args, by: string, agentName: string): Promise<Answer> {
  const { chapter, world } = chapterOf(args.chapterId);
  mustEdit(world, personId);
  const text = clean(args.text, 200_000);
  if (!text) throw new Refused('Give the draft’s text (Markdown).');
  const name = clean(args.name, 60) || `${agentName}’s draft`;
  const id = mapId('draft');
  // A new draft beside the author's: the one being written stays theirs.
  await changeChapter(chapter.id, (c) => ({ ...W.addDraft(c, { id, name, at: new Date().toISOString(), html: markdownToHtml(text) }), draftId: c.draftId }), { by });
  return { result: { chapter: chapter.title, draft: name, note: 'A new draft beside the author’s; they choose whether to use it.' }, summary: `Wrote a draft of ${chapter.title}` };
}

async function changeChapterTool(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { chapter, story, world } = chapterOf(args.chapterId);
  mustEdit(world, personId);
  let when: C.DateParts | undefined | null;
  if (args.when !== undefined) {
    const text = clean(args.when, 120);
    if (!text) when = null;
    else {
      const parsed = C.parseDate(calOf(world), text);
      if (!parsed) throw new Refused(`“${text}” isn’t a date in ${world.name}’s calendar. worlds_get_calendar says how dates are written there.`);
      when = parsed;
    }
  }
  await changeChapter(
    chapter.id,
    (c) => {
      const out: W.Chapter = { ...c, ...(clean(args.title, W.WRITING_LIMITS.name) ? { title: clean(args.title, W.WRITING_LIMITS.name) } : {}) };
      if (args.label !== undefined) {
        const l = clean(args.label, W.WRITING_LIMITS.label);
        if (l) out.label = l;
        else delete out.label;
      }
      if (when === null) delete out.when;
      else if (when) out.when = when;
      return out;
    },
    { by },
  );
  if (args.moveBefore !== undefined) {
    const g = clean(args.moveBefore, 160);
    const before = g.toLowerCase() === 'end' ? null : chapterIn(story, g);
    if (g.toLowerCase() !== 'end' && !before) throw new Refused(`${story.name} has no chapter called “${g}”.`);
    await changeStory(
      story.id,
      (s) => {
        const order = ordered(s).map((c) => c.id).filter((id) => id !== chapter.id);
        const at = before ? order.indexOf(before.id) : order.length;
        order.splice(at < 0 ? order.length : at, 0, chapter.id);
        return { ...s, chapterIds: order };
      },
      { by },
    );
  }
  return { result: { id: chapter.id, changed: true }, summary: `Changed the chapter ${chapter.title}` };
}

async function addNote(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const text = clean(args.text, W.WRITING_LIMITS.note);
  if (!text) throw new Refused('A note needs its text.');
  const note: W.WritingNote = { id: mapId('note'), text, ...(clean(args.about, W.WRITING_LIMITS.quote) ? { quote: clean(args.about, W.WRITING_LIMITS.quote) } : {}), createdAt: new Date().toISOString(), by: personId, byName: by };
  if (args.chapterId) {
    const { chapter, world } = chapterOf(args.chapterId);
    mustEdit(world, personId);
    await changeChapter(chapter.id, (c) => ({ ...c, notes: [...c.notes, note] }), { by });
    return { result: { added: true }, summary: `Left a note on ${chapter.title}` };
  }
  const { story, world } = storyOf(args.storyId);
  mustEdit(world, personId);
  await changeStory(story.id, (s) => ({ ...s, notes: [...s.notes, note] }), { by });
  return { result: { added: true }, summary: `Left a note on ${story.name}` };
}

export async function runWritingTool(personId: PersonId, tool: string, args: Args, by: string, agentName: string): Promise<Answer> {
  switch (tool) {
    case 'worlds_list_stories': {
      ready();
      const world = worldById(clean(args.worldId, 80));
      if (!world) throw new Refused('There’s no world with that id here. worlds_list lists them.');
      const list = storiesOf(world.id);
      return { result: list.map((s) => ({ id: s.id, name: s.name, chapters: ordered(s).length, words: W.storyWords(ordered(s)) })), summary: `Listed ${list.length} ${list.length === 1 ? 'story' : 'stories'} in ${world.name}` };
    }
    case 'worlds_get_story':
      return getStory(args);
    case 'worlds_get_chapter':
      return getChapter(args);
    case 'worlds_create_story':
      return createStory(personId, args, by);
    case 'worlds_add_chapter':
      return addChapter(personId, args, by);
    case 'worlds_write_draft':
      return writeDraft(personId, args, by, agentName);
    case 'worlds_change_chapter':
      return changeChapterTool(personId, args, by);
    case 'worlds_add_note':
      return addNote(personId, args, by);
    default:
      throw new Refused(`LiferOS doesn’t know ${tool}.`);
  }
}
