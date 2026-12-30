import type {
  AgentRef,
  Application,
  ApprovalRequest,
  Contact,
  CrmActivity,
  CrmNote,
  CrmRecord,
  CrmRecordType,
  CrmSpace,
  CrmTask,
  Lead,
  PersonId,
  TaskPriority,
  TaskStatus,
} from '../../types/crm';
import {
  addComment,
  asAgent,
  canEditSpace,
  canViewRecord,
  companyFor,
  createRecord,
  crmState,
  deleteRecords,
  findDuplicate,
  newId,
  nowIso,
  requestApproval,
  saveNote,
  saveTask,
  updateApproval,
  updateRecord,
  visibleSpaces,
  type CrmState,
} from '../crm/store';
import { cvForApplication } from '../jobs/sent';
import { RECORD_TYPES as TYPE_DEFS, fieldOf, fieldPatch, fieldsOf, recordTitle, statusesOf } from '../crm/schema';
import { displayValue, type DisplayContext } from '../crm/display';
import { convert } from '../crm/importExport';
import { formatPhone, numbersOfPerson } from '../crm/phones';
import { mailAccountsOf } from '../mail/accounts';
import { sendMail } from '../mail/relay';
import { logSentEmail } from '../mail/crmMail';
import { phoneCountry, putWhatsAppOnTimelines } from '../whatsapp/crmWhatsApp';
import { allowNumbers, sendWhatsApp } from '../whatsapp/client';
import { numbersToKeep } from '../crm/phones';
import { sendTextTo } from '../relay/crmRelay';
import type { OutgoingMail } from '../mail/types';
// Plain JavaScript, shared with the server (vite-plugins/connector/server.mjs).
import { TOOLS, mayUse } from './tools.mjs';
import { allows } from './areas.mjs';

/**
 * Runs a connection's tools (Settings → AI connections; the tools are described in tools.mjs, the rights in areas.mjs) in
 * this LiferOS window, as the person the connection belongs to: their own rights apply first, then the
 * connection's, area by area, and what it changes shows as done by their agent (asAgent). Each call answers what
 * the agent sees, and a short line for the connection's log.
 */

import { Refused, SMALL, clean, day, firstName, textToHtml, validDay, type AreaAccess, type ConnectorJob, type Outcome, type People } from './shared';
import { Run } from './crmRun';
import { RECORD_HANDLERS, shareSpaceNow, type Handler } from './crm/records';
import { MARKETING_HANDLERS, filtersFrom, startCampaignNow } from './crm/marketing';
import { SETUP_HANDLERS } from './crm/setup';
import { JOB_HANDLERS } from './crm/jobs';
import { matchesFilter } from '../crm/query';
import { runPagesTool, sharePageNow, shareBoardNow } from './pages';
import { runMailTool, sendMailNow } from './mail';
import { runCalendarTool, sendInvitesNow } from './calendar';
import { runOdinTool } from './odin';
import { runAutomationTool, runFlowNow } from './automation';
import { runTempleTool } from './temple';
import { approveSocialRequest, runSocialTool } from './social';
import { runWorldsTool } from './worlds';
import { runBusinessTool } from './business';
import { accessTo, canCustomiseSpace, viewsFor } from '../crm/store';

/** The CRM's other tools, by name (crm/*.ts). */
const MORE_HANDLERS: Record<string, Handler> = { ...RECORD_HANDLERS, ...MARKETING_HANDLERS, ...SETUP_HANDLERS, ...JOB_HANDLERS };

export type { AreaAccess, AreaId, AreaLevel, ConnectionView, ConnectorJob, Outcome, Outward, Right } from './shared';

// ---- The tools ---------------------------------------------------------------------------------------

const TYPES: CrmRecordType[] = ['lead', 'deal', 'contact', 'organization', 'application'];

function describeSpace(run: Run, space: CrmSpace) {
  const stages = (type: CrmRecordType) => statusesOf(space, type).map((st) => ({ label: st.label, outcome: st.outcome }));
  return {
    id: space.id,
    name: space.name,
    kind: space.kind === 'jobs' ? 'job search' : 'sales',
    currency: space.currency,
    yourRole: accessTo(space, run.personId),
    ...(canEditSpace(space, run.personId) ? {} : { viewOnly: true }),
    ...(canCustomiseSpace(space, run.personId) ? { mayBeSetUp: true } : {}),
    ...(space.kind === 'jobs' ? { applicationStages: stages('application') } : { leadStages: stages('lead'), dealStages: stages('deal') }),
    recordTypes: TYPES.filter((t) => run.may(t, 'read') && (space.kind === 'jobs' ? t === 'application' || t === 'organization' || t === 'contact' : t !== 'application')),
  };
}

