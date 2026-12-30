import type { AgentRef, PersonId } from '../../types/crm';
import type { DocComment, DocumentNote, Notebook, SheetData, Slide, SlideData, SlideLayout, SlideTheme, UserProfile } from '../../types';
import type { ArchivedCard, CardComment, ColumnConfig, KanbanBoardData, KanbanCard, Partner, PartnerRole, ReferenceLink } from '../../types/kanban';
import { workspaceBridge, type WorkspaceBridge } from '../workspaceBridge';
import { pageAccess } from '../pageAccess';
import { createNewDocument } from '../documents';
import { chapterOf, findChapter, newChapter, orderedNotebooks } from '../notebooks';
import { createDefaultSlideData, createSlide } from '../slides';
import { cellId, evaluateSheet, parseCellId } from '../spreadsheet';
import { addBoard, boardsFor, changeBoard, createActivitiesFromCardDelta, newCardId, removeBoard, type BoardActor } from '../kanbanStore';
import { partnerFromUser, shortName } from '../kanbanPartners';
import { crmState, isPrivateSpace, requestApproval } from '../crm/store';
// Plain JavaScript, shared with the server.
import { allows } from './areas.mjs';
import { anchorComment, htmlToMarkdown, markdownToHtml, picturesIn, plainText, replaceInPage } from './markdown';
import { Refused, SMALL, clean, firstName, validDay, type ConnectorJob, type People } from './shared';

/**
 * Pages & boards for AI apps (Settings → AI connections, area `pages`; the tools are described in tools/pages.mjs): the
 * Workspace's pages, notebooks and boards, worked on in this window as the person, with the same rules as their own
 * buttons. Pages and notebooks are reached through the Workspace bridge (App.tsx), boards through the board store,
 * whose activity shows what the agent did, for whom.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

/** One call's world in Pages & boards: the person, the connection, and this window's Workspace. */
class Work {
  constructor(
    readonly personId: PersonId,
    readonly people: People,
    readonly job: ConnectorJob,
  ) {}

  get c() {
    return this.job.connection;
  }

  get agent(): AgentRef {
    return { name: this.job.agent.name, ...(this.job.agent.via ? { via: this.job.agent.via } : {}), connectionId: this.c.id };
  }

  allows(need: string): boolean {
    return allows(this.c.access, 'pages', need);
  }

  get ws(): WorkspaceBridge {
    return workspaceFor(this.personId);
  }

  /** The person, as the others see them. */
  get who(): string {
    return this.c.actsFor || this.ws.people.find((p) => p.id === this.personId)?.name || 'the person';
  }

  /** How what the agent does shows on boards and comments: its name, for the person. */
  get actorName(): string {
    return actorName(this.ws, this.personId, this.job.agent.name);
  }

  get actor(): BoardActor {
    return { id: this.personId, name: this.actorName };
  }
}

function workspaceFor(personId: PersonId): WorkspaceBridge {
  const ws = workspaceBridge();
  if (!ws || ws.personId !== personId) throw new Refused('LiferOS’s Workspace isn’t open for this person in the window that runs this connection yet. Try again in a moment.');
  return ws;
}

const actorName = (ws: WorkspaceBridge, personId: PersonId, agent: string) => `${agent} (for ${firstName(shortName(ws.people.find((p) => p.id === personId)?.name ?? 'you'))})`;
const today = () => new Date().toISOString().slice(0, 10);
const nowIso = () => new Date().toISOString();
const tinyId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const norm = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
const tagsFrom = (value: unknown): string[] => (Array.isArray(value) ? [...new Set(value.map((t) => clean(t, 60)).filter(Boolean))].slice(0, 30) : []);

/** Someone in this LiferOS other than the person, by name. */
function personNamed(work: Work, name: unknown): UserProfile {
  const wanted = norm(clean(name, 120));
  const others = work.ws.people.filter((p) => p.id !== work.personId);
  const found =
    others.find((p) => p.id === clean(name, 120) || norm(p.name) === wanted) ??
    others.find((p) => norm(shortName(p.name)) === wanted || norm(firstName(p.name)) === wanted) ??
    others.find((p) => wanted && norm(p.name).startsWith(wanted));
  if (!found) throw new Refused(others.length ? `Nobody called “${clean(name, 60)}” is in this LiferOS. The others are: ${others.map((p) => p.name).join(', ')}.` : 'Nobody else is in this LiferOS yet.');
  return found;
}

/** Asks the person first (CRM → Notifications), for what reaches other people. */
function askFirst(work: Work, action: 'share_page' | 'share_board', to: string, text: string, details: Record<string, string>, line: string): Answer {
  const s = crmState();
  const own = s.spaces.find((sp) => sp.ownerId === work.personId && isPrivateSpace(sp)) ?? s.spaces.find((sp) => sp.ownerId === work.personId);
  if (!own) throw new Refused('LiferOS couldn’t ask the person right now: their CRM, where approvals are shown, isn’t open yet. Try again in a moment.');
  const asked = requestApproval(work.personId, { spaceId: own.id }, work.agent, { connectionId: work.c.id, action, to, text, details }, line);
  return {
    result: { done: false, waitingForApproval: true, requestId: asked.id, message: `${work.who} was asked to approve it in LiferOS (CRM → Notifications). It happens when they do; get_request tells what became of it. Don’t ask again.` },
    summary: `Asked to ${line.replace(/^wants to /, '')} (waiting for approval)`,
  };
}

const outwardOf = (work: Work) => work.c.access.pages?.outward?.sharing ?? 'never';

// ---- Pages ---------------------------------------------------------------------------------------------

const PAGE_KINDS = ['doc', 'sheet', 'slides'] as const;
type PageKind = (typeof PAGE_KINDS)[number];
const KIND_WORDS: Record<PageKind, string> = { doc: 'document', sheet: 'sheet', slides: 'slide deck' };
const kindOf = (doc: DocumentNote): PageKind => doc.kind ?? 'doc';
const THEMES: SlideTheme[] = ['obsidian', 'daylight', 'sunset', 'forest'];
/** Version History keeps this many, as the page's own Save version does. */
const MAX_VERSIONS = 20;

function pageOf(work: Work, id: unknown, need: 'read' | 'edit' = 'read'): DocumentNote {
  const doc = work.ws.documents().find((d) => d.id === clean(id, 160));
  if (!doc) throw new Refused('There’s no page with that id. pages_list_pages gives them.');
  if (need === 'edit' && pageAccess(doc, work.personId, work.ws.mode) === 'viewer') throw new Refused(`“${doc.title || 'Untitled'}” was shared with ${work.who} to view only, so it can’t be changed.`);
  return doc;
}

function nameOf(work: Work, id: string | undefined): string | undefined {
  if (!id) return undefined;
  if (id === work.personId) return work.who;
  return work.ws.people.find((p) => p.id === id)?.name ?? work.people[id]?.name;
}

/** A page as one short line for the agent. */
function pageLine(work: Work, doc: DocumentNote) {
  const access = pageAccess(doc, work.personId, work.ws.mode);
  const notebook = doc.notebookId ? work.ws.notebooks().find((n) => n.id === doc.notebookId) : undefined;
  return {
    id: doc.id,
    title: doc.title || 'Untitled',
    kind: kindOf(doc),
    ...(doc.icon ? { icon: doc.icon } : {}),
    ...(notebook ? { notebook: notebook.name, notebookId: notebook.id } : {}),
    ...(chapterOf(doc, notebook) ? { chapter: chapterOf(doc, notebook)!.name, chapterId: doc.chapterId } : {}),
    ...((doc.tags ?? []).length ? { tags: doc.tags } : {}),
    changed: doc.updatedAt,
    ...(access !== 'owner' ? { sharedBy: nameOf(work, doc.ownerId) ?? 'someone', youMay: access === 'editor' ? 'edit' : 'view' } : {}),
    ...(access === 'owner' && doc.sharedWith?.length ? { sharedWith: doc.sharedWith.map((s) => `${nameOf(work, s.personId) ?? 'someone'} (${s.role === 'editor' ? 'can edit' : 'can view'})`) } : {}),
  };
}

function textOf(doc: DocumentNote): string {
  switch (kindOf(doc)) {
    case 'sheet':
      return Object.values(doc.sheetData?.cells ?? {}).join(' ');
    case 'slides':
      return (doc.slideData?.slides ?? []).flatMap((s) => s.elements.map((e) => e.text ?? '')).join(' ');
    default:
      return plainText(doc.content);
  }
}

function listPages(work: Work, args: Args): Answer {
  const notebooks = work.ws.notebooks();
  let list = work.ws.documents();
  const notebookId = clean(args.notebookId, 160);
  if (notebookId === 'unfiled') list = list.filter((d) => !d.notebookId || !notebooks.some((n) => n.id === d.notebookId));
  else if (notebookId) {
    if (!notebooks.some((n) => n.id === notebookId)) throw new Refused('There’s no notebook with that id. pages_list_notebooks gives them.');
    list = list.filter((d) => d.notebookId === notebookId);
    const chapter = clean(args.chapter, 160);
    const inNotebook = notebooks.find((n) => n.id === notebookId);
    if (chapter === 'none') list = list.filter((d) => !chapterOf(d, inNotebook));
    else if (chapter) {
      const found = findChapter(inNotebook, chapter);
      if (!found) throw new Refused('That notebook has no such chapter. pages_list_notebooks shows its chapters.');
      list = list.filter((d) => d.chapterId === found.id);
    }
  }
  if (args.kind !== undefined) {
    if (!PAGE_KINDS.includes(args.kind as PageKind)) throw new Refused('kind is doc, sheet or slides.');
    list = list.filter((d) => kindOf(d) === args.kind);
  }
  const words = norm(clean(args.query, 200)).split(/\s+/).filter(Boolean);
  if (words.length) {
    list = list.filter((d) => {
      const text = norm(`${d.title} ${(d.tags ?? []).join(' ')} ${textOf(d)}`);
      return words.every((w) => text.includes(w));
    });
  }
  list = [...list].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  const offset = Math.max(0, Number(args.offset) || 0);
  const limit = Math.min(100, Math.max(1, Number(args.limit) || SMALL));
  const pages = list.slice(offset, offset + limit).map((d) => pageLine(work, d));
  return { result: { total: list.length, offset, pages }, summary: `Listed ${pages.length} of ${list.length} pages${words.length ? ` for “${clean(args.query, 40)}”` : ''}` };
}

