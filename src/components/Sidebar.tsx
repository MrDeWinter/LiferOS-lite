import React from 'react';
import {
  FileText,
  GraduationCap,
  Zap,
  Globe,
  Flame,
  Building2,
} from 'lucide-react';
import { WingTab, DocumentNote, Notebook, WorkspacePage } from '../types';
import { NotebookSidebarTree } from './workspace/NotebookSidebarTree';
import { WorkspaceSubpageNav } from './workspace/WorkspaceSubpageNav';
import { WorldSidebarTree } from './worlds/WorldSidebarTree';
import { useWorldsNav } from '../lib/worlds/nav';
import BranchedMenu, { BranchedMenuItem } from './BranchedMenu';

import { OdinRaven } from './OdinRaven';
import { LiferosLogo, LiferosName } from './LiferosLogo';

interface SidebarProps {
  activeTab: WingTab;
  onTabSelect: (tab: WingTab) => void;
  documents: DocumentNote[];
  notebooks: Notebook[];
  activeDocId: string | undefined;
  onSelectDoc: (docId: string) => void;
  onAddDoc: (doc: DocumentNote) => void;
  onDeleteDoc: (docId: string) => void;
  onAddNotebook: (notebook: Notebook) => void;
  onUpdateNotebook: (notebookId: string, patch: Partial<Omit<Notebook, 'id'>>) => void;
  onDeleteNotebook: (notebookId: string) => void;
  /** Puts a page in a notebook (and one of its chapters), or, with no notebook, in Unfiled. */
  onMoveDoc: (docId: string, notebookId: string | undefined, chapterId?: string) => void;
  /** The person's own order of their notebooks, as ids. */
  onReorderNotebooks: (orderedIds: string[]) => void;
  /** Takes a chapter out of a notebook; its pages stay in the notebook. */
  onDeleteChapter: (notebookId: string, chapterId: string) => void;
  /** Why pages couldn't be opened from the account (LiferOS keeps trying); otherwise null. */
  pagesProblem?: string | null;
  workspacePage: WorkspacePage;
  onWorkspacePageChange: (page: WorkspacePage) => void;
}

const TREE_COLORS = { color: 'var(--text-secondary)', accentColor: 'var(--nav-accent)', lineColor: 'var(--border-medium)' };

const WING_MENU: BranchedMenuItem[] = [
  {
    label: 'Menu',
    children: [
      { value: 'workspace', label: 'Workspace', icon: <FileText size={16} /> },
      { value: 'academy', label: 'The Academy', icon: <GraduationCap size={16} /> },
      { value: 'automation', label: 'Automation', icon: <Zap size={16} /> },
      { value: 'intelligence', label: 'Odin', icon: <OdinRaven size={22} showCrest={false} /> },
      { value: 'temple', label: 'The Temple', icon: <Flame size={16} /> },
      { value: 'company', label: 'The Company', icon: <Building2 size={16} /> }
    ]
  }
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onTabSelect,
  documents,
  notebooks,
  activeDocId,
  onSelectDoc,
  onAddDoc,
  onDeleteDoc,
  onAddNotebook,
  onUpdateNotebook,
  onDeleteNotebook,
  onMoveDoc,
  onReorderNotebooks,
  onDeleteChapter,
  pagesProblem,
  workspacePage,
  onWorkspacePageChange
}) => {
  // While Pages shows Worlds, the open world's cards take the notebooks' place.
  const worldsNav = useWorldsNav();
  return (
    <aside className="app-sidebar glass" aria-label="LiferOS navigation">
      <div className="app-brand">
        <LiferosLogo />
        <div>
          <div className="t-headline" style={{ lineHeight: 1.1 }}><LiferosName /></div>
          <div className="t-footnote">Personal OS</div>
        </div>
      </div>

      {/* Primary Wing Navigation — remounted (key) whenever activeTab changes from
          outside this menu (e.g. cross-wing links in the Academy), since
          BranchedMenu tracks its own active item internally rather than as a prop. */}
      <BranchedMenu
        key={activeTab}
        items={WING_MENU}
        defaultOpen={0}
        defaultActive={activeTab}
        onSelect={(value) => onTabSelect(value as WingTab)}
        color="var(--text-secondary)"
        accentColor="var(--nav-accent)"
        lineColor="var(--border-medium)"
        width={210}
      />

      {activeTab === 'workspace' && (
        <>
          <WorkspaceSubpageNav page={workspacePage} onSelect={onWorkspacePageChange} {...TREE_COLORS} />
          {workspacePage === 'pages' && worldsNav.tab === 'worlds' && <WorldSidebarTree key={worldsNav.worldId ?? 'none'} {...TREE_COLORS} />}
          {workspacePage === 'pages' && worldsNav.tab !== 'worlds' && (
            <NotebookSidebarTree
              documents={documents}
              notebooks={notebooks}
              activeDocId={activeDocId}
              onSelectDoc={onSelectDoc}
              onAddDoc={onAddDoc}
              onDeleteDoc={onDeleteDoc}
              onAddNotebook={onAddNotebook}
              onUpdateNotebook={onUpdateNotebook}
              onDeleteNotebook={onDeleteNotebook}
              onMoveDoc={onMoveDoc}
              onReorderNotebooks={onReorderNotebooks}
              onDeleteChapter={onDeleteChapter}
              problem={pagesProblem}
              {...TREE_COLORS}
            />
          )}
        </>
      )}
    </aside>
  );
};
