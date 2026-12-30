import type { CrmActivity, CrmNote, CrmRecord, CrmRecordType, CrmSpace, CrmTask, Lead, Contact, PersonId, TaskPriority } from '../../types/crm';
import {
  addComment,
  addFiles,
  canEditSpace,
  canViewRecord,
  createRecord,
  crmState,
  ensurePersonalSpace,
  findDuplicate,
  notificationsFor,
  nowIso,
  readFile,
  saveNote,
  saveTask,
  updateRecord,
  visibleSpaces,
} from '../crm/store';
import { RECORD_TYPES, fieldsOf, panelSections, recordTitle, recordTypesFor, statusesOf, type FieldDef } from '../crm/schema';
import { displayValue, rawValue } from '../crm/display';
import { formatMoney } from '../crm/format';
import { areaOf, presetArea } from '../connector/areas.mjs';
import { Run } from '../connector/crmRun';
import type { ConnectorJob, People } from '../connector/shared';
import { textHash } from './temple';
import type { CompanionJob } from './answers';

/**
 * The CRM on LiferCompanion: the person's spaces, lists of each record type, and one record whole (its details by the
 * space's own layout, its timeline, notes, tasks, files and the records it's linked to), with what they change from the
 * phone done as them, through the CRM store's own steps (every window and the phone see it at once, and nobody else
 * until a space is shared). Field values are read as the CRM's import reads them (the AI connections' Run does that,
 * here with the person's own rights and nothing narrower). New things carry the phone's id for them, so sending one
 * twice makes one.
 */

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const safeId = (v: unknown) => text(v, 60).replace(/[^A-Za-z0-9_-]/g, '');

/** Kinds of field the phone can change (the rest are shown, and changed on the computer). */
const EDITABLE = new Set(['text', 'longText', 'email', 'phone', 'url', 'number', 'year', 'money', 'percent', 'date', 'option', 'tags', 'temperature', 'employees', 'location']);
const PRIORITIES: TaskPriority[] = ['low', 'medium', 'high'];
/** Files from the phone, as the record's Files tab takes them. */
const MAX_FILE = 10 * 1024 * 1024;

/** The person's CRM in this window, once it has loaded (it starts loading when the window opens). */
async function crmReady(): Promise<void> {
  for (let waited = 0; waited < 8000; waited += 100) {
    const s = crmState();
    if (s.status === 'ready') return;
    if (s.status === 'error') throw new Error(s.error ?? 'Your CRM couldn’t be loaded.');
    await wait(100);
  }
  throw new Error('Your CRM is still loading. Try again in a moment.');
}

/** The person's own world in the CRM: Run with every right the person has, and nothing narrower. */
function runFor(personId: PersonId, people: People, device: CompanionJob['device']): Run {
  const job: ConnectorJob = {
    id: 'companion',
    connection: {
      id: `phone-${device.id}`,
      name: device.name,
      app: 'other',
      actsFor: people[personId]?.name ?? 'you',
      access: { crm: presetArea(areaOf('crm'), 'full') } as ConnectorJob['connection']['access'],
      changesPerHour: 0,
      createdAt: '',
      updatedAt: '',
      tokenHint: '',
    },
    tool: '',
    args: {},
    agent: { name: device.name },
    at: nowIso(),
  };
  return new Run(personId, people, job);
}

const firstLast = (r: CrmRecord) => r as Lead | Contact;

/** What a record says under its name in a list. */
function subtitleOf(run: Run, record: CrmRecord): string {
  const company = record.type !== 'organization' ? run.companyName(record) : undefined;
  switch (record.type) {
    case 'lead':
    case 'contact': {
      const p = firstLast(record);
      return [p.jobTitle, company].filter(Boolean).join(' · ') || p.email || '';
    }
    case 'deal':
      return [company, record.value ? formatMoney(record.value) : undefined].filter(Boolean).join(' · ');
    case 'organization':
      return [record.industry, record.website ?? record.domain].filter(Boolean).join(' · ');
    case 'application':
      return company ?? '';
  }
}

