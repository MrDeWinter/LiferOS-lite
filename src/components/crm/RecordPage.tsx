import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, CalendarPlus, ChevronDown, ChevronRight, Globe, Mail, MessageCircle, MoreHorizontal, PenLine, Phone, Plus, Trash2, X } from 'lucide-react';
import { openMeeting } from '../../lib/calendar/meetings';
import type { CrmNote, CrmRecord, CrmRecordType, CrmTask, Deal, Lead, Organization } from '../../types/crm';
import { RECORD_TYPES, WORK_MODES, fieldOf, fieldPatch, panelSections, recordTitle, statusesOf, type FieldDef } from '../../lib/crm/schema';
import { deleteRecords, updateRecord, useCrmState } from '../../lib/crm/store';
import { addressesOf, emailsFor } from '../../lib/crm/emails';
import { conversationFor, phonesOf } from '../../lib/crm/phones';
import { phoneCountry } from '../../lib/whatsapp/crmWhatsApp';
import { formatLocation, formatMoney, hrefFor } from '../../lib/crm/format';
import type { RecordTab } from '../../lib/crm/route';
import { confirmAction } from '../../lib/confirm';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { RecordAvatar, StatusPill, statusOf } from './cells';
import { EditableField } from './EditableField';
import { ActivityTimeline } from './ActivityTimeline';
import { NoteCards, TaskList } from './TaskList';
import { ConvertLeadDialog, LostReasonDialog, NoteDialog, TaskDialog } from './dialogs';
import { RECORD_ICONS } from './icons';
import { ResizeHandle, useResizableWidth } from './ResizeHandle';
import { AssignTo } from './AssignTo';
import { ReplyChip } from './ReplyChip';
import { DealProducts } from './DealProducts';
import { CloseDateBanner } from './CloseDateCheck';
import { ApplicationInterviews } from './jobs/ApplicationInterviews';
import { ApplicationOffer } from './jobs/ApplicationOffer';
import { ApplicationCoach } from './jobs/ApplicationCoach';
import { ApplicationCvCheck } from './jobs/ApplicationCvCheck';
import { FilesTab } from './FilesTab';
import { EmailsTab, writeEmailFrom } from './EmailsTab';
import { MessagesTab } from './MessagesTab';
import { useCrm } from './CrmContext';

/**
 * A lead, deal, contact or organization (Frappe's record page): header with
 * status and actions, a timeline with notes and tasks on the left, and
 * "About this …" with every field editable in place on the right.
 */
interface RecordPageProps {
  type: CrmRecordType;
  id: string;
  tab?: RecordTab;
}

function subtitle(record: CrmRecord, lookup: Map<string, CrmRecord>): string {
  switch (record.type) {
    case 'lead':
      return [record.jobTitle, record.organizationName].filter(Boolean).join(' · ');
    case 'contact': {
      const org = record.organizationId ? lookup.get(record.organizationId) : undefined;
      return [record.jobTitle, org ? recordTitle(org) : undefined].filter(Boolean).join(' · ');
    }
    case 'deal': {
      const org = record.organizationId ? lookup.get(record.organizationId) : undefined;
      return [org ? recordTitle(org) : undefined, record.value ? formatMoney(record.value) : undefined].filter(Boolean).join(' · ');
    }
    case 'organization':
      return [record.industry, formatLocation(record.location) || record.domain].filter(Boolean).join(' · ');
    case 'application': {
      const org = record.organizationId ? lookup.get(record.organizationId) : undefined;
      const mode = WORK_MODES.find((m) => m.value === record.workMode)?.label;
      return [org ? recordTitle(org) : record.companyName, mode, formatLocation(record.location)].filter(Boolean).join(' · ');
    }
  }
}

function Section({ title, children, action, defaultOpen = true }: { title: string; children: React.ReactNode; action?: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="crm-panel__section">
      <header className="crm-panel__section-head">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {title}
        </button>
        {action}
      </header>
      {open && <div className="crm-panel__section-body">{children}</div>}
    </section>
  );
}