/** A sheet as rows the agent reads, from A1 to the last cell with something in it. */
function sheetView(data: SheetData) {
  let lastRow = -1;
  let lastCol = -1;
  for (const [id, value] of Object.entries(data.cells)) {
    const at = parseCellId(id);
    if (!at || value === '') continue;
    lastRow = Math.max(lastRow, at.row);
    lastCol = Math.max(lastCol, at.col);
  }
  const rowsShown = Math.min(lastRow + 1, 500);
  const colsShown = Math.min(lastCol + 1, 52);
  const rows = Array.from({ length: rowsShown }, (_r, r) => Array.from({ length: colsShown }, (_c, c) => data.cells[cellId(r, c)] ?? ''));
  const evaluated = evaluateSheet(data.cells);
  const results = Object.fromEntries(
    Object.entries(data.cells)
      .filter(([, value]) => value.startsWith('='))
      .map(([id]) => [id, evaluated[id]?.error ? `error: ${evaluated[id]?.display ?? ''}` : (evaluated[id]?.display ?? '')]),
  );
  return {
    size: { rows: data.rows, columns: data.cols },
    rows,
    ...(Object.keys(results).length ? { formulaResults: results } : {}),
    ...(lastRow + 1 > rowsShown || lastCol + 1 > colsShown ? { cut: `The sheet goes on to ${cellId(lastRow, lastCol)}; these are its first ${rowsShown} rows and ${colsShown} columns.` } : {}),
  };
}

function slidesView(data: SlideData) {
  return {
    theme: data.theme,
    slides: data.slides.map((slide, i) => {
      const texts = slide.elements.filter((e) => e.type === 'text' && !e.hidden).map((e) => (e.text ?? '').trim());
      const others = slide.elements.filter((e) => e.type !== 'text' && !e.hidden).map((e) => (e.type === 'image' ? 'picture' : e.type));
      return { number: i + 1, title: texts[0] ?? '', text: texts.slice(1).filter(Boolean).join('\n\n'), ...(others.length ? { also: others } : {}) };
    }),
  };
}

function getPage(work: Work, args: Args): Answer {
  const doc = pageOf(work, args.id);
  const base = { ...pageLine(work, doc), ...(pageAccess(doc, work.personId, work.ws.mode) === 'viewer' ? { viewOnly: true } : {}) };
  const title = doc.title || 'Untitled';
  switch (kindOf(doc)) {
    case 'sheet':
      return { result: { ...base, ...sheetView(doc.sheetData ?? { rows: 12, cols: 8, cells: {} }) }, summary: `Read the sheet ${title}` };
    case 'slides':
      return { result: { ...base, ...slidesView(doc.slideData ?? createDefaultSlideData()) }, summary: `Read the slides ${title}` };
    default: {
      const markdown = htmlToMarkdown(doc.content);
      const at = (iso: string) => iso.slice(0, 16).replace('T', ' ');
      const comments = (doc.comments ?? []).map((c) => ({
        id: c.id,
        about: c.anchorText,
        text: c.text,
        by: c.author,
        at: at(c.createdAt),
        ...(c.resolved ? { resolved: true } : {}),
        ...(c.replies?.length ? { replies: c.replies.map((r) => ({ id: r.id, text: r.text, by: r.author, at: at(r.createdAt) })) } : {}),
      }));
      return {
        result: {
          ...base,
          markdown: markdown.length > 60_000 ? markdown.slice(0, 60_000) : markdown,
          ...(markdown.length > 60_000 ? { cut: 'The page is longer: these are its first 60,000 characters. Change it with append or replace, not markdown, so the rest stays.' } : {}),
          ...(comments.length ? { comments } : {}),
        },
        summary: `Read ${title}`,
      };
    }
  }
}

/** Cells and rows into a sheet (growing it to fit). Answers how many cells were written. */
function fillSheet(data: SheetData, args: { cells?: unknown; rows?: unknown; at?: unknown }): number {
  const MAX_ROWS = 5000;
  const MAX_COLS = 200;
  let written = 0;
  const put = (ref: string, value: unknown) => {
    const at = parseCellId(ref.trim());
    if (!at || at.row < 0 || at.col < 0 || at.row >= MAX_ROWS || at.col >= MAX_COLS) throw new Refused(`“${ref}” isn’t a cell a sheet can have (A1 to ${cellId(MAX_ROWS - 1, MAX_COLS - 1)}).`);
    const key = cellId(at.row, at.col);
    const text = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value).slice(0, 5000);
    if (text === '') delete data.cells[key];
    else data.cells[key] = text;
    data.rows = Math.max(data.rows, at.row + 1);
    data.cols = Math.max(data.cols, at.col + 1);
    if (++written > 20_000) throw new Refused('That’s more than 20,000 cells at once: write it in parts.');
  };
  if (args.cells !== undefined) {
    if (!args.cells || typeof args.cells !== 'object' || Array.isArray(args.cells)) throw new Refused('cells is an object of cell references and values, e.g. {"A1": "Name", "B1": 42}.');
    for (const [ref, value] of Object.entries(args.cells as Record<string, unknown>)) put(ref, value);
  }
  if (args.rows !== undefined) {
    if (!Array.isArray(args.rows) || args.rows.some((row) => !Array.isArray(row))) throw new Refused('rows is a list of rows, each a list of values, e.g. [["Name", "Amount"], ["Rent", 950]].');
    const start = parseCellId(clean(args.at, 12) || 'A1');
    if (!start) throw new Refused('at is a cell reference, like A1 or C4.');
    (args.rows as unknown[][]).forEach((row, r) => row.forEach((value, c) => put(cellId(start.row + r, start.col + c), value)));
  }
  return written;
}

const LAYOUTS: Record<string, SlideLayout> = { title: 'title', 'title-content': 'title-content', section: 'section' };

/** A slide from what the agent wrote: a title and its text. */
function slideFrom(input: unknown): Slide {
  const given = (input && typeof input === 'object' ? input : {}) as { title?: unknown; text?: unknown; layout?: unknown };
  const title = clean(given.title, 300);
  const body = clean(given.text, 5000);
  const layout = LAYOUTS[String(given.layout)] ?? (body ? 'title-content' : 'section');
  const slide = createSlide(layout);
  const boxes = slide.elements.filter((e) => e.type === 'text');
  if (boxes[0]) boxes[0].text = title || (boxes.length === 1 ? body : '');
  if (boxes[1]) boxes[1].text = body;
  return slide;
}

/** One slide's title (its first text box) and text (its second), adding the boxes when it hasn't got them. */
function setSlideText(slide: Slide, title: unknown, text: unknown) {
  const template = createSlide('title-content').elements;
  if (title !== undefined) {
    const box = slide.elements.find((e) => e.type === 'text');
    if (box) box.text = clean(title, 300);
    else slide.elements.unshift({ ...template[0]!, text: clean(title, 300) });
  }
  if (text !== undefined) {
    const box = slide.elements.filter((e) => e.type === 'text')[1];
    if (box) box.text = clean(text, 5000);
    else slide.elements.push({ ...template[1]!, text: clean(text, 5000) });
  }
}

function notebookFrom(work: Work, value: unknown): string | undefined {
  const id = clean(value, 160);
  if (!id || id === 'none' || id === 'unfiled') return undefined;
  if (!work.ws.notebooks().some((n) => n.id === id)) throw new Refused('There’s no notebook with that id. pages_list_notebooks gives them.');
  if (!work.allows('notebooks.read')) throw new Refused('This connection may not see notebooks, so it can’t file pages in them.');
  return id;
}

/** A chapter of the notebook (by id or name) for a page to sit in; "none" (or nothing) is no chapter. */
function chapterFrom(work: Work, notebookId: string | undefined, value: unknown): string | undefined {
  const wanted = clean(value, 160);
  if (!wanted || wanted === 'none') return undefined;
  if (!notebookId) throw new Refused('A chapter belongs to a notebook: give the notebook too (notebookId).');
  const notebook = work.ws.notebooks().find((n) => n.id === notebookId);
  const chapter = findChapter(notebook, wanted);
  if (!chapter) throw new Refused(`“${notebook?.name ?? 'That notebook'}” has no chapter “${wanted}”. pages_list_notebooks shows its chapters, and pages_update_notebook (addChapters) can add one.`);
  return chapter.id;
}

