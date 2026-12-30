import React, { useEffect, useMemo, useState } from 'react';
import { currencyChoices } from '../../lib/region';
import { AlertTriangle, Eye, Pencil, Trash2 } from 'lucide-react';
import { ChatMarkdown } from '../chat/ChatMarkdown';
import type {
  Application,
  Contact,
  CrmNote,
  CustomFieldDef,
  CustomFieldValue,
  CrmRecord,
  CrmRecordType,
  CrmTask,
  Deal,
  EmployeeRange,
  Lead,
  Organization,
  TaskPriority,
  TaskStatus,
  WorkMode,
} from '../../types/crm';
import { EMPLOYEE_RANGES, RECORD_TYPES, WORK_MODES, YES_NO, customFieldsOf, customKey, recordTitle, statusesOf } from '../../lib/crm/schema';
import { createRecord, findDuplicate, newId, normalizeDomain, normalizeEmail, nowIso, useCrmState, convertLead, saveNote, deleteNote, saveTask, deleteTask } from '../../lib/crm/store';
import { confirmAction } from '../../lib/confirm';
import { CrmDialog, DialogButtons, FormField, SelectInput, TextArea, TextInput, type Choice } from './forms';
import { firstName, useCrm } from './CrmContext';

export const CURRENCIES = ['EUR', 'USD', 'GBP', 'SEK', 'NOK', 'DKK', 'CHF', 'PLN'];

export const TASK_STATUSES: { id: TaskStatus; label: string }[] = [
  { id: 'backlog', label: 'Backlog' },
  { id: 'todo', label: 'To do' },
  { id: 'in-progress', label: 'In progress' },
  { id: 'done', label: 'Done' },
  { id: 'canceled', label: 'Canceled' },
];

export const TASK_PRIORITIES: { id: TaskPriority; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
];