function RelatedList({ records, onOpen, onRemove, removeLabel }: { records: CrmRecord[]; onOpen: (r: CrmRecord) => void; onRemove?: (r: CrmRecord) => void; removeLabel?: string }) {
  const { space } = useCrm();
  if (records.length === 0) return <p className="crm-empty-inline">None yet</p>;
  return (
    <ul className="crm-related">
      {records.map((r, i) => (
        <li key={r.id}>
          <button type="button" className="crm-related__main" onClick={() => onOpen(r)}>
            <RecordAvatar record={r} size={22} />
            <span className="crm-related__title">{recordTitle(r)}</span>
            {r.type === 'deal' && <StatusPill status={statusOf(space, r)} />}
            {i === 0 && onRemove && r.type === 'contact' && <span className="crm-badge">Primary</span>}
          </button>
          {onRemove && (
            <button type="button" className="crm-icon-btn" onClick={() => onRemove(r)} aria-label={removeLabel} title={removeLabel}>
              <X size={13} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

export const RecordPage: React.FC<RecordPageProps> = ({ type, id, tab = 'activity' }) => {
  const { personId, people, space, ctx, navigate, canEdit } = useCrm();
  const crm = useCrmState();
  const record = crm.records.find((r) => r.id === id && r.spaceId === space.id);
  const def = RECORD_TYPES[type];

  const [losing, setLosing] = useState<string | null>(null);
  const [converting, setConverting] = useState(false);
  const [noteDialog, setNoteDialog] = useState<{ note: CrmNote | null } | null>(null);
  const [taskDialog, setTaskDialog] = useState<{ task: CrmTask | null } | null>(null);
  const [addingContact, setAddingContact] = useState(false);
  const [addingSubsidiary, setAddingSubsidiary] = useState(false);
  const panel = useResizableWidth('liferos.crm.sidePanelWidth', 380, 280, 720);

  const notes = useMemo(() => crm.notes.filter((n) => n.recordId === id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [crm.notes, id]);
  const tasks = useMemo(
    () => crm.tasks.filter((t) => t.recordId === id).sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9')),
    [crm.tasks, id],
  );
  // Emails and messages taken off the timeline leave a marker that isn't shown (or counted).
  const activityCount = useMemo(() => crm.activities.filter((a) => a.recordId === id && !a.email?.removed && !a.message?.removed).length, [crm.activities, id]);

  if (!record) {
    return (
      <div className="crm-view">
        <header className="crm-page-header">
          <nav className="crm-breadcrumbs">
            <button type="button" className="crm-breadcrumbs__root" onClick={() => navigate({ page: 'list', type })}>
              {RECORD_ICONS[type]} {def.pluralLabel}
            </button>
          </nav>
        </header>
        <div className="crm-empty">
          <p className="t-title3" style={{ margin: 0 }}>This {def.label.toLowerCase()} isn’t here</p>
          <p className="t-subheadline" style={{ margin: '0.35rem 0 1rem' }}>It may have been deleted, or it belongs to another space.</p>
          <button type="button" className="btn-modern-secondary" onClick={() => navigate({ page: 'list', type })}>
            Back to {def.pluralLabel.toLowerCase()}
          </button>
        </div>
      </div>
    );
  }

  const commit = (field: FieldDef) => (value: unknown) => {
    if (field.key === 'status' && statusesOf(space, record.type).find((s) => s.id === value)?.outcome === 'lost') {
      setLosing(String(value));
      return;
    }
    updateRecord(personId, record.id, fieldPatch(record, field.key, value), people);
  };

  const setStatus = (status: string) => commit(fieldOf(type, 'status')!)(status);

  const remove = async () => {
    const ok = await confirmAction({
      title: `Delete ${recordTitle(record)}?`,
      description: `This ${def.label.toLowerCase()} and its notes, tasks and history are deleted. This can't be undone.`,
      confirmLabel: `Delete ${def.label}`,
    });
    if (ok) {
      deleteRecords(personId, [record.id]);
      navigate({ page: 'list', type }, { replace: true });
    }
  };

  const open = (r: CrmRecord) => navigate({ page: 'record', type: r.type, id: r.id });
  const setTab = (next: RecordTab) => navigate({ page: 'record', type, id, tab: next }, { replace: true });

  // Related records for the side panel.
  const all = [...ctx.lookup.values()];
  const dealContacts = record.type === 'deal' || record.type === 'application' ? record.contactIds.map((cid) => ctx.lookup.get(cid)).filter((r): r is CrmRecord => Boolean(r)) : [];
  const org = (record.type === 'deal' || record.type === 'contact' || record.type === 'application') && record.organizationId ? ctx.lookup.get(record.organizationId) : undefined;
  const contactDeals = record.type === 'contact' ? all.filter((r): r is Deal => r.type === 'deal' && r.contactIds.includes(record.id)) : [];
  const orgContacts = record.type === 'organization' ? all.filter((r) => r.type === 'contact' && r.organizationId === record.id) : [];
  const orgDeals = record.type === 'organization' ? all.filter((r) => r.type === 'deal' && r.organizationId === record.id) : [];
  const convertedDeal = record.type === 'lead' && record.convertedDealId ? ctx.lookup.get(record.convertedDealId) : undefined;
  const subsidiaries = record.type === 'organization' ? all.filter((r): r is Organization => r.type === 'organization' && r.parentOrganizationId === record.id) : [];
  // Companies that could become a subsidiary: not this one, not already one, and not a group this one belongs to.
  const ancestors = new Set<string>();
  for (let parent = record.type === 'organization' ? record.parentOrganizationId : undefined; parent && !ancestors.has(parent); ) {
    ancestors.add(parent);
    const next = ctx.lookup.get(parent);
    parent = next?.type === 'organization' ? next.parentOrganizationId : undefined;
  }
  const subsidiaryChoices = all.filter((r): r is Organization => r.type === 'organization' && r.id !== record.id && r.parentOrganizationId !== record.id && !ancestors.has(r.id));

  // Who "Write email" goes to: the record's own address, or its first person's (a deal's contact…).
  const addresses = addressesOf(crm, record);
  const emailCount = emailsFor(crm, record).length;
  const messageCount = conversationFor(crm, record).length;
  // A number to message: the record's own, or one of its people's.
  const messageable = phonesOf(crm, record, phoneCountry()).length > 0;
  const writeEmail = () => writeEmailFrom(record, addresses.slice(0, 1), canEdit);
  const phone = 'phone' in record ? record.phone : undefined;
  const website =
    record.type === 'organization' ? record.website ?? (record.domain ? `https://${record.domain}` : undefined) : record.type === 'lead' ? record.website : record.type === 'application' ? record.jobUrl : undefined;
  const status = statusOf(space, record);
  const statuses = statusesOf(space, record.type);

  const tabs: { id: RecordTab; label: string; count: number }[] = [
    { id: 'activity', label: 'Activity', count: activityCount },
    { id: 'emails', label: 'Emails', count: emailCount },
    { id: 'messages', label: 'Messages', count: messageCount },
    { id: 'notes', label: 'Notes', count: notes.length },
    { id: 'tasks', label: 'Tasks', count: tasks.filter((t) => t.status !== 'done' && t.status !== 'canceled').length },
    { id: 'files', label: 'Files', count: crm.files.filter((f) => f.recordId === id).length },
    ...(record.type === 'deal' ? [{ id: 'products' as RecordTab, label: 'Products', count: record.products?.length ?? 0 }] : []),
    ...(record.type === 'application'
      ? [
          { id: 'interviews' as RecordTab, label: 'Interviews', count: record.interviews?.length ?? 0 },
          { id: 'offer' as RecordTab, label: 'Offer', count: record.offer?.salary ? 1 : 0 },
          { id: 'cvcheck' as RecordTab, label: 'CV & letter', count: 0 },
          { id: 'coach' as RecordTab, label: 'Career coach', count: (record.coach ?? []).filter((r) => r.status === 'sent').length },
        ]
      : []),
  ];

  return (
    <div className="crm-view crm-record">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <button type="button" className="crm-breadcrumbs__root" onClick={() => navigate({ page: 'list', type })}>
            <span aria-hidden="true">{RECORD_ICONS[type]}</span>
            {def.pluralLabel}
          </button>
          <span className="crm-breadcrumbs__sep">/</span>
          <span className="crm-breadcrumbs__current">{recordTitle(record)}</span>
        </nav>
        <div className="crm-page-header__actions">
          <ReplyChip record={record} />
          <AssignTo record={record} />
          {record.type === 'lead' && !record.convertedDealId && canEdit && (
            <button type="button" className="btn-modern-secondary" onClick={() => setConverting(true)}>
              <ArrowRightLeft size={13} /> Convert to deal
            </button>
          )}
          {statuses.length > 0 && !canEdit && (
            <span className="crm-status-btn" data-static="" aria-label={`${type === 'deal' ? 'Stage' : 'Status'}: ${status?.label ?? 'none'}`}>
              <StatusPill status={status} />
            </span>
          )}
          {statuses.length > 0 && canEdit && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className="crm-status-btn" aria-label={`${type === 'deal' ? 'Stage' : 'Status'}: ${status?.label ?? 'none'}`} />}>
                <StatusPill status={status} />
                <ChevronDown size={13} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {statuses.map((s) => (
                  <DropdownMenuItem key={s.id} onClick={() => s.id !== status?.id && setStatus(s.id)}>
                    <StatusPill status={s} />
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {canEdit && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className="crm-icon-btn" aria-label="More actions" title="More actions" />}>
                <MoreHorizontal size={16} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem variant="destructive" onClick={remove}>
                  <Trash2 size={13} /> Delete {def.label.toLowerCase()}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </header>

      <div className="crm-record__body">
        <section className="crm-record__main">
          {record.type === 'deal' && <CloseDateBanner deal={record} />}
          <div className="crm-tabs" role="tablist">
            {tabs.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="crm-tabs__tab" onClick={() => setTab(t.id)}>
                {t.label}
                {t.count > 0 && <span className="crm-tabs__count">{t.count}</span>}
              </button>
            ))}
            <span className="crm-tabs__spacer" />
            {tab === 'emails' && (
              <button type="button" className="btn-modern-secondary crm-tabs__action" onClick={writeEmail}>
                <PenLine size={13} /> Write email
              </button>
            )}
            {tab === 'notes' && canEdit && (
              <button type="button" className="btn-modern-secondary crm-tabs__action" onClick={() => setNoteDialog({ note: null })}>
                <Plus size={13} /> New note
              </button>
            )}
            {tab === 'tasks' && canEdit && (
              <button type="button" className="btn-modern-secondary crm-tabs__action" onClick={() => setTaskDialog({ task: null })}>
                <Plus size={13} /> New task
              </button>
            )}
          </div>
          <div className="crm-record__tab" role="tabpanel">
            {tab === 'activity' && <ActivityTimeline record={record} onOpenNote={(note) => setNoteDialog({ note })} onOpenTask={(task) => setTaskDialog({ task })} />}
            {tab === 'notes' && <NoteCards notes={notes} onOpen={(note) => setNoteDialog({ note })} emptyText={`No notes on this ${def.label.toLowerCase()} yet.`} />}
            {tab === 'tasks' && <TaskList tasks={tasks} onOpen={(task) => setTaskDialog({ task })} emptyText={`No tasks for this ${def.label.toLowerCase()} yet.`} />}
            {tab === 'emails' && <EmailsTab record={record} />}
            {tab === 'messages' && <MessagesTab record={record} />}
            {tab === 'files' && <FilesTab record={record} />}
            {tab === 'products' && record.type === 'deal' && <DealProducts deal={record} />}
            {tab === 'interviews' && record.type === 'application' && <ApplicationInterviews application={record} />}
            {tab === 'offer' && record.type === 'application' && <ApplicationOffer application={record} />}
            {tab === 'cvcheck' && record.type === 'application' && <ApplicationCvCheck application={record} onOpenCoach={() => setTab('coach')} />}
            {tab === 'coach' && record.type === 'application' && <ApplicationCoach application={record} />}
          </div>
        </section>

        <ResizeHandle edge="left" width={panel.width} min={panel.min} max={panel.max} onResize={panel.setWidth} onReset={panel.reset} label="Resize the details panel" />
        <aside className="crm-record__side" style={{ width: panel.width }} aria-label={`About this ${def.label.toLowerCase()}`}>
          <div className="crm-panel__hero">
            <RecordAvatar record={record} size={52} />
            <div className="crm-panel__hero-text">
              <h2 className="crm-panel__name">{recordTitle(record)}</h2>
              {subtitle(record, ctx.lookup) && <p className="crm-panel__sub">{subtitle(record, ctx.lookup)}</p>}
              <div className="crm-panel__quick">
                <button type="button" className="crm-icon-btn" data-disabled={addresses.length ? undefined : ''} disabled={addresses.length === 0} onClick={writeEmail} title={addresses.length ? `Email ${addresses[0]!.address}` : 'No email address'} aria-label="Write an email">
                  <Mail size={14} />
                </button>
                <button type="button" className="crm-icon-btn" onClick={() => openMeeting({ attendees: addresses.slice(0, 3).map((a) => ({ name: a.name, address: a.address })), title: `Meeting with ${recordTitle(record)}`, recordId: record.id })} title="Book a meeting" aria-label="Book a meeting">
                  <CalendarPlus size={14} />
                </button>
                <a className="crm-icon-btn" data-disabled={phone ? undefined : ''} href={phone ? `tel:${phone.replace(/\s+/g, '')}` : undefined} title={phone ? `Call ${phone}` : 'No phone number'} aria-label="Call">
                  <Phone size={14} />
                </a>
                <button
                  type="button"
                  className="crm-icon-btn"
                  data-disabled={messageable ? undefined : ''}
                  disabled={!messageable}
                  onClick={() => setTab('messages')}
                  title={messageable ? 'Messages and calls' : 'No phone number'}
                  aria-label="Messages and calls"
                >
                  <MessageCircle size={14} />
                </button>
                <a className="crm-icon-btn" data-disabled={website ? undefined : ''} href={website ? hrefFor(website) : undefined} target="_blank" rel="noreferrer" title={website ? (record.type === 'application' ? 'Open the job posting' : 'Open website') : record.type === 'application' ? 'No job posting link' : 'No website'} aria-label={record.type === 'application' ? 'Open the job posting' : 'Open website'}>
                  <Globe size={14} />
                </a>
              </div>
            </div>
          </div>

          {(record.type === 'deal' || record.type === 'application') && (
            <Section
              title={`${record.type === 'application' ? 'People' : 'Contacts'}${dealContacts.length ? ` (${dealContacts.length})` : ''}`}
              action={
                canEdit && (
                  <button type="button" className="crm-icon-btn" onClick={() => setAddingContact((v) => !v)} aria-label="Add contact" title="Add contact">
                    <Plus size={14} />
                  </button>
                )
              }
            >
              {addingContact && (
                <select
                  className="crm-input crm-select"
                  autoFocus
                  value=""
                  onChange={(e) => {
                    if (e.target.value) updateRecord(personId, record.id, { contactIds: [...record.contactIds, e.target.value] } as Partial<CrmRecord>, people);
                    setAddingContact(false);
                  }}
                  onBlur={() => setAddingContact(false)}
                  aria-label="Choose a contact"
                >
                  <option value="">Choose a contact…</option>
                  {all
                    .filter((r) => r.type === 'contact' && !record.contactIds.includes(r.id))
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {recordTitle(r)}
                      </option>
                    ))}
                </select>
              )}
              <RelatedList
                records={dealContacts}
                onOpen={open}
                removeLabel="Remove from this deal"
                onRemove={canEdit ? (c) => updateRecord(personId, record.id, { contactIds: record.contactIds.filter((cid) => cid !== c.id) } as Partial<CrmRecord>, people) : undefined}
              />
            </Section>
          )}

          {panelSections(space, type).map((section, i) => (
            <Section key={`${i}-${section.title}`} title={section.title}>
              <dl className="crm-panel__fields">
                {section.fields.map((key) => {
                  const field = fieldOf(type, key, space);
                  if (!field) return null;
                  // Lost reason and note only matter once something is lost.
                  if ((key === 'lostReason' || key === 'lostNote') && status?.outcome !== 'lost') return null;
                  if ((key === 'closedAt' || key === 'leadId' || key === 'convertedDealId') && !(record as unknown as Record<string, unknown>)[key]) return null;
                  return (
                    <div key={key} className="crm-panel__row" data-wide={field.kind === 'longText' ? '' : undefined}>
                      <dt>{field.label}</dt>
                      <dd>
                        <EditableField record={record} field={field} onCommit={commit(field)} />
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </Section>
          ))}

          {org && (
            <Section title="Organization">
              <RelatedList records={[org]} onOpen={open} />
            </Section>
          )}
          {record.type === 'contact' && (
            <Section title={`Deals${contactDeals.length ? ` (${contactDeals.length})` : ''}`}>
              <RelatedList records={contactDeals} onOpen={open} />
            </Section>
          )}
          {record.type === 'organization' && (
            <>
              <Section
                title={`Subsidiaries${subsidiaries.length ? ` (${subsidiaries.length})` : ''}`}
                action={
                  canEdit && (
                    <button type="button" className="crm-icon-btn" onClick={() => setAddingSubsidiary((v) => !v)} aria-label="Add a subsidiary" title="Add a subsidiary">
                      <Plus size={14} />
                    </button>
                  )
                }
              >
                {addingSubsidiary && (
                  <select
                    className="crm-input crm-select"
                    autoFocus
                    value=""
                    onChange={(e) => {
                      if (e.target.value) updateRecord(personId, e.target.value, { parentOrganizationId: record.id } as Partial<CrmRecord>, people);
                      setAddingSubsidiary(false);
                    }}
                    onBlur={() => setAddingSubsidiary(false)}
                    aria-label="Choose a subsidiary"
                  >
                    <option value="">Choose an organization…</option>
                    {subsidiaryChoices.map((r) => (
                      <option key={r.id} value={r.id}>
                        {recordTitle(r)}
                      </option>
                    ))}
                  </select>
                )}
                <RelatedList
                  records={subsidiaries}
                  onOpen={open}
                  removeLabel="No longer a subsidiary"
                  onRemove={canEdit ? (child) => updateRecord(personId, child.id, { parentOrganizationId: undefined } as Partial<CrmRecord>, people) : undefined}
                />
              </Section>
              <Section title={`Contacts${orgContacts.length ? ` (${orgContacts.length})` : ''}`}>
                <RelatedList records={orgContacts} onOpen={open} />
              </Section>
              <Section title={`Deals${orgDeals.length ? ` (${orgDeals.length})` : ''}`}>
                <RelatedList records={orgDeals} onOpen={open} />
              </Section>
            </>
          )}
          {convertedDeal && (
            <Section title="Converted to deal">
              <RelatedList records={[convertedDeal]} onOpen={open} />
            </Section>
          )}
        </aside>
      </div>

      <LostReasonDialog
        open={losing !== null}
        record={record}
        onCancel={() => setLosing(null)}
        onConfirm={(reason, note) => {
          updateRecord(personId, record.id, { status: losing!, lostReason: reason, lostNote: note || undefined } as Partial<CrmRecord>, people);
          setLosing(null);
        }}
      />
      {record.type === 'lead' && <ConvertLeadDialog open={converting} lead={record as Lead} onOpenChange={setConverting} />}
      <NoteDialog open={noteDialog !== null} onOpenChange={(o) => !o && setNoteDialog(null)} note={noteDialog?.note ?? null} record={record} />
      <TaskDialog open={taskDialog !== null} onOpenChange={(o) => !o && setTaskDialog(null)} task={taskDialog?.task ?? null} record={record} />
    </div>
  );
};