function createPage(work: Work, args: Args): Answer {
  const title = clean(args.title, 200);
  if (!title) throw new Refused('A page needs a title.');
  const kind = (args.kind ?? 'doc') as PageKind;
  if (!PAGE_KINDS.includes(kind)) throw new Refused('kind is doc, sheet or slides.');
  if (args.markdown !== undefined && kind !== 'doc') throw new Refused('markdown is for documents: a sheet takes rows, a slide deck takes slides.');
  if (args.rows !== undefined && kind !== 'sheet') throw new Refused('rows are for sheets (kind "sheet").');
  if (args.slides !== undefined && kind !== 'slides') throw new Refused('slides are for slide decks (kind "slides").');
  const notebookId = notebookFrom(work, args.notebookId);
  const doc = createNewDocument(kind, notebookId, chapterFrom(work, notebookId, args.chapter));
  doc.id = tinyId('doc');
  doc.title = title;
  if (args.icon) doc.icon = clean(args.icon, 8);
  if (args.tags !== undefined) doc.tags = tagsFrom(args.tags);
  if (kind === 'doc') doc.content = args.markdown ? markdownToHtml(String(args.markdown).slice(0, 300_000)) : '<p></p>';
  if (kind === 'sheet') {
    const sheet: SheetData = { rows: 12, cols: 8, cells: {} };
    fillSheet(sheet, { rows: args.rows });
    doc.sheetData = sheet;
  }
  if (kind === 'slides') {
    if (args.slides !== undefined && !Array.isArray(args.slides)) throw new Refused('slides is a list of slides, each with a title and text.');
    const slides = Array.isArray(args.slides) && args.slides.length ? args.slides.slice(0, 100).map(slideFrom) : createDefaultSlideData().slides;
    doc.slideData = { slides, theme: THEMES.includes(args.theme as SlideTheme) ? (args.theme as SlideTheme) : 'obsidian' };
  }
  work.ws.addDoc(doc);
  return { result: { created: true, page: pageLine(work, doc) }, summary: `Created the ${KIND_WORDS[kind]} ${title}` };
}

/** The page before an agent rewrote it, in Version History, so the person can go back to it. */
function withVersion(doc: DocumentNote, label: string): Pick<DocumentNote, 'versions'> | Record<string, never> {
  const versions = doc.versions ?? [];
  if (versions[versions.length - 1]?.content === doc.content) return {};
  return { versions: [...versions, { id: tinyId('v'), timestamp: nowIso(), content: doc.content, label }].slice(-MAX_VERSIONS) };
}

/** Comments whose highlight a rewrite took away go back on their words, where those are still on the page. */
export function keepComments(html: string, comments: DocComment[] = []): string {
  let out = html;
  for (const c of comments) {
    if (out.includes(`data-comment-id="${c.id}"`)) continue;
    out = anchorComment(out, c.anchorText, c.id) ?? out;
  }
  return out;
}

function updatePage(work: Work, args: Args): Answer {
  const doc = pageOf(work, args.id, 'edit');
  const patch: Partial<DocumentNote> = {};
  const did: string[] = [];
  if (args.title !== undefined) {
    const title = clean(args.title, 200);
    if (!title) throw new Refused('A page’s title can’t be empty.');
    patch.title = title;
    did.push('title');
  }
  if (args.icon !== undefined) {
    patch.icon = clean(args.icon, 8) || undefined;
    did.push('icon');
  }
  if (args.tags !== undefined) {
    patch.tags = tagsFrom(args.tags);
    did.push('tags');
  }
  if (args.notebookId !== undefined) {
    patch.notebookId = notebookFrom(work, args.notebookId);
    // A page that changes notebook leaves its chapter (a chapter given with it is set just below).
    patch.chapterId = undefined;
    did.push(patch.notebookId ? 'notebook' : 'out of its notebook');
  }
  if (args.chapter !== undefined) {
    patch.chapterId = chapterFrom(work, args.notebookId !== undefined ? patch.notebookId : doc.notebookId, args.chapter);
    did.push(patch.chapterId ? 'chapter' : 'out of its chapter');
  }
  if (args.markdown !== undefined || args.append !== undefined || args.replace !== undefined) {
    if (kindOf(doc) !== 'doc') throw new Refused(kindOf(doc) === 'sheet' ? 'This page is a sheet: pages_set_cells writes its cells.' : 'This page is a slide deck: pages_set_slides changes its slides.');
    const pictures = picturesIn(doc.content);
    let html = doc.content;
    if (args.markdown !== undefined) html = keepComments(markdownToHtml(String(args.markdown).slice(0, 300_000), pictures), doc.comments);
    if (args.append !== undefined) html = `${html}${markdownToHtml(String(args.append).slice(0, 300_000), pictures)}`;
    if (args.replace !== undefined) {
      if (!Array.isArray(args.replace)) throw new Refused('replace is a list of {"find": …, "replace": …}.');
      const changes = (args.replace as { find?: unknown; replace?: unknown }[]).map((r) => ({ find: String(r?.find ?? ''), replace: String(r?.replace ?? '') })).filter((r) => r.find);
      const out = replaceInPage(html, changes);
      if ('missing' in out) throw new Refused(`“${out.missing.slice(0, 80)}” isn’t on the page as written (or it runs across differently formatted words). Use a shorter piece, or markdown to rewrite the page. Nothing was changed.`);
      html = out.html;
    }
    if (html !== doc.content) {
      patch.content = html;
      Object.assign(patch, withVersion(doc, `Before ${work.job.agent.name}’s changes`));
      did.push('text');
    }
  }
  if (!did.length) throw new Refused('Nothing to change.');
  patch.updatedAt = today();
  work.ws.updateDoc(doc.id, patch);
  const after = work.ws.documents().find((d) => d.id === doc.id) ?? { ...doc, ...patch };
  return {
    result: { changed: true, page: pageLine(work, after), ...(patch.content ? { note: 'The text before this change is in the page’s Version History.' } : {}) },
    summary: `Changed ${after.title || 'Untitled'}: ${did.join(', ')}`,
  };
}

function setCells(work: Work, args: Args): Answer {
  const doc = pageOf(work, args.id, 'edit');
  if (kindOf(doc) !== 'sheet') throw new Refused(`“${doc.title}” isn’t a sheet.`);
  const data: SheetData = structuredClone(doc.sheetData ?? { rows: 12, cols: 8, cells: {} });
  if (args.clear) {
    data.cells = {};
    data.styles = {};
  }
  const written = fillSheet(data, { cells: args.cells, rows: args.rows, at: args.at });
  if (!written && !args.clear) throw new Refused('Nothing to write: give cells or rows.');
  work.ws.updateDoc(doc.id, { sheetData: data, updatedAt: today() });
  return { result: { changed: true, cellsWritten: written, size: { rows: data.rows, columns: data.cols }, ...sheetResults(data, args) }, summary: `Wrote ${written} cell${written === 1 ? '' : 's'} in ${doc.title || 'Untitled'}` };
}

/** What the formulas just written come to. */
function sheetResults(data: SheetData, args: Args) {
  const written = Object.entries((args.cells as Record<string, unknown>) ?? {})
    .filter(([, value]) => String(value ?? '').startsWith('='))
    .map(([ref]) => parseCellId(ref.trim()))
    .filter((at): at is { row: number; col: number } => at !== null)
    .map((at) => cellId(at.row, at.col));
  if (!written.length) return {};
  const evaluated = evaluateSheet(data.cells);
  return { formulaResults: Object.fromEntries(written.map((id) => [id, evaluated[id]?.error ? `error: ${evaluated[id]?.display ?? ''}` : (evaluated[id]?.display ?? '')])) };
}

function setSlides(work: Work, args: Args): Answer {
  const doc = pageOf(work, args.id, 'edit');
  if (kindOf(doc) !== 'slides') throw new Refused(`“${doc.title}” isn’t a slide deck.`);
  const data: SlideData = structuredClone(doc.slideData ?? createDefaultSlideData());
  let slides = data.slides;
  const did: string[] = [];
  if (args.change !== undefined) {
    const change = (args.change ?? {}) as { number?: unknown; title?: unknown; text?: unknown };
    const n = Number(change.number);
    const slide = slides[n - 1];
    if (!slide) throw new Refused(`There’s no slide ${clean(change.number, 6)}: the deck has ${slides.length}.`);
    setSlideText(slide, change.title, change.text);
    did.push(`slide ${n} rewritten`);
  }
  if (args.remove !== undefined) {
    if (!Array.isArray(args.remove)) throw new Refused('remove is a list of slide numbers.');
    const gone = new Set((args.remove as unknown[]).map(Number));
    for (const n of gone) if (!slides[n - 1]) throw new Refused(`There’s no slide ${n}: the deck has ${slides.length}.`);
    slides = slides.filter((_s, i) => !gone.has(i + 1));
    if (gone.size) did.push(`${gone.size} slide${gone.size === 1 ? '' : 's'} removed`);
  }
  if (args.slides !== undefined) {
    if (!Array.isArray(args.slides)) throw new Refused('slides is a list of slides, each with a title and text.');
    const fresh = (args.slides as unknown[]).slice(0, 100).map(slideFrom);
    if (args.replaceAll) {
      slides = fresh;
      did.push(`${fresh.length} slides in place of the old ones`);
    } else if (fresh.length) {
      slides = [...slides, ...fresh];
      did.push(`${fresh.length} slide${fresh.length === 1 ? '' : 's'} added`);
    }
  } else if (args.replaceAll) throw new Refused('replaceAll needs the slides to put in.');
  if (args.theme !== undefined) {
    if (!THEMES.includes(args.theme as SlideTheme)) throw new Refused(`theme is one of ${THEMES.join(', ')}.`);
    data.theme = args.theme as SlideTheme;
    did.push('theme');
  }
  if (!did.length) throw new Refused('Nothing to change.');
  if (!slides.length) throw new Refused('A deck keeps at least one slide.');
  data.slides = slides;
  work.ws.updateDoc(doc.id, { slideData: data, updatedAt: today() });
  return { result: { changed: true, slides: slides.length }, summary: `Changed the slides of ${doc.title || 'Untitled'}: ${did.join(', ')}` };
}