function describeFields(run: Run, args: Record<string, unknown>) {
  const space = run.space(args.spaceId);
  const type = String(args.type) as CrmRecordType;
  if (!TYPES.includes(type)) throw new Refused('type must be lead, deal, contact, organization or application.');
  run.need(type, 'read');
  return {
    fields: fieldsOf(space, type)
      .filter((f) => !f.readOnly && f.kind !== 'products')
      .map((f) => {
        const choices =
          f.kind === 'status'
            ? statusesOf(space, type).map((st) => st.label)
            : f.options
              ? f.options.map((o) => o.label)
              : f.optionsFrom
                ? space[f.optionsFrom]
                : f.kind === 'temperature'
                  ? ['hot', 'warm', 'cold']
                  : undefined;
        return { key: f.key, label: f.label, kind: f.kind, ...(f.linkTo ? { linksTo: f.linkTo } : {}), ...(choices?.length ? { choices } : {}) };
      }),
  };
}

const norm = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

function searchCrm(run: Run, args: Record<string, unknown>) {
  const query = norm(clean(args.query, 200));
  if (!query) throw new Refused('What to look for? query is empty.');
  const digits = query.replace(/\D/g, '');
  const type = args.type ? (String(args.type) as CrmRecordType) : null;
  const spaceIds = new Set((args.spaceId ? [run.space(args.spaceId)] : run.spaces()).map((sp) => sp.id));
  const limit = Math.min(50, Math.max(1, Number(args.limit) || 20));
  const scored: { record: CrmRecord; score: number }[] = [];
  for (const record of run.s.records) {
    if (!spaceIds.has(record.spaceId) || (type && record.type !== type) || !run.may(record.type, 'read')) continue;
    if (!canViewRecord(record, run.spaceOf(record), run.personId)) continue;
    const title = norm(recordTitle(record));
    const others = [run.companyName(record), (record as { email?: string }).email, (record as { website?: string }).website, (record as { domain?: string }).domain].filter(Boolean).map((v) => norm(String(v)));
    const phones = [(record as { phone?: string }).phone, (record as { mobile?: string }).mobile].filter(Boolean).map((p) => String(p).replace(/\D/g, ''));
    let score = 0;
    if (title === query) score = 100;
    else if (title.startsWith(query)) score = 80;
    else if (title.includes(query)) score = 60;
    else if (others.some((o) => o === query)) score = 70;
    else if (others.some((o) => o.includes(query))) score = 40;
    else if (digits.length >= 6 && phones.some((p) => p.endsWith(digits) || digits.endsWith(p))) score = 75;
    if (score) scored.push({ record, score });
  }
  scored.sort((a, b) => b.score - a.score || b.record.updatedAt.localeCompare(a.record.updatedAt));
  return { found: scored.length, records: scored.slice(0, limit).map(({ record }) => run.line(record)) };
}

function listRecords(run: Run, args: Record<string, unknown>) {
  const space = run.space(args.spaceId);
  const type = String(args.type) as CrmRecordType;
  if (!TYPES.includes(type)) throw new Refused('type must be lead, deal, contact, organization or application.');
  run.need(type, 'read');
  let list = run.s.records.filter((r) => r.spaceId === space.id && r.type === type && canViewRecord(r, space, run.personId));
  const ctx = run.ctx(space);
  if (args.viewId) {
    if (!run.allows('views.read')) throw new Refused('This connection may not use saved views.');
    const view = viewsFor(run.s, run.personId, space.id, type).find((v) => v.id === clean(args.viewId, 120));
    if (!view) throw new Refused(`There’s no saved view of ${type}s with that id in this space. crm_list_views gives them.`);
    list = list.filter((r) => view.filters.every((f) => matchesFilter(r, f, ctx)));
  }
  const filters = filtersFrom(run, space.id, type, args.filters);
  if (filters.length) list = list.filter((r) => filters.every((f) => matchesFilter(r, f, ctx)));
  if (args.stage) {
    const wanted = norm(clean(args.stage, 80));
    const stage = statusesOf(space, type).find((st) => norm(st.label) === wanted || st.id === args.stage);
    if (!stage) throw new Refused(`There’s no stage “${clean(args.stage, 40)}” here. The stages are: ${statusesOf(space, type).map((st) => st.label).join(', ')}.`);
    list = list.filter((r) => (r as { status?: string }).status === stage.id);
  }
  if (args.assignedToMe) list = list.filter((r) => r.assignedTo.includes(run.personId));
  if (args.changedSince) list = list.filter((r) => r.updatedAt.slice(0, 10) >= clean(args.changedSince, 10));
  list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const offset = Math.max(0, Number(args.offset) || 0);
  const limit = Math.min(50, Math.max(1, Number(args.limit) || SMALL));
  return { total: list.length, offset, records: list.slice(offset, offset + limit).map((r) => run.line(r)) };
}

