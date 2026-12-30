import type { ActivityEvent, ColumnConfig, EnergyLevel, KanbanBoardData, KanbanCard, Partner, PartnerRole } from '../types/kanban';
import { BOARD_COLUMNS, DEFAULT_TAGS, DEFAULT_TAG_CONFIGS, DEMO_OWNER, INITIAL_CARDS, SAMPLE_TEAMMATE_ID } from './kanbanConstants';

/**
 * Starting boards, and conversion of boards saved by the first LiferOS version
 * of the kanban (which used a smaller card model) into the full one.
 */

/** The demo board's second person: a sample, so the demo shows teamwork without naming anyone real. */
export const SAMPLE_TEAMMATE: Partner = { id: SAMPLE_TEAMMATE_ID, username: 'sample-teammate', name: 'Alex (sample)', role: 'editor', avatar: 'A', color: 'emerald', isOnline: false };

/** The demo cards and opening activity, made for `owner` (also for "Reset demo"). */
export function createDemoBoardContent(owner: Partner): { cards: KanbanCard[]; activities: ActivityEvent[] } {
  const swap = (id: string) => (id === DEMO_OWNER ? owner.id : id);
  const cards = structuredClone(INITIAL_CARDS).map((card) => ({
    ...card,
    assigneeId: card.assigneeId ? swap(card.assigneeId) : card.assigneeId,
    assigneeIds: (card.assigneeIds ?? []).map(swap),
    comments: (card.comments ?? []).map((comment) => ({
      ...comment,
      ...(comment.authorId === DEMO_OWNER ? { authorId: owner.id, authorName: owner.name, authorAvatar: owner.avatar, authorColor: owner.color } : {}),
      reactions: comment.reactions?.map((r) => ({ ...r, partnerIds: r.partnerIds.map(swap) })),
    })),
  }));
  return {
    cards,
    activities: [
      {
        id: 'act-1',
        cardId: 'card-1',
        cardTitle: 'Generative Typography System',
        partnerId: owner.id,
        partnerName: owner.name,
        action: 'move',
        fromColumn: 'ready',
        toColumn: 'inprogress',
        timestamp: new Date(Date.now() - 1000 * 60 * 45).toISOString(),
        details: 'Moved to In Progress after review',
      },
      {
        id: 'act-2',
        cardId: 'card-4',
        cardTitle: 'Artisan Cold Brew Brand Packaging',
        partnerId: SAMPLE_TEAMMATE.id,
        partnerName: SAMPLE_TEAMMATE.name,
        action: 'update',
        fromColumn: 'planning',
        toColumn: 'ready',
        timestamp: new Date(Date.now() - 1000 * 60 * 180).toISOString(),
        details: 'Definition of ready completed; queued #1 in priority',
      },
    ],
  };
}

export const DEMO_BOARD_ID = 'board-creative-flow';
/** Each person's own copy of the demo board (the first profile's keeps the original id). */
export const demoBoardIdFor = (ownerId: string) => (ownerId === DEMO_OWNER ? DEMO_BOARD_ID : `${DEMO_BOARD_ID}-${ownerId}`);
export const isDemoBoard = (boardId: string) => boardId === DEMO_BOARD_ID || boardId.startsWith(`${DEMO_BOARD_ID}-`);

/** Someone's first boards: the demo (to try things on) and a private one of their own. */
export function createDefaultBoards(owner: Partner): KanbanBoardData[] {
  const now = new Date().toISOString();
  const demo = createDemoBoardContent(owner);
  return [
    {
      id: demoBoardIdFor(owner.id),
      title: 'Creative Flow Kanban',
      subtitle: 'Energy-aware project vetting & real-time creative collaboration',
      badgeText: 'Studio Edition',
      ownerId: owner.id,
      isShared: true,
      collaborators: [{ ...owner, role: 'admin' }, SAMPLE_TEAMMATE],
      columns: structuredClone(BOARD_COLUMNS),
      cards: demo.cards,
      archivedCards: [],
      activities: demo.activities,
      availableTags: [...DEFAULT_TAGS],
      tagStyles: { ...DEFAULT_TAG_CONFIGS },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: `board-personal-${owner.id}`,
      title: 'My Tasks',
      subtitle: 'Personal board — only you can see it',
      badgeText: 'Personal',
      ownerId: owner.id,
      isShared: false,
      collaborators: [{ ...owner, role: 'admin' }],
      columns: structuredClone(BOARD_COLUMNS),
      cards: [],
      archivedCards: [],
      activities: [],
      availableTags: [...DEFAULT_TAGS],
      tagStyles: { ...DEFAULT_TAG_CONFIGS },
      createdAt: now,
      updatedAt: now,
    },
  ];
}

// ---- Migration from the first LiferOS kanban -------------------------------

const PEOPLE: Record<string, Partner> = {
  [DEMO_OWNER]: { id: DEMO_OWNER, username: DEMO_OWNER, name: 'You', role: 'admin', avatar: 'Y', color: 'indigo', isOnline: true },
  [SAMPLE_TEAMMATE_ID]: SAMPLE_TEAMMATE,
};

const mapPerson = (id: string | undefined) => (id && PEOPLE[id] ? id : undefined);