function addPageComment(work: Work, args: Args): Answer {
  const doc = pageOf(work, args.id, 'edit');
  if (kindOf(doc) !== 'doc') throw new Refused('Comments go on documents.');
  const about = String(args.about ?? '').trim().slice(0, 500);
  const text = clean(args.text, 4000);
  if (!about) throw new Refused('Say which words the comment is about (about).');
  if (!text) throw new Refused('The comment is empty.');
  const id = `cm-${Date.now()}`;
  const html = anchorComment(doc.content, about, id);
  if (!html) throw new Refused(`“${about.slice(0, 80)}” isn’t on the page as written (or it runs across differently formatted words). Quote a shorter piece exactly as it is.`);
  const comment: DocComment = { id, text, author: work.actorName, createdAt: nowIso(), anchorText: about };
  work.ws.updateDoc(doc.id, { content: html, comments: [...(doc.comments ?? []), comment] });
  return { result: { added: true, commentId: id }, summary: `Commented on ${doc.title || 'Untitled'}` };
}

function replyToPageComment(work: Work, args: Args): Answer {
  const doc = pageOf(work, args.id, 'edit');
  const comment = (doc.comments ?? []).find((c) => c.id === clean(args.commentId, 80));
  if (!comment) throw new Refused('There’s no comment with that id on this page. pages_get_page lists them.');
  const text = clean(args.text, 4000);
  if (!text) throw new Refused('The reply is empty.');
  const reply = { id: `cr-${Date.now()}`, text, author: work.actorName, createdAt: nowIso() };
  work.ws.updateDoc(doc.id, { comments: (doc.comments ?? []).map((c) => (c.id === comment.id ? { ...c, replies: [...(c.replies ?? []), reply] } : c)) });
  return { result: { added: true, replyId: reply.id }, summary: `Replied to a comment on ${doc.title || 'Untitled'}` };
}

function resolvePageComment(work: Work, args: Args): Answer {
  const doc = pageOf(work, args.id, 'edit');
  const comment = (doc.comments ?? []).find((c) => c.id === clean(args.commentId, 80));
  if (!comment) throw new Refused('There’s no comment with that id on this page. pages_get_page lists them.');
  const resolved = args.resolved !== false;
  work.ws.updateDoc(doc.id, { comments: (doc.comments ?? []).map((c) => (c.id === comment.id ? { ...c, resolved } : c)) });
  return { result: { changed: true, resolved }, summary: `${resolved ? 'Resolved' : 'Opened again'} a comment on ${doc.title || 'Untitled'}` };
}

function deletePage(work: Work, args: Args): Answer {
  const doc = pageOf(work, args.id);
  const own = pageAccess(doc, work.personId, work.ws.mode) === 'owner';
  work.ws.deleteDoc(doc.id);
  const title = doc.title || 'Untitled';
  return own
    ? { result: { deleted: true, id: doc.id }, summary: `Deleted the page ${title}` }
    : { result: { left: true, id: doc.id, message: `It was ${nameOf(work, doc.ownerId) ?? 'someone else'}’s: it left ${work.who}’s pages, and its owner keeps it.` }, summary: `Left the page ${title}` };
}

/** Shares a page as its owner would in Share (after the person's yes, when this connection asks first). */
export function sharePageNow(personId: PersonId, details: Record<string, string>): string {
  const ws = workspaceFor(personId);
  if (ws.mode !== 'online') throw new Refused('Pages are shared once LiferOS is online.');
  const doc = ws.documents().find((d) => d.id === details.pageId);
  if (!doc) throw new Refused('The page isn’t there any more.');
  if (pageAccess(doc, personId, ws.mode) !== 'owner') throw new Refused('Only the page’s owner can share it.');
  const target = ws.people.find((p) => p.id === details.personId);
  if (!target) throw new Refused('That person isn’t in this LiferOS any more.');
  const role = details.role;
  const rest = (doc.sharedWith ?? []).filter((s) => s.personId !== target.id);
  ws.updateDoc(doc.id, { sharedWith: role === 'viewer' || role === 'editor' ? [...rest, { personId: target.id, role }] : rest });
  const title = doc.title || 'Untitled';
  return role === 'viewer' || role === 'editor' ? `Shared “${title}” with ${target.name} (${role === 'editor' ? 'can edit' : 'can view'}).` : `Stopped sharing “${title}” with ${target.name}.`;
}

function sharePage(work: Work, args: Args): Answer {
  if (work.ws.mode !== 'online') throw new Refused('Pages are shared once LiferOS is online. On this computer every profile already has every page.');
  const doc = pageOf(work, args.id);
  if (pageAccess(doc, work.personId, work.ws.mode) !== 'owner') throw new Refused(`“${doc.title || 'Untitled'}” isn’t ${work.who}’s, so only its owner can share it.`);
  const target = personNamed(work, args.person);
  const role = String(args.role ?? '');
  if (!['viewer', 'editor', 'none'].includes(role)) throw new Refused('role is viewer, editor or none.');
  const details = { pageId: doc.id, personId: target.id, role };
  const title = doc.title || 'Untitled';
  if (outwardOf(work) === 'never') throw new Refused('This connection doesn’t share pages.');
  if (outwardOf(work) === 'ask') {
    return role === 'none'
      ? askFirst(work, 'share_page', target.name, `${target.name} no longer sees “${title}”.`, details, `wants to stop sharing the page “${title}” with ${firstName(target.name)}`)
      : askFirst(work, 'share_page', target.name, `${target.name} ${role === 'editor' ? 'can edit' : 'can view'} “${title}”.`, details, `wants to share the page “${title}” with ${firstName(target.name)}`);
  }
  const said = sharePageNow(work.personId, details);
  return { result: { done: true, message: said }, summary: said };
}

// ---- Notebooks -----------------------------------------------------------------------------------------

function notebookOf(work: Work, id: unknown): Notebook {
  const notebook = work.ws.notebooks().find((n) => n.id === clean(id, 160));
  if (!notebook) throw new Refused('There’s no notebook with that id. pages_list_notebooks gives them.');
  return notebook;
}

function listNotebooks(work: Work): Answer {
  const docs = work.ws.documents();
  const notebooks = orderedNotebooks(work.ws.notebooks(), work.personId).map((n) => ({
    id: n.id,
    name: n.name,
    icon: n.icon,
    pages: docs.filter((d) => d.notebookId === n.id).length,
    ...((n.chapters ?? []).length ? { chapters: n.chapters!.map((c) => ({ id: c.id, name: c.name, pages: docs.filter((d) => d.notebookId === n.id && d.chapterId === c.id).length })) } : {}),
    ...(pageAccess(n, work.personId, work.ws.mode) !== 'owner' ? { sharedBy: nameOf(work, n.ownerId) ?? 'someone' } : {}),
  }));
  const unfiled = docs.filter((d) => !d.notebookId || !notebooks.some((n) => n.id === d.notebookId)).length;
  return { result: { notebooks, unfiledPages: unfiled }, summary: `Listed ${notebooks.length} notebook${notebooks.length === 1 ? '' : 's'}` };
}

function createNotebook(work: Work, args: Args): Answer {
  const name = clean(args.name, 120);
  if (!name) throw new Refused('A notebook needs a name.');
  const notebook: Notebook = { id: tinyId('nb'), name, icon: clean(args.icon, 8) || '📓' };
  work.ws.addNotebook(notebook);
  return { result: { created: true, notebook: { id: notebook.id, name, icon: notebook.icon } }, summary: `Created the notebook ${name}` };
}

function updateNotebook(work: Work, args: Args): Answer {
  const notebook = notebookOf(work, args.id);
  if (pageAccess(notebook, work.personId, work.ws.mode) === 'viewer') throw new Refused(`“${notebook.name}” was shared with ${work.who} to view only.`);
  const patch: Partial<Omit<Notebook, 'id'>> = {};
  if (args.name !== undefined) {
    const name = clean(args.name, 120);
    if (!name) throw new Refused('A notebook’s name can’t be empty.');
    patch.name = name;
  }
  if (args.icon !== undefined) patch.icon = clean(args.icon, 8) || notebook.icon;
  if (args.addChapters !== undefined || args.renameChapter !== undefined || args.removeChapters !== undefined) {
    let chapters = [...(notebook.chapters ?? [])];
    for (const name of Array.isArray(args.addChapters) ? args.addChapters : []) {
      const named = clean(name, 120);
      if (named && !findChapter({ ...notebook, chapters }, named)) chapters.push(newChapter(named));
    }
    if (args.renameChapter !== undefined) {
      const { chapter, name } = (args.renameChapter ?? {}) as { chapter?: unknown; name?: unknown };
      const found = findChapter({ ...notebook, chapters }, clean(chapter, 160));
      const named = clean(name, 120);
      if (!found) throw new Refused(`“${notebook.name}” has no chapter “${clean(chapter, 80)}”. pages_list_notebooks shows its chapters.`);
      if (!named) throw new Refused('A chapter’s name can’t be empty.');
      chapters = chapters.map((c) => (c.id === found.id ? { ...c, name: named } : c));
    }
    const gone = new Set<string>();
    for (const wanted of Array.isArray(args.removeChapters) ? args.removeChapters : []) {
      const found = findChapter({ ...notebook, chapters }, clean(wanted, 160));
      if (!found) throw new Refused(`“${notebook.name}” has no chapter “${clean(wanted, 80)}”. pages_list_notebooks shows its chapters.`);
      gone.add(found.id);
    }
    chapters = chapters.filter((c) => !gone.has(c.id));
    patch.chapters = chapters;
    // The pages of a chapter that goes stay in the notebook, outside any chapter.
    for (const doc of work.ws.documents()) if (doc.notebookId === notebook.id && doc.chapterId && gone.has(doc.chapterId)) work.ws.updateDoc(doc.id, { chapterId: undefined });
  }
  if (!Object.keys(patch).length) throw new Refused('Nothing to change.');
  work.ws.updateNotebook(notebook.id, patch);
  return { result: { changed: true, notebook: { ...notebook, ...patch } }, summary: `Changed the notebook ${patch.name ?? notebook.name}` };
}

