import React, { useState } from 'react';
import { Briefcase, Check, ChevronsUpDown, FlaskConical, LayoutGrid, List, Lock, LogOut, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Rows3, Trash2, UserPlus, Users } from 'lucide-react';
import type { CrmRecordType, ViewType } from '../../types/crm';
import { RECORD_TYPES, recordTypesFor, spaceKind } from '../../lib/crm/schema';
import { createSpace, deleteMyCrmData, deleteSpace, isPrivateSpace, leaveSpace, loadSampleData, recordsInSpace, setActiveSpaceId, updateSpace, useCrmState, viewsFor, visibleSpaces } from '../../lib/crm/store';
import type { CrmRoute } from '../../lib/crm/route';
import { confirmAction } from '../../lib/confirm';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { CrmDialog, DialogButtons, FormField, TextInput } from './forms';
import { CAMPAIGNS_ICON, COACH_ICON, CUSTOMISE_ICON, CVS_ICON, DASHBOARD_ICON, DISCOVER_ICON, MESSAGES_ICON, NOTES_ICON, PROFILE_ICON, RECORD_ICONS, TASKS_ICON, TEMPLATES_ICON } from './icons';
import { firstName, useCrm } from './CrmContext';
import { ACCESS_LABEL, ACCESS_SHORT, ShareSpaceDialog } from './ShareSpaceDialog';

/**
 * The CRM's own sidebar (Frappe's app sidebar): the space you're in, the CRM's
 * sections with counts, and your pinned views. Collapses to icons.
 */
const COLLAPSED_KEY = 'liferos.crm.sidebarCollapsed';
const SPACE_ICONS = ['💼', '🚀', '🏢', '🤝', '🎯', '💍', '🛠️', '🌍'];
const VIEW_ICON: Record<ViewType, React.ReactNode> = { list: <List size={15} />, group: <Rows3 size={15} />, kanban: <LayoutGrid size={15} /> };

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === 'yes';
  } catch {
    return false;
  }
}

interface NavItemProps {
  icon: React.ReactNode;
  label: string;
  count?: number;
  active: boolean;
  collapsed: boolean;
  onClick: () => void;
}

function NavItem({ icon, label, count, active, collapsed, onClick }: NavItemProps) {
  return (
    <button type="button" className="crm-sidebar__item" data-active={active ? '' : undefined} aria-current={active ? 'page' : undefined} onClick={onClick} title={collapsed ? label : undefined}>
      <span className="crm-sidebar__icon" aria-hidden="true">
        {icon}
      </span>
      {!collapsed && <span className="crm-sidebar__label">{label}</span>}
      {!collapsed && count !== undefined && count > 0 && <span className="crm-sidebar__count">{count}</span>}
    </button>
  );
}

