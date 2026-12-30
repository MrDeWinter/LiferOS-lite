import type { DocumentNote, PersonId } from '../../types';
import type { ArchivedCard, CardComment, ColumnConfig, KanbanBoardData, KanbanCard, Partner, ReferenceLink } from '../../types/kanban';
import { workspaceBridge, type WorkspaceBridge } from '../workspaceBridge';
import { pageAccess } from '../pageAccess';
import { createNewDocument } from '../documents';
import { chapterOf, orderedNotebooks } from '../notebooks';
import { cellId, evaluateSheet } from '../spreadsheet';
import { addBoard, boardsFor, changeBoard, createActivitiesFromCardDelta } from '../kanbanStore';
import { imageToDataUrl } from '../images';
import { partnerFromUser } from '../kanbanPartners';
import { htmlToMarkdown, markdownToHtml, picturesIn, plainText } from '../connector/markdown';
import { keepComments } from '../connector/pages';
import { textHash } from './temple';
import type { CompanionJob } from './answers';

/**
 * The Workspace on LiferCompanion: pages and notebooks, and boards, as the person sees them, with the same steps as
 * their own buttons (the Workspace bridge App registers in every window, and the board store with its rules: the
 * Definition of Ready gate, activity, other windows shown the change). Pages travel as Markdown (src/lib/connector
 * /markdown.ts, as AI connections read them); a picture kept in a page reads as `![…](picture:1)` and is never sent.
 * What the phone changes is the person's own: boards and comments name them, not an agent.
 *
 * Every change can be sent twice without happening twice (a phone that couldn't reach LiferOS sends what it kept when
 * it can): what's new carries the phone's own id for it, ticks set a state, and a page is rewritten only when it's
 * still the text the phone started from (otherwise the phone is shown both).
 *
 * Pictures and files come from the phone's share sheet and its camera roll: pictures go into pages (shrunk as a
 * dropped picture is) and onto cards; other files only onto cards, at most 1 MB each, as a card's own Add file takes
 * them (they travel inside the board). The phone asks for a page's or a card's pictures and files one at a time.
 */

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
const nowIso = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const MAX_PAGE = 300_000;
const MAX_VERSIONS = 20;

/** The person's Workspace in this window, once App has opened it (a moment after the window opens). */
async function workspace(personId: PersonId): Promise<WorkspaceBridge> {
  for (let waited = 0; waited < 5000; waited += 100) {
    const ws = workspaceBridge();
    if (ws && ws.personId === personId) return ws;
    await wait(100);
  }
  throw new Error('Your Workspace is still opening. Try again in a moment.');
}

// ---- Changes already made (by the phone's own id for them) ---------------------------------------

const appliedKey = (personId: string) => `liferos.companion.applied.${personId}`;

/** Whether a change with this id was made already; marks it made. Kept in this browser, the last 400. */
export function firstTime(personId: string, opId: unknown): boolean {
  const id = text(opId, 80);
  if (!id) return true;
  let list: string[] = [];
  try {
    list = JSON.parse(localStorage.getItem(appliedKey(personId)) ?? '[]');
  } catch {
    list = [];
  }
  if (list.includes(id)) return false;
  try {
    localStorage.setItem(appliedKey(personId), JSON.stringify([...list, id].slice(-400)));
  } catch {
    // Without storage, a change sent twice may happen twice.
  }
  return true;
}

const safeId = (v: unknown) => text(v, 60).replace(/[^A-Za-z0-9_-]/g, '');

// ---- Pictures and files ------------------------------------------------------------------------------

/** A card keeps files up to this size (CardModal's MAX_CARD_FILE_BYTES). */
const MAX_CARD_FILE = 1024 * 1024;
/** Pictures a page or a card shows as pictures; anything else is a file. */
const PICTURE_TYPE = /^image\/(jpeg|png|webp|gif)$/;
/** What the phone is sent of a picture: shrunk again when it's bigger than this. */
const PHONE_PICTURE = 700_000;

interface SentFile {
  name: string;
  type: string;
  /** Base64. */
  data: string;
}

function filesFrom(v: unknown): SentFile[] {
  if (!Array.isArray(v)) return [];
  return v
    .slice(0, 10)
    .map((f: Record<string, unknown> | null) => ({ name: text(f?.name, 200).trim() || 'file', type: text(f?.type, 100).toLowerCase(), data: text(f?.data, 8_000_000) }))
    .filter((f) => f.data);
}