function statusOf(space: CrmSpace, record: CrmRecord) {
  const id = (record as { status?: string }).status;
  if (!id) return undefined;
  const stage = statusesOf(space, record.type).find((s) => s.id === id);
  return stage ? { id: stage.id, label: stage.label, color: stage.color, outcome: stage.outcome } : { id, label: id, color: 'gray', outcome: 'open' };
}

function lineOf(run: Run, record: CrmRecord) {
  const space = run.spaceOf(record);
  return {
    id: record.id,
    type: record.type,
    name: recordTitle(record),
    subtitle: subtitleOf(run, record),
    ...(statusOf(space, record) ? { status: statusOf(space, record) } : {}),
    mine: record.assignedTo.includes(run.personId),
    updatedAt: record.updatedAt,
  };
}

function taskOf(run: Run, task: CrmTask) {
  const record = task.recordId ? run.s.records.find((r) => r.id === task.recordId) : undefined;
  return {
    id: task.id,
    title: task.title,
    description: task.description ?? '',
    status: task.status,
    done: task.status === 'done',
    priority: task.priority,
    ...(task.dueDate ? { due: task.dueDate } : {}),
    ...(task.assigneeId ? { for: run.personNameOf(task.assigneeId) ?? 'someone' } : {}),
    ...(record ? { record: { id: record.id, type: record.type, name: recordTitle(record) } } : {}),
  };
}

const isOpenTask = (t: CrmTask) => t.status !== 'done' && t.status !== 'canceled';

/** What one timeline entry says, for the phone to draw. */
function entryOf(run: Run, entry: CrmActivity, record: CrmRecord) {
  const who = entry.by ? `${entry.by.name}${entry.by.via ? ` (${entry.by.via})` : ''}` : (run.personNameOf(entry.actorId) ?? 'someone');
  // Emails, messages and calls are said as what they were ("Email to Ana", "Ana called").
  const them = (record.type === 'lead' || record.type === 'contact' ? firstLast(record).firstName : '') || recordTitle(record);
  const base = { id: entry.id, kind: entry.kind, at: entry.at, who };
  switch (entry.kind) {
    case 'created':
      return { ...base, what: `added this ${RECORD_TYPES[record.type].label.toLowerCase()}` };
    case 'changed':
      return { ...base, what: 'changed', changes: (entry.changes ?? []).map((c) => ({ label: c.label, from: c.from, to: c.to })) };
    case 'comment':
      return { ...base, what: 'commented', text: entry.text ?? '' };
    case 'note':
      return { ...base, what: 'added a note', text: entry.text ?? '' };
    case 'task':
      return { ...base, what: 'added a task', text: entry.text ?? '' };
    case 'converted':
      return { ...base, what: entry.text ?? 'converted' };
    case 'file':
      return { ...base, what: 'added a file', text: entry.text ?? '' };
    case 'email': {
      const e = entry.email;
      if (!e || e.removed) return null;
      return {
        ...base,
        what: e.direction === 'in' ? `Email from ${e.from.name || e.from.address}` : `Email to ${e.to.map((t) => t.name || t.address).join(', ')}`,
        direction: e.direction,
        subject: e.subject || '(no subject)',
        text: (e.text ?? '').slice(0, 1500),
        messageId: e.messageId,
      };
    }
    case 'message': {
      const m = entry.message;
      if (!m || m.removed) return null;
      return { ...base, what: `${m.channel === 'whatsapp' ? 'WhatsApp' : 'Text'} ${m.direction === 'in' ? 'from' : 'to'} ${them}`, direction: m.direction, channel: m.channel, text: [m.text, m.media].filter(Boolean).join(' · ') };
    }
    case 'call': {
      const c = entry.call;
      if (!c) return null;
      const how = { in: `${them} called`, out: `Called ${them}`, missed: `Missed call from ${them}`, declined: `Declined a call from ${them}` }[c.direction];
      return { ...base, what: `${how}${c.seconds ? ` · ${Math.max(1, Math.round(c.seconds / 60))} min` : ''}`, direction: c.direction, text: c.notes ?? '' };
    }
  }
}