type LegacyCard = {
  id: string;
  title: string;
  description?: string;
  columnId: string;
  energyLevel?: EnergyLevel;
  assignees?: string[];
  tags?: string[];
  coverImage?: string;
  dueDate?: string;
  subtasks?: { id: string; text: string; completed: boolean }[];
  readyChecklist?: { id: string; text: string; completed: boolean }[];
  comments?: { id: string; authorId: string; authorName: string; authorAvatar?: string; text: string; createdAt: string }[];
  createdAt?: string;
  updatedAt?: string;
  priorityRank?: number;
  isArchived?: boolean;
};

type LegacyBoard = {
  id: string;
  title?: string;
  description?: string;
  ownerId?: string;
  isShared?: boolean;
  collaborators?: { id: string; role?: string }[];
  columns?: { id: string; label?: string; title?: string; icon?: string; description?: string; wipLimit?: number }[];
  cards?: LegacyCard[];
  activities?: { id: string; type?: string; timestamp: string; partnerId: string; partnerName: string; cardId?: string; cardTitle?: string; details?: string }[];
  createdAt?: string;
  updatedAt?: string;
};

const LEGACY_ACTIONS: Record<string, string> = { edit: 'update', ready_gate: 'vetting', column_edit: 'column' };

export function migrateLegacyBoards(raw: unknown): KanbanBoardData[] {
  if (!Array.isArray(raw)) return [];
  const now = new Date().toISOString();
  return (raw as LegacyBoard[])
    .filter((b) => b && b.id)
    .map((b) => {
      const columns: ColumnConfig[] = (b.columns?.length ? b.columns : BOARD_COLUMNS).map((c) => {
        const standard = BOARD_COLUMNS.find((s) => s.id === c.id);
        const legacy = c as { label?: string; icon?: string; title?: string; emoji?: string; description?: string; wipLimit?: number };
        return {
          ...(standard || {}),
          id: c.id,
          title: legacy.title || legacy.label || standard?.title || c.id,
          emoji: legacy.emoji || legacy.icon || standard?.emoji || '📌',
          description: legacy.description || standard?.description || '',
          wipLimit: legacy.wipLimit ?? standard?.wipLimit,
        };
      });
      const orderInColumn = new Map<string, number>();
      const cards: KanbanCard[] = (b.cards || [])
        .filter((c) => !c.isArchived)
        .map((c) => {
          const order = orderInColumn.get(c.columnId) ?? 0;
          orderInColumn.set(c.columnId, order + 1);
          const assigneeIds = [...new Set((c.assignees || []).map(mapPerson).filter(Boolean) as string[])];
          return {
            id: c.id,
            title: c.title,
            columnId: c.columnId,
            order,
            coverImage: c.coverImage || '',
            categoryTags: c.tags || [],
            energy: c.energyLevel || 'coffee',
            subtasks: c.subtasks || [],
            definitionOfReady: c.readyChecklist || [],
            referenceLinks: [],
            notes: c.description || '',
            assigneeId: assigneeIds[0],
            assigneeIds,
            createdAt: c.createdAt || now,
            movedToColumnAt: c.updatedAt || c.createdAt || now,
            priorityLabel: 'medium',
            dueDate: c.dueDate,
            comments: (c.comments || []).map((m) => {
              const who = PEOPLE[mapPerson(m.authorId) || ''];
              return {
                id: m.id,
                cardId: c.id,
                authorId: who?.id || m.authorId,
                authorName: who?.name || m.authorName,
                authorAvatar: who?.avatar || m.authorName?.charAt(0),
                authorColor: who?.color,
                text: m.text,
                createdAt: m.createdAt,
              };
            }),
          };
        });
      const ownerId = mapPerson(b.ownerId) || DEMO_OWNER;
      const collaborators: Partner[] = [
        ...new Map(
          [{ id: ownerId, role: 'admin' }, ...(b.collaborators || [])]
            .map((c) => ({ id: mapPerson(c.id), role: c.role }))
            .filter((c): c is { id: string; role: string | undefined } => Boolean(c.id))
            .map((c) => [c.id, { ...PEOPLE[c.id], role: (c.id === ownerId ? 'admin' : c.role === 'admin' ? 'admin' : 'editor') as PartnerRole }]),
        ).values(),
      ];
      return {
        id: b.id,
        title: b.title || 'Untitled board',
        subtitle: b.description || '',
        badgeText: b.isShared ? 'Shared' : 'Personal',
        ownerId,
        isShared: Boolean(b.isShared),
        collaborators,
        columns,
        cards,
        archivedCards: [],
        activities: (b.activities || []).map((a) => ({
          id: a.id,
          cardId: a.cardId || '',
          cardTitle: a.cardTitle || '',
          partnerId: mapPerson(a.partnerId) || a.partnerId,
          partnerName: PEOPLE[mapPerson(a.partnerId) || '']?.name || a.partnerName,
          action: LEGACY_ACTIONS[a.type || ''] || a.type || 'update',
          timestamp: a.timestamp,
          details: a.details,
        })),
        availableTags: [...new Set([...DEFAULT_TAGS, ...cards.flatMap((c) => c.categoryTags)])],
        tagStyles: { ...DEFAULT_TAG_CONFIGS },
        createdAt: b.createdAt || now,
        updatedAt: b.updatedAt || now,
      };
    });
}