function useRecordChoices(type: CrmRecordType): Choice[] {
  const { space, ctx } = useCrm();
  return useMemo(
    () =>
      [...ctx.lookup.values()]
        .filter((r) => r.type === type && r.spaceId === space.id)
        .map((r) => ({ value: r.id, label: recordTitle(r) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [ctx.lookup, space.id, type],
  );
}

const trimOrUndefined = (v: string) => v.trim() || undefined;

// ---- A space's own fields, when a record is added -----------------------------------

/** The values of the space's fields asked for in the add dialog (draft keys `custom.<id>`; money's currency `custom.<id>#currency`). */
function customValuesOf(fields: CustomFieldDef[], draft: Record<string, string>, currency: string): Record<string, CustomFieldValue> {
  const values: Record<string, CustomFieldValue> = {};
  for (const field of fields) {
    const raw = (draft[customKey(field)] ?? '').trim();
    if (!raw) continue;
    switch (field.kind) {
      case 'number': {
        const n = Number(raw);
        if (Number.isFinite(n)) values[field.id] = n;
        break;
      }
      case 'money': {
        const amount = Number(raw);
        if (Number.isFinite(amount)) values[field.id] = { amount, currency: draft[`${customKey(field)}#currency`] || currency };
        break;
      }
      case 'tags':
        values[field.id] = [...new Set(raw.split(',').map((t) => t.trim()).filter(Boolean))];
        break;
      default:
        values[field.id] = raw;
    }
  }
  return values;
}

/** Inputs for the space's fields that are asked for when adding a record of this type. */
const CustomFieldInputs: React.FC<{ fields: CustomFieldDef[]; draft: Record<string, string>; set: (key: string) => (value: string) => void }> = ({ fields, draft, set }) => {
  const { space, people, ctx } = useCrm();
  if (fields.length === 0) return null;
  return (
    <>
      {fields.map((field) => {
        const key = customKey(field);
        const value = draft[key] ?? '';
        let input: React.ReactNode;
        switch (field.kind) {
          case 'longText':
            input = <TextArea rows={3} value={value} onChange={(e) => set(key)(e.target.value)} />;
            break;
          case 'choice':
            input = <SelectInput value={value} onChange={set(key)} choices={(field.choices ?? []).map((c) => ({ value: c, label: c }))} placeholder="Choose…" />;
            break;
          case 'yesNo':
            input = <SelectInput value={value} onChange={set(key)} choices={YES_NO} placeholder="—" />;
            break;
          case 'person':
            input = (
              <SelectInput
                value={value}
                onChange={set(key)}
                choices={Object.entries(people)
                  .filter(([id]) => id === space.ownerId || space.members.some((m) => m.personId === id))
                  .map(([id, p]) => ({ value: id, label: p.name.split(' (')[0]! }))}
                placeholder="Choose…"
              />
            );
            break;
          case 'record':
            input = (
              <SelectInput
                value={value}
                onChange={set(key)}
                choices={[...ctx.lookup.values()]
                  .filter((r) => r.type === (field.linkTo ?? 'contact') && r.spaceId === space.id)
                  .map((r) => ({ value: r.id, label: recordTitle(r) }))
                  .sort((a, b) => a.label.localeCompare(b.label))}
                placeholder="Choose…"
              />
            );
            break;
          case 'money':
            input = (
              <span className="crm-input-group">
                <TextInput type="number" step="any" value={value} onChange={(e) => set(key)(e.target.value)} placeholder="0" />
                <SelectInput value={draft[`${key}#currency`] || space.currency} onChange={set(`${key}#currency`)} choices={currencyChoices(CURRENCIES).map((c) => ({ value: c, label: c }))} aria-label={`${field.label}: currency`} />
              </span>
            );
            break;
          default:
            input = (
              <TextInput
                type={field.kind === 'number' ? 'number' : field.kind === 'date' ? 'date' : field.kind === 'email' ? 'email' : field.kind === 'phone' ? 'tel' : field.kind === 'url' ? 'url' : 'text'}
                value={value}
                onChange={(e) => set(key)(e.target.value)}
                placeholder={field.kind === 'tags' ? 'Separate them with commas' : undefined}
              />
            );
        }
        return (
          <FormField key={field.id} label={field.label} wide={field.kind === 'longText'}>
            {input}
          </FormField>
        );
      })}
    </>
  );
};

// ---- Create --------------------------------------------------------------------

interface CreateRecordDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  type: CrmRecordType;
  /** Prefills (e.g. the Kanban column's status). */
  defaults?: Record<string, string>;
  onCreated: (record: CrmRecord) => void;
}

type Draft = Record<string, string>;

export const CreateRecordDialog: React.FC<CreateRecordDialogProps> = ({ open, onOpenChange, type, defaults, onCreated }) => {
  const { space, personId, navigate } = useCrm();
  const crm = useCrmState();
  const organizations = useRecordChoices('organization');
  const contacts = useRecordChoices('contact');
  const [draft, setDraft] = useState<Draft>({});
  const set = (key: string) => (value: string) => setDraft((d) => ({ ...d, [key]: value }));
  const def = RECORD_TYPES[type];
  // The space's own fields asked for when adding one.
  const askedFields = useMemo(() => customFieldsOf(space, type).filter((f) => f.onAdd), [space, type]);

  useEffect(() => {
    if (!open) return;
    // New applications you add yourself start as Saved (Suggested is for ones LiferOS finds).
    const statuses = statusesOf(space, type);
    const firstStatus = (type === 'application' ? statuses.find((s) => s.id === 'saved') : undefined)?.id ?? statuses[0]?.id ?? '';
    setDraft({ status: firstStatus, currency: space.currency, ...defaults });
  }, [open, type, space, defaults]);

  const record = useMemo((): CrmRecord | null => {
    const base = { id: newId(type), spaceId: space.id, ownerId: personId, assignedTo: [personId], sharedWith: [], custom: customValuesOf(askedFields, draft, space.currency), createdAt: '', updatedAt: '' };
    const d = draft;
    switch (type) {
      case 'lead':
        if (!d.firstName?.trim()) return null;
        return { ...base, type: 'lead', firstName: d.firstName.trim(), lastName: trimOrUndefined(d.lastName ?? ''), email: normalizeEmail(d.email), phone: trimOrUndefined(d.phone ?? ''), organizationName: trimOrUndefined(d.organizationName ?? ''), jobTitle: trimOrUndefined(d.jobTitle ?? ''), website: trimOrUndefined(d.website ?? ''), industry: trimOrUndefined(d.industry ?? ''), source: trimOrUndefined(d.source ?? ''), status: d.status || 'new' } satisfies Lead;
      case 'deal': {
        if (!d.name?.trim()) return null;
        const amount = Number(d.amount);
        return { ...base, type: 'deal', name: d.name.trim(), organizationId: d.organizationId || undefined, contactIds: d.contactId ? [d.contactId] : [], status: d.status, value: d.amount && Number.isFinite(amount) ? { amount, currency: d.currency || space.currency } : undefined, expectedCloseDate: d.expectedCloseDate || undefined, source: trimOrUndefined(d.source ?? '') } satisfies Deal;
      }
      case 'contact':
        if (!d.firstName?.trim()) return null;
        return { ...base, type: 'contact', firstName: d.firstName.trim(), lastName: trimOrUndefined(d.lastName ?? ''), email: normalizeEmail(d.email), phone: trimOrUndefined(d.phone ?? ''), jobTitle: trimOrUndefined(d.jobTitle ?? ''), organizationId: d.organizationId || undefined } satisfies Contact;
      case 'organization':
        if (!d.name?.trim()) return null;
        return { ...base, type: 'organization', name: d.name.trim(), website: trimOrUndefined(d.website ?? ''), domain: normalizeDomain(d.website), industry: trimOrUndefined(d.industry ?? ''), employees: (d.employees || undefined) as EmployeeRange | undefined, location: d.city || d.country ? { city: trimOrUndefined(d.city ?? ''), country: trimOrUndefined(d.country ?? '') } : undefined } satisfies Organization;
      case 'application':
        if (!d.title?.trim()) return null;
        return {
          ...base,
          type: 'application',
          title: d.title.trim(),
          organizationId: d.organizationId || undefined,
          companyName: d.organizationId ? undefined : trimOrUndefined(d.companyName ?? ''),
          contactIds: [],
          status: d.status,
          jobUrl: trimOrUndefined(d.jobUrl ?? ''),
          workMode: (d.workMode || undefined) as WorkMode | undefined,
          location: d.city || d.country ? { city: trimOrUndefined(d.city ?? ''), country: trimOrUndefined(d.country ?? '') } : undefined,
          source: trimOrUndefined(d.source ?? ''),
          deadline: d.deadline || undefined,
        } satisfies Application;
    }
  }, [draft, type, space, personId, askedFields]);

  const duplicate = record ? findDuplicate(crm, record) : undefined;
  const close = () => onOpenChange(false);
  const submit = () => {
    if (!record || duplicate) return;
    // An application for a company that isn't in the CRM yet adds the company too.
    if (record.type === 'application' && !record.organizationId && record.companyName) {
      const name = record.companyName;
      const existing = crm.records.find((r): r is Organization => r.type === 'organization' && r.spaceId === space.id && r.name.trim().toLowerCase() === name.toLowerCase());
      const org =
        existing ??
        createRecord(personId, { id: newId('organization'), type: 'organization', name, spaceId: space.id, ownerId: personId, assignedTo: [personId], sharedWith: [], custom: {}, createdAt: '', updatedAt: '' } satisfies Organization);
      onCreated(createRecord(personId, { ...record, organizationId: org.id, companyName: undefined }));
    } else {
      onCreated(createRecord(personId, record));
    }
    close();
  };

  const statusChoices = statusesOf(space, type).map((s) => ({ value: s.id, label: s.label }));
  const listChoices = (list: string[]) => list.map((v) => ({ value: v, label: v }));

  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`New ${def.label.toLowerCase()}`}
      description={def.description}
      onSubmit={submit}
      width={560}
      footer={<DialogButtons onCancel={close} submitLabel={`Create ${def.label}`} disabled={!record || Boolean(duplicate)} />}
    >
      {(type === 'lead' || type === 'contact') && (
        <>
          <FormField label="First name" required>
            <TextInput autoFocus value={draft.firstName ?? ''} onChange={(e) => set('firstName')(e.target.value)} />
          </FormField>
          <FormField label="Last name">
            <TextInput value={draft.lastName ?? ''} onChange={(e) => set('lastName')(e.target.value)} />
          </FormField>
          <FormField label="Email">
            <TextInput type="email" value={draft.email ?? ''} onChange={(e) => set('email')(e.target.value)} />
          </FormField>
          <FormField label="Phone">
            <TextInput type="tel" value={draft.phone ?? ''} onChange={(e) => set('phone')(e.target.value)} />
          </FormField>
          <FormField label="Job title">
            <TextInput value={draft.jobTitle ?? ''} onChange={(e) => set('jobTitle')(e.target.value)} />
          </FormField>
        </>
      )}
      {type === 'lead' && (
        <>
          <FormField label="Company">
            <TextInput value={draft.organizationName ?? ''} onChange={(e) => set('organizationName')(e.target.value)} />
          </FormField>
          <FormField label="Website">
            <TextInput value={draft.website ?? ''} onChange={(e) => set('website')(e.target.value)} placeholder="company.com" />
          </FormField>
          <FormField label="Status">
            <SelectInput value={draft.status ?? ''} onChange={set('status')} choices={statusChoices} />
          </FormField>
          <FormField label="Source">
            <SelectInput value={draft.source ?? ''} onChange={set('source')} choices={listChoices(space.sources)} placeholder="—" />
          </FormField>
          <FormField label="Industry">
            <SelectInput value={draft.industry ?? ''} onChange={set('industry')} choices={listChoices(space.industries)} placeholder="—" />
          </FormField>
        </>
      )}
      {type === 'contact' && (
        <FormField label="Organization">
          <SelectInput value={draft.organizationId ?? ''} onChange={set('organizationId')} choices={organizations} placeholder="— None —" />
        </FormField>
      )}
      {type === 'deal' && (
        <>
          <FormField label="Deal name" required wide>
            <TextInput autoFocus value={draft.name ?? ''} onChange={(e) => set('name')(e.target.value)} placeholder="e.g. Acme — website rebuild" />
          </FormField>
          <FormField label="Organization">
            <SelectInput value={draft.organizationId ?? ''} onChange={set('organizationId')} choices={organizations} placeholder="— None —" />
          </FormField>
          <FormField label="Contact">
            <SelectInput value={draft.contactId ?? ''} onChange={set('contactId')} choices={contacts} placeholder="— None —" />
          </FormField>
          <FormField label="Value">
            <span className="crm-input-group">
              <TextInput type="number" min="0" step="any" value={draft.amount ?? ''} onChange={(e) => set('amount')(e.target.value)} placeholder="0" />
              <SelectInput value={draft.currency ?? space.currency} onChange={set('currency')} choices={currencyChoices(CURRENCIES).map((c) => ({ value: c, label: c }))} aria-label="Currency" />
            </span>
          </FormField>
          <FormField label="Stage">
            <SelectInput value={draft.status ?? ''} onChange={set('status')} choices={statusChoices} />
          </FormField>
          <FormField label="Expected close">
            <TextInput type="date" value={draft.expectedCloseDate ?? ''} onChange={(e) => set('expectedCloseDate')(e.target.value)} />
          </FormField>
          <FormField label="Source">
            <SelectInput value={draft.source ?? ''} onChange={set('source')} choices={listChoices(space.sources)} placeholder="—" />
          </FormField>
        </>
      )}
      {type === 'application' && (
        <>
          <FormField label="Role" required wide>
            <TextInput autoFocus value={draft.title ?? ''} onChange={(e) => set('title')(e.target.value)} placeholder="e.g. Senior account executive" />
          </FormField>
          <FormField label="Company">
            <SelectInput value={draft.organizationId ?? ''} onChange={set('organizationId')} choices={organizations} placeholder="— New or none —" />
          </FormField>
          {!draft.organizationId ? (
            <FormField label="New company" hint="Added to your companies">
              <TextInput value={draft.companyName ?? ''} onChange={(e) => set('companyName')(e.target.value)} />
            </FormField>
          ) : (
            <span />
          )}
          <FormField label="Job posting" wide hint="The employer’s page for the job, where you apply">
            <TextInput type="url" value={draft.jobUrl ?? ''} onChange={(e) => set('jobUrl')(e.target.value)} placeholder="https://" />
          </FormField>
          <FormField label="Stage">
            <SelectInput value={draft.status ?? ''} onChange={set('status')} choices={statusChoices} />
          </FormField>
          <FormField label="Work">
            <SelectInput value={draft.workMode ?? ''} onChange={set('workMode')} choices={WORK_MODES} placeholder="—" />
          </FormField>
          <FormField label="City">
            <TextInput value={draft.city ?? ''} onChange={(e) => set('city')(e.target.value)} />
          </FormField>
          <FormField label="Country">
            <TextInput value={draft.country ?? ''} onChange={(e) => set('country')(e.target.value)} />
          </FormField>
          <FormField label="Found via">
            <SelectInput value={draft.source ?? ''} onChange={set('source')} choices={listChoices(space.sources)} placeholder="—" />
          </FormField>
          <FormField label="Apply by">
            <TextInput type="date" value={draft.deadline ?? ''} onChange={(e) => set('deadline')(e.target.value)} />
          </FormField>
        </>
      )}
      {type === 'organization' && (
        <>
          <FormField label="Name" required>
            <TextInput autoFocus value={draft.name ?? ''} onChange={(e) => set('name')(e.target.value)} />
          </FormField>
          <FormField label="Website" hint="Keeps each company in the CRM once">
            <TextInput value={draft.website ?? ''} onChange={(e) => set('website')(e.target.value)} placeholder="company.com" />
          </FormField>
          <FormField label="Industry">
            <SelectInput value={draft.industry ?? ''} onChange={set('industry')} choices={listChoices(space.industries)} placeholder="—" />
          </FormField>
          <FormField label="Company size">
            <SelectInput value={draft.employees ?? ''} onChange={set('employees')} choices={EMPLOYEE_RANGES.map((r) => ({ value: r, label: `${r} people` }))} placeholder="—" />
          </FormField>
          <FormField label="City">
            <TextInput value={draft.city ?? ''} onChange={(e) => set('city')(e.target.value)} />
          </FormField>
          <FormField label="Country">
            <TextInput value={draft.country ?? ''} onChange={(e) => set('country')(e.target.value)} />
          </FormField>
        </>
      )}
      <CustomFieldInputs fields={askedFields} draft={draft} set={set} />
      {duplicate && (
        <div className="crm-duplicate" data-wide="">
          <AlertTriangle size={14} />
          <span>
            Already in this space: <strong>{recordTitle(duplicate)}</strong> ({RECORD_TYPES[duplicate.type].label.toLowerCase()}) {duplicate.type === 'application' ? 'is the same job' : `has the same ${duplicate.type === 'organization' ? 'website' : 'email'}`}.
          </span>
          <button
            type="button"
            className="btn-modern-secondary"
            onClick={() => {
              close();
              navigate({ page: 'record', type: duplicate.type, id: duplicate.id });
            }}
          >
            Open it
          </button>
        </div>
      )}
    </CrmDialog>
  );
};

