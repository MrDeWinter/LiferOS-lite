import React, { type CSSProperties } from 'react';
import { Briefcase, CalendarDays, FileText, Mail, Megaphone } from 'lucide-react';
import { SidebarTree } from '../SidebarTree';
import type { WorkspacePage } from '../../types';

/**
 * Workspace's sub-pages in the sidebar: Pages (documents, sheets, slides), the
 * CRM, Mail and Social, each a whole product with its own space.
 */
interface WorkspaceSubpageNavProps {
  page: WorkspacePage;
  onSelect: (page: WorkspacePage) => void;
  color: string;
  accentColor: string;
  lineColor: string;
}

const ITEMS = [
  { id: 'pages', label: 'Pages', icon: <FileText size={16} /> },
  { id: 'crm', label: 'CRM', icon: <Briefcase size={16} /> },
  { id: 'mail', label: 'Mail', icon: <Mail size={16} /> },
  { id: 'calendar', label: 'Calendar', icon: <CalendarDays size={16} /> },
  { id: 'social', label: 'Social', icon: <Megaphone size={16} /> },
];

export const WorkspaceSubpageNav: React.FC<WorkspaceSubpageNavProps> = ({ page, onSelect, color, accentColor, lineColor }) => (
  <nav
    className="branched-menu"
    aria-label="Workspace"
    style={{ '--bm-w': '210px', '--bm-ink': color, '--bm-accent': accentColor, '--bm-line': lineColor, '--bm-indent': '40px', marginTop: '0.4rem' } as CSSProperties}
  >
    <div className="sidebar-tree__header">
      <span className="sidebar-tree__title">Workspace</span>
    </div>
    <div className="branched-menu__section" data-open="">
      <SidebarTree items={ITEMS} activeId={page} onSelect={(id) => onSelect(id as WorkspacePage)} />
    </div>
  </nav>
);