/** A field as the phone shows it, and changes it when it can: `edit` is its value as someone would type it. */
function fieldOfRecord(run: Run, space: CrmSpace, record: CrmRecord, field: FieldDef) {
  const raw = rawValue(record, field.key);
  const ctx = run.ctx(space);
  const shown = displayValue(field, raw, record.type, ctx);
  const editable = EDITABLE.has(field.kind) && !field.readOnly && field.key !== 'name' && canEditSpace(space, run.personId);
  let edit = '';
  if (editable && raw !== undefined && raw !== null) {
    if (field.kind === 'money') edit = String((raw as { amount?: number }).amount ?? '');
    else if (field.kind === 'tags') edit = Array.isArray(raw) ? raw.join(', ') : String(raw);
    else if (field.kind === 'location') edit = shown;
    else if (field.kind === 'option' && field.options) edit = String(raw);
    else edit = typeof raw === 'object' ? shown : String(raw);
  }
  const options =
    field.kind === 'option'
      ? (field.options ?? (field.optionsFrom ? space[field.optionsFrom].map((v) => ({ value: v, label: v })) : []))
      : field.kind === 'temperature'
        ? [
            { value: 'hot', label: 'Hot' },
            { value: 'warm', label: 'Warm' },
            { value: 'cold', label: 'Cold' },
          ]
        : field.kind === 'employees'
          ? ['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+'].map((v) => ({ value: v, label: `${v} people` }))
          : undefined;
  return {
    key: field.key,
    label: field.label,
    kind: field.kind,
    value: shown,
    ...(editable ? { editable: true, edit, ...(field.kind === 'money' ? { currency: (raw as { currency?: string } | undefined)?.currency ?? space.currency } : {}) } : {}),
    ...(editable && options ? { options, ...(field.optionsFrom ? { free: true } : {}) } : {}),
  };
}

/** How to reach a person or company: emails, numbers and a website, for the phone's own Call, Text and Email. */
function reachOf(record: CrmRecord) {
  const r = record as unknown as Record<string, string | undefined>;
  const phones = [
    ['Mobile', r.mobile],
    ['Phone', r.phone],
  ]
    .filter((p): p is [string, string] => Boolean(p[1]))
    .map(([label, number]) => ({ label, number: number! }));
  return {
    ...(r.email ? { email: r.email } : {}),
    phones,
    ...(r.website ? { website: r.website } : record.type === 'organization' && record.domain ? { website: `https://${record.domain}` } : {}),
    ...(r.linkedin ? { linkedin: r.linkedin } : {}),
  };
}

function relatedOf(run: Run, space: CrmSpace, record: CrmRecord) {
  const mine = [(record as { organizationId?: string }).organizationId, ...((record as { contactIds?: string[] }).contactIds ?? []), (record as { convertedDealId?: string }).convertedDealId, (record as { leadId?: string }).leadId];
  return run.s.records
    .filter((r) => r.spaceId === space.id && r.id !== record.id && canViewRecord(r, space, run.personId))
    .filter((r) => {
      const theirs = [(r as { organizationId?: string }).organizationId, ...((r as { contactIds?: string[] }).contactIds ?? []), (r as { leadId?: string }).leadId];
      return theirs.includes(record.id) || mine.includes(r.id);
    })
    .slice(0, 40)
    .map((r) => ({ ...lineOf(run, r), typeLabel: RECORD_TYPES[r.type].label }));
}