/** One timeline entry as a line the agent can read. */
function entryLine(run: Run, entry: CrmActivity, record: CrmRecord) {
  const who = entry.by ? `${entry.by.name}${entry.by.via ? ` (${entry.by.via})` : ''}` : run.personNameOf(entry.actorId) ?? 'someone';
  const base = { at: entry.at.slice(0, 16).replace('T', ' '), who };
  switch (entry.kind) {
    case 'created':
      return { ...base, what: `added this ${TYPE_DEFS[record.type].label.toLowerCase()}` };
    case 'changed':
      return { ...base, what: (entry.changes ?? []).map((c) => `${c.label}: ${c.from || '—'} → ${c.to || '—'}`).join('; ') };
    case 'comment':
      return { ...base, what: 'commented', text: entry.text };
    case 'note':
      return { ...base, what: `added a note${entry.text ? `: ${entry.text}` : ''}` };
    case 'task':
      return { ...base, what: `added a task${entry.text ? `: ${entry.text}` : ''}` };
    case 'converted':
      return { ...base, what: entry.text ?? 'converted' };
    case 'file':
      return { ...base, what: `added a file${entry.text ? `: ${entry.text}` : ''}` };
    case 'email': {
      const e = entry.email;
      if (!e || e.removed) return null;
      return {
        ...base,
        what: e.direction === 'in' ? `email from ${e.from.name || e.from.address}` : `email to ${e.to.map((t) => t.name || t.address).join(', ')}`,
        subject: e.subject,
        ...(e.text ? { text: e.text.slice(0, 2000) } : {}),
        ...(e.files?.length ? { files: e.files } : {}),
      };
    }
    case 'message': {
      const m = entry.message;
      if (!m || m.removed) return null;
      const channel = m.channel === 'whatsapp' ? 'WhatsApp' : 'text';
      return { ...base, what: m.direction === 'in' ? `${channel} from them` : `${channel} to them`, text: [m.text, m.media].filter(Boolean).join(' · ') };
    }
    case 'call': {
      const c = entry.call;
      if (!c) return null;
      const how = { in: 'they called', out: 'called them', missed: 'missed call', declined: 'declined call' }[c.direction];
      return { ...base, what: `${how}${c.seconds ? ` (${Math.round(c.seconds / 60)} min)` : ''}`, ...(c.notes ? { notes: c.notes } : {}) };
    }
  }
}

function taskLine(run: Run, task: CrmTask) {
  const record = task.recordId ? run.s.records.find((r) => r.id === task.recordId) : undefined;
  return {
    id: task.id,
    title: task.title,
    ...(task.description ? { description: task.description.slice(0, 1000) } : {}),
    status: task.status,
    priority: task.priority,
    ...(task.dueDate ? { due: task.dueDate } : {}),
    ...(task.assigneeId ? { for: run.personNameOf(task.assigneeId) } : {}),
    ...(record ? { record: { id: record.id, name: recordTitle(record) } } : {}),
    ...(task.by ? { addedBy: task.by.name } : {}),
  };
}

function getRecord(run: Run, args: Record<string, unknown>) {
  const record = run.record(args.id);
  const space = run.spaceOf(record);
  const ctx = run.ctx(space);
  const fields = fieldsOf(space, record.type)
    .map((f) => {
      const raw = f.key.startsWith('custom.') ? record.custom?.[f.key.slice('custom.'.length)] : (record as unknown as Record<string, unknown>)[f.key];
      const shown = displayValue(f, raw, record.type, ctx);
      return shown ? { key: f.key, label: f.label, value: shown } : null;
    })
    .filter(Boolean);
  const linked = run.s.records
    .filter((r) => r.spaceId === space.id && r.id !== record.id && canViewRecord(r, space, run.personId) && run.may(r.type, 'read'))
    .filter((r) => {
      const ids = [(r as { organizationId?: string }).organizationId, ...((r as { contactIds?: string[] }).contactIds ?? []), (r as { leadId?: string }).leadId];
      const mine = [(record as { organizationId?: string }).organizationId, ...((record as { contactIds?: string[] }).contactIds ?? []), (record as { convertedDealId?: string }).convertedDealId];
      return ids.includes(record.id) || mine.includes(r.id);
    })
    .slice(0, 30)
    .map((r) => ({ id: r.id, type: r.type, name: recordTitle(r), ...(run.stageLabel(r) ? { stage: run.stageLabel(r) } : {}) }));
  const seesNotes = run.allows('notes.read');
  const conversations = run.allows('conversations.read');
  const tasks = seesNotes ? run.s.tasks.filter((t) => t.recordId === record.id && t.status !== 'done' && t.status !== 'canceled').map((t) => taskLine(run, t)) : [];
  const notes = run.s.notes
    .filter((n) => seesNotes && n.recordId === record.id)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 10)
    .map((n) => ({ id: n.id, title: n.title, content: n.content.slice(0, 3000), at: day(n.updatedAt), ...(n.by ? { by: n.by.name } : {}) }));
  const howMany = Math.min(50, Math.max(0, args.timeline === undefined ? 10 : Number(args.timeline) || 0));
  const conversational = new Set(['email', 'message', 'call']);
  const entries = run.s.activities
    .filter((a) => a.recordId === record.id && (conversations || !conversational.has(a.kind)) && (seesNotes || (a.kind !== 'note' && a.kind !== 'task')))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, howMany)
    .map((a) => entryLine(run, a, record))
    .filter(Boolean);
  return {
    ...run.line(record),
    fields,
    linked,
    openTasks: tasks,
    notes,
    timeline: entries,
    ...(record.type === 'application' && run.allows('jobs.read') ? { documents: applicationDocuments(record, space) } : {}),
    ...(conversations ? {} : { conversationsHidden: 'This connection doesn’t see emails, messages or calls.' }),
    ...(seesNotes ? {} : { notesHidden: 'This connection doesn’t see notes or tasks.' }),
  };
}

