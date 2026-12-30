import type { Chapter, DocumentNote, Notebook } from '../types';

/**
 * Notebooks and their chapters: the order a person put the notebooks in, and which chapter a page is in.
 * Pure, so the sidebar, the page menus and the AI apps' tools all read them the same way.
 */

/** The notebooks in the order the person arranged them: their own by `position` (then as they come), then any someone else shared. */
export function orderedNotebooks(notebooks: Notebook[], personId: string): Notebook[] {
  const mine = (n: Notebook) => !n.ownerId || n.ownerId === personId;
  const index = new Map(notebooks.map((n, i) => [n.id, i]));
  const rank = (n: Notebook) => n.position ?? Number.POSITIVE_INFINITY;
  // (Infinity - Infinity is NaN, which falls through to the order they came in.)
  const sorted = [...notebooks.filter(mine)].sort((a, b) => rank(a) - rank(b) || index.get(a.id)! - index.get(b.id)!);
  return [...sorted, ...notebooks.filter((n) => !mine(n))];
}

/** `id` moved next to `target` (before it, or after it) in a list of ids. */
export function moveNextTo(ids: string[], id: string, target: string, side: 'before' | 'after'): string[] {
  if (id === target) return ids;
  const rest = ids.filter((i) => i !== id);
  const at = rest.indexOf(target);
  if (at < 0) return ids;
  rest.splice(side === 'before' ? at : at + 1, 0, id);
  return rest;
}

/** `id` one step earlier or later in a list of ids (the end stays the end). */
export function moveByOne(ids: string[], id: string, step: -1 | 1): string[] {
  const from = ids.indexOf(id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= ids.length) return ids;
  const next = [...ids];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** The notebooks that need a new `position` for the given order (0, 1, 2…): only the ones that change. */
export function positionChanges(order: Notebook[]): Map<string, number> {
  return new Map(order.flatMap((n, i): [string, number][] => (n.position === i ? [] : [[n.id, i]])));
}

/** The chapter a page is in, if its notebook still has it. */
export function chapterOf(doc: Pick<DocumentNote, 'chapterId'>, notebook: Notebook | undefined): Chapter | undefined {
  return doc.chapterId ? notebook?.chapters?.find((c) => c.id === doc.chapterId) : undefined;
}

export function newChapter(name = 'Untitled chapter'): Chapter {
  return { id: `ch-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name };
}

/** A chapter of the notebook, found by its id or (as an AI app would say it) its name. */
export function findChapter(notebook: Notebook | undefined, idOrName: string): Chapter | undefined {
  const wanted = idOrName.trim().toLowerCase();
  if (!wanted) return undefined;
  const chapters = notebook?.chapters ?? [];
  return chapters.find((c) => c.id === idOrName) ?? chapters.find((c) => c.name.trim().toLowerCase() === wanted);
}
