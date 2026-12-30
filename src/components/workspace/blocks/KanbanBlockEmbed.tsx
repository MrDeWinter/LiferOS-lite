import React from 'react';
import type { UserProfile } from '../../../types';
import { KanbanStudioBoard } from '../../kanban/KanbanStudioBoard';
import type { EmbedSize, EmbedView } from '../../kanban/EmbedViews';

interface KanbanBlockEmbedProps {
  currentUser: UserProfile;
  allUsers: Record<string, UserProfile>;
  /** The board this document shows (remembered on the document). */
  boardId?: string;
  onSelectBoard?: (boardId: string) => void;
  onOpenInTab?: () => void;
  /** View and size on this page (remembered on the document). */
  view?: EmbedView;
  size?: EmbedSize;
  onChangeSettings?: (settings: { view?: EmbedView; size?: EmbedSize }) => void;
}

/**
 * A live Creative Flow Kanban board inside a document. It shows a slim
 * toolbar and one of five views (Overview, Board, List, This week, People) at
 * one of three sizes; the full board with every tool is one click away.
 */
export const KanbanBlockEmbed: React.FC<KanbanBlockEmbedProps> = ({
  currentUser,
  allUsers,
  boardId,
  onSelectBoard,
  onOpenInTab,
  view,
  size,
  onChangeSettings,
}) => (
  <div className="doc-embed-surface">
    <KanbanStudioBoard
      currentUser={currentUser}
      allUsers={allUsers}
      boardId={boardId}
      isEmbedded
      onBoardChange={onSelectBoard}
      onOpenInTab={onOpenInTab}
      embedView={view}
      embedSize={size}
      onEmbedSettingsChange={onChangeSettings}
    />
  </div>
);