function deleteNotebook(work: Work, args: Args): Answer {
  const notebook = notebookOf(work, args.id);
  if (pageAccess(notebook, work.personId, work.ws.mode) !== 'owner') throw new Refused(`“${notebook.name}” is ${nameOf(work, notebook.ownerId) ?? 'someone else'}’s, so only they can delete it.`);
  const pages = work.ws.documents().filter((d) => d.notebookId === notebook.id).length;
  work.ws.deleteNotebook(notebook.id);
  return { result: { deleted: true, id: notebook.id, pagesMovedToUnfiled: pages }, summary: `Deleted the notebook ${notebook.name}` };
}

// ---- Boards --------------------------------------------------------------------------------------------

const ENERGY: KanbanCard['energy'][] = ['high-voltage', 'coffee', 'snack'];
const PRIORITIES: NonNullable<KanbanCard['priorityLabel']>[] = ['high', 'medium', 'low'];

function boardOf(work: Work, id: unknown): KanbanBoardData {
  const board = boardsFor(work.personId).find((b) => b.id === clean(id, 160));
  if (!board) throw new Refused('There’s no board with that id that the person can see. pages_list_boards gives them.');
  return board;
}

function cardOf(board: KanbanBoardData, id: unknown): KanbanCard {
  const card = board.cards.find((c) => c.id === clean(id, 160));
  if (!card) throw new Refused(board.archivedCards.some((c) => c.id === clean(id, 160)) ? 'That card is in the board’s archive: pages_restore_card brings it back.' : `“${board.title}” has no card with that id. pages_get_board lists them.`);
  return card;
}

function columnOf(board: KanbanBoardData, wanted: unknown): ColumnConfig {
  const w = norm(clean(wanted, 120));
  const column = board.columns.find((c) => norm(c.id) === w) ?? board.columns.find((c) => norm(c.title) === w) ?? board.columns.find((c) => w && norm(c.title).startsWith(w));
  if (!column) throw new Refused(`“${board.title}” has no column “${clean(wanted, 60)}”. Its columns: ${board.columns.map((c) => c.title).join(', ')}.`);
  return column;
}

/** The person as a board knows people. */
function personPartner(ws: WorkspaceBridge, personId: PersonId, role: PartnerRole = 'admin'): Partner {
  const me = ws.people.find((p) => p.id === personId);
  return me ? partnerFromUser(me, role) : { id: personId, username: personId, name: 'You', role, avatar: '•', color: 'indigo' };
}

/** Who's on a board, with names as LiferOS has them now. */
function partnersOf(work: Work, board: KanbanBoardData): Partner[] {
  return board.collaborators.map((c) => {
    const live = work.ws.people.find((p) => p.id === c.id);
    return live ? partnerFromUser(live, c.role) : c;
  });
}

const partnerName = (partners: Partner[], id: string) => partners.find((p) => p.id === id)?.name ?? 'someone';
const assigneesOf = (card: KanbanCard) => card.assigneeIds ?? (card.assigneeId ? [card.assigneeId] : []);

function assigneesFrom(work: Work, board: KanbanBoardData, partners: Partner[], value: unknown): string[] {
  if (!Array.isArray(value)) throw new Refused('assignees is a list: "me" or names of people on the board.');
  const ids = (value as unknown[]).map((given) => {
    const wanted = norm(clean(given, 120));
    if (!wanted || wanted === 'me' || wanted === norm(work.personId)) return work.personId;
    const found = partners.find((p) => p.id === clean(given, 120) || norm(p.name) === wanted || norm(firstName(p.name)) === wanted) ?? partners.find((p) => norm(p.name).startsWith(wanted));
    if (!found) throw new Refused(`${clean(given, 60)} isn’t on “${board.title}”. People on it: ${partners.map((p) => p.name).join(', ')}. (pages_share_board puts someone on it.)`);
    return found.id;
  });
  return [...new Set(ids)];
}