/** An application's CV and cover letter, and what it was sent with: what the CV & letter tab shows. */
function applicationDocuments(application: Application, space: CrmSpace) {
  const cv = cvForApplication(application, space.jobProfile?.cvs ?? []);
  const letter = application.coverLetter;
  const sent = application.sent;
  return {
    ...(cv ? { cvForThisJob: { cvId: cv.id, name: cv.name, chosen: application.cvId === cv.id } } : {}),
    ...(letter ? { coverLetter: { ...(letter.to ? { to: letter.to } : {}), ...(letter.subject ? { subject: letter.subject } : {}), ...(letter.greeting ? { greeting: letter.greeting } : {}), body: letter.body, ...(letter.closing ? { closing: letter.closing } : {}), changed: day(letter.updatedAt) } } : {}),
    ...(sent ? { sent: { on: day(sent.at), ...(sent.cv ? { cv: sent.cv.name } : {}), withCoverLetter: Boolean(sent.letter) } } : {}),
  };
}

function listTasks(run: Run, args: Record<string, unknown>) {
  const spaceIds = new Set((args.spaceId ? [run.space(args.spaceId)] : run.spaces()).map((sp) => sp.id));
  const status = args.status === 'done' ? 'done' : args.status === 'all' ? 'all' : 'open';
  let list = run.s.tasks.filter((t) => spaceIds.has(t.spaceId));
  if (args.recordId) {
    const record = run.record(args.recordId);
    list = list.filter((t) => t.recordId === record.id);
  }
  // A task on a record this connection may not see stays hidden.
  list = list.filter((t) => {
    if (!t.recordId) return true;
    const record = run.s.records.find((r) => r.id === t.recordId);
    return record ? run.may(record.type, 'read') && canViewRecord(record, run.spaceOf(record), run.personId) : false;
  });
  if (status === 'open') list = list.filter((t) => t.status !== 'done' && t.status !== 'canceled');
  if (status === 'done') list = list.filter((t) => t.status === 'done');
  if (args.mine) list = list.filter((t) => t.assigneeId === run.personId || (!t.assigneeId && t.ownerId === run.personId));
  if (args.dueBy) list = list.filter((t) => t.dueDate && t.dueDate <= clean(args.dueBy, 10));
  list.sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
  const limit = Math.min(100, Math.max(1, Number(args.limit) || 50));
  return { total: list.length, tasks: list.slice(0, limit).map((t) => taskLine(run, t)) };
}

/** The bare record of a type, before its fields are filled in (as the New dialog makes it). */
function baseRecord(run: Run, space: CrmSpace, type: CrmRecordType): CrmRecord {
  const statuses = statusesOf(space, type);
  const status = (type === 'application' ? statuses.find((st) => st.id === 'saved') : undefined)?.id ?? statuses.find((st) => st.outcome === 'open')?.id ?? statuses[0]?.id;
  const base = { id: newId(type), spaceId: space.id, ownerId: run.personId, assignedTo: [run.personId], sharedWith: [], custom: {}, createdAt: '', updatedAt: '' };
  switch (type) {
    case 'lead':
      return { ...base, type, firstName: '', status: status ?? 'new' } as Lead;
    case 'contact':
      return { ...base, type, firstName: '' } as Contact;
    case 'deal':
      return { ...base, type, name: '', contactIds: [], status } as CrmRecord;
    case 'organization':
      return { ...base, type, name: '' } as CrmRecord;
    case 'application':
      return { ...base, type, title: '', contactIds: [], status } as CrmRecord;
  }
}

function createRecordTool(run: Run, args: Record<string, unknown>): { result: unknown; summary: string } {
  const space = run.space(args.spaceId);
  const type = String(args.type) as CrmRecordType;
  if (!TYPES.includes(type)) throw new Refused('type must be lead, deal, contact, organization or application.');
  run.need(type, 'create');
  run.needEdit(space);
  if ((type === 'application') !== (space.kind === 'jobs') && type !== 'organization' && type !== 'contact') {
    throw new Refused(space.kind === 'jobs' ? 'A job-search space holds applications, organizations and contacts.' : 'Applications belong in a job-search space.');
  }
  const fields = { ...((args.fields as Record<string, unknown>) ?? {}) };
  // People's names in one piece are split, as people write them.
  if ((type === 'lead' || type === 'contact') && !fields.firstName && typeof fields.name === 'string') {
    const [first, ...rest] = clean(fields.name, 160).split(/\s+/);
    fields.firstName = first;
    if (rest.length && !fields.lastName) fields.lastName = rest.join(' ');
    delete fields.name;
  }
  let record = { ...baseRecord(run, space, type) };
  record = { ...record, ...run.patch(space, type, fields, record) } as CrmRecord;
  if (!recordTitle(record).trim() || recordTitle(record) === 'Unnamed' || recordTitle(record) === 'Untitled role') {
    throw new Refused(type === 'lead' || type === 'contact' ? 'A person needs at least a first name (firstName).' : type === 'application' ? 'An application needs a title (title).' : 'It needs a name (name).');
  }
  const duplicate = findDuplicate(crmState(), record);
  if (duplicate) return { result: { created: false, alreadyThere: run.line(duplicate) }, summary: `Already there: ${recordTitle(duplicate)}` };
  const saved = asAgent(run.agent, () => createRecord(run.personId, record));
  return { result: { created: true, record: run.line(crmState().records.find((r) => r.id === saved.id) ?? saved) }, summary: `Added ${TYPE_DEFS[type].label.toLowerCase()} ${recordTitle(saved)}` };
}

