import type { WorldModule } from '../lib/worlds/modules';
/** A person in this LiferOS: their account id online, or a profile id on this computer. */
export type PersonId = string;

/** Each person's own colour (avatar, cursor, board badges). */
export type PersonColor = 'indigo' | 'emerald' | 'amber' | 'rose' | 'cyan' | 'violet' | 'teal';

export type WingTab = 'workspace' | 'academy' | 'automation' | 'intelligence' | 'temple' | 'company';

/** Workspace's sub-pages in the sidebar (Mail joins in its own stage). */
export type WorkspacePage = 'pages' | 'crm' | 'mail' | 'calendar' | 'social';

/**
 * A person as the rest of LiferOS sees them: the profile they wrote themselves
 * (Settings → Profile) and their progress.
 */
export interface UserProfile {
  id: PersonId;
  /** Display name, chosen by the person. */
  name: string;
  /** Their own words, e.g. "Founder". */
  role: string;
  /** Their own words, e.g. "Product strategist". */
  title: string;
  /** An emoji or one or two letters. */
  avatar: string;
  /** Their own photo (a small square WebP as a data URL, lib/images.ts profilePicture), shown in place of the avatar. */
  picture?: string;
  color: PersonColor;
  /** Your character's level and the XP into it (from the Temple: all XP together). */
  level: number;
  currentXp: number;
  nextLevelXp: number;
  /** XP per Temple attribute. */
  stats: Record<AttributeKey, number>;
}

/** The Temple's five attributes (lib/temple/attributes.ts has their sub-attributes and levels). */
export type AttributeKey = 'vitality' | 'knowledge' | 'spirit' | 'dexterity' | 'endurance';

export type DocModuleType = 'dashboard' | 'kanban' | 'code' | 'archify' | 'world';

/** Someone a page or notebook is shared with, online (private until shared). */
export interface PageShare {
  personId: PersonId;
  role: 'viewer' | 'editor';
}

/** A folder inside a notebook, to sort its pages further (the pages say which one they're in: `chapterId`). */
export interface Chapter {
  id: string;
  name: string;
}

export interface Notebook {
  id: string;
  name: string;
  icon: string;
  /** Online: who made it (it's theirs until shared). Unset on this computer. */
  ownerId?: PersonId;
  sharedWith?: PageShare[];
  /** Where it sits in its owner's list, lowest first; unset = after the ones that have a place (lib/notebooks.ts). */
  position?: number;
  /** The notebook's chapters, in the order they're shown. */
  chapters?: Chapter[];
  /** Set when the notebook is an investigation (src/lib/osint/cases.ts): what it is about, and when it was opened. */
  case?: { subject: string; openedAt: string };
}

/** How a cell's number shows (Format → Number). Unset = as written. */
export type CellNumberFormat = 'auto' | 'text' | 'number' | 'percent' | 'currency' | 'date';

export interface CellStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  fill?: string;
  /** Text colour. */
  color?: string;
  align?: 'left' | 'center' | 'right';
  format?: CellNumberFormat;
  /** Decimal places for number, percent and currency (unset = 2, or as written for number). */
  decimals?: number;
  /** Currency code for 'currency' (unset = the person's own). */
  currency?: string;
  /** Long text wraps onto more lines instead of being cut at the cell edge. */
  wrap?: boolean;
}

/** A spreadsheet page's grid: sparse cell map keyed by "A1"-style ref; a leading "=" marks a formula. */
export interface SheetData {
  rows: number;
  cols: number;
  cells: Record<string, string>;
  /** Per-cell formatting (bold/italic/fill color), keyed the same as `cells`. */
  styles?: Record<string, CellStyle>;
  /** How many leading rows/columns stay pinned in view while scrolling; 0/undefined = none. */
  freezeRows?: number;
  freezeCols?: number;
  /** Column widths in pixels, by column index (unset = the standard width). */
  colWidths?: Record<number, number>;
  /** View → Gridlines: false hides the lines between cells. */
  gridlines?: boolean;
}

export type SlideLayout = 'title' | 'title-content' | 'two-content' | 'section' | 'blank';
export type SlideTheme = 'obsidian' | 'daylight' | 'sunset' | 'forest';
export type CanvasElementType = 'text' | 'image' | 'shape' | 'sticker' | 'embed' | 'code' | 'drawing';
export type ShapeKind = 'rectangle' | 'ellipse' | 'triangle' | 'diamond' | 'pentagon' | 'hexagon' | 'star' | 'heart' | 'line' | 'arrow';
export type ElementAnimation = 'none' | 'fade' | 'slide-up' | 'slide-left' | 'zoom';

export interface DrawingPoint {
  x: number;
  y: number;
}

/**
 * A single freeform object on a slide's canvas — text box, image, shape, freehand
 * drawing, or an HTML/code embed. Position/size are percentages of the slide's own
 * width/height (0-100), so a deck renders identically at any zoom or thumbnail scale.
 */
export interface CanvasElement {
  id: string;
  type: CanvasElementType;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees, applied to the element's own content — the bounding box/handles stay axis-aligned. */
  rotation?: number;
  animation?: ElementAnimation;
  /** Layer order follows array order (later = on top); hidden elements are skipped
      everywhere except the Layers panel, so they can be toggled back on. */
  hidden?: boolean;

  /** type === 'text' */
  text?: string;
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
  italic?: boolean;
  fontSize?: number;
  color?: string;

  /** type === 'image' */
  src?: string;

  /** type === 'shape' */
  shapeKind?: ShapeKind;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;