export const CrmAppSidebar: React.FC<{ route: CrmRoute }> = ({ route }) => {
  const { personId, people, space, access, canShare, navigate } = useCrm();
  const crm = useCrmState();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  // The name-and-icon dialog, for a new space or renaming the current one.
  const [newSpace, setNewSpace] = useState<{ name: string; icon: string; renaming?: boolean } | null>(null);
  const [sharing, setSharing] = useState(false);
  const ownerName = firstName(people[space.ownerId]?.name ?? 'Someone else');
  const privacy = access !== 'owner' ? `${ownerName}’s · ${ACCESS_SHORT[access]}` : isPrivateSpace(space) ? 'Private' : `Shared with ${space.members.length}`;
  const spaces = visibleSpaces(crm, personId);
  const pinned = viewsFor(crm, personId, space.id).filter((v) => v.pinned);
  const myOpenTasks = crm.tasks.filter((t) => t.spaceId === space.id && t.assigneeId === personId && t.status !== 'done' && t.status !== 'canceled').length;
  // Conversations with a new message you haven't opened yet (their notification is unread).
  const unreadMessages = crm.notifications.filter((n) => n.personId === personId && n.kind === 'message' && n.spaceId === space.id && !n.readAt).length;
  const owned = crm.spaces.filter((s) => s.ownerId === personId);

  const toggleCollapsed = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, c ? 'no' : 'yes');
      } catch {
        // not remembered
      }
      return !c;
    });

  const switchTo = (spaceId: string) => {
    setActiveSpaceId(personId, spaceId);
    const next = crm.spaces.find((s) => s.id === spaceId);
    if (next && spaceKind(next) === 'jobs') navigate({ page: 'discover' });
    else navigate({ page: 'list', type: route.page === 'list' || route.page === 'record' ? route.type : 'lead' });
  };

  const newJobSearch = () => {
    const created = createSpace(personId, 'My job search', '🎯', 'jobs');
    setActiveSpaceId(personId, created.id);
    navigate({ page: 'profile' });
  };
  const jobs = spaceKind(space) === 'jobs';
  const suggestedCount = jobs ? recordsInSpace(crm, personId, space.id, 'application').filter((a) => a.status === 'suggested').length : 0;

  const deleteMine = async () => {
    const ok = await confirmAction({
      title: 'Delete your CRM data?',
      description:
        owned.length === 0
          ? 'You don’t own any CRM spaces, so there’s nothing of yours to delete.'
          : `Deletes the ${owned.length === 1 ? 'space' : `${owned.length} spaces`} you own (${owned.map((s) => s.name).join(', ')}) with all their records, notes and tasks. Spaces other people own are not touched.`,
      confirmLabel: 'Delete My CRM Data',
    });
    if (ok && owned.length) {
      await deleteMyCrmData(personId);
      navigate({ page: 'list', type: 'lead' }, { replace: true });
    }
  };

  const removeSpace = async () => {
    const count = (list: { spaceId?: string }[]) => list.filter((i) => i.spaceId === space.id).length;
    const records = count(crm.records);
    const extras = count(crm.notes) + count(crm.tasks);
    const ok = await confirmAction({
      title: `Delete the space “${space.name}”?`,
      description: `Its ${records} record${records === 1 ? '' : 's'}${extras ? ` and ${extras} notes and tasks` : ''} are deleted with it. Your other spaces are not touched. This can't be undone.`,
      confirmLabel: 'Delete Space',
    });
    if (ok && deleteSpace(personId, space.id)) navigate({ page: 'list', type: 'lead' }, { replace: true });
  };

  const leave = async () => {
    const ok = await confirmAction({
      title: `Leave “${space.name}”?`,
      description: `You’ll stop seeing this space and everything in it. ${ownerName} keeps it, and can share it with you again.`,
      confirmLabel: 'Leave Space',
    });
    if (ok && leaveSpace(personId, space.id)) navigate({ page: 'list', type: 'lead' }, { replace: true });
  };

  const activeType: CrmRecordType | null = route.page === 'list' || route.page === 'record' ? route.type : null;

  return (
    <aside className="crm-sidebar" data-collapsed={collapsed ? '' : undefined} aria-label="CRM">
      <DropdownMenu>
        <DropdownMenuTrigger render={<button type="button" className="crm-sidebar__space" title={collapsed ? space.name : `${space.name} · ${privacy}`} />}>
          <span className="crm-sidebar__space-icon" aria-hidden="true">
            {space.icon}
          </span>
          {!collapsed && (
            <>
              <span className="crm-sidebar__space-text">
                <span className="crm-sidebar__space-name">{space.name}</span>
                <span className="crm-sidebar__space-privacy">
                  {access === 'owner' && isPrivateSpace(space) ? <Lock size={10} /> : <Users size={10} />}
                  <span>{privacy}</span>
                </span>
              </span>
              <ChevronsUpDown size={14} className="crm-sidebar__space-chevron" />
            </>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" style={{ minWidth: 250 }}>
          <DropdownMenuGroup>
            <DropdownMenuLabel>Your spaces</DropdownMenuLabel>
            <p className="crm-menu-hint" style={{ marginTop: 0 }}>
              {crm.source === 'online' ? 'Saved online, on every device' : 'Saved in this browser only'}
            </p>
            {spaces.map((s) => (
              <DropdownMenuItem key={s.id} onClick={() => switchTo(s.id)}>
                <span aria-hidden="true">{s.icon}</span> {s.name}
                {s.ownerId !== personId && <span className="crm-menu-owner">{firstName(people[s.ownerId]?.name ?? 'Someone else')}’s</span>}
                {s.id === space.id && <Check size={13} style={{ marginLeft: 'auto' }} />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>This space</DropdownMenuLabel>
            {access !== 'owner' && (
              <p className="crm-menu-hint" style={{ marginTop: 0 }}>
                Shared with you by {ownerName} · {ACCESS_LABEL[access]}
              </p>
            )}
            {canShare && (
              <DropdownMenuItem onClick={() => setSharing(true)}>
                <UserPlus size={13} /> Share…
              </DropdownMenuItem>
            )}
            {access === 'owner' && (
              <>
                <DropdownMenuItem onClick={() => setNewSpace({ name: space.name, icon: space.icon, renaming: true })}>
                  <Pencil size={13} /> Rename…
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onClick={removeSpace}>
                  <Trash2 size={13} /> Delete this space…
                </DropdownMenuItem>
              </>
            )}
            {access !== 'owner' && (
              <DropdownMenuItem variant="destructive" onClick={leave}>
                <LogOut size={13} /> Leave this space…
              </DropdownMenuItem>
            )}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setNewSpace({ name: '', icon: SPACE_ICONS[spaces.length % SPACE_ICONS.length] })}>
            <Plus size={13} /> New sales space…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={newJobSearch}>
            <Briefcase size={13} /> New job search
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={async () => {
              const id = await loadSampleData(personId);
              setActiveSpaceId(personId, id);
              navigate({ page: 'list', type: 'deal' });
            }}
          >
            <FlaskConical size={13} /> {crm.spaces.some((s) => s.sample && s.ownerId === personId) ? 'Reset my sample data' : 'Add sample data'}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={deleteMine}>
            <Trash2 size={13} /> Delete my CRM data…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <nav className="crm-sidebar__nav">
        {jobs ? (
          <>
            <NavItem icon={DISCOVER_ICON} label="Discover" count={suggestedCount} active={route.page === 'discover'} collapsed={collapsed} onClick={() => navigate({ page: 'discover' })} />
            <NavItem icon={CVS_ICON} label="CVs & letters" active={route.page === 'cvs'} collapsed={collapsed} onClick={() => navigate({ page: 'cvs' })} />
            <NavItem icon={COACH_ICON} label="Career coach" active={route.page === 'coach'} collapsed={collapsed} onClick={() => navigate({ page: 'coach' })} />
            <NavItem icon={DASHBOARD_ICON} label="Insights" active={route.page === 'dashboard'} collapsed={collapsed} onClick={() => navigate({ page: 'dashboard' })} />
          </>
        ) : (
          <NavItem icon={DASHBOARD_ICON} label="Dashboard" active={route.page === 'dashboard'} collapsed={collapsed} onClick={() => navigate({ page: 'dashboard' })} />
        )}
        {recordTypesFor(space).map((type) => (
          <NavItem
            key={type}
            icon={RECORD_ICONS[type]}
            label={RECORD_TYPES[type].pluralLabel}
            count={recordsInSpace(crm, personId, space.id, type).length}
            active={activeType === type && !(route.page === 'list' && route.viewId)}
            collapsed={collapsed}
            onClick={() => navigate({ page: 'list', type })}
          />
        ))}
        <NavItem icon={NOTES_ICON} label="Notes" active={route.page === 'notes'} collapsed={collapsed} onClick={() => navigate({ page: 'notes' })} />
        <NavItem icon={TASKS_ICON} label="Tasks" count={myOpenTasks} active={route.page === 'tasks'} collapsed={collapsed} onClick={() => navigate({ page: 'tasks' })} />
        <NavItem icon={MESSAGES_ICON} label="Messages" count={unreadMessages} active={route.page === 'messages'} collapsed={collapsed} onClick={() => navigate({ page: 'messages' })} />
        <NavItem icon={TEMPLATES_ICON} label="Email templates" active={route.page === 'templates'} collapsed={collapsed} onClick={() => navigate({ page: 'templates' })} />
        {!jobs && (
          <NavItem
            icon={CAMPAIGNS_ICON}
            label="Campaigns"
            active={route.page === 'campaigns' || route.page === 'campaign'}
            collapsed={collapsed}
            onClick={() => navigate({ page: 'campaigns' })}
          />
        )}
        {jobs && <NavItem icon={PROFILE_ICON} label="Profile" active={route.page === 'profile'} collapsed={collapsed} onClick={() => navigate({ page: 'profile' })} />}
        {canShare && (
          <NavItem icon={CUSTOMISE_ICON} label="Customise" active={route.page === 'customise'} collapsed={collapsed} onClick={() => navigate({ page: 'customise' })} />
        )}
      </nav>

      {pinned.length > 0 && (
        <nav className="crm-sidebar__nav" aria-label="Pinned views">
          {!collapsed && <span className="crm-sidebar__heading">Pinned views</span>}
          {pinned.map((view) => (
            <NavItem
              key={view.id}
              icon={VIEW_ICON[view.viewType]}
              label={view.name}
              active={route.page === 'list' && route.viewId === view.id}
              collapsed={collapsed}
              onClick={() => navigate({ page: 'list', type: view.recordType, viewId: view.id })}
            />
          ))}
        </nav>
      )}

      <span className="crm-sidebar__spacer" />
      <button type="button" className="crm-sidebar__item" onClick={toggleCollapsed} title={collapsed ? 'Expand' : undefined}>
        <span className="crm-sidebar__icon" aria-hidden="true">
          {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
        </span>
        {!collapsed && <span className="crm-sidebar__label">Collapse</span>}
      </button>

      <ShareSpaceDialog open={sharing} onOpenChange={setSharing} />
      <CrmDialog
        open={newSpace !== null}
        onOpenChange={(o) => !o && setNewSpace(null)}
        title={newSpace?.renaming ? 'Rename space' : 'New space'}
        description={newSpace?.renaming ? undefined : 'A separate sales pipeline with its own records — for example “My consulting” or “Wedding vendors”. Only you can see it until you share it.'}
        width={440}
        onSubmit={() => {
          if (!newSpace?.name.trim()) return;
          if (newSpace.renaming) {
            updateSpace(space.id, { name: newSpace.name.trim(), icon: newSpace.icon });
            setNewSpace(null);
            return;
          }
          const created = createSpace(personId, newSpace.name.trim(), newSpace.icon);
          setNewSpace(null);
          switchTo(created.id);
        }}
        footer={<DialogButtons onCancel={() => setNewSpace(null)} submitLabel={newSpace?.renaming ? 'Save' : 'Create Space'} disabled={!newSpace?.name.trim()} />}
      >
        <FormField label="Name" wide>
          <TextInput autoFocus value={newSpace?.name ?? ''} onChange={(e) => setNewSpace((s) => (s ? { ...s, name: e.target.value } : s))} />
        </FormField>
        <FormField label="Icon" wide>
          <span className="crm-icon-choices" role="radiogroup" aria-label="Icon">
            {SPACE_ICONS.map((icon) => (
              <button
                key={icon}
                type="button"
                role="radio"
                aria-checked={newSpace?.icon === icon}
                className="crm-icon-choice"
                data-active={newSpace?.icon === icon ? '' : undefined}
                onClick={() => setNewSpace((s) => (s ? { ...s, icon } : s))}
              >
                {icon}
              </button>
            ))}
          </span>
        </FormField>
      </CrmDialog>
    </aside>
  );
};