// ---- Lost reason ---------------------------------------------------------------

export const LostReasonDialog: React.FC<{
  open: boolean;
  record: CrmRecord | null;
  onConfirm: (reason: string, note: string) => void;
  onCancel: () => void;
}> = ({ open, record, onConfirm, onCancel }) => {
  const { space } = useCrm();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    if (open) {
      setReason('');
      setNote('');
    }
  }, [open]);
  const kind = record?.type === 'lead' ? 'lead' : 'deal';
  const job = record?.type === 'application';
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onCancel()}
      title={job ? 'How did it end?' : `Why was this ${kind} lost?`}
      description={record ? `${recordTitle(record)} — knowing why helps spot patterns later.` : undefined}
      onSubmit={() => reason && onConfirm(reason, note.trim())}
      width={460}
      footer={<DialogButtons onCancel={onCancel} submitLabel={job ? 'Close Application' : 'Mark as Lost'} disabled={!reason} destructive={!job} />}
    >
      <FormField label="Reason" required wide>
        <SelectInput autoFocus value={reason} onChange={setReason} choices={space.lostReasons.map((r) => ({ value: r, label: r }))} placeholder="Choose a reason" />
      </FormField>
      <FormField label="What happened?" wide>
        <TextArea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" rows={3} />
      </FormField>
    </CrmDialog>
  );
};