function updateRecordTool(run: Run, args: Record<string, unknown>): { result: unknown; summary: string } {
  const record = run.record(args.id, 'edit');
  const space = run.spaceOf(record);
  run.needEdit(space);
  const patch = run.patch(space, record.type, args.fields, record);
  if (Object.keys(patch).length === 0) throw new Refused('Nothing to change: fields is empty.');
  const nextStatus = (patch as { status?: string }).status;
  if (nextStatus) {
    const stage = statusesOf(space, record.type).find((st) => st.id === nextStatus);
    if (stage?.outcome === 'lost' && !(patch as { lostReason?: string }).lostReason && !(record as { lostReason?: string }).lostReason && (record.type === 'deal' || record.type === 'lead')) {
      throw new Refused(`Moving it to “${stage.label}” needs a lost reason (field lostReason). The space’s reasons: ${space.lostReasons.join(', ') || 'none yet'}.`);
    }
  }
  asAgent(run.agent, () => updateRecord(run.personId, record.id, patch, run.people));
  const after = crmState().records.find((r) => r.id === record.id) ?? record;
  return { result: { changed: true, record: run.line(after) }, summary: `Changed ${recordTitle(after)}: ${Object.keys((args.fields as object) ?? {}).join(', ')}` };
}

function deleteRecordTool(run: Run, args: Record<string, unknown>): { result: unknown; summary: string } {
  const record = run.record(args.id, 'delete');
  run.needEdit(run.spaceOf(record));
  asAgent(run.agent, () => deleteRecords(run.personId, [record.id]));
  return { result: { deleted: true, id: record.id }, summary: `Deleted ${recordTitle(record)}` };
}

function addNoteTool(run: Run, args: Record<string, unknown>): { result: unknown; summary: string } {
  const record = run.record(args.recordId);
  const space = run.spaceOf(record);
  run.needEdit(space);
  const content = clean(args.content, 20_000);
  if (!content) throw new Refused('The note is empty.');
  const time = nowIso();
  const note: CrmNote = { id: newId('note'), spaceId: space.id, recordId: record.id, recordType: record.type, title: clean(args.title, 200) || content.split('\n')[0]!.slice(0, 80), content, ownerId: run.personId, createdAt: time, updatedAt: time };
  const saved = asAgent(run.agent, () => saveNote(run.personId, note));
  return { result: { added: true, noteId: saved.id }, summary: `Note on ${recordTitle(record)}: ${saved.title}` };
}

function addCommentTool(run: Run, args: Record<string, unknown>): { result: unknown; summary: string } {
  const record = run.record(args.recordId);
  const text = clean(args.text, 4000);
  if (!text) throw new Refused('The comment is empty.');
  asAgent(run.agent, () => addComment(run.personId, record, text));
  return { result: { added: true }, summary: `Comment on ${recordTitle(record)}` };
}

const TASK_STATUSES: TaskStatus[] = ['backlog', 'todo', 'in-progress', 'done', 'canceled'];
const PRIORITIES: TaskPriority[] = ['low', 'medium', 'high'];

function addTaskTool(run: Run, args: Record<string, unknown>): { result: unknown; summary: string } {
  const record = args.recordId ? run.record(args.recordId) : undefined;
  const space = record ? run.spaceOf(record) : run.space(args.spaceId);
  run.needEdit(space);
  const title = clean(args.title, 200);
  if (!title) throw new Refused('A task needs a title.');
  if (args.dueDate && !validDay(args.dueDate)) throw new Refused('dueDate must be a date written YYYY-MM-DD.');
  const time = nowIso();
  const task: CrmTask = {
    id: newId('task'),
    spaceId: space.id,
    ...(record ? { recordId: record.id, recordType: record.type } : {}),
    title,
    description: clean(args.description, 5000),
    status: 'todo',
    priority: PRIORITIES.includes(args.priority as TaskPriority) ? (args.priority as TaskPriority) : 'medium',
    ...(validDay(args.dueDate) ? { dueDate: validDay(args.dueDate) } : {}),
    assigneeId: args.assignee ? run.personIn(space, args.assignee) : run.personId,
    ownerId: run.personId,
    createdAt: time,
    updatedAt: time,
  };
  const saved = asAgent(run.agent, () => saveTask(run.personId, task));
  return { result: { added: true, task: taskLine(run, saved) }, summary: `Task${record ? ` on ${recordTitle(record)}` : ''}: ${title}` };
}

