import React from 'react';
import {
  AlarmClock,
  Archive,
  BookUser,
  Briefcase,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronDown,
  Clock,
  FileText,
  Flag,
  Folder,
  Inbox,
  Layers,
  KanbanSquare,
  ListFilter,
  Mail,
  OctagonAlert,
  Plus,
  Search,
  Send,
  Settings,
  Sparkles,
  SquarePen,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { MailAccount, MailFolder } from '../../lib/mail/types';
import type { SavedSearch } from '../../lib/mail/prefs';
import { folderLabel } from '../../lib/mail/display';
import { SNOOZE_FOLDER } from '../../lib/mail/extras';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { EMAIL_DRAG_TYPE, draggedEmail, type DraggedEmail } from './MessageList';

const ICONS: Record<string, React.ReactNode> = {
  inbox: <Inbox size={16} />,
  flagged: <Star size={16} />,
  drafts: <FileText size={16} />,
  sent: <Send size={16} />,
  archive: <Archive size={16} />,
  all: <Mail size={16} />,
  junk: <OctagonAlert size={16} />,
  trash: <Trash2 size={16} />,
};

/** What Mail's main area shows, besides a folder. */
export type MailView = 'folder' | 'contacts' | 'rules' | 'scheduled' | 'flagged' | 'unified';

/** Where a dragged email can be dropped in the sidebar. */
export type DropKind = 'meeting' | 'page' | 'card' | 'timeline' | `folder:${string}`;

/**
 * Mail's own sidebar, the same as the CRM's: the mailbox you're in, Write, All inboxes (with more than one mailbox),
 * Flagged (with their dates), Scheduled emails, its folders (Snoozed among them), saved searches, Contacts, Rules &
 * quick steps, and the day calendar beside the email. While an email is dragged, it offers what it can become: a
 * meeting, a page in Pages, a card on a board, or an entry on a CRM timeline.
 */
export const MailSidebar: React.FC<{
  account: MailAccount;
  accounts: MailAccount[];
  folders: MailFolder[] | null;
  folder: string;
  view: MailView;
  onOpenFolder: (path: string) => void;
  onView: (view: MailView) => void;
  onSwitch: (id: string) => void;
  onAdd: () => void;
  onSettings: () => void;
  onWrite: () => void;
  /** Sorted by The Business (the Mail assistant), when it sorts this mailbox or has before. */
  onSorted?: () => void;
  leadCount?: number;
  scheduledCount: number;
  flaggedCount: number;
  dueCount: number;
  savedSearches: SavedSearch[];
  onSavedSearch: (s: SavedSearch) => void;
  onForgetSearch: (id: string) => void;
  dayOpen: boolean;
  onDay: () => void;
  dragging: DraggedEmail | null;
  onDrop: (kind: DropKind, email: DraggedEmail) => void;
  crmReady: boolean;
}> = ({
  account,
  accounts,
  folders,
  folder,
  view,
  onOpenFolder,
  onView,
  onSwitch,
  onAdd,
  onSettings,
  onWrite,
  onSorted,
  leadCount,
  scheduledCount,
  flaggedCount,
  dueCount,
  savedSearches,
  onSavedSearch,
  onForgetSearch,
  dayOpen,
  onDay,
  dragging,
  onDrop,
  crmReady,
}) => {
  const searches = savedSearches.filter((s) => s.accountId === account.id);
  const zone = (kind: DropKind, icon: React.ReactNode, label: string) => (
    <div
      className="mail-drop"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(EMAIL_DRAG_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        e.currentTarget.setAttribute('data-over', '');
      }}
      onDragLeave={(e) => e.currentTarget.removeAttribute('data-over')}
      onDrop={(e) => {
        e.currentTarget.removeAttribute('data-over');
        const email = draggedEmail(e);
        if (!email) return;
        e.preventDefault();
        onDrop(kind, email);
      }}
    >
      {icon} {label}
    </div>
  );

  return (
    <aside className="crm-sidebar mail-sidebar" aria-label="Mail">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button type="button" className="crm-sidebar__space" aria-label={`Mailbox: ${account.email}. Switch mailbox`}>
              <span className="crm-sidebar__space-icon" aria-hidden="true">
                <Mail size={15} />
              </span>
              <span className="crm-sidebar__space-text">
                <span className="crm-sidebar__space-name">{account.email}</span>
                <span className="crm-sidebar__space-privacy">
                  <span>On this device</span>
                </span>
              </span>
              <ChevronDown size={14} className="crm-sidebar__space-chevron" />
            </button>
          }
        />
        <DropdownMenuContent align="start" className="mail-menu">
          {accounts.map((a) => (
            <DropdownMenuItem key={a.id} onClick={() => onSwitch(a.id)}>
              <Mail size={14} /> <span className="mail-menu__label">{a.email}</span>
              {a.id === account.id && <Check size={14} className="mail-menu__check" />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onAdd}>
            <Plus size={14} /> Add a mailbox…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onSettings}>
            <Settings size={14} /> Mail settings…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <button type="button" className="btn-modern-primary mail-sidebar__write" onClick={onWrite} title="Write (N)">
        <SquarePen size={15} /> Write
      </button>

      {dragging ? (
        <nav className="crm-sidebar__nav mail-drops" aria-label="Make something of this email">
          <span className="crm-sidebar__heading">Drop it to make…</span>
          {zone('meeting', <CalendarPlus size={15} />, 'A meeting')}
          {zone('page', <FileText size={15} />, 'A page in Pages')}
          {zone('card', <KanbanSquare size={15} />, 'A card on a board')}
          {crmReady && zone('timeline', <Briefcase size={15} />, 'An entry on a CRM timeline')}
          <span className="crm-sidebar__heading">…or move it to a folder</span>
        </nav>
      ) : (
        <nav className="crm-sidebar__nav" aria-label="Your mail">
          {accounts.length > 1 && (
            <button type="button" className="crm-sidebar__item" data-active={view === 'unified' ? '' : undefined} aria-current={view === 'unified' ? 'page' : undefined} onClick={() => onView('unified')}>
              <span className="crm-sidebar__icon">
                <Layers size={16} />
              </span>
              <span className="crm-sidebar__label">All inboxes</span>
            </button>
          )}
          <button type="button" className="crm-sidebar__item" data-active={view === 'flagged' ? '' : undefined} aria-current={view === 'flagged' ? 'page' : undefined} onClick={() => onView('flagged')}>
            <span className="crm-sidebar__icon">
              <Flag size={16} />
            </span>
            <span className="crm-sidebar__label">Flagged</span>
            {flaggedCount > 0 && (
              <span className="crm-sidebar__count" data-due={dueCount ? '' : undefined} aria-label={`${flaggedCount} flagged${dueCount ? `, ${dueCount} due` : ''}`}>
                {flaggedCount}
              </span>
            )}
          </button>
          <button type="button" className="crm-sidebar__item" data-active={view === 'scheduled' ? '' : undefined} aria-current={view === 'scheduled' ? 'page' : undefined} onClick={() => onView('scheduled')}>
            <span className="crm-sidebar__icon">
              <Clock size={16} />
            </span>
            <span className="crm-sidebar__label">Scheduled</span>
            {scheduledCount > 0 && <span className="crm-sidebar__count">{scheduledCount}</span>}
          </button>
        </nav>
      )}

      <nav className="crm-sidebar__nav" aria-label="Folders">
        {folders === null && <span className="crm-sidebar__heading">Loading folders…</span>}
        {folders?.map((f) => {
          const snoozed = f.name.toLowerCase() === SNOOZE_FOLDER.toLowerCase();
          const active = view === 'folder' && f.path === folder;
          return (
            <button
              key={f.path}
              type="button"
              className="crm-sidebar__item"
              data-active={active ? '' : undefined}
              aria-current={active ? 'page' : undefined}
              onClick={() => onOpenFolder(f.path)}
              title={f.path}
              data-folder={f.path}
              onDragOver={(e) => {
                if (!dragging || f.path === dragging.folder || !e.dataTransfer.types.includes(EMAIL_DRAG_TYPE)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                e.currentTarget.setAttribute('data-over', '');
              }}
              onDragLeave={(e) => e.currentTarget.removeAttribute('data-over')}
              onDrop={(e) => {
                e.currentTarget.removeAttribute('data-over');
                const email = draggedEmail(e);
                if (!email || email.folder === f.path) return;
                e.preventDefault();
                onDrop(`folder:${f.path}`, email);
              }}
            >
              <span className="crm-sidebar__icon">{f.role ? ICONS[f.role] : snoozed ? <AlarmClock size={16} /> : <Folder size={16} />}</span>
              <span className="crm-sidebar__label">{folderLabel(f)}</span>
              {/* New mail matters in the Inbox and your own folders, not in Sent, Junk or Trash. */}
              {!!f.unread && f.role !== 'sent' && f.role !== 'junk' && f.role !== 'trash' && f.role !== 'drafts' && (
                <span className="crm-sidebar__count mail-sidebar__unread" aria-label={`${f.unread} unread`}>
                  {f.unread}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      {searches.length > 0 && (
        <nav className="crm-sidebar__nav" aria-label="Saved searches">
          <span className="crm-sidebar__heading">Searches</span>
          {searches.map((s) => (
            <div key={s.id} className="mail-saved">
              <button type="button" className="crm-sidebar__item" onClick={() => onSavedSearch(s)}>
                <span className="crm-sidebar__icon">
                  <Search size={15} />
                </span>
                <span className="crm-sidebar__label">{s.name}</span>
              </button>
              <button type="button" className="mail-saved__forget" aria-label={`Forget the search “${s.name}”`} onClick={() => onForgetSearch(s.id)}>
                <X size={12} />
              </button>
            </div>
          ))}
        </nav>
      )}
      <nav className="crm-sidebar__nav" aria-label="More">
        <button type="button" className="crm-sidebar__item" data-active={view === 'contacts' ? '' : undefined} aria-current={view === 'contacts' ? 'page' : undefined} onClick={() => onView('contacts')}>
          <span className="crm-sidebar__icon">
            <BookUser size={16} />
          </span>
          <span className="crm-sidebar__label">Contacts</span>
        </button>
        <button type="button" className="crm-sidebar__item" data-active={view === 'rules' ? '' : undefined} aria-current={view === 'rules' ? 'page' : undefined} onClick={() => onView('rules')}>
          <span className="crm-sidebar__icon">
            <ListFilter size={16} />
          </span>
          <span className="crm-sidebar__label">Rules & quick steps</span>
        </button>
        <button type="button" className="crm-sidebar__item" data-active={dayOpen ? '' : undefined} aria-pressed={dayOpen} onClick={onDay}>
          <span className="crm-sidebar__icon">
            <CalendarDays size={16} />
          </span>
          <span className="crm-sidebar__label">{dayOpen ? 'Fold the day away' : 'My day beside the mail'}</span>
        </button>
        {onSorted && (
          <button type="button" className="crm-sidebar__item" onClick={onSorted}>
            <span className="crm-sidebar__icon">
              <Sparkles size={16} />
            </span>
            <span className="crm-sidebar__label">Sorted by The Business</span>
            {!!leadCount && (
              <span className="crm-sidebar__count" aria-label={`${leadCount} possible lead${leadCount === 1 ? '' : 's'}`}>
                {leadCount}
              </span>
            )}
          </button>
        )}
      </nav>
    </aside>
  );
};
