import type { AgentRef, Contact, CrmActivity, Deal, DealProduct, Lead, Organization, PersonId, SpaceRole } from '../../../types/crm';
import {
  accessTo,
  addFiles,
  asAgent,
  canCustomiseSpace,
  canShareSpace,
  canViewRecord,
  convertLead,
  createSpace,
  crmState,
  deleteFile,
  deleteNote,
  deleteSpace,
  deleteTask,
  newId,
  normalizeEmail,
  readFile,
  requestApproval,
  saveDealProducts,
  saveNote,
  setSpaceAccess,
  updateSpace,
} from '../../crm/store';
import { recordTitle } from '../../crm/schema';
import { sourcesOf } from '../../crm/emails';
import { htmlToText } from '../../jobs/freehire';
import { Refused, clean, day } from '../shared';
import type { Run } from '../crmRun';

/**
 * The CRM's tools around records (tools/crmMore.mjs): the people to work with, spaces and sharing them,
 * converting leads, deal products, notes, conversations and files. Each checks the person's own rights first,
 * then the connection's, and what it changes shows as done by the agent.
 */

export type Answer = { result: unknown; summary: string };
export type Handler = (run: Run, args: Record<string, unknown>) => Answer | Promise<Answer>;

const ROLE_DOES: Record<SpaceRole, string> = { viewer: 'look and comment', editor: 'add and change records, notes and tasks', admin: 'add, change, share and set it up' };

/** Someone in LiferOS, by name ("me" is the person), who isn't the person themselves unless allowed. */
function personNamed(run: Run, who: unknown, allowMe = false): PersonId {
  const wanted = clean(who, 120).toLowerCase();
  if (!wanted) throw new Refused('Say who: a name, as crm_list_people gives it.');
  if (wanted === 'me' || wanted === run.personId.toLowerCase()) {
    if (allowMe) return run.personId;
    throw new Refused('That’s the person this connection acts for.');
  }
  const ids = Object.keys(run.people).filter((pid) => pid !== run.personId);
  const found =
    ids.find((pid) => pid.toLowerCase() === wanted || run.people[pid]?.name?.toLowerCase() === wanted) ??
    ids.find((pid) => run.people[pid]?.name?.toLowerCase().startsWith(wanted) || run.people[pid]?.name?.split(' ')[0]?.toLowerCase() === wanted);
  if (!found) throw new Refused(`There’s nobody called “${clean(who, 60)}” in LiferOS. crm_list_people lists who there is.`);
  return found;
}

// ---- People and spaces --------------------------------------------------------------------------

const listPeople: Handler = (run, args) => {
  const spaces = args.spaceId ? [run.space(args.spaceId)] : run.spaces();
  const ids = new Set<string>([run.personId, ...Object.keys(run.people)]);
  for (const sp of spaces) [sp.ownerId, ...sp.members.map((m) => m.personId)].forEach((pid) => ids.add(pid));
  const people = [...ids].map((pid) => ({
    name: run.personNameOf(pid) ?? 'Someone',
    ...(pid === run.personId ? { you_act_for: true } : {}),
    spaces: spaces.filter((sp) => accessTo(sp, pid)).map((sp) => ({ spaceId: sp.id, space: sp.name, role: accessTo(sp, pid) })),
  }));
  return { result: { people }, summary: `Listed ${people.length} people` };
};

const createSpaceTool: Handler = (run, args) => {
  const name = clean(args.name, 80);
  if (!name) throw new Refused('A space needs a name.');
  const kind = args.kind === 'jobs' ? 'jobs' : 'sales';
  const icon = clean(args.icon, 8) || (kind === 'jobs' ? '🧭' : '💼');
  const space = asAgent(run.agent, () => createSpace(run.personId, name, icon, kind));
  const currency = clean(args.currency, 3).toUpperCase();
  if (/^[A-Z]{3}$/.test(currency) && currency !== space.currency) updateSpace(space.id, { currency });
  const limited = run.crm.spaces && run.crm.spaces !== 'all';
  return {
    result: {
      created: true,
      space: { id: space.id, name, kind: kind === 'jobs' ? 'job search' : 'sales', currency: /^[A-Z]{3}$/.test(currency) ? currency : space.currency },
      ...(limited ? { note: 'This connection may only use the spaces it was given: the person can add this one in LiferOS (Settings → AI connections).' } : {}),
    },
    summary: `Added the space ${name}`,
  };
};