function updateTaskTool(run: Run, args: Record<string, unknown>): { result: unknown; summary: string } {
  const task = run.s.tasks.find((t) => t.id === String(args.id ?? ''));
  const space = task ? run.spaces().find((sp) => sp.id === task.spaceId) : undefined;
  if (!task || !space) throw new Refused('There’s no task with that id that this connection may see. crm_list_tasks gives them.');
  if (task.recordId) run.record(task.recordId);
  run.needEdit(space);
  if (args.dueDate && !validDay(args.dueDate)) throw new Refused('dueDate must be a date written YYYY-MM-DD.');
  const next: CrmTask = {
    ...task,
    ...(TASK_STATUSES.includes(args.status as TaskStatus) ? { status: args.status as TaskStatus } : {}),
    ...(args.dueDate === '' ? { dueDate: undefined } : validDay(args.dueDate) ? { dueDate: validDay(args.dueDate) } : {}),
    ...(typeof args.title === 'string' && args.title.trim() ? { title: clean(args.title, 200) } : {}),
    ...(typeof args.description === 'string' ? { description: clean(args.description, 5000) } : {}),
    ...(PRIORITIES.includes(args.priority as TaskPriority) ? { priority: args.priority as TaskPriority } : {}),
  };
  const saved = asAgent(run.agent, () => saveTask(run.personId, next));
  return { result: { changed: true, task: taskLine(run, saved) }, summary: `Task ${saved.status === 'done' ? 'done' : 'changed'}: ${saved.title}` };
}

// ---- Sending, now or after the person approves ----------------------------------------------------------

