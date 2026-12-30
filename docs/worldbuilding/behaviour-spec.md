# Worldbuilding: what vvd does, and what LiferOS would build

This is the clean-room record for a worldbuilding and author's studio in LiferOS. It says **what vvd does**, as its own public pages describe it, and **how LiferOS would do the same with its own parts**. vvd is a closed product: nothing here comes from its code, its app bundles, its network traffic, its artwork, its icons or its wording. LiferOS's version is written from this page.

| Source | Read on | What it gave |
|---|---|---|
| vvd's help centre, all 35 articles (`vvd.crisp.help/en/`) | 2026-11-23 | How each tool works, step by step |
| vvd's changelog (`vvd.world/whats-new`), Oct 2025 – Oct 2026 | 2026-11-23 | Every feature as it was released, with details the help centre lacks |
| Pricing, the five "compare" pages, the tools list (`/t/…`), the wiki directory | 2026-11-23 | Limits, what the export holds, what published wikis look like |

The help centre lags the changelog (it still calls Quill early access, and it doesn't document nested maps or Map Maker). Where they differ, the changelog is newer and is what's described here. **Map Maker** (Oct 2026, beta) is described publicly in one paragraph only, so §4.3 is thin on purpose.

---

## 1. The idea

Every person, place, thing, group, event or idea in a story world gets a **card**. A card is a document with a type and properties. Everything else (maps, family and org trees, timelines, canvases, the world graph, the manuscript and the published wiki) is a different way of looking at the same cards. Rename a card and its name changes on every map pin, every tree and every mention in the manuscript. Write a name in a chapter and it becomes a link to its card without any wiki syntax.

The structure: **World → tabs → tools → documents → blocks.** A world is one project. A document is anything a tool makes: a card, a map, a timeline, a canvas, a tree, a story. Documents sit in a sidebar of nested folders, and cards can hold other cards (continent → kingdom → city → tavern → innkeeper).

---

## 2. Worlds

- **A world** has a name, a description, genre tags, a portrait image, a language, and a "what it's for" setting (fiction, wikis, campaigns…) that decides which tools are offered first.
- **New world setup** asks for a genre, a name and a radio station, and starts with the genre's card types.
- **Home page** per world: the world graph behind it, a tile that reopens the last tab, recent documents, and a rotating daily message (a tip, world stats, the last station played).
- **Tabs** inside a world, each with side-by-side document panels; tabs can be pinned and remember where you were. A new tab opens on search: find anything, start a tool or reopen something recent. Open documents can be dragged into a new order, and closing one slides the others over.
- **Cmd/Ctrl+K** searches the full text of every card (showing the matching passage), jumps to any document, opens settings and runs common actions. Search ignores accents ("Cafe" finds "Café") and forgives small typos.
- **The sidebar**: nested folders with an icon and a colour that tints their contents; drag anything anywhere, nest anything in anything (but never in its own child); pin favourites; filter by type (each filter is a chip); sort by created, name or type; multi-select with Shift-click, then move, group or delete; a wide sidebar splits into two columns; avatars show which documents collaborators have open.
- **Archive**: a deleted document goes to the Archive with an instant undo (Cmd+Z also undoes archiving and closing a tab), and can be restored or deleted for good, several at a time.
- **Revision history** on every document of every tool: versions as you edit, plus daily, weekly and monthly snapshots; restore from the document header.
- **Duplicate a world** (cards, media, maps, settings), **leave** one shared with you, or **delete** it from its settings.
- **Eras**: create an era for another age of the world, switch any tab into it, give it its own theme, and keep era-specific versions of documents.
- **Themes** per world: a background image, heading and body fonts, interface colours from a single hue slider, a "grain" glass look, and light, dark or automatic. A look can be saved as a theme, and themes shared by others can be browsed by genre.
- **Accessibility**: text size up to 20% bigger, a dyslexia-friendly or Atkinson Hyperlegible reading font, and a mode that turns off blur and transparency.
- **Radio**: background music stations chosen per world. (Their own stations: not something LiferOS copies, §10.)

## 3. Cards

### 3.1 A card

- **Header**: name, **aliases** (other names that also link to it), an image, the type, and properties. The name and image stay pinned to the top while a long card scrolls.
- **Aliases are suggested**: a character's first name; "The Sword Coast" suggests "Sword Coast". Leading words like "The" and "A" are dropped, and very common words can't become aliases.
- **Image**: cropped as Card (3:4), Landscape (4:3), Square, or free (remembering the last shape), with empty transparent edges trimmed; dropped straight onto the card from a file.
- **Body**: blocks in resizable rows, side by side: text, image, image carousel (captions per slide), video, audio (waveform player), voice memo, embedded web page, Spotify / YouTube / Apple Music, table, map, timeline, tree, canvas, radar chart, stat block, character sheet. Blocks can be added above, below, left or right of another, copied between cards, and given titles. The add row shows Text, Media and the most recently used blocks.
- **Slash menu** in text: Note, Question (someone answers in place), Info box (shown on the wiki), Table. Each previews as you point at it.
- **Nesting**: cards hold other cards, maps, canvases and folders, with an expand arrow in the sidebar.
- **Create as card**: select words, pick a type, and the text becomes a new card, linked where it was written.

### 3.2 Types, properties and templates

- **Card types and subtypes** (Locations → Kingdom, City), each with an icon and its own colour; dragged into order or nested; made on the fly by typing a new name in the type picker. Deleting a type asks whether its subtypes go with it or move up.
- **New card** opens a grid of types grouped by parent, with recent cards; a folder suggests itself for a new card.
- **Properties**: text, number, date (with a day picker), select (coloured options, one or several, saved option lists reused across properties), and **reference** to cards of a type (a reference to Waterbodies also lists Lakes). Reference values show as searchable chips; typing a name adds plain text or creates a card of the right type. References draw links on the world graph.
- Properties set on a type go on every new card of it and can be **synced** onto existing cards in one click, in the type's order. Properties can be dragged into order on a card and hidden from the wiki by card or by type.
- **Templates** per type: sections and blocks (including any tool, such as a table or a map) that every new card of the type starts with, also when made from an @mention.
- **Guided templates**: on an empty character or location card, answer questions by typing or speaking, and the answers are sorted into sections ("Freeform" sorts anything written). vvd says this is AI that reorganises your words and never invents; answers are kept if you leave halfway, and Cmd+Z after creation returns to the form.

### 3.3 Linking

- **@ mention**: type @ and a name or alias (several words, misspellings forgiven) to link a card, or create one there (starting from its type's template). Two spaces close the menu. Picks always insert the card's name; linking selected text keeps the words as written.
- **Names light up**: as you type, names and aliases of existing cards become links by themselves (world setting, on by default). Plurals and possessives count ("Dragons", "Dragon's"), and it works in Chinese, Japanese and Korean text. Only the first mention of each card is highlighted; later ones stay clickable and show a dotted underline on hover.
- **Manual wins**: a link you made is never changed by auto-linking, and a name you unlink stays unlinked. "Ignore" on a highlighted name applies to every text block.
- **Name detection** (separate setting): names in your text that aren't cards yet are highlighted, and a click makes the card. vvd runs this through an outside AI service.
- **Hover preview**: a linked word shows the card's portrait and name; clicking opens the card beside your work.
- **Two kinds of connection**: a mention in text, or a card placed in a reference property. Both feed the world graph. (Relation-tree lines don't, in vvd; see §5.)
- Renaming a card keeps every mention current, however many times it's renamed.

### 3.4 Media

- One media library per world: images, GIFs, video, audio, PDFs; several uploads at once with progress and retry; 25 MB a file (larger ones offer to be compressed).
- Search by file name and **by what a picture shows** ("castle" finds IMG_4821). Sort newest, oldest or name; filter by type; a masonry full-screen view.
- Each item shows which cards use it; deleting one lists them and takes it out of them.
- Stock art by genre that can only be used inside vvd.

### 3.5 Small tools on cards

- **Voice memo**: record in any language; the transcript appears under it, with the world's names already linked.
- **Dictionary**: build a language with its own script; words with meanings and pronunciation; a word in your writing shows its definition on hover; select text to find or add a word.
- **Conversation**: a keyboard-first dialogue writer: pick a speaker, Enter for the next line, arrow keys between speakers, every speaker linked to their card.
- **Table**: rows and columns with typed columns and sorting; or **your cards as rows**, so editing a cell edits the card, with formulas, calculated properties every card of a type shows, and CSV in and out (semicolons, decimal commas, old Excel encodings).
- **Radar chart**: any number of axes, each with icon, colour, value and maximum; drag the points; save axis sets as presets.
- **3D model viewer**, **Embed** (videos, posts, any page that allows embedding, with back and forward).
- **TTRPG sheets**: D&D 5e character sheet and stat block, Daggerheart, Call of Cthulhu (§10).

## 4. Maps

### 4.1 The map

- A map is an image you bring (vvd doesn't draw maps, apart from Map Maker below) or one of its public templates. Zoom out to the whole map or in to 15×; the wheel zooms towards the pointer; maps open fitted to their pins; hold Space to pan with any tool.
- **Swap the background**: pins, labels and zones are rescaled to fit the new image.
- **Focus mode**: the map full screen with cards opening beside it.
- **Map blocks** in cards, with zoom and reset on hover, that update live as anyone edits the map.
- **Export** a map as an image.

### 4.2 What goes on it

- **Pins**: right-click to add, or drag a card from the sidebar (the pin takes the card's image, its type's colour and icon). Size, icon (from an icon library, including an 815-icon game pack) and colour in one panel. A pin always shows its card's current name. Create a card or rename the linked one from the pin's toolbar. Double-click opens its card.
- **Pin clustering**: overlapping pins merge into one marker that lists them on hover and spreads on click, in the editor, card embeds and the wiki. Small pins become dots instead of vanishing.
- **Zones** (regions): click points, click the first again to close. Add a point from the zone's menu; Shift+Delete removes a selected point. **Shared borders**: draw from an existing corner or edge and the two zones share it, so dragging moves both; corners snap to nearby zones at any zoom; Shift-drag detaches a point; Z toggles drawing. Snapping only joins zones on the same layer. Style: fill colour, pattern, opacity, and a label (font, size, colour, outline colour and thickness 1–10, rotation, dragged anywhere, resized). New zones cycle through eight colours and take the last label style. A zone can be attached to a card; a small zone can be selected by its label.
- **Text labels** with the same styling.
- **Layers**: named views; zones, pins and text are put on layers and brought forward or back.
- **Maps that lead to maps**: a pin or zone can link to another map (drag a map from the sidebar onto a map). On the wiki, readers zoom into nested maps with a breadcrumb back up.
- **Hidden from the wiki**: single pins and zones can be kept off the published map.

### 4.3 Map Maker (beta, Oct 2026)

All vvd says publicly: paint land, rivers and roads; size a map from an island to a continent; work out travel times in 2D or 3D; or upload a map image and get a 3D map back. Its promotion adds "simulate a character's journey" and changing the time of day. Old maps carry on as "Classic" maps. Nothing more is documented, so anything LiferOS builds here is its own design (§9, Stage 8).

## 5. Relation trees, the world graph, the canvas

### 5.1 Relation trees

- **Kinds**: Family, Corporate, Military, Royal court or Blank, each with its own relationship names (renameable).
- **People** are nodes: linked to a card (its name and image) or unlinked (just a name, given an image, or turned into a card).
- **Adding**: arrows on each side of a node add a related person; "Add node"; or drag between two cards, or pick someone across the tree.
- **Lines**: a relationship type (or "skip for now"), a label with an icon, solid, dashed, dotted or sketch, edited in place; lines route around cards and snap onto other lines. A **junction** on the line between two people lets children hang from the pair.
- Cards snap into line as you drag; text and freehand drawing around the tree, with rotate (snapping to 45°) and scale handles.
- Right-click: deceased or alive (a small badge).
- **Variants**: alternative versions of the same tree (past and future).
- Stays smooth with many partnerships and branches; revision history and undo; published to the wiki, where readers pan and click people to their cards.

### 5.2 The world graph

- Every card, linked by mentions and reference properties. Grouped by type around the most connected card; names fade in as you zoom; links pull neighbours along when a card moves.
- Hover enlarges a card and fades everything not connected. Double-click opens its card.
- **Pin** cards in place (kept after reload); **hide** cards (restore from a list), or hide every card without links; filter by type.
- A **connections panel**: search a card, then add, hide or remove its links; Reset puts the original links back.
- Search it from the world home, or full screen. Link opacity and thickness; settings kept per world.

### 5.3 The canvas

- An infinite board: pen and highlighter (Apple Pencil pressure, 60 fps with predictive ink; solid, dashed and sketch strokes), sticky notes, shapes, arrows (elbow, straight or curved), text with bold, italics, bullets and titles, images, frames as tinted glass, and **live cards, maps and graphs** placed on it (drag from the sidebar).
- Quick-create menu of what to add next; snapping switches; a cluster of shapes collapses into a pile; colour and opacity in one panel; tool keys V, H, D, T; Space to pan.
- Big boards stay quick: off-screen shapes are skipped, zoomed-out boards draw simpler, tiles load small images.

## 6. Timelines

- **A calendar first**: Earth, Generic (12 months of 30 days) or your own: hours per day, days per month, months per year, month names; saved as presets. Years can go negative or start at zero; **linear** time (Year Zero with BC/AD-style suffixes of your own) or **cyclical** time with **eras**, each starting at zero with its own length and suffix.
- **Ages** (spans, a bar under the years) and **events** (single moments, above the line), each with a short description, image, icon, colour and linked cards. An event can have several cards, with one starred to give its name and image, or a name of its own. Cards are dropped onto an open event or picked from a searchable list filtered by type.
- **Lanes**: events dragged between parallel lanes (press and hold on touch screens).
- Zoom from ages to hours and minutes; date precision per timeline (year, day, hour); plain scroll moves along, Ctrl/Cmd+scroll zooms.
- Embedded in cards, beside chapters, and on the wiki.

## 7. Quill: writing the book

### 7.1 Writing

- **Stories** on a shelf, each with a cover; chapters in a list (rename, drag to reorder, open in a new panel); a story-wide word count that matches Google Docs'.
- **Chapter labels**: "Chapter 1" can be renamed Prologue, Foreword or anything; named chapters sit outside the count, so the real first chapter stays Chapter 1.
- **Drafts**: each chapter has several drafts, each with its own revision history. The chapter shows which version readers see; open it read-only, restore it into a draft, choose which draft is published next.
- **Notes** per chapter or general; highlight a passage and Add Note.
- **Side panel** (collapsible, blocks added, removed, resized): focus mode, drafts, notes, styling, world documents (cards, maps, canvases, trees, timelines, graph), detected cards, a radio station, a pinned picture. **Cards a chapter names gather beside it**; clicking a name opens its card next to the prose.
- **Linking** works as in cards: names light up, @ mentions, select-and-link.
- **Focus mode** (Shift+F); a "Google Docs" look that keeps page borders; colours and fonts matching the world's theme.
- **Audio**: sounds per paragraph or per chapter (soundscapes, effects).
- **Import** a compiled manuscript from Word or RTF (beta).

### 7.2 Making it a book

- **Book formatting** in Publish → Styling: indented paragraphs, scene-break ornaments, drop caps and small caps; text messages, letters and emails in their own styles; pictures sized within the page.
- **PDF typeset like a printed book**: the story's typeface, drop caps, small caps, running heads, page numbers, a contents page; page size, margins, indents, a title page.
- **EPUB** with the cover, author name, centred headings, header images and a contents page, opening properly on Kobo and Apple Books. **Word** that drops straight into InDesign. All three follow the same formatting.
- **3D covers**: one wrap jacket across front, spine and back (hardcover, paperback or paper cover; artwork moved and zoomed, or a colour or texture, with a hint for the ideal image size), shown as a 3D book on the shelf and in the reader.
- **Per-chapter reading style**: font, background (colour, from the chapter image, or preset), image and title layout, dark or light.

### 7.3 Publishing the story

- Choose which chapters are published (word count, page count and reading time each); share link; a story from a private world can be published at its own link.
- Readers choose **Read** (plain text) or **Play** (the chapter revealed block by block with its sounds); the author sets the default. On phones, pages turn like an e-reader. Mentions link to the wiki's pages when the wiki is published. Line spacing and soundscapes come through.

## 8. The wiki, sharing and collaboration

### 8.1 Publishing a wiki

- **Visibility**: Private (you and collaborators), Unlisted (a link, optionally with a password), Public. First publish asks for an address; a custom domain (wiki.example.com) on the top plan. Changes go live only when you **republish** (with roll back and rename).
- **What's in it**: pick exactly which documents, and review them first. Grouped by card type (automatic) or by hand (section names and order); hide a type or a section from navigation but keep its cards, or hide every card inside as a rule. Each wiki keeps its own choices.
- **Spoilers**: select text and either blur it (readers click to reveal) or hide it from the wiki entirely; whole documents and single blocks can be hidden too. Collaborators still see hidden things.
- **Several wikis per world**, each its own site; **share groups**: a curated version for a group at its own link, with a password (changing it locks out the old one; collaborators skip it).
- **Layouts**: Default (banner, title, description, featured-card carousel, a card grid you size), Traditional (encyclopedia, contents sidebar, info box), **Overworld** (opens on your maps: click pins to places, zoom into nested maps, breadcrumb, drifting clouds), Terminal (retro sci-fi), Shell (readers explore by typing commands), Synthwave. Fonts, colours and saved colour schemes; preview as phone and tablet.
- **On the page**: search (aliases, typos, accents), clickable maps, trees, timelines, tool blocks, full-screen images with carousel arrows, link previews as postcards, a styled not-found page, pinch-zoom on phones. A public directory of wikis, including large fan wikis with sub-wikis that share the same people, places and map.

### 8.2 Collaboration

- Roles per world: **Admin** (adds people), **Editor**, **Viewer**. Invite by email (in the invitee's language), several at once; someone without an account holds their seat until they sign up with that address.
- Live editing of cards, maps and canvases with named cursors; faces on sidebar rows; everyone online beside the world name; **broadcast a tab** so collaborators can join and follow.
- **Comments** on any card, map, canvas or tool, with @tags; resolved or deleted from the sidebar.
- A studio plan: one role per member across all the studio's worlds, new worlds shared automatically.
- A single document can be shared view-only, or editable on its own.

### 8.3 Moving in and out

- **Import** (beta) from Obsidian, Notion, Google Docs, World Anvil or Word: it proposes a plan of cards, folders, timelines and tables for you to approve (and offers an arcade game while it works).
- **Export** the whole world as a zip: every document as Markdown, a JSON archive, and optionally the original media. Cards also export as Markdown, PDF or an image; stories as EPUB, PDF or Word.
- **Offline**: changes are kept on the device even if you quit, and sync when you're back, with a notice either way.

## 9. Also in vvd

- **Paths**: guided step-by-step paths for writers, game masters, worldbuilders, game narrative and screen stories, with a badge at the end; each world follows its own.
- **Workshop**: outside developers build and publish tools with vvd's SDK and command line.
- **Campaigns** (TTRPG sessions, players, recaps, 5e character creation on joining): withdrawn in 2026 while vvd reworks it.
- **Apps**: Mac, Windows, iPad, Android tablets; not for phones (reading wikis and stories works on any device).
- **Limits** (for scale): free 1 world, 20 documents, 100 MB; Hobbyist 2 worlds, 1 GB, 3 stories; Pro unlimited worlds and stories, public publishing, custom domain, 3 collaborators.

---

## 10. What LiferOS would build, and how

### 10.1 A Worlds tab in Pages

Pages has two tabs at the top today, Document and Kanban (the `SegmentedControl` in `WorkspaceWing.tsx`). **Worlds is the third**, and like Kanban it is its own place with its own store: a world switcher where Kanban has its board switcher, then the world's own frame (§11). It is not a kind of notebook.

It still borrows what LiferOS already has rather than building it again:

- **The editor**: card bodies and story chapters use the Pages editor (Tiptap, with its menus, formatting bar, comments in the margin and live editing together through `src/lib/collab/`).
- **Sharing like a CRM space**: a world has members (view and comment, edit, or edit and share), the owner, and a private default. This is the CRM's tested model, so no notebook sharing is needed.
- **Storage like the CRM**: IndexedDB in this browser (`liferos-worlds`, other tabs told through a BroadcastChannel). Online it uses one row per world and one row per document (`world_items`: card, map, timeline, tree, canvas, story, chapter), private until shared. Pictures go in a private bucket. One world in one row would pass the 4 MB a row allows. All of this needs a migration and `test:db`.
- **Everything else**: version history, Word / PDF / EPUB files, Fontshare fonts, the picture shrinker, Whisper for speech, The Business for anything AI, the agents' tools, LiferCompanion.

Pages and Worlds still meet: an ordinary page can @mention a world's card, and a card can be sent to Pages as a page.

### 10.2 Area by area

| vvd | LiferOS | Notes |
|---|---|---|
| Card types, properties, templates, sync | `src/lib/worlds/types.ts` (pure), a Types window in the world's settings | Property kinds: text, number, date, select, reference. Starter types per genre written fresh. |
| @ mention, names light up, aliases, plurals, first-mention highlight, manual wins, ignore | A Tiptap mention node (stored) plus **decorations** for auto-links (drawn, never saved), from an index of the world's names and aliases | Only cards the reader can see light up, so a shared page never shows anyone a name they can't open. |
| Name detection | Rules first (capitalised words not starting a sentence, seen more than once, not a card), on this computer, no AI | vvd sends text to an outside AI; LiferOS doesn't need to. |
| Guided templates (typed or spoken) | An agent in The Business on the fast chat adapter (like the journal companion), with `voiceIO.ts` for speaking | AI always through The Business. |
| Hover preview, "opens beside", backlinks | A hover card; a split view in the Workspace; "Mentioned in" on every card | Backlinks also work for ordinary pages and CRM records. |
| Media library with search by content | Pictures in a private storage bucket (`world-files`), shrunk as LiferOS shrinks pictures | Search by what a picture shows needs a vision model (The Business) or is left out; **storage on the free tier is the limit**. |
| Voice memo | Whisper on this computer (`speechWorker.ts`), names linked in the transcript | Also on the phone: recorded there, transcribed by the LiferOS window. |
| Maps | **Maps** in the world, on Leaflet's flat picture mode (`CRS.Simple`, BSD-2) with LiferOS's own pin, zone and label editor | Shared borders need LiferOS's own polygon topology. Pin clustering with Leaflet.markercluster (MIT). On the website as well as the desktop. |
| Map icons | Lucide, plus game-icons.net (CC BY 3.0: credit in Skills & tools) | vvd's 815-icon pack and stock art are theirs, never used. |
| Travel times | A scale per map (km per pixel, set by measuring something known) and speeds (on foot, horse, cart, ship), measured along a path you draw | LiferOS's own design. |
| Map Maker (paint terrain, 3D) | Later, its own research (Stage 8). One LiferOS-only option: an invented world on **Odin's globe** (Cesium with the author's map as the only imagery) | Odin is desktop-only on the website. |
| Relation trees | **Relations** in the world, on React Flow (`@xyflow/react`, MIT) with LiferOS's own layout | LiferOS can choose to make tree lines count as card connections, which vvd doesn't. |
| World graph | Drawn by hand like the Temple's charts, with a force layout (d3-force, ISC) | Reusable for the CRM's people and companies. |
| Canvas | **Canvases** in the world, on React Flow, with perfect-freehand (MIT) for pen strokes | tldraw's licence needs a key for real use; Excalidraw (MIT) can't hold live LiferOS cards well. |
| Timelines and fictional calendars | `src/lib/worlds/calendar.ts` (pure: months, days, hours, eras, linear or cyclical) and **Timelines** in the world | Kept apart from LiferOS's real calendar (`region.ts`), which is for real dates. |
| Table of cards | A sheet whose rows are a type's cards | Reuses `SheetGrid` and its formulas. |
| Radar chart | The Temple's hand-drawn radar | Already there. |
| Dictionary, conversation writer | Small tools on cards | Later stage. |
| Quill stories, chapters, drafts, notes, side panel | **Writing** in the world: a story's chapters, each with drafts and their own history | Word counts follow Google Docs' rules (checked against a few Docs files in a test). |
| Book PDF | The CV designer's way (`cvDesign.ts`): one HTML page, printed to PDF by the desktop app (`printPdf`), paginated with Paged.js (MIT) for running heads, page numbers and contents | Drop caps, small caps, scene-break ornaments, letter and text-message styles in LiferOS's own CSS. |
| EPUB | Written in the browser with jszip (already used) | Checked with EPUBCheck in a test. |
| Word for InDesign | `docxFromPage` already writes Word | Add the book styles. |
| 3D cover | CSS 3D transforms (front, spine, back from one jacket picture) | No WebGL needed. |
| Audio per paragraph or chapter, Read or Play | The author's own sound files on chapters and paragraphs | vvd's radio stations are theirs: not copied. |
| Wiki publishing | A **published snapshot** (a copy made on Publish) served by the website through a Netlify function, never by opening up the rules on the private pages | Precedent: the public `/cv/<name>` page agreed for the job search. Passwords checked by the function (hashed). Custom domains last, if ever. |
| Spoilers and hidden parts | Two marks in the editor (blur, hidden), honoured by the snapshot | Hidden from the wiki, never from collaborators, as in vvd. |
| Wiki layouts | LiferOS's own: a clean default, an encyclopedia layout with an info box, a map-first layout, a terminal look | Own names; never vvd's ("Overworld", "Shell", "Synthwave Matrix"). |
| Comments everywhere | Page comments already exist; maps, timelines and trees get comments pinned to a spot | |
| Import and export | Markdown zip in and out (Obsidian's folders, Notion's export), Word in (already); a world as a zip of Markdown, JSON and media | World Anvil's export format needs checking before promising it. |
| Paths with badges | **Temple quests** for writers (a chapter a week, 50,000 words in November), with XP for words already counted | LiferOS already has the XP engine. |
| Agents | A `worlds` part of the Pages area: list, read and change cards, maps, timelines and stories | The Writer specialist gets worldbuilding instructions. |
| Phone | Reading cards, maps and chapters, voice memos, quick capture into a world | Name any cut (§10.3). |

### 10.3 Not built, and why

- **vvd's own things**: its name, look, wording, icon pack, stock art, radio stations, theme names and tool names. "Quill" becomes LiferOS's **Story**.
- **TTRPG sheets** (D&D 5e, Daggerheart, Call of Cthulhu): off-topic for an author, and those games' sheets belong to their publishers. D&D's SRD 5.2 is CC BY 4.0, so a 5e sheet is possible later; Call of Cthulhu isn't open.
- **Campaigns**: vvd itself has withdrawn them.
- **Editing on a phone** (vvd doesn't either): the phone reads, captures and records voice; maps, trees and canvases are edited on the computer or the website.

## 11. The Worlds tab: how it should feel

The aim: an author opens Worlds and is *in their world*, not in a database. Four rules shape every screen:

1. **One stage, one side.** What you're working on fills the middle (a chapter, a map, a timeline). Anything you click from it (a name, a pin, a person in a tree, an event) opens **beside** it as a side panel, so you never lose your place. Pressing ⤢ on the side panel, or opening something from the sidebar, brings it to the middle instead.
2. **Everything is a card underneath.** A person on the map, in a tree, on the timeline and in chapter 3 is the same card, with the same portrait and the same name everywhere. Where it fits, things are made by dragging a card from the sidebar (onto a map, a tree, an event or a canvas).
3. **Names do the linking.** You write; the world's names quietly become links. Nobody has to learn wiki syntax.
4. **Calm by default.** No banners, badges or counters asking for attention, and nothing moves by itself. The world's own cover picture and accent colour give it character. Otherwise it stays LiferOS's look.

### 11.1 The frame

```
┌ Pages ─ [ Document ] [ Kanban ] [ Worlds ] ───────────────────────────────────┐
│ ◈ The Shattered Coast ▾      ⌕ Search the world   Ctrl+K           ◐◐ Share   │
├───────────────┬───────────────────────────────────────────┬───────────────────┤
│ ⌂ Home        │                                           │ ▣ Mira Vell    ⤢ ✕│
│ ✎ Writing     │                                           │ [portrait]        │
│ ◉ Cards       │                THE STAGE                  │ Character         │
│ ▦ Maps        │     (a chapter, a map, a timeline …)      │ Smuggler          │
│ ━ Timelines   │                                           │ From Saltmarch    │
│ ⋔ Relations   │                                           │ "the one who…"    │
│ ▢ Canvas      │                                           │ Mentioned in 6    │
│ ───────────── │                                           │                   │
│ CHARACTERS  ▾ │                                           │                   │
│   Mira Vell   │                                           │                   │
│   Old Harrow  │                                           │                   │
│ PLACES      ▾ │                                           │                   │
│   Saltmarch ▸ │                                           │                   │
│ + New         │                                           │                   │
└───────────────┴───────────────────────────────────────────┴───────────────────┘
```

**Revised to LiferOS's own parts (2026-11-23, after the first mockup).** The sketch above was the first idea. The mockup now uses LiferOS's real pieces:

- **The world's cards live in LiferOS's own sidebar**, the way Pages' notebooks do. They sit under Workspace → Pages as a tree with the world's name for a header, one section per type, and LiferOS's branch lines (the `BranchedMenu` / `NotebookSidebarTree` look, the open card in `--nav-accent`).
- **The world is one frame**, built the way the CRM's is: `hud-panel`, a 52 px page header, then record-page tabs (`crm-tabs`): Home, Writing, Cards, Maps, Timeline, Relations, Canvas. The side panel is the CRM record page's (`crm-record__side`).
- **The header** holds the world switcher (the CRM's space button: icon, name, who it's shared with), a search field, who's in it, Share (a bordered capsule) and New card (a filled capsule).
- **Menus** are `menu-surface` with accent-filled rows. Toggles are the segmented control. Filters are `crm-control` buttons. Glass is used only for the sidebar, the toolbar, the map's tool bar and pin labels.

The parts of the old sketch that still hold:

- **The switcher** offers your worlds and worlds shared with you, New world, and World settings.
- **The card tree** groups cards by type, in the type's colour, and nests them (Saltmarch ▸ opens to its districts). Anything in it can be dragged onto the stage. Right-click gives New card inside, Rename, Move and Archive.
- **The side panel** shows a card in brief: portrait, type, key properties, the first lines, "Mentioned in". Its fields can be edited there. ⤢ makes it the stage, ✕ or Escape closes it. Opening another card replaces it, and ← goes back through the cards you looked at.
- **Search** (the field, or Ctrl+K, which opens LiferOS's own command palette with this world's results first) looks in names, aliases and every card's text, shows the matching passage, and runs actions ("new character", "open the map of Saltmarch").

### 11.2 Home

The world's cover picture across the top with its name and a line of description. Under it, *Carry on* (the chapter or map you last had open, one click), then the cards you changed lately as portraits. Below that is the **world graph**: every card as its portrait, linked by mentions and references, grouped by type. Hover a card to light up its links; click it to open it beside. A new world's Home shows three first steps instead: *Add your first character*, *Bring in a map*, *Start writing*.

### 11.3 Cards

- **The Cards view is a gallery**: portraits in a grid, grouped by type, with type chips along the top to filter, and a switch to a **table** whose rows are the cards and whose columns are their properties. Editing a cell edits the card; the table reuses the sheet grid.
- **A card reads like an encyclopedia page.** The portrait and the **info box** (type, properties, aliases) sit on the right, and the writing on the left in the Pages editor, with blocks for pictures, maps, timelines, trees and the rest. At the bottom, **Mentioned in** lists every chapter, card and map that names it, each with the sentence it's in.
- **New card** (N, or + New) asks only two things: a name and a type, both in one line, with recent types first. The type's template fills the rest. A new type is made by typing its name.

### 11.4 Writing

```
┌ Chapters ──────┬──────────────────────────────────────┬ In this chapter ──┐
│ The Salt Road  │  Chapter 3 · Draft 2 ▾      2,318 w  │ [◉] Mira Vell      │
│  Prologue      │                                      │ [◉] Old Harrow     │
│  1 Low Tide    │   Mira had not meant to come back    │ [▦] Saltmarch      │
│  2 The Ledger  │   to Saltmarch. The harbour still    │ [━] The Drowning   │
│ ▸3 Harrow's    │   smelled of tar and broken promises │     Year, 412 AS   │
│  4 …           │   …                                  │                    │
│ + Chapter      │                                      │ Notes · 2          │
└────────────────┴──────────────────────────────────────┴────────────────────┘
```

- The prose sits in **a book-width column** in the story's own font, on a quiet page.
- **In this chapter** gathers by itself every card the chapter names, in the order they first appear, with the chapter's notes under them. Clicking one opens it beside, *over* that list, and ✕ brings the list back.
- **Names light up** as a thin underline in their type's colour, on the first mention only. Later mentions show a dotted underline on hover. Hovering a name shows the card's portrait and first line. **@** links or makes a card without leaving the sentence. **Select words → Make a card** turns them into a new card, linked where they stand.
- **Drafts** are a small menu by the chapter's title. The draft readers see is marked. Compare and Restore come from version history.
- **Focus** (Shift+F): the sidebar, chapter list and side panel fade away, leaving the page and a word count. Escape brings them back.
- **Chapter labels**: "Prologue" or "Interlude" in place of a number, outside the count.
- **Dating a chapter** on the world's calendar puts it on the timeline as a story beat. This is LiferOS's own addition: it shows where the book's events sit in the world's history.

### 11.5 Maps

```
┌──────────────────────────────────────────────────────────────────┐
│ The Known Coast › Saltmarch                         Layers ▾  ⤓ │
│                                                                  │
│            (the map picture, edge to edge)                       │
│        ● Saltmarch        ░░ Drowned Reach ░░                    │
│                 ● Harrow's Light                                 │
│                                                                  │
│  ┌──────────────────────────────┐                                │
│  │ ↖  ●  ⬠  T  ⟷  ✋          │   ← tools: Select, Pin, Region, │
│  └──────────────────────────────┘     Label, Measure, Pan        │
└──────────────────────────────────────────────────────────────────┘
```

- The map fills the stage, and the tools float at the bottom in a glass toolbar. Toolbars are part of the navigation layer, which is where LiferOS's glass belongs. The keys are V, P, R, T, M, and Space to pan.
- **Pins**: drag a card from the sidebar onto the map and it becomes a pin with the card's portrait, in its type's colour. Click a pin and its card opens beside. A pin always shows its card's current name.
- **Regions** are drawn point by point. A region started from another region's edge shares that border, so moving one moves both. Labels can be dragged, turned and sized.
- **Maps inside maps**: a pin or region can open another map. A breadcrumb at the top leads back (The Known Coast › Saltmarch), and going in and out zooms smoothly.
- **Measure**: set the map's scale once (by drawing over something whose length you know), then draw a route to see its length and how long it takes on foot, on horseback, by cart or by ship. Speeds can be changed per world.
- **Layers** in one small menu: show, hide, rename, reorder.

### 11.6 Timelines

- Time runs left to right. **Ages** are soft bars along the bottom, **events** sit above as dots with their card's portrait, and **lanes** separate threads (a kingdom, a family, the book's own beats).
- Ctrl+scroll zooms from centuries to hours, and plain scroll moves along. The scale labels change with the zoom (centuries → years → months → days).
- Drag a card onto an event to link it. Clicking an event opens it beside, with its cards.
- **The world's calendar** is set once in World settings (months, days, hours, eras, years before and after). The first timeline asks for it in one friendly step: *Like Earth*, *Simple: 12 months of 30 days*, or *Make my own*.

### 11.7 Relations

- A new tree asks what it is: **Family**, **Organisation**, **Military**, **Court**, or **Blank**. The choice sets the names of the ties (parent, spouse, reports to, sworn to).
- People are portrait chips. Hover one and small + handles appear on each side, so adding a parent, child or partner is one click and one name. A partnership has a dot in its line, and children hang from the dot.
- A tie's name sits on its line and is edited in place. Lines are solid, dashed or dotted.
- **Versions** of the same tree (before the war, after the war) are tabs above it.
- Each tie is also a link between the two cards, so the world graph and "Mentioned in" know about it.

### 11.8 Canvas

An open board for planning: sticky notes, arrows, frames, pictures, pen strokes, and live cards, maps and timelines dropped from the sidebar. It's meant for plotting (a frame per act, cards as beats, arrows for cause and effect) more than for drawing.

### 11.9 How it moves

Motion is brief and has a purpose (GSAP through `src/lib/motion.ts`, and still with Reduce Motion):

- The side panel slides in once (0.25 s).
- Going into a map inside a map is one zoom towards the pin.
- A pin drops into place when it's placed.
- Changing views crossfades.

Nothing animates while you type, scroll, pan or drag, because those happen all the time.

### 11.10 Keys

| Key | Does |
|---|---|
| Ctrl+K | LiferOS's command palette, which in Worlds searches this world first and offers its actions (in text, Ctrl+K stays Insert link) |
| N | New card (outside text) |
| @ | Link or make a card while writing |
| Shift+F | Focus while writing |
| Escape | Close the side panel, leave focus, stop drawing |
| V P R T M | Map tools |
| Space (hold) | Pan any map, timeline, tree or canvas |
| Ctrl+scroll | Zoom a timeline |