const updateSpaceTool: Handler = (run, args) => {
  const space = run.space(args.spaceId);
  if (!canCustomiseSpace(space, run.personId)) throw new Refused(`Only the owner of “${space.name}” and its admins can rename it or change its currency.`);
  const patch: { name?: string; icon?: string; currency?: string } = {};
  if (clean(args.name, 80)) patch.name = clean(args.name, 80);
  if (clean(args.icon, 8)) patch.icon = clean(args.icon, 8);
  const currency = clean(args.currency, 3).toUpperCase();
  if (currency) {
    if (!/^[A-Z]{3}$/.test(currency)) throw new Refused('currency must be a three-letter code, e.g. EUR.');
    patch.currency = currency;
  }
  if (Object.keys(patch).length === 0) throw new Refused('Nothing to change: give a name, an icon or a currency.');
  updateSpace(space.id, patch);
  return { result: { changed: true, space: { id: space.id, ...patch } }, summary: `Changed the space ${patch.name ?? space.name}` };
};

const deleteSpaceTool: Handler = (run, args) => {
  const space = run.space(args.spaceId);
  if (space.ownerId !== run.personId) throw new Refused(`Only the owner of “${space.name}” can delete it.`);
  if (crmState().spaces.filter((sp) => sp.ownerId === run.personId).length <= 1) throw new Refused('This is the person’s only space of their own, and everyone keeps one.');
  deleteSpace(run.personId, space.id);
  return { result: { deleted: true, id: space.id }, summary: `Deleted the space ${space.name}` };
};

/** Shares a space (or changes or ends someone's access), as the person's agent. Also run when the person approves. */
export function shareSpaceNow(personId: PersonId, agent: AgentRef, details: Record<string, string>): string {
  const space = crmState().spaces.find((sp) => sp.id === details.spaceId);
  if (!space) throw new Refused('The space isn’t there any more.');
  if (!canShareSpace(space, personId)) throw new Refused(`Only the owner of “${space.name}” and its admins can share it.`);
  const role = details.role === 'viewer' || details.role === 'editor' || details.role === 'admin' ? details.role : null;
  const done = asAgent(agent, () => setSpaceAccess(personId, space.id, details.personId, role));
  if (!done) throw new Refused('It couldn’t be shared.');
  return role ? `Shared “${space.name}” with ${details.personName ?? 'them'} (${role}).` : `Stopped sharing “${space.name}” with ${details.personName ?? 'them'}.`;
}

const shareSpaceTool: Handler = (run, args) => {
  const space = run.space(args.spaceId);
  if (!canShareSpace(space, run.personId)) throw new Refused(`Only the owner of “${space.name}” and its admins can share it.`);
  const how = run.crm.outward.sharing ?? 'never';
  if (how === 'never') throw new Refused('This connection doesn’t share.');
  const target = personNamed(run, args.person);
  if (target === space.ownerId) throw new Refused(`${run.personNameOf(target)} owns “${space.name}”.`);
  const role = args.role === 'viewer' || args.role === 'editor' || args.role === 'admin' ? (args.role as SpaceRole) : null;
  if (!role && args.role !== 'none') throw new Refused('role must be viewer, editor, admin or none.');
  const name = run.personNameOf(target) ?? 'them';
  const details = { spaceId: space.id, personId: target, role: role ?? 'none', personName: name };
  if (how === 'ask') {
    const line = role ? `wants to share “${space.name}” with ${name} (${role})` : `wants to stop sharing “${space.name}” with ${name}`;
    const text = role ? `${name} could ${ROLE_DOES[role]} in “${space.name}”.` : `${name} wouldn’t see “${space.name}” any more.`;
    const asked = asAgent(run.agent, () => requestApproval(run.personId, { spaceId: space.id }, run.agent, { connectionId: run.c.id, action: 'share_space', to: name, text, details }, line));
    const who = run.c.actsFor || 'The person';
    return {
      result: { shared: false, waitingForApproval: true, requestId: asked.id, message: `${who} was asked to approve it in LiferOS. It’s done when they do; get_request tells what became of it. Don’t ask again.` },
      summary: `Asked to share ${space.name} with ${name}`,
    };
  }
  const said = shareSpaceNow(run.personId, run.agent, details);
  return { result: { shared: Boolean(role), message: said }, summary: said };
};

// ---- Converting leads, deal products --------------------------------------------------------------