function recordView(run: Run, record: CrmRecord) {
  const space = run.spaceOf(record);
  const canEdit = canEditSpace(space, run.personId);
  const all = fieldsOf(space, record.type);
  const placed = new Set<string>();
  const sections = panelSections(space, record.type)
    .map((section) => ({
      title: section.title,
      fields: section.fields
        .map((key) => all.find((f) => f.key === key))
        .filter((f): f is FieldDef => Boolean(f) && f!.kind !== 'status' && f!.kind !== 'products')
        .map((f) => {
          placed.add(f.key);
          return fieldOfRecord(run, space, record, f);
        })
        .filter((f) => f.value || f.editable),
    }))
    .filter((s) => s.fields.length);
  const timeline = run.s.activities
    .filter((a) => a.recordId === record.id)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 60)
    .map((a) => entryOf(run, a, record))
    .filter(Boolean);
  const notes = run.s.notes
    .filter((n) => n.recordId === record.id)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 30)
    .map((n) => ({ id: n.id, title: n.title, text: n.content.slice(0, 8000), at: n.updatedAt, by: n.by?.name ?? run.personNameOf(n.ownerId) ?? '' }));
  const tasks = run.s.tasks
    .filter((t) => t.recordId === record.id && t.status !== 'canceled')
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
    .slice(0, 40)
    .map((t) => taskOf(run, t));
  const files = run.s.files
    .filter((f) => f.recordId === record.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 40)
    .map((f) => ({ id: f.id, name: f.name, type: f.type, size: f.size, at: f.createdAt }));
  return {
    ...lineOf(run, record),
    typeLabel: RECORD_TYPES[record.type].label,
    space: { id: space.id, name: space.name, icon: space.icon },
    canEdit,
    statuses: statusesOf(space, record.type).map((s) => ({ id: s.id, label: s.label, color: s.color, outcome: s.outcome })),
    lostReasons: space.lostReasons,
    reach: reachOf(record),
    assigned: record.assignedTo.map((id) => run.personNameOf(id) ?? 'someone'),
    sections,
    related: relatedOf(run, space, record),
    tasks,
    notes,
    files,
    timeline,
    // The fields the phone saw, so a change made on the computer meanwhile isn't written over unseen.
    hash: textHash(JSON.stringify(record)),
  };
}

