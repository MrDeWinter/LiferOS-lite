import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Download,
  LayoutGrid,
  List,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Rows3,
  Search,
  Trash2,
  Upload,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import type { CrmRecord, CrmRecordType, CrmView, ViewSettings, ViewType } from '../../types/crm';
import { MARKETING_OPTIONS, RECORD_TYPES, fieldOf, fieldPatch, statusesOf } from '../../lib/crm/schema';
import { applyView, defaultViewSettings, groupRecords } from '../../lib/crm/query';
import { rawValue } from '../../lib/crm/display';
import { deleteRecords, deleteView, newId, nowIso, recordsInSpace, saveView, updateRecord, useCrmState, viewsFor } from '../../lib/crm/store';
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
import { RecordTable } from './RecordTable';
import { KanbanBoard } from './KanbanBoard';
import { CloseDateReview, useDealsToCheck } from './CloseDateCheck';
import { ViewControls } from './ViewControls';
import { CreateRecordDialog, LostReasonDialog } from './dialogs';
import { CrmDialog, DialogButtons, FormField, TextInput } from './forms';
import { RECORD_ICON_TYPES, RECORD_ICONS } from './icons';
import { Spot } from '../illustrations/Spot';
import { firstName, useCrm } from './CrmContext';
import { ExportDialog, ImportDialog } from './ImportExport';

const VIEW_TYPES: { id: ViewType; label: string; icon: React.ReactNode }[] = [
  { id: 'list', label: 'List', icon: <List size={14} /> },
  { id: 'group', label: 'Group by', icon: <Rows3 size={14} /> },
  { id: 'kanban', label: 'Kanban', icon: <LayoutGrid size={14} /> },
];

const PAGE_SIZES = [20, 50, 100];

/** Your default list setup per space and type (unsaved changes to "All …" are remembered, as in Frappe). */
function defaultKey(personId: string, spaceId: string, type: CrmRecordType) {
  return `liferos.crm.list.${personId}.${spaceId}.${type}`;
}

function loadDefault(key: string, type: CrmRecordType): ViewSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as ViewSettings | null;
    if (saved && Array.isArray(saved.filters) && Array.isArray(saved.columns)) return { ...defaultViewSettings(type), ...saved };
  } catch {
    // fall back to the defaults
  }
  return defaultViewSettings(type);
}

const settingsOf = (view: CrmView): ViewSettings => ({
  viewType: view.viewType,
  filters: view.filters,
  sort: view.sort,
  columns: view.columns,
  groupBy: view.groupBy,
  cardFields: view.cardFields,
});

const same = (a: ViewSettings, b: ViewSettings) => JSON.stringify(a) === JSON.stringify(b);