const convertLeadTool: Handler = (run, args) => {
  const lead = run.record(args.leadId, 'edit');
  if (lead.type !== 'lead') throw new Refused('Only a lead can be converted into a deal.');
  if ((lead as Lead).convertedDealId) throw new Refused(`${recordTitle(lead)} was already converted into a deal.`);
  run.need('deal', 'create');
  const space = run.spaceOf(lead);
  run.needEdit(space);
  const inSpace = run.s.records.filter((r) => r.spaceId === space.id);
  const companyName = (lead as Lead).organizationName?.trim();
  let organization: string;
  if (args.organization !== undefined && args.organization !== '') {
    organization = clean(args.organization, 80);
    if (organization !== 'new' && organization !== 'none' && !inSpace.some((r) => r.id === organization && r.type === 'organization')) {
      throw new Refused('organization must be a company id in this space, "new" or "none".');
    }
  } else {
    const same = companyName ? inSpace.find((r) => r.type === 'organization' && (r as Organization).name.trim().toLowerCase() === companyName.toLowerCase()) : undefined;
    organization = same ? same.id : companyName ? 'new' : 'none';
  }
  if (organization === 'new') run.need('organization', 'create');
  let contact: string;
  if (args.contact !== undefined && args.contact !== '') {
    contact = clean(args.contact, 80);
    if (contact !== 'new' && !inSpace.some((r) => r.id === contact && r.type === 'contact')) throw new Refused('contact must be a contact id in this space, or "new".');
  } else {
    const email = normalizeEmail((lead as Lead).email);
    const same = email ? inSpace.find((r) => r.type === 'contact' && normalizeEmail((r as Contact).email) === email) : undefined;
    contact = same ? same.id : 'new';
  }
  if (contact === 'new') run.need('contact', 'create');
  const dealId = asAgent(run.agent, () => convertLead(run.personId, lead.id, { organization, contact, dealName: clean(args.dealName, 160) }, run.people));
  const deal = dealId ? crmState().records.find((r) => r.id === dealId) : undefined;
  if (!deal) throw new Refused('It couldn’t be converted.');
  return { result: { converted: true, deal: run.line(deal) }, summary: `Converted ${recordTitle(lead)} into ${recordTitle(deal)}` };
};

const setDealProducts: Handler = (run, args) => {
  const deal = run.record(args.dealId, 'edit');
  if (deal.type !== 'deal') throw new Refused('Products go on a deal.');
  run.needEdit(run.spaceOf(deal));
  if (!Array.isArray(args.products)) throw new Refused('products must be a list.');
  const lines: DealProduct[] = (args.products as Record<string, unknown>[]).slice(0, 100).map((p) => {
    const name = clean(p?.name, 160);
    const unitPrice = Number(p?.unitPrice);
    const quantity = p?.quantity === undefined ? 1 : Number(p.quantity);
    const discountPercent = p?.discountPercent === undefined ? 0 : Number(p.discountPercent);
    if (!name || !Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isFinite(quantity) || quantity < 0 || !Number.isFinite(discountPercent)) {
      throw new Refused('Each product needs a name, a unit price (0 or more) and, optionally, a quantity and a discount (0–100).');
    }
    return { id: newId('line'), name, quantity, unitPrice, discountPercent: Math.min(100, Math.max(0, discountPercent)) };
  });
  asAgent(run.agent, () => saveDealProducts(run.personId, deal.id, lines, run.people));
  const after = (crmState().records.find((r) => r.id === deal.id) ?? deal) as Deal;
  return {
    result: { changed: true, deal: run.line(after), ...(after.value ? { value: after.value } : {}), products: lines.map(({ id: _id, ...l }) => l) },
    summary: `Set ${lines.length} product${lines.length === 1 ? '' : 's'} on ${recordTitle(after)}`,
  };
};

// ---- Notes and tasks ---------------------------------------------------------------------------------

/** A record this connection may see, or none (loose notes and tasks). */
const seenRecord = (run: Run, recordId: string | undefined) => {
  if (!recordId) return true;
  const record = run.s.records.find((r) => r.id === recordId);
  return Boolean(record && run.may(record.type, 'read') && canViewRecord(record, run.spaceOf(record), run.personId));
};