// ---- Convert lead → deal -------------------------------------------------------

export const ConvertLeadDialog: React.FC<{ open: boolean; lead: Lead; onOpenChange: (open: boolean) => void }> = ({ open, lead, onOpenChange }) => {
  const { personId, people, navigate } = useCrm();
  const crm = useCrmState();
  const organizations = useRecordChoices('organization');
  const contacts = useRecordChoices('contact');
  const [org, setOrg] = useState('new');
  const [contact, setContact] = useState('new');
  const [dealName, setDealName] = useState('');

  useEffect(() => {
    if (!open) return;
    const domain = normalizeDomain(lead.website);
    const company = lead.organizationName?.trim().toLowerCase();
    const orgMatch = crm.records.find(
      (r): r is Organization => r.type === 'organization' && r.spaceId === lead.spaceId && ((domain && r.domain === domain) || (company !== undefined && r.name.toLowerCase() === company)),
    );
    const email = normalizeEmail(lead.email);
    const contactMatch = crm.records.find((r): r is Contact => r.type === 'contact' && r.spaceId === lead.spaceId && Boolean(email) && r.email === email);
    setOrg(orgMatch?.id ?? (lead.organizationName ? 'new' : 'none'));
    setContact(contactMatch?.id ?? 'new');
    setDealName(`${lead.organizationName || recordTitle(lead)} deal`);
    // Suggestions are made once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = () => {
    const dealId = convertLead(personId, lead.id, { organization: org, contact, dealName }, people);
    onOpenChange(false);
    if (dealId) navigate({ page: 'record', type: 'deal', id: dealId });
  };

  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Convert to deal"
      description={`Turns ${recordTitle(lead)} into a deal you work on, and keeps the lead's history linked to it.`}
      onSubmit={submit}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Convert to Deal" disabled={!dealName.trim()} />}
    >
      <FormField label="Deal name" required wide>
        <TextInput autoFocus value={dealName} onChange={(e) => setDealName(e.target.value)} />
      </FormField>
      <FormField label="Organization" wide hint={org === 'new' ? `A new organization "${lead.organizationName || recordTitle(lead)}" will be created` : undefined}>
        <SelectInput
          value={org}
          onChange={setOrg}
          choices={[{ value: 'new', label: `New: ${lead.organizationName || recordTitle(lead)}` }, { value: 'none', label: 'No organization' }, ...organizations]}
        />
      </FormField>
      <FormField label="Contact" wide hint={contact === 'new' ? `A new contact "${recordTitle(lead)}" will be created` : undefined}>
        <SelectInput value={contact} onChange={setContact} choices={[{ value: 'new', label: `New: ${recordTitle(lead)}` }, ...contacts]} />
      </FormField>
    </CrmDialog>
  );
};