export const ListPage: React.FC<{ type: CrmRecordType; viewId?: string }> = ({ type, viewId }) => {
  const { personId, people, space, ctx, navigate, canEdit } = useCrm();
  const crm = useCrmState();
  const def = RECORD_TYPES[type];
  const views = viewsFor(crm, personId, space.id, type);
  const savedView = views.find((v) => v.id === viewId);
  const storageKey = defaultKey(personId, space.id, type);

  const [settings, setSettings] = useState<ViewSettings>(() => (savedView ? settingsOf(savedView) : loadDefault(storageKey, type)));
  const [search, setSearch] = useState('');
  const [statusQuick, setStatusQuick] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZES[0]);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState<{ defaults?: Record<string, string> } | null>(null);
  // Export or import, while its dialog is open.
  const [transfer, setTransfer] = useState<'export' | 'export-selected' | 'import' | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const toCheck = useDealsToCheck();
  const [losing, setLosing] = useState<{ records: CrmRecord[]; status: string } | null>(null);
  const [naming, setNaming] = useState<{ mode: 'new' | 'rename'; name: string } | null>(null);

  // A different list or saved view: load its setup and start fresh.
  useEffect(() => {
    setSettings(savedView ? settingsOf(savedView) : loadDefault(storageKey, type));
    setSearch('');
    setStatusQuick('');
    setSelected(new Set());
    setLimit(pageSize);
    // savedView is looked up from viewId; reloading only when the id changes keeps unsaved edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, viewId, storageKey]);

  const changeSettings = (next: ViewSettings) => {
    setSettings(next);
    if (!savedView) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // not remembered
      }
    }
  };
  const modified = savedView ? !same(settingsOf(savedView), settings) : false;

  const all = useMemo(() => recordsInSpace(crm, personId, space.id, type), [crm, personId, space.id, type]);
  const shown = useMemo(() => {
    const quick = [
      ...settings.filters,
      ...(statusQuick ? [{ field: 'status', op: 'is' as const, value: statusQuick }] : []),
      ...(onlyMine ? [{ field: 'ownerId', op: 'is' as const, value: personId }] : []),
    ];
    return applyView(all, { ...settings, filters: quick }, search, type, ctx);
  }, [all, settings, statusQuick, onlyMine, search, type, ctx, personId]);

  const groups = useMemo(
    () => (settings.viewType === 'list' ? null : groupRecords(shown, settings.groupBy ?? defaultViewSettings(type).groupBy!, type, ctx)),
    [shown, settings.viewType, settings.groupBy, type, ctx],
  );

  // ---- Changes -------------------------------------------------------------------

  const isLostStatus = (status: string) => statusesOf(space, type).find((s) => s.id === status)?.outcome === 'lost';

  const moveTo = (record: CrmRecord, value: string) => {
    const field = settings.groupBy ?? 'status';
    if (rawValue(record, field) === value) return;
    if (field === 'status' && isLostStatus(value)) {
      setLosing({ records: [record], status: value });
      return;
    }
    const fd = fieldOf(type, field, space);
    const next = fd?.kind === 'people' ? [value] : value || undefined;
    updateRecord(personId, record.id, fieldPatch(record, field, next), people);
  };

  const setStatusFor = (records: CrmRecord[], status: string) => {
    if (isLostStatus(status)) setLosing({ records, status });
    else records.forEach((r) => updateRecord(personId, r.id, { status } as Partial<CrmRecord>, people));
  };

  const selectedRecords = all.filter((r) => selected.has(r.id));

  const removeSelected = async () => {
    const n = selectedRecords.length;
    const ok = await confirmAction({
      title: `Delete ${n} ${n === 1 ? def.label.toLowerCase() : def.pluralLabel.toLowerCase()}?`,
      description: `Their notes, tasks and history are deleted too. This can't be undone.`,
      confirmLabel: `Delete ${n === 1 ? def.label : def.pluralLabel}`,
    });
    if (ok) {
      deleteRecords(personId, selectedRecords.map((r) => r.id));
      setSelected(new Set());
    }
  };

  // ---- Saved views ----------------------------------------------------------------

  const saveAsNew = (name: string) => {
    const time = nowIso();
    const view: CrmView = { ...settings, id: newId('view'), spaceId: space.id, recordType: type, ownerId: personId, name, pinned: false, shared: false, createdAt: time, updatedAt: time };
    saveView(view);
    navigate({ page: 'list', type, viewId: view.id });
  };
  const updateSaved = (patch: Partial<CrmView>) => savedView && saveView({ ...savedView, ...patch });
  const removeSaved = async () => {
    if (!savedView) return;
    if (await confirmAction({ title: `Delete the view "${savedView.name}"?`, description: 'The records stay; only this saved view is removed.', confirmLabel: 'Delete View' })) {
      deleteView(savedView.id);
      navigate({ page: 'list', type }, { replace: true });
    }
  };

  const viewType = VIEW_TYPES.find((v) => v.id === settings.viewType) ?? VIEW_TYPES[0];
  const statusChoices = statusesOf(space, type);
  const mine = savedView ? savedView.ownerId === personId : true;
  const listed = settings.viewType === 'list' ? shown.slice(0, limit) : shown;

  return (
    <div className="crm-view">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <button type="button" className="crm-breadcrumbs__root" onClick={() => navigate({ page: 'list', type })}>
            <span aria-hidden="true">{RECORD_ICONS[type]}</span>
            {def.pluralLabel}
          </button>
          <span className="crm-breadcrumbs__sep">/</span>
          <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className="crm-breadcrumbs__view" />}>
              {viewType.icon}
              {savedView ? savedView.name : viewType.label}
              <ChevronDown size={13} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" style={{ minWidth: 240 }}>
              <DropdownMenuGroup>
                <DropdownMenuLabel>Show as</DropdownMenuLabel>
                {VIEW_TYPES.map((v) => (
                  <DropdownMenuItem key={v.id} onClick={() => changeSettings({ ...settings, viewType: v.id })}>
                    {v.icon} {v.label}
                    {settings.viewType === v.id && <Check size={13} style={{ marginLeft: 'auto' }} />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Views</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => navigate({ page: 'list', type })}>
                  {RECORD_ICONS[type]} All {def.pluralLabel.toLowerCase()}
                  {!savedView && <Check size={13} style={{ marginLeft: 'auto' }} />}
                </DropdownMenuItem>
                {views.map((v) => (
                  <DropdownMenuItem key={v.id} onClick={() => navigate({ page: 'list', type, viewId: v.id })}>
                    {VIEW_TYPES.find((t) => t.id === v.viewType)?.icon} {v.name}
                    {v.shared && <Users size={12} style={{ opacity: 0.6 }} />}
                    {v.id === savedView?.id && <Check size={13} style={{ marginLeft: 'auto' }} />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setNaming({ mode: 'new', name: '' })}>
                <Plus size={13} /> Save as new view…
              </DropdownMenuItem>
              {savedView && mine && (
                <>
                  <DropdownMenuItem onClick={() => setNaming({ mode: 'rename', name: savedView.name })}>
                    <Pencil size={13} /> Rename…
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => updateSaved({ pinned: !savedView.pinned })}>
                    {savedView.pinned ? <PinOff size={13} /> : <Pin size={13} />} {savedView.pinned ? 'Unpin from sidebar' : 'Pin to sidebar'}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => updateSaved({ shared: !savedView.shared })}>
                    <Users size={13} /> {savedView.shared ? 'Make private' : 'Share with this space'}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => saveAsNew(`${savedView.name} (copy)`)}>
                    <Copy size={13} /> Duplicate
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={removeSaved}>
                    <Trash2 size={13} /> Delete view
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </nav>
        <div className="crm-page-header__actions">
          <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className="crm-icon-btn" aria-label="More options" title="More options" />}>
              <MoreHorizontal size={16} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setTransfer('export')}>
                <Download size={13} /> Export {shown.length}…
              </DropdownMenuItem>
              {canEdit && (
                <DropdownMenuItem onClick={() => setTransfer('import')}>
                  <Upload size={13} /> Import {def.pluralLabel.toLowerCase()}…
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {type === 'deal' && toCheck.length > 0 && (
            <button type="button" className="btn-modern-secondary crm-check-btn" onClick={() => setReviewing(true)} title="Open deals whose expected close date has passed">
              <AlertTriangle size={13} /> {toCheck.length} to check
            </button>
          )}
          {canEdit && (
            <button type="button" className="btn-modern-primary crm-create" onClick={() => setCreating({})}>
              <Plus size={14} /> Create
            </button>
          )}
        </div>
      </header>

      <div className="crm-toolbar">
        <div className="crm-toolbar__quick">
          <label className="crm-search">
            <Search size={13} aria-hidden="true" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setSearch('')} placeholder={`Search ${def.pluralLabel.toLowerCase()}`} aria-label={`Search ${def.pluralLabel.toLowerCase()}`} />
            {search && (
              <button type="button" className="crm-search__clear" onClick={() => setSearch('')} aria-label="Clear search">
                <X size={12} />
              </button>
            )}
          </label>
          {statusChoices.length > 0 && (
            <label className="crm-control crm-control--select" data-active={statusQuick ? '' : undefined}>
              <select value={statusQuick} onChange={(e) => setStatusQuick(e.target.value)} aria-label={type === 'deal' ? 'Stage' : 'Status'}>
                <option value="">{type === 'deal' ? 'Any stage' : 'Any status'}</option>
                {statusChoices.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="button" className="crm-control" data-active={onlyMine ? '' : undefined} aria-pressed={onlyMine} onClick={() => setOnlyMine((v) => !v)}>
            <UserRound size={13} /> Only mine
          </button>
        </div>
        <div className="crm-toolbar__right">
          {modified && mine && (
            <>
              <button type="button" className="btn-modern-ghost" onClick={() => savedView && setSettings(settingsOf(savedView))}>
                Discard
              </button>
              <button type="button" className="btn-modern-secondary" onClick={() => updateSaved(settings)}>
                Save changes
              </button>
            </>
          )}
          <ViewControls type={type} settings={settings} onChange={changeSettings} records={all} />
        </div>
      </div>

      <div className="crm-view__body" data-kind={settings.viewType}>
        {all.length === 0 ? (
          <div className="crm-empty">
            <Spot kind="records" icon={RECORD_ICON_TYPES[type]} />
            <p className="t-title3" style={{ margin: 0 }}>No {def.pluralLabel.toLowerCase()} yet</p>
            <p className="t-subheadline" style={{ margin: '0.35rem 0 1rem' }}>{def.description}.</p>
            {canEdit && (
              <button type="button" className="btn-modern-primary" onClick={() => setCreating({})}>
                <Plus size={14} /> Create {def.label.toLowerCase()}
              </button>
            )}
          </div>
        ) : shown.length === 0 && settings.viewType !== 'kanban' ? (
          <div className="crm-empty">
            <Spot kind="search" icon={RECORD_ICON_TYPES[type]} />
            <p className="t-title3" style={{ margin: 0 }}>Nothing matches</p>
            <p className="t-subheadline" style={{ margin: '0.35rem 0 0' }}>Try another search, or clear the filters.</p>
          </div>
        ) : settings.viewType === 'kanban' && groups ? (
          <KanbanBoard
            type={type}
            groups={groups}
            groupBy={settings.groupBy ?? 'status'}
            cardFields={settings.cardFields ?? []}
            onOpen={(r) => navigate({ page: 'record', type, id: r.id })}
            onMove={moveTo}
            readOnly={!canEdit}
            onCreateIn={(value) => setCreating({ defaults: { [settings.groupBy ?? 'status']: value } })}
          />
        ) : (
          <RecordTable
            type={type}
            records={listed}
            groups={groups ?? undefined}
            columns={settings.columns}
            sort={settings.sort}
            onSortChange={(sort) => changeSettings({ ...settings, sort })}
            selected={selected}
            onSelectedChange={setSelected}
            onOpen={(r) => navigate({ page: 'record', type, id: r.id })}
          />
        )}
      </div>

      {settings.viewType === 'list' && shown.length > 0 && (
        <footer className="crm-view__footer">
          <span>
            {Math.min(limit, shown.length)} of {shown.length}
          </span>
          <span className="crm-view__footer-actions">
            <label className="crm-control crm-control--select">
              <select
                value={pageSize}
                onChange={(e) => {
                  const size = Number(e.target.value);
                  setPageSize(size);
                  setLimit(size);
                }}
                aria-label="Rows per page"
              >
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n} per page
                  </option>
                ))}
              </select>
            </label>
            {limit < shown.length && (
              <button type="button" className="btn-modern-secondary" onClick={() => setLimit((l) => l + pageSize)}>
                Load more
              </button>
            )}
          </span>
        </footer>
      )}

      {selected.size > 0 && (
        <div className="crm-bulk" role="toolbar" aria-label="Selected records">
          <span className="crm-bulk__count">{selected.size} selected</span>
          {canEdit && statusChoices.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className="btn-modern-ghost" />}>
                {type === 'deal' ? 'Set stage' : 'Set status'} <ChevronDown size={13} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {statusChoices.map((s) => (
                  <DropdownMenuItem key={s.id} onClick={() => setStatusFor(selectedRecords, s.id)}>
                    <span className="crm-pill" data-color={s.color} style={{ padding: 0, border: 0, background: 'none' }}><span className="crm-pill__dot" /></span>
                    {s.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {canEdit && (type === 'lead' || type === 'contact') && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className="btn-modern-ghost" />}>
                Campaign emails <ChevronDown size={13} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {[...MARKETING_OPTIONS, { value: '', label: 'Not asked' }].map((o) => (
                  <DropdownMenuItem key={o.value || 'unset'} onClick={() => selectedRecords.forEach((r) => updateRecord(personId, r.id, { marketing: o.value || undefined } as Partial<CrmRecord>, people))}>
                    {o.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {canEdit && (<>
          <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className="btn-modern-ghost" />}>
              Assign to <ChevronDown size={13} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {Object.entries(people)
                .filter(([id]) => id === space.ownerId || space.members.some((m) => m.personId === id))
                .map(([id, p]) => (
                  <DropdownMenuItem
                    key={id}
                    onClick={() => selectedRecords.forEach((r) => !r.assignedTo.includes(id) && updateRecord(personId, r.id, { assignedTo: [...r.assignedTo, id] } as Partial<CrmRecord>, people))}
                  >
                    <span className="person-avatar" data-person={id} style={{ width: 18, height: 18, fontSize: '0.625rem' }}>{p.avatar}</span>
                    {firstName(p.name)}
                  </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className="btn-modern-ghost" />}>
              Set owner <ChevronDown size={13} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {Object.entries(people)
                .filter(([id]) => id === space.ownerId || space.members.some((m) => m.personId === id))
                .map(([id, p]) => (
                  <DropdownMenuItem key={id} onClick={() => selectedRecords.forEach((r) => updateRecord(personId, r.id, { ownerId: id } as Partial<CrmRecord>, people))}>
                    <span className="person-avatar" data-person={id} style={{ width: 18, height: 18, fontSize: '0.625rem' }}>{p.avatar}</span>
                    {firstName(p.name)}
                  </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <button type="button" className="btn-modern-ghost crm-bulk__danger" onClick={removeSelected}>
            <Trash2 size={13} /> Delete
          </button>
          </>)}
          <button type="button" className="btn-modern-ghost" onClick={() => setTransfer('export-selected')}>
            <Download size={13} /> Export
          </button>
          <button type="button" className="crm-icon-btn" onClick={() => setSelected(new Set())} aria-label="Clear selection">
            <X size={14} />
          </button>
        </div>
      )}

      {type === 'deal' && <CloseDateReview open={reviewing} onOpenChange={setReviewing} />}
      <CreateRecordDialog
        open={creating !== null}
        onOpenChange={(open) => !open && setCreating(null)}
        type={type}
        defaults={creating?.defaults}
        onCreated={(record) => navigate({ page: 'record', type, id: record.id })}
      />
      {(transfer === 'export' || transfer === 'export-selected') && (
        <ExportDialog type={type} records={transfer === 'export' ? shown : selectedRecords} selected={transfer === 'export-selected'} columns={settings.columns} onClose={() => setTransfer(null)} />
      )}
      {transfer === 'import' && <ImportDialog type={type} onClose={() => setTransfer(null)} />}
      <LostReasonDialog
        open={losing !== null}
        record={losing?.records[0] ?? null}
        onCancel={() => setLosing(null)}
        onConfirm={(reason, note) => {
          losing?.records.forEach((r) => updateRecord(personId, r.id, { status: losing.status, lostReason: reason, lostNote: note || undefined } as Partial<CrmRecord>, people));
          setLosing(null);
        }}
      />
      <CrmDialog
        open={naming !== null}
        onOpenChange={(open) => !open && setNaming(null)}
        title={naming?.mode === 'rename' ? 'Rename view' : 'Save as a new view'}
        description={naming?.mode === 'new' ? 'Keeps these filters, sort and columns. Only you see it until you share it.' : undefined}
        width={420}
        onSubmit={() => {
          const name = naming?.name.trim();
          if (!name) return;
          if (naming?.mode === 'rename') updateSaved({ name });
          else saveAsNew(name);
          setNaming(null);
        }}
        footer={<DialogButtons onCancel={() => setNaming(null)} submitLabel={naming?.mode === 'rename' ? 'Rename' : 'Save View'} disabled={!naming?.name.trim()} />}
      >
        <FormField label="Name" wide>
          <TextInput autoFocus value={naming?.name ?? ''} onChange={(e) => setNaming((n) => (n ? { ...n, name: e.target.value } : n))} placeholder={`e.g. Hot ${def.pluralLabel.toLowerCase()} this month`} />
        </FormField>
      </CrmDialog>
    </div>
  );
};