const isPicture = (f: SentFile) => PICTURE_TYPE.test(f.type);
const sizeOf = (f: SentFile) => Math.floor((f.data.length * 3) / 4);
const fileSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const escapeAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function bytesOf(data: string): Uint8Array<ArrayBuffer> {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** A picture from the phone as it's kept: a data URL, shrunk as a picture dropped on the computer is. */
const pictureUrl = (f: SentFile) => imageToDataUrl(new File([bytesOf(f.data)], f.name, { type: f.type }));

/** Pictures as they go at the end of a page; anything else is refused before the page changes. */
async function picturesHtml(files: SentFile[]): Promise<string> {
  const other = files.find((f) => !isPicture(f));
  if (other) throw new Error(`“${other.name}” isn’t a picture. A page keeps pictures; put other files on a card.`);
  const html: string[] = [];
  for (const f of files) html.push(`<img src="${await pictureUrl(f)}" alt="${escapeAttr(f.name)}">`);
  return html.join('');
}

/** Pictures and files as a card's links (pictures shrunk, other files at most 1 MB each). */
async function cardFiles(files: SentFile[]): Promise<ReferenceLink[]> {
  const big = files.find((f) => !isPicture(f) && sizeOf(f) > MAX_CARD_FILE);
  if (big) throw new Error(`“${big.name}” is ${fileSize(sizeOf(big))}. A card keeps files up to 1 MB; for bigger ones, add a link to where it’s kept.`);
  const links: ReferenceLink[] = [];
  for (const [i, f] of files.entries()) {
    const id = `link-${Date.now().toString(36)}${i}`;
    links.push(isPicture(f) ? { id, title: f.name, url: await pictureUrl(f), type: 'image' } : { id, title: f.name, url: `data:${f.type || 'application/octet-stream'};base64,${f.data}`, type: 'doc' });
  }
  return links;
}

/** How big a picture or file kept as a data URL is. */
function keptSize(url: string): number {
  const data = url.slice(url.indexOf(',') + 1);
  if (!/;base64,/.test(url.slice(0, url.indexOf(',') + 1))) return data.length;
  return Math.floor((data.length * 3) / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
}

/** A kept picture or file for the phone: { name, type, data } (base64), a picture shrunk again when it's big. */
async function forPhone(name: string, dataUrl: string): Promise<{ name: string; type: string; data: string }> {
  const match = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(dataUrl);
  if (!match) throw new Error('That isn’t kept here any more.');
  const type = match[1] || 'application/octet-stream';
  let data = match[2] ? match[3]! : btoa(unescape(encodeURIComponent(decodeURIComponent(match[3]!))));
  if (type.startsWith('image/') && type !== 'image/gif' && data.length > PHONE_PICTURE) {
    const smaller = await imageToDataUrl(new File([bytesOf(data)], name, { type }));
    const again = /^data:([^;,]*);base64,(.*)$/s.exec(smaller);
    if (again && again[2]!.length < data.length) return { name, type: again[1]!, data: again[2]! };
  }
  return { name, type, data };
}

// ---- Pages -------------------------------------------------------------------------------------------

const kindOf = (doc: DocumentNote) => doc.kind ?? 'doc';

function nameOf(ws: WorkspaceBridge, id: string | undefined): string | undefined {
  return id ? ws.people.find((p) => p.id === id)?.name : undefined;
}

function pageLine(ws: WorkspaceBridge, doc: DocumentNote) {
  const access = pageAccess(doc, ws.personId, ws.mode);
  // Blocks apart by a space, so a heading and the line after it don't run together.
  const words = kindOf(doc) === 'doc' ? plainText(doc.content.replace(/<\/(p|h[1-6]|li|div|blockquote|pre|td|th)>/gi, '$& ')) : '';
  return {
    id: doc.id,
    title: doc.title || 'Untitled',
    icon: doc.icon ?? '',
    kind: kindOf(doc),
    notebookId: doc.notebookId ?? null,
    // The chapter of that notebook it is in (a chapter the notebook no longer has reads as none).
    chapterId: chapterOf(doc, doc.notebookId ? ws.notebooks().find((n) => n.id === doc.notebookId) : undefined)?.id ?? null,
    updatedAt: doc.updatedAt,
    canEdit: access !== 'viewer',
    ...(access !== 'owner' ? { sharedBy: nameOf(ws, doc.ownerId) ?? 'someone' } : {}),
    excerpt: words.replace(/\s+/g, ' ').trim().slice(0, 140),
  };
}

function pageView(ws: WorkspaceBridge, doc: DocumentNote) {
  const line = pageLine(ws, doc);
  const kind = kindOf(doc);
  if (kind === 'sheet') {
    // A look at the sheet: its values as they show (formulas worked out), up to 40 rows and 8 columns.
    const cells = doc.sheetData?.cells ?? {};
    const shown = evaluateSheet(cells);
    const rows: string[][] = [];
    const total = Math.min(doc.sheetData?.rows ?? 12, 40);
    const cols = Math.min(doc.sheetData?.cols ?? 8, 8);
    for (let r = 0; r < total; r++) rows.push(Array.from({ length: cols }, (_, c) => shown[cellId(r, c)]?.display ?? cells[cellId(r, c)] ?? ''));
    while (rows.length && rows[rows.length - 1]!.every((v) => !v)) rows.pop();
    return { ...line, rows };
  }
  if (kind === 'slides') {
    const slides = (doc.slideData?.slides ?? []).map((s) => s.elements.map((e) => e.text ?? '').filter(Boolean));
    return { ...line, slides };
  }
  const markdown = htmlToMarkdown(doc.content);
  return { ...line, markdown, hash: textHash(markdown) };
}

function pageOf(ws: WorkspaceBridge, id: unknown, need: 'read' | 'edit' = 'read'): DocumentNote {
  const doc = ws.documents().find((d) => d.id === text(id, 160));
  if (!doc) throw new Error('That page isn’t in your Workspace any more.');
  if (need === 'edit' && pageAccess(doc, ws.personId, ws.mode) === 'viewer') throw new Error(`“${doc.title || 'Untitled'}” was shared with you to view only.`);
  return doc;
}

/** The page before a rewrite from the phone, in Version History. */
function withVersion(doc: DocumentNote, label: string): Partial<DocumentNote> {
  const versions = doc.versions ?? [];
  if (versions[versions.length - 1]?.content === doc.content) return {};
  return { versions: [...versions, { id: `v-${Date.now()}`, timestamp: nowIso(), content: doc.content, label }].slice(-MAX_VERSIONS) };
}

/** Ticks or unticks the page's `index`th to-do (counted down the page), as the editor's own checkbox does. */
function setTodo(html: string, index: number, done: boolean): string | null {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const item = doc.body.querySelectorAll('li[data-type="taskItem"]')[index];
  if (!item) return null;
  item.setAttribute('data-checked', String(done));
  const box = item.querySelector('input[type="checkbox"]');
  if (box) {
    if (done) box.setAttribute('checked', 'checked');
    else box.removeAttribute('checked');
  }
  return doc.body.innerHTML;
}

// ---- Boards ------------------------------------------------------------------------------------------

function boardOf(personId: string, id: unknown): KanbanBoardData {
  const board = boardsFor(personId).find((b) => b.id === text(id, 160));
  if (!board) throw new Error('That board isn’t one of yours any more.');
  return board;
}

function cardOf(board: KanbanBoardData, id: unknown): KanbanCard {
  const card = board.cards.find((c) => c.id === text(id, 160));
  if (!card) throw new Error('That card isn’t on the board any more (it may have been archived).');
  return card;
}

function partnersOf(ws: WorkspaceBridge, board: KanbanBoardData): Partner[] {
  return board.collaborators.map((c) => {
    const live = ws.people.find((p) => p.id === c.id);
    return live ? partnerFromUser(live, c.role) : c;
  });
}

/** The person as boards know them, with their own name: what they do from the phone is theirs. */
function me(ws: WorkspaceBridge): Partner {
  const p = ws.people.find((x) => x.id === ws.personId);
  return p ? partnerFromUser(p, 'admin') : { id: ws.personId, username: ws.personId, name: 'You', role: 'admin', avatar: '•', color: 'indigo' };
}

const canEditBoard = (board: KanbanBoardData, personId: string) => board.ownerId === personId || board.collaborators.find((c) => c.id === personId)?.role !== 'viewer';
const assigneesOf = (card: KanbanCard) => card.assigneeIds ?? (card.assigneeId ? [card.assigneeId] : []);

function cardLine(card: KanbanCard, partners: Partner[]) {
  const done = (card.subtasks ?? []).filter((s) => s.completed).length;
  return {
    id: card.id,
    title: card.title,
    tags: card.categoryTags ?? [],
    priority: card.priorityLabel ?? 'medium',
    energy: card.energy,
    ...(card.dueDate ? { due: card.dueDate, ...(card.dueTime ? { dueTime: card.dueTime } : {}) } : {}),
    people: assigneesOf(card).map((id) => {
      const p = partners.find((x) => x.id === id);
      return { name: p?.name ?? 'someone', avatar: p?.avatar ?? '•', color: p?.color ?? 'indigo' };
    }),
    subtasks: { done, total: (card.subtasks ?? []).length },
    comments: (card.comments ?? []).length,
    hasNotes: Boolean(card.notes?.trim()),
  };
}

function boardView(ws: WorkspaceBridge, board: KanbanBoardData) {
  const partners = partnersOf(ws, board);
  return {
    id: board.id,
    title: board.title,
    subtitle: board.subtitle ?? '',
    canEdit: canEditBoard(board, ws.personId),
    columns: board.columns.map((c) => ({
      id: c.id,
      title: c.title,
      emoji: c.emoji ?? '',
      ...(c.wipLimit ? { wipLimit: c.wipLimit } : {}),
      readyCheck: Boolean(c.requiresReadyCheck),
      cards: board.cards
        .filter((card) => card.columnId === c.id)
        .sort((a, b) => a.order - b.order)
        .map((card) => cardLine(card, partners)),
    })),
    // The board's archive: cards stay 7 days, and can be brought back.
    archived: board.archivedCards.map((c) => ({ id: c.id, title: c.title, archivedAt: c.archivedAt, from: board.columns.find((col) => col.id === c.originalColumnId)?.title ?? '' })),
  };
}

function cardView(ws: WorkspaceBridge, board: KanbanBoardData, card: KanbanCard) {
  const partners = partnersOf(ws, board);
  return {
    ...cardLine(card, partners),
    board: board.id,
    boardTitle: board.title,
    canEdit: canEditBoard(board, ws.personId),
    column: card.columnId,
    columns: board.columns.map((c) => ({ id: c.id, title: c.title, emoji: c.emoji ?? '' })),
    notes: card.notes ?? '',
    steps: (card.subtasks ?? []).map((s) => ({ id: s.id, text: s.text, done: Boolean(s.completed) })),
    ready: (card.definitionOfReady ?? []).map((r) => ({ id: r.id, text: r.text, done: Boolean(r.completed) })),
    // A picture or file kept on the card is named; the phone asks for it (card-file) when it's shown.
    links: (card.referenceLinks ?? []).map((l) =>
      l.url.startsWith('data:') ? { id: l.id, title: l.title, kind: l.type === 'image' ? 'picture' : 'file', size: keptSize(l.url) } : { id: l.id, title: l.title, url: l.url, kind: l.type === 'image' ? 'picture' : 'link' },
    ),
    thread: (card.comments ?? []).map((c) => ({ id: c.id, author: c.authorName, avatar: c.authorAvatar, text: c.text, at: c.createdAt })),
    createdAt: card.createdAt,
  };
}

/** A card changed as the board's own Save does it, with its activity, by the person. */
function saveCard(ws: WorkspaceBridge, board: KanbanBoardData, existing: KanbanCard, updates: Partial<KanbanCard>): KanbanBoardData {
  const partners = partnersOf(ws, board);
  const updated: KanbanCard = { ...existing, ...updates, id: existing.id };
  const moved = Boolean(updates.columnId && updates.columnId !== existing.columnId);
  if (moved) {
    updated.movedToColumnAt = nowIso();
    updated.order = board.cards.filter((c) => c.columnId === updates.columnId).length;
  }
  const person = me(ws);
  const events = createActivitiesFromCardDelta(existing, updated, updates, person, partners);
  const saved = changeBoard(board.id, { id: person.id, name: person.name }, (b, log) => {
    if (moved) log({ cardId: existing.id, cardTitle: updated.title, action: 'move', fromColumn: existing.columnId, toColumn: updated.columnId, details: `Moved card from "${existing.columnId}" to "${updated.columnId}"` });
    b.activities = [...events, ...b.activities];
    return { ...b, cards: b.cards.map((c) => (c.id === existing.id ? updated : c)) };
  });
  if (!saved) throw new Error('The board isn’t there any more.');
  return saved;
}

function columnOf(board: KanbanBoardData, id: unknown): ColumnConfig {
  const column = board.columns.find((c) => c.id === text(id, 160));
  if (!column) throw new Error(`“${board.title}” doesn’t have that column any more.`);
  return column;
}

function homeOf(ws: WorkspaceBridge, personId: PersonId) {
  const pages = ws
    .documents()
    .slice()
    .sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)))
    .slice(0, 300)
    .map((d) => pageLine(ws, d));
  const boards = boardsFor(personId).map((b) => ({
    id: b.id,
    title: b.title,
    subtitle: b.subtitle ?? '',
    cards: b.cards.length,
    mine: b.cards.filter((c) => assigneesOf(c).includes(personId)).length,
    columns: b.columns.map((c) => ({ title: c.title, emoji: c.emoji ?? '', cards: b.cards.filter((card) => card.columnId === c.id).length })),
    updatedAt: b.updatedAt,
    shared: b.isShared,
  }));
  return { notebooks: orderedNotebooks(ws.notebooks(), personId).map((n) => ({ id: n.id, name: n.name, icon: n.icon ?? '', chapters: (n.chapters ?? []).map((c) => ({ id: c.id, name: c.name })) })), pages, boards };
}

