// Pages & boards' tools (area `pages`, see ../areas.mjs): the Workspace's pages (documents, sheets and slides),
// their comments, notebooks, and boards with their cards. Same rules as crm.mjs: `needs` are all required, either
// `part.right` (pages, notebooks, boards) or an outward action (`sharing`).

const read = { readOnlyHint: true };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const change = { readOnlyHint: false, destructiveHint: false, idempotentHint: true };
const remove = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };
const outward = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const text = (description) => ({ type: 'string', description });
const texts = (description) => ({ type: 'array', items: { type: 'string' }, description });
// A cell's value: text, a number, true/false, or a formula starting with "=" (left open, for apps that take only one type per value).
const cell = { description: 'Text, a number, true or false, or a formula starting with "=".' };

const pageId = text('A page’s id, as pages_list_pages gives it.');
const boardId = text('A board’s id, as pages_list_boards gives it.');
const cardId = text('A card’s id, as pages_get_board gives it.');
const MARKDOWN =
  'Markdown: # headings, paragraphs, - lists (indent to nest), 1. numbered lists, - [ ] to-dos, > quotes, > [!💡] callouts, ``` code ```, | tables |, ---, **bold**, *italic*, ~~struck~~, [links](https://…) and pictures from the web as ![what it shows](https://…). Pictures already on the page show as ![…](picture:1): keep those lines where the pictures should stay. A world’s card linked in the page shows as [its words](worldcard:<worldId>/<cardId>): keep it, or link one the same way (worlds_list_cards gives the ids). A world shown live in the page is a line of its own, ![its words](worldmodule:<worldId>/<show>[/<itemId>][?type=<typeId>&size=small|medium|tall]), where show is overview, cards (type: one type only), card, map, timeline, tree, graph or story (the item is the card, map, timeline, tree or story; worlds_list and the worlds tools give the ids): keep those lines, or add one the same way.';
const SLIDES = {
  type: 'array',
  description: 'Slides, each with a title and its text (plain text; one point per line, e.g. "• First point"). A slide with only a title is a section slide.',
  items: obj({ title: { type: 'string' }, text: { type: 'string' } }),
};
const cardFields = {
  notes: text('The card’s brief and notes (plain text).'),
  tags: texts('Tags, e.g. ["Design", "Urgent"]. New tags are added to the board.'),
  assignees: texts('Who it’s for: "me", or names of people on the board (pages_get_board lists them). An empty list unassigns everyone.'),
  dueDate: text('YYYY-MM-DD, or "" to remove the deadline.'),
  dueTime: text('HH:mm, with a dueDate.'),
  priority: { type: 'string', enum: ['high', 'medium', 'low'] },
  energy: { type: 'string', enum: ['high-voltage', 'coffee', 'snack'], description: 'How much energy it takes: high-voltage (deep focus), coffee (normal), snack (quick).' },
};