  /** type === 'sticker' — a decorative emoji glyph, sized to fill its box */
  stickerEmoji?: string;

  /** type === 'embed' — rendered in a sandboxed iframe */
  html?: string;

  /** type === 'code' — rendered as a read-only formatted snippet */
  code?: string;
  codeLanguage?: string;

  /** type === 'drawing' — freehand stroke, points in slide-percentage coordinates */
  points?: DrawingPoint[];
}

export interface Slide {
  id: string;
  /** Per-slide background override; undefined falls back to the deck's theme background. */
  background?: string;
  elements: CanvasElement[];
}

/** A presentation page's slide deck: ordered slides sharing one theme. */
export interface SlideData {
  slides: Slide[];
  theme: SlideTheme;
}

/** A reply in a comment's thread. */
export interface DocCommentReply {
  id: string;
  text: string;
  /** The name shown (a person, or an agent "(for <person>)"). */
  author: string;
  /** Who wrote it, when a person in LiferOS did: only they change or delete it. */
  authorId?: PersonId;
  createdAt: string;
  /** When its writer last changed it. */
  editedAt?: string;
}

export interface DocComment {
  id: string;
  text: string;
  author: string;
  /** Who wrote it, when a person in LiferOS did: only they change it (the page's owner may delete it too). */
  authorId?: PersonId;
  createdAt: string;
  editedAt?: string;
  anchorText: string;
  resolved?: boolean;
  /** Who resolved it, and when (shown in the list of all comments). */
  resolvedBy?: string;
  resolvedAt?: string;
  /** The thread under it, oldest first. */
  replies?: DocCommentReply[];
}

export interface PageSetup {
  paper: 'a4' | 'letter' | 'legal' | 'a5';
  orientation: 'portrait' | 'landscape';
  /** Margins in centimetres. */
  margin: number;
}

export interface DocVersion {
  id: string;
  timestamp: string;
  content: string;
  label?: string;
}

export interface DocumentNote {
  id: string;
  title: string;
  category: string;
  updatedAt: string;
  /** Rich text HTML, edited live via the Tiptap-based editor. Unused when kind === 'sheet'. */
  content: string;
  tags: string[];
  icon?: string;
  /** Which document type this page renders as; undefined behaves as 'doc' (pre-existing pages). */
  kind?: 'doc' | 'sheet' | 'slides';
  /** Spreadsheet grid data; only set/read when kind === 'sheet'. */
  sheetData?: SheetData;
  /** Slide deck data; only set/read when kind === 'slides'. */
  slideData?: SlideData;
  /** Data URL of an uploaded hero/cover image shown above the title; undefined = no cover set. */
  coverImage?: string;
  /** Groups this page under a Notebook in the Pages rail; undefined = unfiled. */
  notebookId?: string;
  /** Which of that notebook's chapters it's in; unset = loose in the notebook. */
  chapterId?: string;
  /** Inline comment threads anchored to marked ranges of the doc body. */
  comments?: DocComment[];
  /** Saved snapshots for Version History — auto-captured periodically plus manual "Save version" entries. */
  versions?: DocVersion[];
  /** Live data widgets pinned above the rich text body. */
  modules?: DocModuleType[];
  /** Picked kanban board ID for the embedded kanban module */
  kanbanBoardId?: string;
  /** How the embedded kanban shows: its view and size on this page. */
  kanbanView?: 'overview' | 'board' | 'list' | 'week' | 'people';
  kanbanSize?: 'small' | 'medium' | 'large';
  /** The world shown in the page's live modules: which world and how (worlds in the text are blocks of it). */
  worldModule?: WorldModule;
  /** Online: who made the page (it's theirs until shared). Unset on this computer. */
  ownerId?: PersonId;
  sharedWith?: PageShare[];
  /** Page fonts (Fontshare slugs). Unset = the default from Settings; '' = the system font. */
  headingFont?: string;
  bodyFont?: string;
  slopScore?: number; // 0-100 indicating clean writing
  /** Page setup (File → Page setup): paper, which way round, margins. Unset = A4 (Letter in the US and Canada), upright, 2.54 cm. */
  pageSetup?: PageSetup;
  /** The Google Docs or Sheets copy this page was last exported to (File → Export to Google), so the next export can update it. */
  googleFile?: { id: string; url: string; kind: 'document' | 'spreadsheet'; at: string };
}

export interface ProjectTask {
  id: string;
  title: string;
  status: 'backlog' | 'in_progress' | 'review' | 'done';
  priority: 'low' | 'medium' | 'high' | 'critical';
  assignee?: PersonId;
  wing: 'code' | 'automation' | 'intelligence' | 'temple' | 'academy' | 'skills' | 'workspace';
}

export interface AgentRoster {
  id: string;
  name: string;
  role: 'Architect' | 'Director' | 'Hermes' | 'Builder';
  avatar: string;
  status: 'idle' | 'executing' | 'analyzing' | 'standby';
  description: string;
  lastAction: string;
  completedTasks: number;
  memoryEntriesCount: number; // Hindsight integration
}

export interface SkillCapability {
  id: string;
  name: string;
  category: 'Diagramming' | 'Education' | 'LLM Core' | 'Forecasting' | 'Memory' | 'Writing' | 'CRM' | 'Media' | 'Security';
  repo: string;
  githubUrl: string;
  version: string;
  status: 'active' | 'synced' | 'standby';
  description: string;
  integratedInWing: 'workspace' | 'academy' | 'intelligence' | 'company' | 'automation';
}