const listNotes: Handler = (run, args) => {
  const record = args.recordId ? run.record(args.recordId) : undefined;
  const spaceIds = new Set((record ? [run.spaceOf(record)] : args.spaceId ? [run.space(args.spaceId)] : run.spaces()).map((sp) => sp.id));
  const limit = Math.min(100, Math.max(1, Number(args.limit) || 30));
  const notes = run.s.notes
    .filter((n) => spaceIds.has(n.spaceId) && (!record || n.recordId === record.id) && seenRecord(run, n.recordId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return {
    result: {
      total: notes.length,
      notes: notes.slice(0, limit).map((n) => {
        const on = n.recordId ? run.s.records.find((r) => r.id === n.recordId) : undefined;
        return { id: n.id, title: n.title, content: n.content.slice(0, 5000), changed: day(n.updatedAt), ...(on ? { record: { id: on.id, name: recordTitle(on) } } : {}), ...(n.by ? { by: n.by.name } : {}) };
      }),
    },
    summary: `Listed ${Math.min(limit, notes.length)} notes`,
  };
};

function noteFor(run: Run, id: unknown) {
  const note = run.s.notes.find((n) => n.id === clean(id, 120));
  const space = note ? run.spaces().find((sp) => sp.id === note.spaceId) : undefined;
  if (!note || !space || !seenRecord(run, note.recordId)) throw new Refused('There’s no note with that id that this connection may see. crm_list_notes gives them.');
  run.needEdit(space);
  return note;
}

const updateNote: Handler = (run, args) => {
  const note = noteFor(run, args.id);
  const title = typeof args.title === 'string' ? clean(args.title, 200) : note.title;
  const content = typeof args.content === 'string' ? clean(args.content, 20_000) : note.content;
  if (!content) throw new Refused('A note can’t be empty.');
  const saved = asAgent(run.agent, () => saveNote(run.personId, { ...note, title: title || content.split('\n')[0]!.slice(0, 80), content }));
  return { result: { changed: true, noteId: saved.id }, summary: `Changed the note ${saved.title}` };
};

const deleteNoteTool: Handler = (run, args) => {
  const note = noteFor(run, args.id);
  deleteNote(run.personId, note.id);
  return { result: { deleted: true, id: note.id }, summary: `Deleted the note ${note.title}` };
};

const deleteTaskTool: Handler = (run, args) => {
  const task = run.s.tasks.find((t) => t.id === clean(args.id, 120));
  const space = task ? run.spaces().find((sp) => sp.id === task.spaceId) : undefined;
  if (!task || !space || !seenRecord(run, task.recordId)) throw new Refused('There’s no task with that id that this connection may see. crm_list_tasks gives them.');
  run.needEdit(space);
  deleteTask(run.personId, task.id);
  return { result: { deleted: true, id: task.id }, summary: `Deleted the task ${task.title}` };
};

// ---- Conversations -----------------------------------------------------------------------------------

function conversationLine(run: Run, a: CrmActivity) {
  const on = run.s.records.find((r) => r.id === a.recordId);
  const base = { at: a.at.slice(0, 16).replace('T', ' '), ...(on ? { with: recordTitle(on) } : {}), ...(a.by ? { by: a.by.name } : {}) };
  if (a.kind === 'email' && a.email) {
    const e = a.email;
    return {
      ...base,
      kind: 'email',
      direction: e.direction === 'in' ? 'from them' : 'to them',
      from: e.from.name ? `${e.from.name} <${e.from.address}>` : e.from.address,
      to: e.to.map((t) => (t.name ? `${t.name} <${t.address}>` : t.address)),
      subject: e.subject,
      ...(e.text ? { text: e.text } : {}),
      ...(e.files?.length ? { files: e.files } : {}),
    };
  }
  if (a.kind === 'message' && a.message) {
    const m = a.message;
    return { ...base, kind: m.channel === 'whatsapp' ? 'WhatsApp' : 'text', direction: m.direction === 'in' ? 'from them' : 'to them', text: [m.text, m.media].filter(Boolean).join(' · ') };
  }
  if (a.kind === 'call' && a.call) {
    const c = a.call;
    return { ...base, kind: 'call', direction: { in: 'they called', out: 'called them', missed: 'missed call', declined: 'declined call' }[c.direction], ...(c.seconds ? { minutes: Math.round(c.seconds / 60) } : {}), ...(c.notes ? { notes: c.notes } : {}) };
  }
  return null;
}

const listConversations: Handler = (run, args) => {
  const record = run.record(args.recordId);
  const kind = args.kind === 'email' || args.kind === 'message' || args.kind === 'call' ? args.kind : 'all';
  const limit = Math.min(100, Math.max(1, Number(args.limit) || 30));
  // A deal's or company's people count too, as on its Emails and Messages tabs; only ones this connection may see.
  const sources = new Set(sourcesOf(run.s, record).filter((rid) => rid === record.id || seenRecord(run, rid)));
  const seenEmails = new Set<string>();
  const entries = run.s.activities
    .filter((a) => sources.has(a.recordId) && (a.kind === 'email' || a.kind === 'message' || a.kind === 'call') && (kind === 'all' || a.kind === kind))
    .filter((a) => {
      if (a.kind === 'email') {
        if (!a.email || a.email.removed) return false;
        const key = a.email.messageId.trim().toLowerCase();
        if (seenEmails.has(key)) return false;
        seenEmails.add(key);
      }
      if (a.kind === 'message' && (!a.message || a.message.removed)) return false;
      return true;
    })
    .sort((a, b) => b.at.localeCompare(a.at));
  const lines = entries.slice(0, limit).map((a) => conversationLine(run, a)).filter(Boolean);
  return { result: { total: entries.length, entries: lines }, summary: `Read ${lines.length} emails, messages and calls of ${recordTitle(record)}` };
};

// ---- Files -------------------------------------------------------------------------------------------

const listFiles: Handler = (run, args) => {
  const record = run.record(args.recordId);
  const files = run.s.files
    .filter((f) => f.recordId === record.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((f) => ({ id: f.id, name: f.name, kind: f.type, kilobytes: Math.max(1, Math.round(f.size / 1024)), added: day(f.createdAt) }));
  return { result: { files }, summary: `Listed ${files.length} files of ${recordTitle(record)}` };
};

const TEXT_TYPES = /^(text\/|application\/(json|xml|csv|x-yaml|yaml|javascript|markdown))/i;
const TEXT_NAMES = /\.(txt|md|markdown|csv|tsv|json|xml|yaml|yml|log|ics|vcf|html?)$/i;
const DOC_NAMES = /\.(pdf|docx)$/i;

function fileFor(run: Run, id: unknown) {
  const file = run.s.files.find((f) => f.id === clean(id, 120));
  if (!file) throw new Refused('There’s no file with that id. crm_list_files lists a record’s files.');
  const record = run.record(file.recordId);
  return { file, record };
}

const readFileTool: Handler = async (run, args) => {
  const { file, record } = fileFor(run, args.id);
  const max = Math.min(100_000, Math.max(100, Number(args.maxChars) || 20_000));
  const blob = await readFile(file.id);
  if (!blob) throw new Refused('The file’s contents aren’t on this device.');
  let text: string;
  if (DOC_NAMES.test(file.name) || /pdf|wordprocessingml/i.test(file.type)) {
    const { readCvFile } = await import('../../jobs/cvImport');
    text = await readCvFile(new File([blob], file.name, { type: file.type }));
  } else if (TEXT_TYPES.test(file.type) || TEXT_NAMES.test(file.name)) {
    text = await blob.text();
    if (/html/i.test(file.type) || /\.html?$/i.test(file.name)) text = htmlToText(text);
  } else {
    throw new Refused(`“${file.name}” (${file.type}) can’t be read as text.`);
  }
  return { result: { name: file.name, record: recordTitle(record), characters: text.length, text: text.slice(0, max), ...(text.length > max ? { cut: true } : {}) }, summary: `Read ${file.name}` };
};

const TYPE_OF: Record<string, string> = { md: 'text/markdown', markdown: 'text/markdown', csv: 'text/csv', json: 'application/json', html: 'text/html', htm: 'text/html', xml: 'application/xml' };

const attachFile: Handler = async (run, args) => {
  const record = run.record(args.recordId);
  run.needEdit(run.spaceOf(record));
  const name = clean(args.name, 160).replace(/[\\/:*?"<>|]+/g, '-');
  const content = String(args.content ?? '');
  if (!name || !content.trim()) throw new Refused('A file needs a name and some text.');
  if (content.length > 1_000_000) throw new Refused('That’s more than 1 MB of text.');
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const done = await addFiles(run.personId, record, [new File([content], name.includes('.') ? name : `${name}.txt`, { type: TYPE_OF[ext] ?? 'text/plain' })], run.agent);
  if (!done.added) throw new Refused('The file couldn’t be saved.');
  return { result: { attached: true, fileId: done.ids[0], name }, summary: `Attached ${name} to ${recordTitle(record)}` };
};

const deleteFileTool: Handler = (run, args) => {
  const { file, record } = fileFor(run, args.id);
  run.needEdit(run.spaceOf(record));
  deleteFile(run.personId, file.id);
  return { result: { deleted: true, id: file.id }, summary: `Deleted ${file.name} from ${recordTitle(record)}` };
};

export const RECORD_HANDLERS: Record<string, Handler> = {
  crm_list_people: listPeople,
  crm_create_space: createSpaceTool,
  crm_update_space: updateSpaceTool,
  crm_delete_space: deleteSpaceTool,
  crm_share_space: shareSpaceTool,
  crm_convert_lead: convertLeadTool,
  crm_set_deal_products: setDealProducts,
  crm_list_notes: listNotes,
  crm_update_note: updateNote,
  crm_delete_note: deleteNoteTool,
  crm_delete_task: deleteTaskTool,
  crm_list_conversations: listConversations,
  crm_list_files: listFiles,
  crm_read_file: readFileTool,
  crm_attach_file: attachFile,
  crm_delete_file: deleteFileTool,
};