function linkType(url: string): ReferenceLink['type'] {
  if (/figma\.com/i.test(url)) return 'figma';
  if (/github\.com/i.test(url)) return 'github';
  if (/\.(png|jpe?g|gif|webp|avif)(\?|#|$)/i.test(url)) return 'image';
  if (/docs\.google|notion\.so|dropbox|onedrive|sharepoint|\.pdf(\?|#|$)/i.test(url)) return 'doc';
  return 'general';
}

function linksFrom(value: unknown): ReferenceLink[] {
  if (!Array.isArray(value)) throw new Refused('links are a list of {"title": …, "url": "https://…"}.');
  return (value as { title?: unknown; url?: unknown }[]).map((l) => {
    const url = clean(l?.url, 2000);
    if (!/^https?:\/\/\S+$/i.test(url)) throw new Refused(`“${url.slice(0, 80)}” isn’t a web address (https://…).`);
    return { id: tinyId('link'), title: clean(l?.title, 200) || url, url, type: linkType(url) };
  });
}

const checklistFrom = (value: unknown, prefix: string) => {
  if (!Array.isArray(value)) throw new Refused('Give a list of texts.');
  return (value as unknown[]).map((t) => clean(t, 500)).filter(Boolean).map((text) => ({ id: tinyId(prefix), text, completed: false }));
};

/** Items of a card's list (subtasks, checks, links) by id or exact text. */
function pick<T extends { id: string }>(list: T[], keys: unknown, textOf: (item: T) => string, what: string, card: KanbanCard): T[] {
  if (!Array.isArray(keys)) throw new Refused(`Give a list of ${what}s, by id or text.`);
  return (keys as unknown[]).map((key) => {
    const k = clean(key, 2000);
    const found = list.find((item) => item.id === k) ?? list.find((item) => norm(textOf(item).trim()) === norm(k));
    if (!found) throw new Refused(`“${card.title}” has no ${what} “${k.slice(0, 80)}”. pages_get_card lists them.`);
    return found;
  });
}

const withTags = (tags: string[], more: string[] | undefined) => [...tags, ...(more ?? []).filter((t) => !tags.includes(t))];
const day16 = (iso: string | undefined) => (iso ? iso.slice(0, 16).replace('T', ' ') : undefined);

function cardLine(card: KanbanCard, partners: Partner[]) {
  const ids = assigneesOf(card);
  const done = (card.subtasks ?? []).filter((s) => s.completed).length;
  return {
    id: card.id,
    title: card.title,
    ...(card.categoryTags?.length ? { tags: card.categoryTags } : {}),
    ...(ids.length ? { for: ids.map((id) => partnerName(partners, id)) } : {}),
    ...(card.dueDate ? { due: card.dueTime ? `${card.dueDate} ${card.dueTime}` : card.dueDate } : {}),
    ...(card.priorityLabel && card.priorityLabel !== 'medium' ? { priority: card.priorityLabel } : {}),
    ...(card.subtasks?.length ? { subtasks: `${done} of ${card.subtasks.length} done` } : {}),
    ...(card.comments?.length ? { comments: card.comments.length } : {}),
  };
}

function activityLine(board: KanbanBoardData, a: KanbanBoardData['activities'][number]) {
  const column = (id?: string) => board.columns.find((c) => c.id === id)?.title ?? id ?? '';
  const what = a.action === 'move' && a.fromColumn && a.toColumn ? `moved “${a.cardTitle}” from ${column(a.fromColumn)} to ${column(a.toColumn)}` : a.details || `${a.action}${a.cardTitle ? ` “${a.cardTitle}”` : ''}`;
  return { at: day16(a.timestamp), who: a.partnerName, what };
}

function listBoards(work: Work): Answer {
  const boards = boardsFor(work.personId).map((b) => {
    const partners = partnersOf(work, b);
    return {
      id: b.id,
      title: b.title,
      ...(b.subtitle ? { subtitle: b.subtitle } : {}),
      owner: b.ownerId === work.personId ? work.who : partnerName(partners, b.ownerId),
      ...(b.isShared ? { people: partners.map((p) => p.name) } : { private: true }),
      columns: b.columns.map((c) => ({ title: c.title, cards: b.cards.filter((card) => card.columnId === c.id).length })),
      changed: b.updatedAt?.slice(0, 10),
    };
  });
  return {
    result: { boards, ...(boards.length ? {} : { note: 'No boards yet: the person gets their first ones when they open Boards, or pages_create_board makes one.' }) },
    summary: `Listed ${boards.length} board${boards.length === 1 ? '' : 's'}`,
  };
}

function getBoard(work: Work, args: Args): Answer {
  const board = boardOf(work, args.id);
  const partners = partnersOf(work, board);
  const howMany = Math.min(80, Math.max(0, args.activity === undefined ? 10 : Number(args.activity) || 0));
  const role = board.ownerId === work.personId ? 'owner' : board.collaborators.find((c) => c.id === work.personId)?.role === 'admin' ? 'admin' : 'editor';
  return {
    result: {
      id: board.id,
      title: board.title,
      ...(board.subtitle ? { subtitle: board.subtitle } : {}),
      yourRole: role,
      people: board.isShared ? partners.map((p) => ({ name: p.name, role: p.id === board.ownerId ? 'owner' : p.role === 'admin' ? 'admin' : 'editor' })) : [{ name: work.who, role: 'owner' }],
      columns: board.columns.map((c) => ({
        id: c.id,
        title: c.title,
        ...(c.emoji ? { emoji: c.emoji } : {}),
        ...(c.description ? { description: c.description } : {}),
        ...(c.wipLimit ? { limit: c.wipLimit } : {}),
        ...(c.requiresReadyCheck ? { needsReadyCheck: true } : {}),
        cards: board.cards
          .filter((card) => card.columnId === c.id)
          .sort((a, b) => a.order - b.order)
          .map((card) => cardLine(card, partners)),
      })),
      tags: board.availableTags,
      activity: board.activities.slice(0, howMany).map((a) => activityLine(board, a)),
      ...(args.archived ? { archived: board.archivedCards.map((c) => ({ id: c.id, title: c.title, archived: c.archivedAt.slice(0, 10), from: board.columns.find((col) => col.id === c.originalColumnId)?.title ?? c.originalColumnId })) } : {}),
    },
    summary: `Read the board ${board.title}`,
  };
}

function getCard(work: Work, args: Args): Answer {
  const board = boardOf(work, args.boardId);
  const card = cardOf(board, args.cardId);
  const partners = partnersOf(work, board);
  return {
    result: {
      ...cardLine(card, partners),
      column: board.columns.find((c) => c.id === card.columnId)?.title ?? card.columnId,
      ...(card.notes ? { notes: card.notes.slice(0, 20_000) } : {}),
      energy: card.energy,
      priority: card.priorityLabel ?? 'medium',
      ...(card.reminder && card.reminder !== 'none' ? { reminder: card.reminder } : {}),
      subtasks: (card.subtasks ?? []).map((s) => ({ id: s.id, text: s.text, done: s.completed })),
      readyChecks: (card.definitionOfReady ?? []).map((r) => ({ id: r.id, text: r.text, done: r.completed })),
      // Pictures dropped on a card are kept in the board itself: named, not sent.
      links: (card.referenceLinks ?? []).map((l) => (l.url.startsWith('data:') ? { id: l.id, title: l.title, kept: 'a file kept on the card' } : { id: l.id, title: l.title, url: l.url })),
      ...(card.coverImage ? { cover: card.coverImage.startsWith('data:') ? 'a picture kept on the card' : card.coverImage } : {}),
      comments: (card.comments ?? []).map((c) => ({ id: c.id, by: c.authorName, text: c.text, at: day16(c.createdAt) })),
      created: day16(card.createdAt),
      inColumnSince: day16(card.movedToColumnAt),
      activity: board.activities
        .filter((a) => a.cardId === card.id)
        .slice(0, 20)
        .map((a) => activityLine(board, a)),
    },
    summary: `Read the card ${card.title}`,
  };
}

function createCard(work: Work, args: Args): Answer {
  const board = boardOf(work, args.boardId);
  const title = clean(args.title, 300);
  if (!title) throw new Refused('A card needs a title.');
  const column = args.column !== undefined ? columnOf(board, args.column) : board.columns[0];
  if (!column) throw new Refused(`“${board.title}” has no columns.`);
  const partners = partnersOf(work, board);
  const ids = args.assignees !== undefined ? assigneesFrom(work, board, partners, args.assignees) : [];
  const due = args.dueDate ? validDay(args.dueDate) : undefined;
  if (args.dueDate && !due) throw new Refused('dueDate is a date written YYYY-MM-DD.');
  const time = clean(args.dueTime, 5);
  if (time && !/^\d{2}:\d{2}$/.test(time)) throw new Refused('dueTime is written HH:mm.');
  if (args.energy !== undefined && !ENERGY.includes(args.energy as KanbanCard['energy'])) throw new Refused('energy is high-voltage, coffee or snack.');
  if (args.priority !== undefined && !PRIORITIES.includes(args.priority as 'high')) throw new Refused('priority is high, medium or low.');
  const now = nowIso();
  const card: KanbanCard = {
    id: newCardId(),
    title,
    columnId: column.id,
    order: board.cards.filter((c) => c.columnId === column.id).length,
    energy: (args.energy as KanbanCard['energy']) ?? 'coffee',
    categoryTags: tagsFrom(args.tags),
    subtasks: args.subtasks !== undefined ? checklistFrom(args.subtasks, 'st') : [],
    definitionOfReady: args.readyChecks !== undefined ? checklistFrom(args.readyChecks, 'dor') : [],
    referenceLinks: args.links !== undefined ? linksFrom(args.links) : [],
    notes: clean(args.notes, 20_000),
    createdAt: now,
    movedToColumnAt: now,
    priorityLabel: (args.priority as KanbanCard['priorityLabel']) ?? 'medium',
    ...(due ? { dueDate: due, ...(time ? { dueTime: time } : {}) } : {}),
    ...(ids.length ? { assigneeId: ids[0], assigneeIds: ids } : { assigneeIds: [] }),
  };
  const who = ids.length ? ids.map((id) => partnerName(partners, id)).join(' & ') : 'Unassigned';
  const saved = changeBoard(board.id, work.actor, (b, log) => {
    log({ cardId: card.id, cardTitle: card.title, action: 'create', toColumn: card.columnId, details: `Created card "${card.title}" (${who})` });
    if (ids.length) log({ cardId: card.id, cardTitle: card.title, action: 'assignee', details: `Assigned card to ${who}` });
    return { ...b, availableTags: withTags(b.availableTags, card.categoryTags), cards: [...b.cards.filter((c) => c.id !== card.id), card] };
  });
  if (!saved) throw new Refused('The board isn’t there any more.');
  return { result: { created: true, card: { ...cardLine(card, partners), column: column.title }, ...overLimit(saved, column) }, summary: `Added the card ${title} to ${board.title} (${column.title})` };
}

/** A note when a column now holds more cards than its limit (the board shows it the same way). */
function overLimit(board: KanbanBoardData, column: ColumnConfig) {
  const count = board.cards.filter((c) => c.columnId === column.id).length;
  return column.wipLimit && count > column.wipLimit ? { note: `“${column.title}” now holds ${count} cards, over its limit of ${column.wipLimit}.` } : {};
}

function updateCard(work: Work, args: Args): Answer {
  const board = boardOf(work, args.boardId);
  const existing = cardOf(board, args.cardId);
  const partners = partnersOf(work, board);
  const updates: Partial<KanbanCard> & { clearDueDate?: boolean } = {};
  if (args.title !== undefined) {
    const title = clean(args.title, 300);
    if (!title) throw new Refused('A card’s title can’t be empty.');
    updates.title = title;
  }
  if (args.notes !== undefined) updates.notes = clean(args.notes, 20_000);
  if (args.tags !== undefined) updates.categoryTags = tagsFrom(args.tags);
  if (args.assignees !== undefined) updates.assigneeIds = assigneesFrom(work, board, partners, args.assignees);
  if (args.dueDate !== undefined) {
    if (args.dueDate === '' || args.dueDate === null) updates.clearDueDate = true;
    else {
      const due = validDay(args.dueDate);
      if (!due) throw new Refused('dueDate is a date written YYYY-MM-DD, or "" to remove the deadline.');
      updates.dueDate = due;
    }
  }
  if (args.dueTime !== undefined) {
    const time = clean(args.dueTime, 5);
    if (time && !/^\d{2}:\d{2}$/.test(time)) throw new Refused('dueTime is written HH:mm.');
    updates.dueTime = time || undefined;
  }
  if (args.priority !== undefined) {
    if (!PRIORITIES.includes(args.priority as 'high')) throw new Refused('priority is high, medium or low.');
    updates.priorityLabel = args.priority as KanbanCard['priorityLabel'];
  }
  if (args.energy !== undefined) {
    if (!ENERGY.includes(args.energy as KanbanCard['energy'])) throw new Refused('energy is high-voltage, coffee or snack.');
    updates.energy = args.energy as KanbanCard['energy'];
  }
  if (args.addSubtasks !== undefined || args.doneSubtasks !== undefined || args.undoneSubtasks !== undefined || args.removeSubtasks !== undefined) {
    let subtasks = (existing.subtasks ?? []).map((s) => ({ ...s }));
    const text = (s: { text: string }) => s.text;
    if (args.doneSubtasks !== undefined) pick(subtasks, args.doneSubtasks, text, 'subtask', existing).forEach((s) => (s.completed = true));
    if (args.undoneSubtasks !== undefined) pick(subtasks, args.undoneSubtasks, text, 'subtask', existing).forEach((s) => (s.completed = false));
    if (args.removeSubtasks !== undefined) {
      const gone = new Set(pick(subtasks, args.removeSubtasks, text, 'subtask', existing).map((s) => s.id));
      subtasks = subtasks.filter((s) => !gone.has(s.id));
    }
    if (args.addSubtasks !== undefined) subtasks = [...subtasks, ...checklistFrom(args.addSubtasks, 'st')];
    updates.subtasks = subtasks;
  }
  if (args.addReadyChecks !== undefined || args.tickReadyChecks !== undefined || args.untickReadyChecks !== undefined) {
    let checks = (existing.definitionOfReady ?? []).map((r) => ({ ...r }));
    const text = (r: { text: string }) => r.text;
    if (args.tickReadyChecks !== undefined) pick(checks, args.tickReadyChecks, text, 'check', existing).forEach((r) => (r.completed = true));
    if (args.untickReadyChecks !== undefined) pick(checks, args.untickReadyChecks, text, 'check', existing).forEach((r) => (r.completed = false));
    if (args.addReadyChecks !== undefined) checks = [...checks, ...checklistFrom(args.addReadyChecks, 'dor')];
    updates.definitionOfReady = checks;
  }
  if (args.addLinks !== undefined || args.removeLinks !== undefined) {
    let links = [...(existing.referenceLinks ?? [])];
    if (args.removeLinks !== undefined) {
      const gone = new Set(pick(links, args.removeLinks, (l) => l.url, 'link', existing).map((l) => l.id));
      links = links.filter((l) => !gone.has(l.id));
    }
    if (args.addLinks !== undefined) links = [...links, ...linksFrom(args.addLinks)];
    updates.referenceLinks = links;
  }
  let target: ColumnConfig | undefined;
  if (args.column !== undefined) {
    target = columnOf(board, args.column);
    if (target.id !== existing.columnId) updates.columnId = target.id;
  }
  if (!Object.keys(updates).length) throw new Refused(target ? `“${existing.title}” is already in ${target.title}.` : 'Nothing to change.');

  // The board's vetting gate: leaving a column that needs a Definition of Ready for a later one.
  if (updates.columnId) {
    const from = board.columns.findIndex((c) => c.id === existing.columnId);
    const to = board.columns.findIndex((c) => c.id === updates.columnId);
    const checks = updates.definitionOfReady ?? existing.definitionOfReady ?? [];
    const open = checks.filter((r) => !r.completed);
    if (from !== -1 && to > from && board.columns[from]!.requiresReadyCheck && open.length) {
      throw new Refused(`“${existing.title}” can’t leave “${board.columns[from]!.title}” yet: its Definition of Ready isn’t done (${open.map((r) => r.text).join('; ')}). Tick the checks that really are done (tickReadyChecks), or leave it to ${work.who}. Nothing was changed.`);
    }
  }

  // As the board's own Save does it.
  const updated: KanbanCard = { ...existing, ...updates, id: existing.id };
  if (updates.assigneeIds) {
    updated.assigneeId = updates.assigneeIds[0] || undefined;
    if (!updates.assigneeIds.length) delete updated.assigneeId;
  }
  if (updates.clearDueDate) {
    delete updated.dueDate;
    delete updated.dueTime;
    delete updated.reminder;
  }
  delete (updated as KanbanCard & { clearDueDate?: boolean }).clearDueDate;
  const moved = Boolean(updates.columnId);
  if (moved) {
    updated.movedToColumnAt = nowIso();
    updated.order = board.cards.filter((c) => c.columnId === updates.columnId).length;
  }
  const actor = { ...personPartner(work.ws, work.personId), name: work.actorName };
  const events = createActivitiesFromCardDelta(existing, updated, updates, actor, partners);
  const saved = changeBoard(board.id, work.actor, (b, log) => {
    if (moved) log({ cardId: existing.id, cardTitle: updated.title, action: 'move', fromColumn: existing.columnId, toColumn: updated.columnId, details: `Moved card from "${existing.columnId}" to "${updated.columnId}"` });
    b.activities = [...events, ...b.activities];
    return { ...b, availableTags: withTags(b.availableTags, updated.categoryTags), cards: b.cards.map((c) => (c.id === existing.id ? updated : c)) };
  });
  if (!saved) throw new Refused('The board isn’t there any more.');
  const where = board.columns.find((c) => c.id === updated.columnId);
  return {
    result: { changed: true, card: { ...cardLine(updated, partners), column: where?.title ?? updated.columnId }, ...(moved && where ? overLimit(saved, where) : {}) },
    summary: `Changed the card ${updated.title}${moved && where ? ` (moved to ${where.title})` : ''}`,
  };
}

function archiveCard(work: Work, args: Args): Answer {
  const board = boardOf(work, args.boardId);
  const card = cardOf(board, args.cardId);
  changeBoard(board.id, work.actor, (b, log) => {
    const target = b.cards.find((c) => c.id === card.id);
    if (!target) return b;
    const archived: ArchivedCard = { ...target, archivedAt: nowIso(), archivedBy: work.personId, originalColumnId: target.columnId };
    log({ cardId: target.id, cardTitle: target.title, action: 'archive', fromColumn: target.columnId, details: `Archived project card "${target.title}" to 7-day recycle bin` });
    return { ...b, cards: b.cards.filter((c) => c.id !== target.id), archivedCards: [archived, ...b.archivedCards.filter((c) => c.id !== target.id)] };
  });
  return { result: { archived: true, id: card.id, message: 'It stays in the board’s archive for 7 days; pages_restore_card brings it back.' }, summary: `Archived the card ${card.title}` };
}

function restoreCard(work: Work, args: Args): Answer {
  const board = boardOf(work, args.boardId);
  const archived = board.archivedCards.find((c) => c.id === clean(args.cardId, 160));
  if (!archived) throw new Refused(`“${board.title}”’s archive has no card with that id (pages_get_board with archived lists it).`);
  const wanted = args.column !== undefined ? columnOf(board, args.column).id : archived.originalColumnId;
  const dest = board.columns.some((c) => c.id === wanted) ? wanted : (board.columns[0]?.id ?? 'idea');
  changeBoard(board.id, work.actor, (b, log) => {
    const card = b.archivedCards.find((c) => c.id === archived.id);
    if (!card) return b;
    const { archivedAt: _at, archivedBy: _by, originalColumnId: _from, ...rest } = card;
    const restored: KanbanCard = { ...rest, columnId: dest, order: b.cards.filter((c) => c.columnId === dest).length, movedToColumnAt: nowIso() };
    log({ cardId: card.id, cardTitle: restored.title, action: 'restore', toColumn: dest, details: `Re-generated project card "${restored.title}" back to ${dest}` });
    return { ...b, cards: [...b.cards.filter((c) => c.id !== card.id), restored], archivedCards: b.archivedCards.filter((c) => c.id !== card.id) };
  });
  const column = board.columns.find((c) => c.id === dest)?.title ?? dest;
  return { result: { restored: true, id: archived.id, column }, summary: `Brought back the card ${archived.title} (${column})` };
}

function commentCard(work: Work, args: Args): Answer {
  const board = boardOf(work, args.boardId);
  const existing = cardOf(board, args.cardId);
  const text = clean(args.text, 4000);
  if (!text) throw new Refused('The comment is empty.');
  const partners = partnersOf(work, board);
  const comment: CardComment = { id: tinyId('comment'), cardId: existing.id, authorId: work.personId, authorName: work.actorName, authorAvatar: '🤖', text, createdAt: nowIso() };
  const updates = { comments: [...(existing.comments ?? []), comment] };
  const updated: KanbanCard = { ...existing, ...updates };
  const events = createActivitiesFromCardDelta(existing, updated, updates, { ...personPartner(work.ws, work.personId), name: work.actorName }, partners);
  const saved = changeBoard(board.id, work.actor, (b) => {
    b.activities = [...events, ...b.activities];
    return { ...b, cards: b.cards.map((c) => (c.id === existing.id ? { ...c, comments: [...(c.comments ?? []), comment] } : c)) };
  });
  if (!saved) throw new Refused('The board isn’t there any more.');
  return { result: { added: true, commentId: comment.id }, summary: `Commented on the card ${existing.title}` };
}

function handoverNote(work: Work, args: Args): Answer {
  const board = boardOf(work, args.boardId);
  const text = clean(args.text, 4000);
  if (!text) throw new Refused('The note is empty.');
  changeBoard(board.id, work.actor, (b, log) => {
    log({ cardId: '', cardTitle: 'Handover note', action: 'handover', details: text });
    return b;
  });
  return { result: { added: true }, summary: `Left a handover note on ${board.title}` };
}

function columnFrom(input: { title?: unknown; emoji?: unknown; description?: unknown; wipLimit?: unknown; needsReadyCheck?: unknown }, n: number): ColumnConfig {
  const title = clean(input.title, 80);
  if (!title) throw new Refused('A column needs a title.');
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'column';
  const limit = Number(input.wipLimit);
  return {
    id: `${slug}-${Date.now().toString(36)}${n}`,
    title,
    emoji: clean(input.emoji, 8) || '📌',
    description: clean(input.description, 300),
    ...(Number.isInteger(limit) && limit > 0 ? { wipLimit: limit } : {}),
    ...(input.needsReadyCheck ? { requiresReadyCheck: true } : {}),
  };
}

function createBoardTool(work: Work, args: Args): Answer {
  const title = clean(args.title, 120);
  if (!title) throw new Refused('A board needs a title.');
  if (args.columns !== undefined && (!Array.isArray(args.columns) || !args.columns.length)) throw new Refused('columns is a list of columns, each with a title.');
  const columns = Array.isArray(args.columns) ? (args.columns as Record<string, unknown>[]).slice(0, 20).map(columnFrom) : undefined;
  const board = addBoard(personPartner(work.ws, work.personId), work.actor, { title, subtitle: clean(args.subtitle, 200), columns });
  return { result: { created: true, board: { id: board.id, title: board.title, columns: board.columns.map((c) => ({ id: c.id, title: c.title })) } }, summary: `Created the board ${board.title}` };
}

function updateBoardTool(work: Work, args: Args): Answer {
  const board = boardOf(work, args.id);
  const removing = Array.isArray(args.removeColumns) ? (args.removeColumns as { column?: unknown; moveCardsTo?: unknown }[]) : [];
  if (removing.length && !work.allows('boards.delete')) throw new Refused('This connection may not remove columns: that needs the right to delete on boards.');
  // Check everything first, so a mistake changes nothing.
  const changes = Array.isArray(args.changeColumns)
    ? (args.changeColumns as Record<string, unknown>[]).map((c) => ({ title: c.title, emoji: c.emoji, description: c.description, wipLimit: c.wipLimit, needsReadyCheck: c.needsReadyCheck, move: c.move, column: columnOf(board, c.column) }))
    : [];
  const removals = removing.map((r) => ({ column: columnOf(board, r.column), to: r.moveCardsTo !== undefined ? columnOf(board, r.moveCardsTo) : undefined }));
  const adding = Array.isArray(args.addColumns) ? (args.addColumns as Record<string, unknown>[]).slice(0, 20).map(columnFrom) : [];
  if (removals.some((r) => r.to && r.to.id === r.column.id)) throw new Refused('A column’s cards can’t move into the column being removed.');
  if (board.columns.length + adding.length - removals.length < 1) throw new Refused('A board keeps at least one column.');
  const titled = args.title !== undefined && Boolean(clean(args.title, 120));
  if (!titled && args.subtitle === undefined && !adding.length && !changes.length && !removals.length && args.addTags === undefined) throw new Refused('Nothing to change.');
  const did: string[] = [];
  changeBoard(board.id, work.actor, (b, log) => {
    let next = { ...b };
    if (titled) {
      next.title = clean(args.title, 120);
      did.push('title');
    }
    if (args.subtitle !== undefined) {
      next.subtitle = clean(args.subtitle, 200);
      did.push('subtitle');
    }
    for (const column of adding) {
      log({ cardId: '', cardTitle: '', action: 'column', details: `Added column "${column.title}"` });
      next.columns = [...next.columns, column];
      did.push(`column ${column.title} added`);
    }
    for (const change of changes) {
      const i = next.columns.findIndex((c) => c.id === change.column.id);
      if (i === -1) continue;
      const limit = change.wipLimit === undefined ? undefined : Number(change.wipLimit);
      const col: ColumnConfig = {
        ...next.columns[i]!,
        ...(change.title !== undefined && clean(change.title, 80) ? { title: clean(change.title, 80) } : {}),
        ...(change.emoji !== undefined && clean(change.emoji, 8) ? { emoji: clean(change.emoji, 8) } : {}),
        ...(change.description !== undefined ? { description: clean(change.description, 300) } : {}),
        ...(limit !== undefined ? { wipLimit: Number.isInteger(limit) && limit > 0 ? limit : undefined } : {}),
        ...(change.needsReadyCheck !== undefined ? { requiresReadyCheck: Boolean(change.needsReadyCheck) } : {}),
      };
      const columns = [...next.columns];
      columns[i] = col;
      const j = change.move === 'left' ? i - 1 : change.move === 'right' ? i + 1 : i;
      if (j !== i && j >= 0 && j < columns.length) [columns[i], columns[j]] = [columns[j]!, columns[i]!];
      next.columns = columns;
      did.push(`column ${col.title} changed`);
    }
    for (const removal of removals) {
      const remaining = next.columns.filter((c) => c.id !== removal.column.id);
      if (remaining.length === next.columns.length || !remaining.length) continue;
      const dest = removal.to && remaining.some((c) => c.id === removal.to!.id) ? removal.to.id : remaining[0]!.id;
      let moved = 0;
      const base = next.cards.filter((c) => c.columnId === dest).length;
      next.cards = next.cards.map((c) => (c.columnId === removal.column.id ? { ...c, columnId: dest, order: base + moved++, movedToColumnAt: nowIso() } : c));
      const destTitle = remaining.find((c) => c.id === dest)?.title ?? dest;
      log({ cardId: '', cardTitle: '', action: 'column', details: `Deleted column "${removal.column.title}"${moved ? ` (moved ${moved} card${moved === 1 ? '' : 's'} to "${destTitle}")` : ''}` });
      next.columns = remaining;
      did.push(`column ${removal.column.title} removed`);
    }
    if (args.addTags !== undefined) {
      next = { ...next, availableTags: withTags(next.availableTags, tagsFrom(args.addTags)) };
      did.push('tags');
    }
    return next;
  });
  return { result: { changed: true, did }, summary: `Changed the board ${board.title}: ${did.join(', ')}` };
}

function deleteBoardTool(work: Work, args: Args): Answer {
  const board = boardOf(work, args.id);
  if (board.ownerId === work.personId) {
    removeBoard(personPartner(work.ws, work.personId), board.id);
    return { result: { deleted: true, id: board.id }, summary: `Deleted the board ${board.title}` };
  }
  // Someone else's board: online, taking it out of the list leaves it; on this computer, they come off it.
  if (work.ws.mode === 'online') removeBoard(personPartner(work.ws, work.personId), board.id);
  else
    changeBoard(board.id, work.actor, (b, log) => {
      log({ cardId: '', cardTitle: '', action: 'update', details: `${work.who} left the board` });
      return { ...b, collaborators: b.collaborators.filter((c) => c.id !== work.personId) };
    });
  return { result: { left: true, id: board.id, message: `It’s ${partnerName(partnersOf(work, board), board.ownerId)}’s: ${work.who} left it, and its owner keeps it.` }, summary: `Left the board ${board.title}` };
}

const mayShareBoard = (board: KanbanBoardData, personId: PersonId) => board.ownerId === personId || board.collaborators.some((c) => c.id === personId && c.role === 'admin');

/** Puts someone on a board, changes their role or takes them off, as Share board does (after the person's yes, when asked first). */
export function shareBoardNow(personId: PersonId, agentName: string, details: Record<string, string>): string {
  const ws = workspaceFor(personId);
  const board = boardsFor(personId).find((b) => b.id === details.boardId);
  if (!board) throw new Refused('The board isn’t there any more.');
  if (!mayShareBoard(board, personId)) throw new Refused('Only the board’s owner and its admins can share it.');
  const target = ws.people.find((p) => p.id === details.personId);
  if (!target) throw new Refused('That person isn’t in this LiferOS any more.');
  const role = details.role;
  changeBoard(board.id, { id: personId, name: actorName(ws, personId, agentName) }, (b, log) => {
    const rest = b.collaborators.filter((c) => c.id !== target.id);
    if (role !== 'editor' && role !== 'admin') {
      log({ cardId: '', cardTitle: '', action: 'update', details: `Took ${shortName(target.name)} off the board` });
      return { ...b, collaborators: rest };
    }
    log({ cardId: '', cardTitle: '', action: 'update', details: `Shared the board with ${shortName(target.name)} (${role})` });
    return { ...b, isShared: true, collaborators: [...rest, partnerFromUser(target, role)] };
  });
  return role === 'editor' || role === 'admin' ? `Put ${target.name} on “${board.title}” (${role}).` : `Took ${target.name} off “${board.title}”.`;
}

function shareBoard(work: Work, args: Args): Answer {
  const board = boardOf(work, args.id);
  if (!mayShareBoard(board, work.personId)) throw new Refused(`Only “${board.title}”’s owner and its admins can share it.`);
  const target = personNamed(work, args.person);
  if (target.id === board.ownerId) throw new Refused(`${target.name} owns “${board.title}” and always stays on it.`);
  const role = String(args.role ?? '');
  if (!['editor', 'admin', 'none'].includes(role)) throw new Refused('role is editor, admin or none.');
  if (role === 'none' && !board.collaborators.some((c) => c.id === target.id)) throw new Refused(`${target.name} isn’t on “${board.title}”.`);
  const details = { boardId: board.id, personId: target.id, role };
  if (outwardOf(work) === 'never') throw new Refused('This connection doesn’t share boards.');
  if (outwardOf(work) === 'ask') {
    return role === 'none'
      ? askFirst(work, 'share_board', target.name, `${target.name} comes off “${board.title}”.`, details, `wants to take ${firstName(target.name)} off the board “${board.title}”`)
      : askFirst(work, 'share_board', target.name, `${target.name} works on “${board.title}”${role === 'admin' ? ' and can share it' : ''}.`, details, `wants to share the board “${board.title}” with ${firstName(target.name)}`);
  }
  const said = shareBoardNow(work.personId, work.job.agent.name, details);
  return { result: { done: true, message: said }, summary: said };
}

// ---- The tools, by name ---------------------------------------------------------------------------------

const HANDLERS: Record<string, (work: Work, args: Args) => Answer> = {
  pages_list_pages: listPages,
  pages_get_page: getPage,
  pages_create_page: createPage,
  pages_update_page: updatePage,
  pages_set_cells: setCells,
  pages_set_slides: setSlides,
  pages_add_comment: addPageComment,
  pages_reply_to_comment: replyToPageComment,
  pages_resolve_comment: resolvePageComment,
  pages_delete_page: deletePage,
  pages_share_page: sharePage,
  pages_list_notebooks: listNotebooks,
  pages_create_notebook: createNotebook,
  pages_update_notebook: updateNotebook,
  pages_delete_notebook: deleteNotebook,
  pages_list_boards: listBoards,
  pages_get_board: getBoard,
  pages_get_card: getCard,
  pages_create_card: createCard,
  pages_update_card: updateCard,
  pages_archive_card: archiveCard,
  pages_restore_card: restoreCard,
  pages_comment_card: commentCard,
  pages_add_handover_note: handoverNote,
  pages_create_board: createBoardTool,
  pages_update_board: updateBoardTool,
  pages_delete_board: deleteBoardTool,
  pages_share_board: shareBoard,
};

/** Runs one of Pages & boards' tools (its rights are checked by the caller, mayUse, and again here per action). */
export function runPagesTool(personId: PersonId, people: People, job: ConnectorJob): Answer {
  const handler = HANDLERS[job.tool];
  if (!handler) throw new Refused(`LiferOS doesn’t know ${job.tool}.`);
  return handler(new Work(personId, people, job), job.args ?? {});
}