export const PAGES_TOOLS = [
  // ---- Pages ----------------------------------------------------------------------------------------------
  {
    name: 'pages_list_pages',
    title: 'Pages',
    description:
      'The person’s pages in the Workspace (documents, sheets and slide decks), newest change first: id, title, kind, notebook, tags, last change, and, when it was shared with them, whose it is and whether they may change it. Finds pages by words in their title or text.',
    needs: ['pages.read'],
    annotations: read,
    inputSchema: obj({
      query: text('Words to look for in titles and text.'),
      notebookId: text('Only pages in this notebook (pages_list_notebooks), or "unfiled" for pages in none.'),
      chapter: text('Only pages in this chapter of that notebook (its id or name), or "none" for pages in no chapter.'),
      kind: { type: 'string', enum: ['doc', 'sheet', 'slides'] },
      limit: { type: 'integer', minimum: 1, maximum: 100, description: 'At most this many (25 when left out).' },
      offset: { type: 'integer', minimum: 0 },
    }),
  },
  {
    name: 'pages_get_page',
    title: 'Read a page',
    description:
      'One page whole: a document’s text as Markdown (with its comments), a sheet’s cells as rows (formulas as written, e.g. "=SUM(B2:B9)", with what they come to), or a slide deck’s slides with their text.',
    needs: ['pages.read'],
    annotations: read,
    inputSchema: obj({ id: pageId }, ['id']),
  },
  {
    name: 'pages_create_page',
    title: 'Create a page',
    description: 'Adds a page to the Workspace: a document (kind "doc", its text in Markdown), a sheet ("sheet", from rows of values) or a slide deck ("slides"). It’s the person’s, private until they share it.',
    needs: ['pages.create'],
    annotations: write,
    inputSchema: obj(
      {
        title: text('The page’s title.'),
        kind: { type: 'string', enum: ['doc', 'sheet', 'slides'], description: 'doc when left out.' },
        markdown: text(`A document’s text. ${MARKDOWN}`),
        rows: { type: 'array', items: { type: 'array', items: cell }, description: 'A sheet’s rows from A1, each a list of cell values; a value starting with "=" is a formula (SUM, AVERAGE, MIN, MAX, COUNT, + - * / ^, cells like B2 and ranges like B2:B9).' },
        slides: SLIDES,
        notebookId: text('The notebook to put it in (pages_list_notebooks).'),
        chapter: text('The chapter of that notebook to put it in (its id or name; pages_list_notebooks shows them).'),
        icon: text('An emoji for it.'),
        tags: texts('Tags, e.g. ["Draft"].'),
      },
      ['title'],
    ),
  },
  {
    name: 'pages_update_page',
    title: 'Change a page',
    description:
      'Changes a page: its title, icon, tags or notebook, and a document’s text: markdown rewrites it whole (pictures written back as ![…](picture:N) stay; comments stay where their words still are), append adds to the end, and replace makes small changes while keeping everything else as it is. Sheets: pages_set_cells; slides: pages_set_slides.',
    needs: ['pages.edit'],
    annotations: change,
    inputSchema: obj(
      {
        id: pageId,
        title: text('A new title.'),
        icon: text('An emoji.'),
        tags: texts('The page’s tags (replacing the ones it has).'),
        notebookId: text('Move it into this notebook, or "none" to take it out of its notebook.'),
        chapter: text('Move it into this chapter of its notebook (or of notebookId, when that is given too), or "none" to take it out of its chapter.'),
        markdown: text(`The document’s whole new text. ${MARKDOWN}`),
        append: text('Markdown to add at the end of the document.'),
        replace: {
          type: 'array',
          description: 'Small changes in a document: each find (words exactly as they are on the page, within one run of formatting) is replaced where it first appears.',
          items: obj({ find: { type: 'string' }, replace: { type: 'string' } }, ['find', 'replace']),
        },
      },
      ['id'],
    ),
  },
  {
    name: 'pages_set_cells',
    title: 'Fill in a sheet',
    description:
      'Writes cells of a sheet: single cells by reference ({"B2": "Rent", "C2": 950, "C9": "=SUM(C2:C8)", "D4": ""}; "" empties one), and/or rows of values starting at a cell. The sheet grows to fit. clear empties it first.',
    needs: ['pages.edit'],
    annotations: change,
    inputSchema: obj(
      {
        id: pageId,
        cells: { type: 'object', additionalProperties: cell, description: 'Values by cell reference (A1, B12…).' },
        rows: { type: 'array', items: { type: 'array', items: cell }, description: 'Rows of values, written from `at` across and down.' },
        at: text('Where rows start (A1 when left out).'),
        clear: { type: 'boolean', description: 'Empty the whole sheet first.' },
      },
      ['id'],
    ),
  },
  {
    name: 'pages_set_slides',
    title: 'Change slides',
    description:
      'Changes a slide deck: slides adds slides at the end (or replaces them all with replaceAll), change rewrites one slide’s title and/or text (by its number, from 1), remove takes slides out (by number), theme sets the look.',
    needs: ['pages.edit'],
    annotations: change,
    inputSchema: obj(
      {
        id: pageId,
        slides: SLIDES,
        replaceAll: { type: 'boolean', description: 'The slides replace every slide the deck has.' },
        change: obj({ number: { type: 'integer', minimum: 1 }, title: { type: 'string' }, text: { type: 'string' } }, ['number']),
        remove: { type: 'array', items: { type: 'integer', minimum: 1 }, description: 'Numbers of the slides to take out.' },
        theme: { type: 'string', enum: ['obsidian', 'daylight', 'sunset', 'forest'] },
      },
      ['id'],
    ),
  },
  {
    name: 'pages_add_comment',
    title: 'Comment on a document',
    description:
      'Adds a comment to a document, about some of its words (they’re highlighted, as when the person comments): about is those words exactly as they are on the page, within one run of formatting.',
    needs: ['pages.edit'],
    annotations: write,
    inputSchema: obj({ id: pageId, about: text('The words the comment is about, exactly as they are on the page.'), text: text('The comment.') }, ['id', 'about', 'text']),
  },
  {
    name: 'pages_reply_to_comment',
    title: 'Reply to a comment',
    description: 'Adds a reply to a comment on a document, under it in its thread (as when the person replies in the comment).',
    needs: ['pages.edit'],
    annotations: write,
    inputSchema: obj({ id: pageId, commentId: text('The comment’s id, from pages_get_page.'), text: text('The reply.') }, ['id', 'commentId', 'text']),
  },
  {
    name: 'pages_resolve_comment',
    title: 'Resolve a comment',
    description: 'Marks a comment on a document resolved (or open again).',
    needs: ['pages.edit'],
    annotations: change,
    inputSchema: obj({ id: pageId, commentId: text('The comment’s id, from pages_get_page.'), resolved: { type: 'boolean', description: 'false opens it again (true when left out).' } }, ['id', 'commentId']),
  },
  {
    name: 'pages_delete_page',
    title: 'Delete a page',
    description: 'Deletes one of the person’s pages. A page someone else shared with them only leaves their list (its owner keeps it).',
    needs: ['pages.delete'],
    annotations: remove,
    inputSchema: obj({ id: pageId }, ['id']),
  },
  {
    name: 'pages_share_page',
    title: 'Share a page',
    description:
      'Shares one of the person’s pages with someone in this LiferOS, to view ("viewer") or to edit ("editor"), or stops sharing it ("none"). Pages are shared once LiferOS is online (on this computer, every profile already has every page). Depending on this connection it’s done at once or first goes to the person for approval (see get_request).',
    needs: ['pages.read', 'sharing'],
    annotations: outward,
    inputSchema: obj({ id: pageId, person: text('Their name in LiferOS.'), role: { type: 'string', enum: ['viewer', 'editor', 'none'] } }, ['id', 'person', 'role']),
  },

  // ---- Notebooks ------------------------------------------------------------------------------------------
  {
    name: 'pages_list_notebooks',
    title: 'Notebooks',
    description: 'The notebooks pages are kept in, in the person’s own order: id, name, icon, how many pages each holds, and its chapters (folders inside a notebook: id, name, pages).',
    needs: ['notebooks.read'],
    annotations: read,
    inputSchema: obj({}),
  },
  {
    name: 'pages_create_notebook',
    title: 'Create a notebook',
    description: 'Adds a notebook (pages_update_page with notebookId puts pages in it).',
    needs: ['notebooks.create'],
    annotations: write,
    inputSchema: obj({ name: text('Its name.'), icon: text('An emoji.') }, ['name']),
  },
  {
    name: 'pages_update_notebook',
    title: 'Change a notebook',
    description: 'Changes a notebook’s name or icon, and its chapters (folders inside it that sort its pages): addChapters adds some, renameChapter renames one, removeChapters takes some out (their pages stay in the notebook).',
    needs: ['notebooks.edit'],
    annotations: change,
    inputSchema: obj(
      {
        id: text('The notebook’s id.'),
        name: { type: 'string' },
        icon: { type: 'string' },
        addChapters: texts('Names of chapters to add, in order, after the ones it has.'),
        renameChapter: obj({ chapter: { type: 'string', description: 'Its id or current name.' }, name: { type: 'string' } }, ['chapter', 'name']),
        removeChapters: texts('Chapters to take out (ids or names). Their pages stay in the notebook.'),
      },
      ['id'],
    ),
  },
  {
    name: 'pages_delete_notebook',
    title: 'Delete a notebook',
    description: 'Deletes a notebook. Its pages aren’t deleted: they move to Unfiled.',
    needs: ['notebooks.delete'],
    annotations: remove,
    inputSchema: obj({ id: text('The notebook’s id.') }, ['id']),
  },

  // ---- Boards ---------------------------------------------------------------------------------------------
  {
    name: 'pages_list_boards',
    title: 'Boards',
    description: 'The person’s boards (their own and ones shared with them): id, title, whose it is, who’s on it, and how many cards each column holds.',
    needs: ['boards.read'],
    annotations: read,
    inputSchema: obj({}),
  },
  {
    name: 'pages_get_board',
    title: 'Read a board',
    description:
      'One board: its columns in order (with limits and whether cards need their Definition of Ready to leave), its cards per column (id, title, tags, who, deadline, priority, subtasks done), the people on it, its tags, and its latest activity. archived adds the cards in its 7-day archive.',
    needs: ['boards.read'],
    annotations: read,
    inputSchema: obj({ id: boardId, archived: { type: 'boolean' }, activity: { type: 'integer', minimum: 0, maximum: 80, description: 'How many of the latest changes (10 when left out).' } }, ['id']),
  },
  {
    name: 'pages_get_card',
    title: 'Read a card',
    description: 'One card whole: notes, subtasks, Definition of Ready, links, comments, deadline, who it’s for, and what happened to it.',
    needs: ['boards.read'],
    annotations: read,
    inputSchema: obj({ boardId, cardId }, ['boardId', 'cardId']),
  },
  {
    name: 'pages_create_card',
    title: 'Add a card',
    description: 'Adds a card to a board, in a column (the first one when left out), as the board’s Add card does.',
    needs: ['boards.create'],
    annotations: write,
    inputSchema: obj(
      {
        boardId,
        title: text('The card’s title.'),
        column: text('The column, by its name or id.'),
        ...cardFields,
        subtasks: texts('Subtasks, in order.'),
        readyChecks: texts('Its Definition of Ready: what has to be true before work starts.'),
        links: { type: 'array', items: obj({ title: { type: 'string' }, url: { type: 'string' } }, ['url']), description: 'Reference links.' },
      },
      ['boardId', 'title'],
    ),
  },
  {
    name: 'pages_update_card',
    title: 'Change a card',
    description:
      'Changes a card: moves it to another column, renames it, changes its notes, tags, who it’s for, deadline, priority or energy, and its subtasks, Definition of Ready and links. Leaving a column that needs a Definition of Ready for a later one needs its checks ticked, as on the board.',
    needs: ['boards.edit'],
    annotations: change,
    inputSchema: obj(
      {
        boardId,
        cardId,
        title: { type: 'string' },
        column: text('Move it to this column (name or id).'),
        ...cardFields,
        addSubtasks: texts('Subtasks to add.'),
        doneSubtasks: texts('Subtasks to tick off (their ids or exact text).'),
        undoneSubtasks: texts('Subtasks to open again.'),
        removeSubtasks: texts('Subtasks to take out.'),
        addReadyChecks: texts('Definition of Ready checks to add.'),
        tickReadyChecks: texts('Checks to tick (ids or exact text).'),
        untickReadyChecks: texts('Checks to untick.'),
        addLinks: { type: 'array', items: obj({ title: { type: 'string' }, url: { type: 'string' } }, ['url']) },
        removeLinks: texts('Links to take out (their address or id).'),
      },
      ['boardId', 'cardId'],
    ),
  },
  {
    name: 'pages_archive_card',
    title: 'Archive a card',
    description: 'Moves a card to the board’s archive, where it stays 7 days (pages_restore_card brings it back), as the board’s Delete does.',
    needs: ['boards.delete'],
    annotations: remove,
    inputSchema: obj({ boardId, cardId }, ['boardId', 'cardId']),
  },
  {
    name: 'pages_restore_card',
    title: 'Restore a card',
    description: 'Brings a card back from the board’s archive, to its column (or another one).',
    needs: ['boards.edit'],
    annotations: change,
    inputSchema: obj({ boardId, cardId, column: text('The column to put it in, when not its old one.') }, ['boardId', 'cardId']),
  },
  {
    name: 'pages_comment_card',
    title: 'Comment on a card',
    description: 'Adds a comment to a card.',
    needs: ['boards.create'],
    annotations: write,
    inputSchema: obj({ boardId, cardId, text: text('The comment.') }, ['boardId', 'cardId', 'text']),
  },
  {
    name: 'pages_add_handover_note',
    title: 'Leave a handover note',
    description: 'Leaves a note on a board for whoever picks the work up next (the board’s Handover).',
    needs: ['boards.create'],
    annotations: write,
    inputSchema: obj({ boardId, text: text('The note.') }, ['boardId', 'text']),
  },
  {
    name: 'pages_create_board',
    title: 'Create a board',
    description: 'Adds a board of the person’s, with the standard columns (Idea to Done) or columns of its own. It’s private until shared.',
    needs: ['boards.create'],
    annotations: write,
    inputSchema: obj(
      {
        title: text('The board’s title.'),
        subtitle: text('A line about it.'),
        columns: { type: 'array', items: obj({ title: { type: 'string' }, emoji: { type: 'string' }, description: { type: 'string' }, wipLimit: { type: 'integer', minimum: 1 } }, ['title']), description: 'Its columns, in order, when not the standard ones.' },
      },
      ['title'],
    ),
  },
  {
    name: 'pages_update_board',
    title: 'Change a board',
    description:
      'Changes a board: its title and subtitle, its columns (add, change, move, or remove one, its cards going to another column; removing needs the right to delete), and its tags.',
    needs: ['boards.edit'],
    annotations: change,
    inputSchema: obj(
      {
        id: boardId,
        title: { type: 'string' },
        subtitle: { type: 'string' },
        addColumns: { type: 'array', items: obj({ title: { type: 'string' }, emoji: { type: 'string' }, description: { type: 'string' }, wipLimit: { type: 'integer', minimum: 1 }, needsReadyCheck: { type: 'boolean' } }, ['title']) },
        changeColumns: {
          type: 'array',
          items: obj({ column: text('The column (name or id).'), title: { type: 'string' }, emoji: { type: 'string' }, description: { type: 'string' }, wipLimit: { type: 'integer', minimum: 0, description: 'At most this many cards at a time; 0 takes the limit off.' }, needsReadyCheck: { type: 'boolean' }, move: { type: 'string', enum: ['left', 'right'] } }, ['column']),
        },
        removeColumns: { type: 'array', items: obj({ column: text('The column (name or id).'), moveCardsTo: text('Where its cards go (the first other column when left out).') }, ['column']) },
        addTags: texts('Tags to add to the board.'),
      },
      ['id'],
    ),
  },
  {
    name: 'pages_delete_board',
    title: 'Delete a board',
    description: 'Deletes one of the person’s boards with its cards. A board someone else shared with them is left instead (its owner keeps it).',
    needs: ['boards.delete'],
    annotations: remove,
    inputSchema: obj({ id: boardId }, ['id']),
  },
  {
    name: 'pages_share_board',
    title: 'Share a board',
    description:
      'Puts someone in this LiferOS on a board (editor: works on it; admin: also shares it), changes their role, or takes them off ("none"). Depending on this connection it’s done at once or first goes to the person for approval (see get_request).',
    needs: ['boards.read', 'sharing'],
    annotations: outward,
    inputSchema: obj({ id: boardId, person: text('Their name in LiferOS.'), role: { type: 'string', enum: ['editor', 'admin', 'none'] } }, ['id', 'person', 'role']),
  },
];