function homeView(run: Run) {
  const spaces = visibleSpaces(run.s, run.personId).map((space) => ({
    id: space.id,
    name: space.name,
    icon: space.icon,
    kind: space.kind ?? 'sales',
    canEdit: canEditSpace(space, run.personId),
    types: recordTypesFor(space).map((type) => ({
      type,
      label: RECORD_TYPES[type].label,
      plural: RECORD_TYPES[type].pluralLabel,
      count: run.s.records.filter((r) => r.spaceId === space.id && r.type === type && canViewRecord(r, space, run.personId)).length,
    })),
  }));
  const ids = new Set(spaces.map((s) => s.id));
  const tasks = run.s.tasks
    .filter((t) => ids.has(t.spaceId) && isOpenTask(t) && (t.assigneeId === run.personId || (!t.assigneeId && t.ownerId === run.personId)))
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
    .slice(0, 40)
    .map((t) => taskOf(run, t));
  const recent = run.s.records
    .filter((r) => ids.has(r.spaceId) && canViewRecord(r, run.spaceOf(r), run.personId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 12)
    .map((r) => ({ ...lineOf(run, r), typeLabel: RECORD_TYPES[r.type].label }));
  const unread = notificationsFor(run.s, run.personId).filter((n) => !n.readAt).length;
  return { spaces, tasks, recent, unread };
}

function listView(run: Run, args: Record<string, unknown>) {
  const space = run.space(args.space);
  const type = text(args.type, 20) as CrmRecordType;
  if (!recordTypesFor(space).includes(type)) throw new Error(`“${space.name}” doesn’t keep that kind of record.`);
  const query = text(args.query, 120).trim().toLowerCase();
  let list = run.s.records.filter((r) => r.spaceId === space.id && r.type === type && canViewRecord(r, space, run.personId));
  if (args.mine === true) list = list.filter((r) => r.assignedTo.includes(run.personId));
  const stage = text(args.status, 80);
  if (stage) list = list.filter((r) => (r as { status?: string }).status === stage);
  if (query) list = list.filter((r) => `${recordTitle(r)} ${subtitleOf(run, r)} ${(r as { email?: string }).email ?? ''}`.toLowerCase().includes(query));
  list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return {
    space: { id: space.id, name: space.name, icon: space.icon, canEdit: canEditSpace(space, run.personId) },
    type,
    label: RECORD_TYPES[type].pluralLabel,
    statuses: statusesOf(space, type).map((s) => ({ id: s.id, label: s.label, color: s.color, outcome: s.outcome, count: run.s.records.filter((r) => r.spaceId === space.id && r.type === type && (r as { status?: string }).status === s.id).length })),
    total: list.length,
    records: list.slice(0, 200).map((r) => lineOf(run, r)),
  };
}

// ---- Changes already made (by the phone's own id for them) ---------------------------------------

const appliedKey = (personId: string) => `liferos.companion.applied.${personId}`;

function firstTime(personId: string, opId: unknown): boolean {
  const id = text(opId, 80);
  if (!id) return true;
  let list: string[] = [];
  try {
    list = JSON.parse(localStorage.getItem(appliedKey(personId)) ?? '[]');
  } catch {
    list = [];
  }
  if (list.includes(id)) return false;
  try {
    localStorage.setItem(appliedKey(personId), JSON.stringify([...list, id].slice(-400)));
  } catch {
    // Without storage, a change sent twice may happen twice.
  }
  return true;
}

function bytesOf(data: string): Uint8Array<ArrayBuffer> {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** The person's record, checked again here: one they can see, and change when `edit`. */
function recordOf(run: Run, id: unknown, edit = false): CrmRecord {
  const record = run.s.records.find((r) => r.id === text(id, 160));
  const space = record ? run.s.spaces.find((s) => s.id === record.spaceId) : undefined;
  if (!record || !space || !canViewRecord(record, space, run.personId) || !visibleSpaces(run.s, run.personId).some((s) => s.id === space.id)) throw new Error('That isn’t in your CRM any more.');
  if (edit && !canEditSpace(space, run.personId)) throw new Error(`“${space.name}” was shared with you to view only.`);
  return record;
}

const fresh = (personId: PersonId, people: People, device: CompanionJob['device'], id: string) => {
  const run = runFor(personId, people, device);
  return recordView(run, recordOf(run, id));
};

/** One of the CRM's questions or changes from the phone (undefined: not one of these). */
export async function answerCrm(job: CompanionJob, personId: PersonId, people: People): Promise<unknown> {
  await crmReady();
  const a = job.args;
  // Everyone has a private space of their own, as the CRM's own screen makes sure.
  if (job.op === 'home') ensurePersonalSpace(personId);
  const run = runFor(personId, people, job.device);
  switch (job.op) {
    case 'home':
      return homeView(run);
    case 'list':
      return listView(run, a);
    case 'record':
      return { record: recordView(run, recordOf(run, a.id)) };
    case 'status': {
      const record = recordOf(run, a.id, true);
      const space = run.spaceOf(record);
      const stage = statusesOf(space, record.type).find((s) => s.id === text(a.status, 80));
      if (!stage) throw new Error('That stage isn’t in this space any more.');
      if ((record as { status?: string }).status === stage.id) return { record: recordView(run, record) };
      const reason = text(a.lostReason, 200).trim();
      // Lost needs a reason, as the CRM's own stage menu asks for one.
      if (stage.outcome === 'lost' && (record.type === 'deal' || record.type === 'lead') && !reason && !(record as { lostReason?: string }).lostReason) {
        return { needsLostReason: true, reasons: space.lostReasons, record: recordView(run, record) };
      }
      updateRecord(personId, record.id, { status: stage.id, ...(reason ? { lostReason: reason } : {}) } as Partial<CrmRecord>, people);
      return { record: fresh(personId, people, job.device, record.id) };
    }
    case 'field': {
      const record = recordOf(run, a.id, true);
      const space = run.spaceOf(record);
      const key = text(a.key, 120);
      const field = fieldsOf(space, record.type).find((f) => f.key === key);
      if (!field || !EDITABLE.has(field.kind) || field.readOnly) throw new Error('That field is changed on the computer.');
      // Changed on the computer since the phone read the record: the phone is shown it as it is now.
      if (a.hash && text(a.hash, 40) !== textHash(JSON.stringify(record))) {
        const now = fieldOfRecord(run, space, record, field);
        if (now.edit !== text(a.was, 20_000)) return { conflict: true, record: recordView(run, record) };
      }
      const value = typeof a.value === 'string' ? a.value.slice(0, 20_000) : '';
      const patch = run.patch(space, record.type, { [key]: value }, record);
      updateRecord(personId, record.id, patch, people);
      return { record: fresh(personId, people, job.device, record.id) };
    }
    case 'comment': {
      const record = recordOf(run, a.id);
      const words = text(a.text, 4000).trim();
      if (!words) throw new Error('The comment is empty.');
      if (firstTime(personId, a.opId)) addComment(personId, record, words);
      return { record: fresh(personId, people, job.device, record.id) };
    }
    case 'note': {
      const record = recordOf(run, a.id, true);
      const content = text(a.text, 20_000).trim();
      if (!content) throw new Error('The note is empty.');
      const id = `note-phone-${safeId(a.opId) || Date.now().toString(36)}`;
      if (!run.s.notes.some((n) => n.id === id)) {
        const time = nowIso();
        const note: CrmNote = { id, spaceId: record.spaceId, recordId: record.id, recordType: record.type, title: text(a.title, 200).trim() || content.split('\n')[0]!.slice(0, 80), content, ownerId: personId, createdAt: time, updatedAt: time };
        saveNote(personId, note);
      }
      return { record: fresh(personId, people, job.device, record.id) };
    }
    case 'task': {
      const record = a.id ? recordOf(run, a.id, true) : undefined;
      const space = record ? run.spaceOf(record) : run.space(a.space);
      if (!canEditSpace(space, personId)) throw new Error(`“${space.name}” was shared with you to view only.`);
      const title = text(a.title, 200).trim();
      if (!title) throw new Error('A task needs a title.');
      const due = text(a.due, 10);
      if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new Error('The due day isn’t a date.');
      const id = `task-phone-${safeId(a.opId) || Date.now().toString(36)}`;
      if (!run.s.tasks.some((t) => t.id === id)) {
        const time = nowIso();
        const task: CrmTask = {
          id,
          spaceId: space.id,
          ...(record ? { recordId: record.id, recordType: record.type } : {}),
          title,
          description: text(a.description, 5000),
          status: 'todo',
          priority: PRIORITIES.includes(a.priority as TaskPriority) ? (a.priority as TaskPriority) : 'medium',
          ...(due ? { dueDate: due } : {}),
          assigneeId: personId,
          ownerId: personId,
          createdAt: time,
          updatedAt: time,
        };
        saveTask(personId, task);
      }
      return record ? { record: fresh(personId, people, job.device, record.id) } : homeView(runFor(personId, people, job.device));
    }
    case 'task-done': {
      const task = run.s.tasks.find((t) => t.id === text(a.task, 160));
      if (!task) throw new Error('That task isn’t there any more.');
      const space = run.s.spaces.find((s) => s.id === task.spaceId);
      if (!space || !canEditSpace(space, personId)) throw new Error('That task is in a space shared with you to view only.');
      const done = a.done === true;
      if ((task.status === 'done') !== done) saveTask(personId, { ...task, status: done ? 'done' : 'todo' });
      const again = runFor(personId, people, job.device);
      return task.recordId && a.from === 'record' ? { record: recordView(again, recordOf(again, task.recordId)) } : homeView(again);
    }
    case 'new': {
      const space = run.space(a.space);
      if (!canEditSpace(space, personId)) throw new Error(`“${space.name}” was shared with you to view only.`);
      const type = text(a.type, 20) as CrmRecordType;
      if (!recordTypesFor(space).includes(type)) throw new Error(`“${space.name}” doesn’t keep that kind of record.`);
      const id = `${type}-phone-${safeId(a.opId) || Date.now().toString(36)}`;
      const there = run.s.records.find((r) => r.id === id);
      if (there) return { record: recordView(run, there) };
      const statuses = statusesOf(space, type);
      const status = (type === 'application' ? statuses.find((st) => st.id === 'saved') : undefined)?.id ?? statuses.find((st) => st.outcome === 'open')?.id ?? statuses[0]?.id;
      const base = { id, spaceId: space.id, ownerId: personId, assignedTo: [personId], sharedWith: [], custom: {}, createdAt: '', updatedAt: '' };
      let record: CrmRecord =
        type === 'lead'
          ? ({ ...base, type, firstName: '', status: status ?? 'new' } as CrmRecord)
          : type === 'contact'
            ? ({ ...base, type, firstName: '' } as CrmRecord)
            : type === 'deal' || type === 'application'
              ? ({ ...base, type, ...(type === 'deal' ? { name: '' } : { title: '' }), contactIds: [], status } as CrmRecord)
              : ({ ...base, type, name: '' } as CrmRecord);
      const given = a.fields && typeof a.fields === 'object' ? (a.fields as Record<string, unknown>) : {};
      const fields = Object.fromEntries(Object.entries(given).filter(([, v]) => typeof v === 'string' && v.trim()));
      record = { ...record, ...run.patch(space, type, fields, record) } as CrmRecord;
      const title = recordTitle(record).trim();
      if (!title || title === 'Unnamed' || title === 'Untitled role') throw new Error(type === 'lead' || type === 'contact' ? 'Give at least a first name.' : 'Give it a name.');
      const duplicate = findDuplicate(crmState(), record);
      if (duplicate && a.anyway !== true) return { duplicate: { ...lineOf(run, duplicate), typeLabel: RECORD_TYPES[duplicate.type].label } };
      createRecord(personId, record);
      return { record: fresh(personId, people, job.device, id) };
    }
    case 'attach': {
      const record = recordOf(run, a.id, true);
      const files = Array.isArray(a.files) ? (a.files as Record<string, unknown>[]).slice(0, 10) : [];
      if (!files.length) throw new Error('Nothing came to put on the record.');
      if (firstTime(personId, a.opId)) {
        const made = files.map((f) => new File([bytesOf(text(f.data, 15_000_000))], text(f.name, 200) || 'file', { type: text(f.type, 100) || 'application/octet-stream' }));
        const big = made.find((f) => f.size > MAX_FILE);
        if (big) throw new Error(`“${big.name}” is over 10 MB, the most a CRM file can be.`);
        const { skipped } = await addFiles(personId, record, made);
        if (skipped.length) throw new Error(`These weren’t added: ${skipped.join(', ')}.`);
      }
      return { record: fresh(personId, people, job.device, record.id) };
    }
    case 'file': {
      const file = run.s.files.find((f) => f.id === text(a.file, 160));
      if (!file) throw new Error('That file isn’t there any more.');
      recordOf(run, file.recordId);
      const blob = await readFile(file.id);
      if (!blob) throw new Error('That file couldn’t be read.');
      if (blob.size > 5_500_000) throw new Error(`“${file.name}” is too big to open on the phone. Open it in LiferOS on your computer.`);
      return { file: { name: file.name, type: file.type, data: await blobToBase64(blob) } };
    }
    default:
      return undefined;
  }
}

export const CRM_OPS = new Set(['home', 'list', 'record', 'status', 'field', 'comment', 'note', 'task', 'task-done', 'new', 'attach', 'file']);