async function whatsAppLinked(personId: PersonId): Promise<boolean> {
  try {
    const response = await fetch('/api/liferos/whatsapp/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ person: personId }) });
    const json = (await response.json()) as { status?: { state?: string } };
    return response.ok && json.status?.state === 'open';
  } catch {
    return false;
  }
}

async function relayPaired(personId: PersonId): Promise<boolean> {
  try {
    const response = await fetch('/api/liferos/relay/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ person: personId }) });
    const json = (await response.json()) as { devices?: unknown[] };
    return response.ok && (json.devices?.length ?? 0) > 0;
  } catch {
    return false;
  }
}


/**
 * Sends what an agent wrote, from the person's own accounts, and puts it on the timeline as done by the agent.
 * Used for "allowed" connections at once, and for "ask first" ones when the person approves. Answers a sentence.
 */
export async function sendForAgent(personId: PersonId, record: CrmRecord, agent: AgentRef, request: Omit<ApprovalRequest, 'state' | 'connectionId'>): Promise<string> {
  const address = request.address ?? '';
  if (!address) throw new Refused('There’s no address to send it to.');
  if (request.channel === 'email') {
    const account = mailAccountsOf(personId)[0];
    if (!account) throw new Refused('No mailbox is set up in LiferOS on this computer, so nothing can be emailed from here.');
    const mail: OutgoingMail = { to: [{ name: recordTitle(record), address }], cc: [], bcc: [], subject: request.subject ?? '', html: textToHtml(request.text), text: request.text, files: [] };
    const sent = await sendMail(account, mail);
    asAgent(agent, () => logSentEmail(personId, account, { mail, text: request.text, messageId: sent.messageId, date: nowIso() }, record.id));
    return `Emailed ${recordTitle(record)} from ${account.email}.`;
  }
  const country = phoneCountry();
  if (request.channel === 'whatsapp') {
    // As sendWhatsAppTo does it, with the timeline entry written for the agent (after the send, so asAgent can't wrap it).
    let item;
    try {
      item = (await sendWhatsApp(personId, address, request.text)).item;
    } catch (error) {
      if ((error as { status?: number }).status !== 403) throw error;
      await allowNumbers(personId, numbersToKeep(crmState(), personId, country));
      item = (await sendWhatsApp(personId, address, request.text)).item;
    }
    const sentItem = item;
    asAgent(agent, () => putWhatsAppOnTimelines(personId, sentItem, country));
    return `Sent ${recordTitle(record)} a WhatsApp message.`;
  }
  await sendTextTo(personId, address, request.text, country);
  return `Texted ${recordTitle(record)} (it goes from the phone).`;
}

async function sendTool(run: Run, args: Record<string, unknown>, kind: 'send_email' | 'send_message'): Promise<{ result: unknown; summary: string }> {
  const record = run.record(args.recordId);
  if (record.type !== 'lead' && record.type !== 'contact') throw new Refused('Emails and messages go to a lead or a contact.');
  const sending = run.crm.outward.sending ?? 'never';
  if (sending === 'never') throw new Refused('This connection doesn’t send emails or messages.');
  let channel: ApprovalRequest['channel'];
  let address: string;
  let to: string;
  if (kind === 'send_email') {
    address = clean((record as Lead | Contact).email, 200);
    if (!address) throw new Refused(`${recordTitle(record)} has no email address in the CRM.`);
    if (!mailAccountsOf(run.personId).length) throw new Refused('No mailbox is set up in LiferOS on this computer, so nothing can be emailed from here.');
    if (!clean(args.subject, 300) || !clean(args.body, 50_000)) throw new Refused('An email needs a subject and a body.');
    channel = 'email';
    to = `${recordTitle(record)} <${address}>`;
  } else {
    const number = numbersOfPerson(record as Lead | Contact, phoneCountry())[0];
    if (!number) throw new Refused(`${recordTitle(record)} has no phone number in the CRM.`);
    if (!clean(args.text, 4000)) throw new Refused('The message is empty.');
    const wanted = args.channel === 'whatsapp' || args.channel === 'sms' ? args.channel : null;
    const [wa, sms] = await Promise.all([whatsAppLinked(run.personId), relayPaired(run.personId)]);
    channel = wanted ?? (wa ? 'whatsapp' : 'sms');
    if (channel === 'whatsapp' && !wa) throw new Refused('WhatsApp isn’t linked in LiferOS right now.');
    if (channel === 'sms' && !sms) throw new Refused(wanted ? 'No phone is set up with LiferCompanion, so texts can’t be sent.' : 'Neither WhatsApp nor a phone with LiferCompanion is set up, so no message can be sent.');
    address = number;
    to = `${recordTitle(record)} (${formatPhone(number)})`;
  }
  const request = { action: kind, to, address, channel, ...(kind === 'send_email' ? { subject: clean(args.subject, 300) } : {}), text: kind === 'send_email' ? clean(args.body, 50_000) : clean(args.text, 4000) };
  if (sending === 'ask') {
    const asked = requestApproval(run.personId, record, run.agent, { ...request, connectionId: run.c.id });
    const who = run.c.actsFor || 'The person';
    return {
      result: { sent: false, waitingForApproval: true, requestId: asked.id, message: `${who} was asked to approve it in LiferOS. It goes out when they do; get_request tells what became of it. Don’t send it again.` },
      summary: `Asked to ${kind === 'send_email' ? 'email' : 'message'} ${recordTitle(record)} (waiting for approval)`,
    };
  }
  const said = await sendForAgent(run.personId, record, run.agent, request);
  return { result: { sent: true, message: said }, summary: said };
}

function getRequest(run: Run, args: Record<string, unknown>) {
  const item = run.s.notifications.find((n) => n.id === String(args.id ?? '') && n.personId === run.personId && n.approval?.connectionId === run.c.id);
  if (!item?.approval) throw new Refused('There’s no request with that id from this connection.');
  const a = item.approval;
  const sends = a.action === 'send_email' || a.action === 'send_message' || a.action === 'send_mail' || a.action === 'start_campaign';
  const words = sends
    ? { waiting: 'Still waiting for the person’s approval.', sending: 'Approved; it’s being sent.', sent: 'Approved and sent.', declined: 'The person declined it: don’t send it.', failed: `Approved, but it didn’t go: ${a.problem ?? 'no reason given'}.` }[a.state]
    : { waiting: 'Still waiting for the person’s approval.', sending: 'Approved; it’s being done.', sent: 'Approved and done.', declined: 'The person declined it: don’t do it.', failed: `Approved, but it didn’t work: ${a.problem ?? 'no reason given'}.` }[a.state];
  return { state: a.state, message: words, ...(a.decidedAt ? { decidedAt: a.decidedAt } : {}) };
}

// ---- One call ------------------------------------------------------------------------------------------

/** Runs one call for a connection. Never throws: refusals and mistakes come back as words for the agent. */
export async function runJob(personId: PersonId, people: People, job: ConnectorJob): Promise<Outcome> {
  const run = new Run(personId, people, job);
  const tool = (TOOLS as { name: string }[]).find((t) => t.name === job.tool);
  try {
    if (!tool || !mayUse(job.connection, tool)) throw new Refused(`This connection may not use ${job.tool}.`);
    // Pages & boards (pages.ts).
    if ((tool as { area?: string }).area === 'pages') return { ok: true, ...runPagesTool(personId, people, job) };
    // Mail (mail.ts).
    if ((tool as { area?: string }).area === 'mail') return { ok: true, ...(await runMailTool(personId, people, job)) };
    // The calendar (calendar.ts).
    if ((tool as { area?: string }).area === 'calendar') return { ok: true, ...(await runCalendarTool(personId, people, job)) };
    // Odin (odin.ts).
    if ((tool as { area?: string }).area === 'odin') return { ok: true, ...(await runOdinTool(personId, people, job)) };
    // Automation (automation.ts).
    if ((tool as { area?: string }).area === 'automation') return { ok: true, ...(await runAutomationTool(personId, people, job)) };
    // The Temple (temple.ts).
    if ((tool as { area?: string }).area === 'temple') return { ok: true, ...(await runTempleTool(personId, people, job)) };
    // Social (social.ts).
    if ((tool as { area?: string }).area === 'social') return { ok: true, ...(await runSocialTool(personId, people, job)) };
    // Worlds (worlds.ts).
    if ((tool as { area?: string }).area === 'worlds') return { ok: true, ...(await runWorldsTool(personId, people, job)) };
    // The Business's team (business.ts).
    if ((tool as { area?: string }).area === 'business') return { ok: true, ...(await runBusinessTool(personId, job)) };
    if (crmState().status !== 'ready') throw new Refused('LiferOS is still opening the CRM. Try again in a moment.');
    const args = job.args ?? {};
    const reading = (result: unknown, summary: string): Outcome => ({ ok: true, result, summary });
    switch (job.tool) {
      case 'crm_list_spaces': {
        const spaces = run.spaces().map((sp) => describeSpace(run, sp));
        return reading({ spaces }, `Listed ${spaces.length} space${spaces.length === 1 ? '' : 's'}`);
      }
      case 'crm_describe_fields':
        return reading(describeFields(run, args), `Fields of ${String(args.type)}s`);
      case 'crm_search': {
        const found = searchCrm(run, args);
        return reading(found, `Searched “${clean(args.query, 40)}”: ${found.found} found`);
      }
      case 'crm_list_records': {
        const list = listRecords(run, args);
        return reading(list, `Listed ${list.records.length} of ${list.total} ${String(args.type)}s`);
      }
      case 'crm_get_record': {
        const record = getRecord(run, args);
        return reading(record, `Read ${record.name}`);
      }
      case 'crm_list_tasks': {
        const tasks = listTasks(run, args);
        return reading(tasks, `Listed ${tasks.tasks.length} tasks`);
      }
      case 'crm_create_record':
        return { ok: true, ...createRecordTool(run, args) };
      case 'crm_update_record':
        return { ok: true, ...updateRecordTool(run, args) };
      case 'crm_delete_record':
        return { ok: true, ...deleteRecordTool(run, args) };
      case 'crm_add_note':
        return { ok: true, ...addNoteTool(run, args) };
      case 'crm_add_comment':
        return { ok: true, ...addCommentTool(run, args) };
      case 'crm_add_task':
        return { ok: true, ...addTaskTool(run, args) };
      case 'crm_update_task':
        return { ok: true, ...updateTaskTool(run, args) };
      case 'crm_send_email':
      case 'crm_send_message':
        return { ok: true, ...(await sendTool(run, args, job.tool === 'crm_send_email' ? 'send_email' : 'send_message')) };
      case 'get_request':
        return reading(getRequest(run, args), `Checked request ${clean(args.id, 30)}`);
      default: {
        const handler = MORE_HANDLERS[job.tool];
        if (!handler) throw new Refused(`LiferOS doesn’t know ${job.tool}.`);
        return { ok: true, ...(await handler(run, args)) };
      }
    }
  } catch (error) {
    if (error instanceof Refused) return { ok: false, error: error.message };
    return { ok: false, error: `That didn’t work in LiferOS: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/**
 * The person approves an agent's request (NotificationsPanel): it's done from their accounts, as their agent
 * asked (sent, started, shared), and the request says what came of it.
 */
export async function approveRequest(personId: PersonId, notificationId: string): Promise<void> {
  const s = crmState();
  const item = s.notifications.find((n) => n.id === notificationId && n.personId === personId);
  const request = item?.approval;
  if (!item || !request || request.state !== 'waiting') return;
  const agent = item.agent ?? { name: 'Agent' };
  const record = s.records.find((r) => r.id === item.recordId);
  if ((request.action === 'send_email' || request.action === 'send_message') && !record) {
    updateApproval(personId, notificationId, { state: 'failed', problem: 'The lead or contact isn’t in the CRM any more.' });
    return;
  }
  updateApproval(personId, notificationId, { state: 'sending' });
  try {
    if (request.action === 'start_campaign') await startCampaignNow(personId, agent, request.details ?? {});
    else if (request.action === 'share_space') shareSpaceNow(personId, agent, request.details ?? {});
    else if (request.action === 'send_mail') await sendMailNow(personId, agent, request.details ?? {});
    else if (request.action === 'run_flow') await runFlowNow(personId, {}, request.details ?? {});
    else if (request.action === 'share_page') sharePageNow(personId, request.details ?? {});
    else if (request.action === 'share_board') shareBoardNow(personId, agent.name, request.details ?? {});
    else if (request.action === 'publish_post') await approveSocialRequest(personId, request.details ?? {});
    else if (request.action === 'send_invite') await sendInvitesNow(personId, request.details ?? {});
    else await sendForAgent(personId, record!, agent, request);
    updateApproval(personId, notificationId, { state: 'sent', problem: undefined });
  } catch (error) {
    updateApproval(personId, notificationId, { state: 'failed', problem: error instanceof Error ? error.message : String(error) });
  }
}

export function declineRequest(personId: PersonId, notificationId: string): void {
  updateApproval(personId, notificationId, { state: 'declined' });
}
