/**
 * Creative Flow Kanban — data model.
 *
 * Cards, columns, tags, comments and activity follow the original Intuitive
 * Kanban (github.com/Bonsu-tech/Intuitive-Kanban) exactly. LiferOS adds the
 * board level: several boards, each with its own owner, the people it's
 * shared with, its own columns (custom ones too) and its own tags.
 */
export type AppViewMode = 'board' | 'list' | 'planner' | 'assignments' | 'archive';

export type PlannerViewRange = 'day' | 'week' | 'month' | 'custom';

export type CustomPlannerDays = 2 | 3 | 4 | 5 | 6;

/** The seven standard columns; boards can add their own on top. */
export type DefaultColumnId = 'idea' | 'planning' | 'ready' | 'inprogress' | 'blocked' | 'review' | 'done';

export type ColumnId = DefaultColumnId | (string & {});

export type EnergyLevel = 'high-voltage' | 'coffee' | 'snack';

export type PartnerRole = 'admin' | 'editor' | 'viewer';

export interface Partner {
  id: string;
  username: string;
  name: string;
  role: PartnerRole;
  /** A short badge: an emoji or initial (or an image URL). */
  avatar: string;
  /** A Tailwind colour name (indigo, emerald, …) used for the partner's accents. */
  color: string;
  isOnline?: boolean;
}

export interface Subtask {
  id: string;
  text: string;
  completed: boolean;
  steps?: Subtask[];
}

export interface ReadyChecklistItem {
  id: string;
  text: string;
  completed: boolean;
}

export interface ReferenceLink {
  id: string;
  title: string;
  url: string;
  /** 'image': a picture, by its address (nothing kept but the link) or dropped in (shrunk, kept in the board). */
  type: 'image' | 'figma' | 'doc' | 'moodboard' | 'github' | 'general';
}

export type ReminderTiming =
  | 'none'
  | 'on-due-date'
  | '1-day-before'
  | '2-days-before'
  | '3-days-before'
  | '1-week-before';

export interface CommentReaction {
  emoji: string;
  partnerIds: string[];
}

export interface CardComment {
  id: string;
  cardId: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  authorColor?: string;
  text: string;
  createdAt: string; // ISO string
  updatedAt?: string; // ISO string
  reactions?: CommentReaction[];
}

export interface KanbanCard {
  id: string;
  title: string;
  columnId: ColumnId;
  order: number;
  coverImage?: string;
  categoryTags: string[];
  energy: EnergyLevel;
  subtasks: Subtask[];
  definitionOfReady: ReadyChecklistItem[];
  referenceLinks: ReferenceLink[];
  notes: string;
  assigneeId?: string;
  assigneeIds?: string[];
  createdAt: string;
  movedToColumnAt: string;
  priorityLabel?: 'high' | 'medium' | 'low';
  dueDate?: string; // YYYY-MM-DD
  dueTime?: string; // HH:mm
  reminder?: ReminderTiming;
  comments?: CardComment[];
}

export interface ArchivedCard extends KanbanCard {
  archivedAt: string;
  archivedBy?: string;
  originalColumnId: ColumnId;
}

export interface ColumnConfig {
  id: ColumnId;
  title: string;
  emoji: string;
  description: string;
  wipLimit?: number;
  /** Cards leaving this column need their Definition of Ready ticked off. */
  requiresReadyCheck?: boolean;
}

export interface BoardMeta {
  title: string;
  subtitle: string;
  badgeText?: string;
}

export type ActivityActionType =
  | 'create'
  | 'move'
  | 'update'
  | 'delete'
  | 'archive'
  | 'restore'
  | 'deadline'
  | 'subtask'
  | 'comment'
  | 'link'
  | 'attachment'
  | 'vetting'
  | 'assignee'
  | 'handover'
  | 'column';

export interface ActivityEvent {
  id: string;
  cardId: string;
  cardTitle: string;
  partnerId: string;
  partnerName: string;
  action: ActivityActionType | string;
  fromColumn?: ColumnId;
  toColumn?: ColumnId;
  timestamp: string;
  details?: string;
}

export interface BoardData {
  cards: KanbanCard[];
  partners: Partner[];
  activities: ActivityEvent[];
  archivedCards?: ArchivedCard[];
}

export type TagStyle = { emoji?: string; colorKey?: string };

/** One board (LiferOS): its people, structure, tags and content. */
export interface KanbanBoardData {
  id: string;
  title: string;
  subtitle: string;
  badgeText?: string;
  /** LiferOS user who owns the board. */
  ownerId: string;
  /** Shared boards are visible to their collaborators; private ones only to the owner. */
  isShared: boolean;
  /** Everyone on the board (the owner included), with their role on it. */
  collaborators: Partner[];
  columns: ColumnConfig[];
  cards: KanbanCard[];
  archivedCards: ArchivedCard[];
  activities: ActivityEvent[];
  availableTags: string[];
  tagStyles: Record<string, TagStyle>;
  createdAt: string;
  updatedAt: string;
}