// ---- Notes ---------------------------------------------------------------------

export const NoteDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  note: CrmNote | null;
  /** For a new note: which record it belongs to. */
  record?: CrmRecord;
}> = ({ open, onOpenChange, note: given, record }) => {
  const { space, personId, canEdit } = useCrm();
  // The note as it was opened. The pages clear theirs as the dialog closes, while it is still drawn fading out:
  // reading `given` then made it a new note, so Done turned into Add Note under the pointer and the click saved a copy.
  const [note, setNote] = useState<CrmNote | null>(given);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  // A note with words opens to read, drawn from its Markdown; Edit shows the text.
  const [reading, setReading] = useState(false);
  useEffect(() => {
    if (open) {
      setNote(given);
      setTitle(given?.title ?? '');
      setContent(given?.content ?? '');
      setReading(Boolean(given?.content.trim()) || !canEdit);
    }
    // Only on opening, so a save elsewhere doesn't flip what's on screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, given]);
  const changed = title !== (note?.title ?? '') || content !== (note?.content ?? '');
  const close = () => onOpenChange(false);
  const submit = () => {
    if (!open || !canEdit || (!title.trim() && !content.trim())) return;
    const time = nowIso();
    saveNote(personId, {
      id: note?.id ?? newId('note'),
      spaceId: note?.spaceId ?? space.id,
      recordId: note ? note.recordId : record?.id,
      recordType: note ? note.recordType : record?.type,
      title: title.trim() || 'Untitled note',
      content: content.trim(),
      ownerId: note?.ownerId ?? personId,
      createdAt: note?.createdAt ?? time,
      updatedAt: time,
    });
    close();
  };
  const remove = async () => {
    if (!note) return;
    if (await confirmAction({ title: 'Delete this note?', description: `"${note.title}" will be removed.`, confirmLabel: 'Delete Note' })) {
      deleteNote(personId, note.id);
      close();
    }
  };
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={reading ? title.trim() || 'Untitled note' : note ? 'Edit note' : 'New note'}
      description={record ? `On ${recordTitle(record)}` : undefined}
      onSubmit={submit}
      width={reading ? 760 : 680}
      footer={
        !canEdit ? (
          <button type="button" className="btn-modern-secondary" onClick={close}>
            Close
          </button>
        ) : (
        <>
          {note && (
            <button type="button" className="btn-modern-ghost crm-dialog__left" onClick={remove}>
              <Trash2 size={13} /> Delete
            </button>
          )}
          {reading ? (
            <>
              <button type="button" className="btn-modern-secondary" onClick={() => setReading(false)}>
                <Pencil size={13} /> Edit
              </button>
              {/* Keyed apart, so the browser never finishes a click on Done as a click on Save. */}
              {changed ? (
                <button key="save" type="submit" className="btn-modern-primary" disabled={!title.trim() && !content.trim()}>
                  {note ? 'Save' : 'Add Note'}
                </button>
              ) : (
                <button key="done" type="button" className="btn-modern-primary" onClick={close}>
                  Done
                </button>
              )}
            </>
          ) : (
            <>
              <button type="button" className="btn-modern-secondary" onClick={() => setReading(true)} disabled={!content.trim()}>
                <Eye size={13} /> Preview
              </button>
              <DialogButtons onCancel={close} submitLabel={note ? 'Save' : 'Add Note'} disabled={!title.trim() && !content.trim()} />
            </>
          )}
        </>
        )
      }
    >
      {reading ? (
        <div className="crm-note-read">
          <ChatMarkdown text={content} className="crm-md" />
        </div>
      ) : (
        <>
          <FormField label="Title" wide>
            <TextInput autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
          </FormField>
          <FormField label="Note" wide hint="Start a line with # for a heading or - for a list; **bold** for bold. Preview shows how it reads.">
            <TextArea value={content} onChange={(e) => setContent(e.target.value)} rows={14} />
          </FormField>
        </>
      )}
    </CrmDialog>
  );
};

// ---- Tasks ---------------------------------------------------------------------

export const TaskDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: CrmTask | null;
  record?: CrmRecord;
}> = ({ open, onOpenChange, task, record }) => {
  const { space, personId, people, canEdit } = useCrm();
  const [draft, setDraft] = useState({ title: '', description: '', status: 'todo' as TaskStatus, priority: 'medium' as TaskPriority, dueDate: '', assigneeId: '' });
  useEffect(() => {
    if (open) {
      setDraft({
        title: task?.title ?? '',
        description: task?.description ?? '',
        status: task?.status ?? 'todo',
        priority: task?.priority ?? 'medium',
        dueDate: task?.dueDate ?? '',
        assigneeId: task?.assigneeId ?? personId,
      });
    }
  }, [open, task, personId]);
  const close = () => onOpenChange(false);
  const submit = () => {
    if (!draft.title.trim()) return;
    const time = nowIso();
    saveTask(personId, {
      id: task?.id ?? newId('task'),
      spaceId: task?.spaceId ?? space.id,
      recordId: task ? task.recordId : record?.id,
      recordType: task ? task.recordType : record?.type,
      title: draft.title.trim(),
      description: draft.description.trim(),
      status: draft.status,
      priority: draft.priority,
      dueDate: draft.dueDate || undefined,
      assigneeId: draft.assigneeId || undefined,
      ownerId: task?.ownerId ?? personId,
      createdAt: task?.createdAt ?? time,
      updatedAt: time,
    });
    close();
  };
  const remove = async () => {
    if (!task) return;
    if (await confirmAction({ title: 'Delete this task?', description: `"${task.title}" will be removed.`, confirmLabel: 'Delete Task' })) {
      deleteTask(personId, task.id);
      close();
    }
  };
  // Only people who can see this space can be given its tasks.
  const assignable = Object.entries(people)
    .filter(([id]) => id === space.ownerId || space.members.some((m) => m.personId === id))
    .map(([id, p]) => ({ value: id, label: firstName(p.name) }));
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={!canEdit ? 'Task' : task ? 'Edit task' : 'New task'}
      description={record ? `For ${recordTitle(record)}` : undefined}
      onSubmit={submit}
      readOnly={!canEdit}
      width={560}
      footer={
        !canEdit ? (
          <button type="button" className="btn-modern-secondary" onClick={close}>
            Close
          </button>
        ) : (
        <>
          {task && (
            <button type="button" className="btn-modern-ghost crm-dialog__left" onClick={remove}>
              <Trash2 size={13} /> Delete
            </button>
          )}
          <DialogButtons onCancel={close} submitLabel={task ? 'Save' : 'Add Task'} disabled={!draft.title.trim()} />
        </>
        )
      }
    >
      <FormField label="Task" required wide>
        <TextInput autoFocus value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} placeholder="e.g. Send the proposal" />
      </FormField>
      <FormField label="Details" wide>
        {!canEdit && draft.description ? (
          <ChatMarkdown text={draft.description} className="crm-md crm-md--box" />
        ) : (
          <TextArea value={draft.description} onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))} rows={3} placeholder="Optional" />
        )}
      </FormField>
      <FormField label="Status">
        <SelectInput value={draft.status} onChange={(v) => setDraft((d) => ({ ...d, status: v as TaskStatus }))} choices={TASK_STATUSES.map((s) => ({ value: s.id, label: s.label }))} />
      </FormField>
      <FormField label="Priority">
        <SelectInput value={draft.priority} onChange={(v) => setDraft((d) => ({ ...d, priority: v as TaskPriority }))} choices={TASK_PRIORITIES.map((s) => ({ value: s.id, label: s.label }))} />
      </FormField>
      <FormField label="Due">
        <TextInput type="date" value={draft.dueDate} onChange={(e) => setDraft((d) => ({ ...d, dueDate: e.target.value }))} />
      </FormField>
      <FormField label="Assigned to">
        <SelectInput value={draft.assigneeId} onChange={(v) => setDraft((d) => ({ ...d, assigneeId: v }))} choices={assignable} placeholder="— Nobody —" />
      </FormField>
    </CrmDialog>
  );
};