const pageNow = (ws: WorkspaceBridge, doc: DocumentNote) => pageView(ws, ws.documents().find((d) => d.id === doc.id) ?? doc);

/** One of the Workspace's questions or changes from the phone (undefined: not one of these). */
export async function answerWorkspace(job: CompanionJob, personId: PersonId): Promise<unknown> {
  const a = job.args;
  const ws = await workspace(personId);
  const deviceName = job.device.name || 'your phone';
  switch (job.op) {
    case 'home':
      return homeOf(ws, personId);
    case 'page':
      return { page: pageView(ws, pageOf(ws, a.id)) };
    case 'page-move': {
      // Into a notebook, or out of them (Unfiled), as the sidebar's Move to does it.
      const doc = pageOf(ws, a.id);
      if (pageAccess(doc, ws.personId, ws.mode) !== 'owner') throw new Error(`“${doc.title || 'Untitled'}” was shared with you, so it stays filed under who shared it.`);
      const wanted = text(a.notebookId, 160);
      const notebook = wanted ? ws.notebooks().find((n) => n.id === wanted) : undefined;
      const notebookId = notebook?.id;
      if (wanted && !notebookId) throw new Error('That notebook isn’t in your Workspace any more.');
      // Into one of that notebook's chapters, or none.
      const wantedChapter = text(a.chapterId, 160);
      const chapterId = wantedChapter ? notebook?.chapters?.find((c) => c.id === wantedChapter)?.id : undefined;
      if (wantedChapter && !chapterId) throw new Error('That chapter isn’t in the notebook any more.');
      if ((doc.notebookId ?? undefined) !== notebookId || (doc.chapterId ?? undefined) !== chapterId) ws.updateDoc(doc.id, { notebookId, chapterId });
      return { page: pageNow(ws, doc), ...homeOf(ws, personId) };
    }
    case 'notebook-new': {
      // Its id comes from the phone's id for it, so sending it twice makes one notebook.
      const id = `nb-phone-${safeId(a.opId) || Date.now().toString(36)}`;
      if (!ws.notebooks().some((n) => n.id === id)) {
        const name = text(a.name, 80).trim();
        if (!name) throw new Error('A notebook needs a name.');
        ws.addNotebook({ id, name, icon: text(a.icon, 16).trim() || '📓' });
      }
      return { notebook: id, ...homeOf(ws, personId) };
    }
    case 'chapter-new': {
      // A folder inside a notebook. Its id comes from the phone's id for it, so sending it twice makes one chapter.
      const notebook = ws.notebooks().find((n) => n.id === text(a.notebookId, 160));
      if (!notebook) throw new Error('That notebook isn’t in your Workspace any more.');
      if (pageAccess(notebook, ws.personId, ws.mode) === 'viewer') throw new Error(`“${notebook.name}” was shared with you to view only.`);
      const id = `ch-phone-${safeId(a.opId) || Date.now().toString(36)}`;
      if (!(notebook.chapters ?? []).some((c) => c.id === id)) {
        const name = text(a.name, 80).trim();
        if (!name) throw new Error('A chapter needs a name.');
        ws.updateNotebook(notebook.id, { chapters: [...(notebook.chapters ?? []), { id, name }] });
      }
      return { chapter: id, ...homeOf(ws, personId) };
    }
    case 'board-new': {
      const id = `board-phone-${safeId(a.opId) || Date.now().toString(36)}`;
      if (!boardsFor(personId).some((b) => b.id === id)) {
        const title = text(a.title, 120).trim();
        if (!title) throw new Error('A board needs a title.');
        addBoard(me(ws), me(ws), { id, title, subtitle: text(a.subtitle, 200).trim() });
      }
      return { board: boardView(ws, boardOf(personId, id)), ...homeOf(ws, personId) };
    }
    case 'picture': {
      // One of a page's own pictures (`picture:1`…, as its Markdown names them).
      const doc = pageOf(ws, a.id);
      const name = text(a.name, 40);
      const src = picturesIn(doc.content).get(name);
      if (!src) throw new Error('That picture isn’t on the page any more.');
      return { file: await forPhone(name, src) };
    }
    case 'page-new': {
      // Its id comes from the phone's id for it, so sending it twice makes one page.
      const id = `doc-phone-${safeId(a.opId) || Date.now().toString(36)}`;
      const there = ws.documents().find((d) => d.id === id);
      if (there) return { page: pageView(ws, there) };
      const title = text(a.title, 200).trim() || 'From my phone';
      const notebookId = text(a.notebookId, 160);
      const inNotebook = ws.notebooks().find((n) => n.id === notebookId);
      const chapterId = text(a.chapterId, 160);
      const doc = createNewDocument('doc', inNotebook ? notebookId : undefined, inNotebook?.chapters?.some((c) => c.id === chapterId) ? chapterId : undefined);
      doc.id = id;
      doc.title = title;
      doc.icon = '📱';
      doc.tags = [];
      const pictures = await picturesHtml(filesFrom(a.files));
      doc.content = `${markdownToHtml(text(a.markdown, MAX_PAGE))}${pictures}` || '<p></p>';
      ws.addDoc(doc);
      return { page: pageView(ws, ws.documents().find((d) => d.id === id) ?? doc) };
    }
    case 'page-append': {
      const doc = pageOf(ws, a.id, 'edit');
      if (kindOf(doc) !== 'doc') throw new Error('Only a document’s page can be added to from the phone.');
      const files = filesFrom(a.files);
      // Checked before it's marked done, so a refused picture can be sent again as something else.
      const pictures = await picturesHtml(files);
      if (!firstTime(personId, a.opId)) return { page: pageView(ws, doc) };
      const added = markdownToHtml(text(a.markdown, MAX_PAGE), picturesIn(doc.content));
      ws.updateDoc(doc.id, { content: `${doc.content}${added}${pictures}`, updatedAt: today() });
      return { page: pageView(ws, ws.documents().find((d) => d.id === doc.id) ?? doc) };
    }
    case 'page-todo': {
      const doc = pageOf(ws, a.id, 'edit');
      const html = setTodo(doc.content, Math.floor(Number(a.index)), a.done === true);
      if (html === null) throw new Error('That to-do isn’t on the page any more.');
      if (html !== doc.content) ws.updateDoc(doc.id, { content: html, updatedAt: today() });
      return { page: pageView(ws, ws.documents().find((d) => d.id === doc.id) ?? doc) };
    }
    case 'page-edit': {
      const doc = pageOf(ws, a.id, 'edit');
      if (kindOf(doc) !== 'doc') throw new Error('Only a document’s page can be written on the phone.');
      // Changed on the computer since the phone read it: nothing is written over; the phone is shown both.
      if (textHash(htmlToMarkdown(doc.content)) !== text(a.baseHash, 40)) return { conflict: true, page: pageView(ws, doc) };
      const html = keepComments(markdownToHtml(text(a.markdown, MAX_PAGE), picturesIn(doc.content)), doc.comments);
      if (html !== doc.content) ws.updateDoc(doc.id, { content: html, updatedAt: today(), ...withVersion(doc, `Before changes on ${deviceName}`) });
      const title = text(a.title, 200).trim();
      if (title && title !== doc.title) ws.updateDoc(doc.id, { title });
      return { page: pageView(ws, ws.documents().find((d) => d.id === doc.id) ?? doc) };
    }
    case 'board':
      return { board: boardView(ws, boardOf(personId, a.id)) };
    case 'card': {
      const board = boardOf(personId, a.board);
      return { card: cardView(ws, board, cardOf(board, a.card)) };
    }
    case 'card-new': {
      const board = boardOf(personId, a.board);
      if (!canEditBoard(board, personId)) throw new Error(`“${board.title}” was shared with you to view only.`);
      const id = `card-phone-${safeId(a.opId) || Date.now().toString(36)}`;
      if (board.cards.some((c) => c.id === id) || board.archivedCards.some((c) => c.id === id)) return { board: boardView(ws, board) };
      const title = text(a.title, 300).trim();
      if (!title) throw new Error('A card needs a title.');
      const column = a.column ? columnOf(board, a.column) : board.columns[0];
      if (!column) throw new Error(`“${board.title}” has no columns.`);
      const attached = await cardFiles(filesFrom(a.files));
      const now = nowIso();
      const card: KanbanCard = {
        id,
        title,
        columnId: column.id,
        order: board.cards.filter((c) => c.columnId === column.id).length,
        energy: 'coffee',
        categoryTags: [],
        subtasks: [],
        definitionOfReady: [],
        referenceLinks: [...(/^https?:\/\/\S+$/i.test(text(a.link, 2000)) ? [{ id: `link-${Date.now()}`, title: text(a.linkTitle, 200) || text(a.link, 2000), url: text(a.link, 2000), type: 'general' as const }] : []), ...attached],
        notes: text(a.notes, 20_000),
        createdAt: now,
        movedToColumnAt: now,
        priorityLabel: 'medium',
        assigneeIds: a.mine === true ? [personId] : [],
        ...(a.mine === true ? { assigneeId: personId } : {}),
      };
      const person = me(ws);
      const saved = changeBoard(board.id, { id: person.id, name: person.name }, (b, log) => {
        log({ cardId: card.id, cardTitle: card.title, action: 'create', toColumn: card.columnId, details: `Created card "${card.title}" (${a.mine === true ? person.name : 'Unassigned'})` });
        return { ...b, cards: [...b.cards.filter((c) => c.id !== card.id), card] };
      });
      if (!saved) throw new Error('The board isn’t there any more.');
      return { board: boardView(ws, saved) };
    }
    case 'card-move': {
      const board = boardOf(personId, a.board);
      if (!canEditBoard(board, personId)) throw new Error(`“${board.title}” was shared with you to view only.`);
      const card = cardOf(board, a.card);
      const target = columnOf(board, a.column);
      if (target.id === card.columnId) return { board: boardView(ws, board), card: cardView(ws, board, card) };
      // The board's vetting gate: leaving a column that needs its Definition of Ready for a later one.
      const from = board.columns.findIndex((c) => c.id === card.columnId);
      const to = board.columns.findIndex((c) => c.id === target.id);
      const open = (card.definitionOfReady ?? []).filter((r) => !r.completed);
      if (from !== -1 && to > from && board.columns[from]!.requiresReadyCheck && open.length) {
        throw new Error(`“${card.title}” can’t leave ${board.columns[from]!.title} yet: its Definition of Ready isn’t done (${open.map((r) => r.text).join('; ')}).`);
      }
      const saved = saveCard(ws, board, card, { columnId: target.id });
      const after = saved.cards.find((c) => c.id === card.id) ?? card;
      return { board: boardView(ws, saved), card: cardView(ws, saved, after) };
    }
    case 'card-step':
    case 'card-ready': {
      const board = boardOf(personId, a.board);
      if (!canEditBoard(board, personId)) throw new Error(`“${board.title}” was shared with you to view only.`);
      const card = cardOf(board, a.card);
      const done = a.done === true;
      const list = job.op === 'card-step' ? card.subtasks ?? [] : card.definitionOfReady ?? [];
      if (!list.some((s) => s.id === a.item)) throw new Error('That isn’t on the card any more.');
      const next = list.map((s) => (s.id === a.item ? { ...s, completed: done } : s));
      if (list.find((s) => s.id === a.item)?.completed === done) return { card: cardView(ws, board, card) };
      const saved = saveCard(ws, board, card, job.op === 'card-step' ? { subtasks: next } : { definitionOfReady: next });
      return { card: cardView(ws, saved, saved.cards.find((c) => c.id === card.id) ?? card) };
    }
    case 'card-comment': {
      const board = boardOf(personId, a.board);
      const card = cardOf(board, a.card);
      const words = text(a.text, 4000).trim();
      if (!words) throw new Error('The comment is empty.');
      if (!firstTime(personId, a.opId)) return { card: cardView(ws, board, card) };
      const person = me(ws);
      const comment: CardComment = { id: `comment-${Date.now()}`, cardId: card.id, authorId: personId, authorName: person.name, authorAvatar: person.avatar, text: words, createdAt: nowIso() };
      const saved = saveCard(ws, board, card, { comments: [...(card.comments ?? []), comment] });
      return { card: cardView(ws, saved, saved.cards.find((c) => c.id === card.id) ?? card) };
    }
    case 'card-attach': {
      // Pictures or files onto a card that's there.
      const board = boardOf(personId, a.board);
      if (!canEditBoard(board, personId)) throw new Error(`“${board.title}” was shared with you to view only.`);
      const card = cardOf(board, a.card);
      const files = filesFrom(a.files);
      if (!files.length) throw new Error('Nothing came to put on the card.');
      const attached = await cardFiles(files);
      if (!firstTime(personId, a.opId)) return { card: cardView(ws, board, card) };
      const saved = saveCard(ws, board, card, { referenceLinks: [...(card.referenceLinks ?? []), ...attached] });
      return { card: cardView(ws, saved, saved.cards.find((c) => c.id === card.id) ?? card) };
    }
    case 'card-file': {
      const board = boardOf(personId, a.board);
      const card = cardOf(board, a.card);
      const link = (card.referenceLinks ?? []).find((l) => l.id === text(a.link, 160));
      if (!link || !link.url.startsWith('data:')) throw new Error('That isn’t on the card any more.');
      return { file: await forPhone(link.title, link.url) };
    }
    case 'card-archive': {
      // Into the board's archive (7 days), as the card's own Archive does it.
      const board = boardOf(personId, a.board);
      if (!canEditBoard(board, personId)) throw new Error(`“${board.title}” was shared with you to view only.`);
      if (board.archivedCards.some((c) => c.id === text(a.card, 160)) && !board.cards.some((c) => c.id === text(a.card, 160))) return { board: boardView(ws, board), archived: true };
      const card = cardOf(board, a.card);
      const person = me(ws);
      const saved = changeBoard(board.id, { id: person.id, name: person.name }, (b, log) => {
        const target = b.cards.find((c) => c.id === card.id);
        if (!target) return b;
        const archived: ArchivedCard = { ...target, archivedAt: nowIso(), archivedBy: personId, originalColumnId: target.columnId };
        log({ cardId: target.id, cardTitle: target.title, action: 'archive', fromColumn: target.columnId, details: `Archived project card "${target.title}" to 7-day recycle bin` });
        return { ...b, cards: b.cards.filter((c) => c.id !== target.id), archivedCards: [archived, ...b.archivedCards.filter((c) => c.id !== target.id)] };
      });
      if (!saved) throw new Error('The board isn’t there any more.');
      return { board: boardView(ws, saved), archived: true };
    }
    case 'card-restore': {
      const board = boardOf(personId, a.board);
      if (!canEditBoard(board, personId)) throw new Error(`“${board.title}” was shared with you to view only.`);
      const id = text(a.card, 160);
      const archived = board.archivedCards.find((c) => c.id === id);
      if (!archived) {
        if (board.cards.some((c) => c.id === id)) return { board: boardView(ws, board) };
        throw new Error('That card isn’t in the board’s archive any more (cards stay there 7 days).');
      }
      const dest = board.columns.some((c) => c.id === archived.originalColumnId) ? archived.originalColumnId : (board.columns[0]?.id ?? archived.originalColumnId);
      const person = me(ws);
      const saved = changeBoard(board.id, { id: person.id, name: person.name }, (b, log) => {
        const card = b.archivedCards.find((c) => c.id === id);
        if (!card) return b;
        const { archivedAt: _at, archivedBy: _by, originalColumnId: _from, ...rest } = card;
        const restored: KanbanCard = { ...rest, columnId: dest, order: b.cards.filter((c) => c.columnId === dest).length, movedToColumnAt: nowIso() };
        log({ cardId: card.id, cardTitle: restored.title, action: 'restore', toColumn: dest, details: `Re-generated project card "${restored.title}" back to ${dest}` });
        return { ...b, cards: [...b.cards.filter((c) => c.id !== card.id), restored], archivedCards: b.archivedCards.filter((c) => c.id !== card.id) };
      });
      if (!saved) throw new Error('The board isn’t there any more.');
      return { board: boardView(ws, saved), column: dest };
    }
    default:
      return undefined;
  }
}

export const WORKSPACE_OPS = new Set([
  'home',
  'page',
  'page-new',
  'page-append',
  'page-todo',
  'page-edit',
  'page-move',
  'picture',
  'notebook-new',
  'chapter-new',
  'board-new',
  'board',
  'card',
  'card-new',
  'card-move',
  'card-step',
  'card-ready',
  'card-comment',
  'card-attach',
  'card-file',
  'card-archive',
  'card-restore',
]);
