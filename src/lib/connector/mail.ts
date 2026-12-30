import type { AgentRef, PersonId } from '../../types/crm';
import type { FolderRole, MailAccount, MailAddress, MailMessage, MailSummary, OutgoingFile, OutgoingMail } from '../mail/types';
import { mailAccountsOf } from '../mail/accounts';
import { conversationOf, deleteForever, fetchMailFile, listFolders, listMessages, moveMessages, openMessage, searchByAddress, searchMessages, sendMail, setFlags } from '../mail/relay';
import { folderRoles } from '../mail/whereabouts';
import { addressLine, bytesToBase64, fileSize, htmlToText, parseAddresses, quotedOriginal, replyStart, signatureHtml } from '../mail/display';
import { logSentEmail } from '../mail/crmMail';
import { answeredEmail } from '../mail/assistant';
import { readCvFile } from '../jobs/cvImport';
import { contactWithAddress, contactsOf, deleteContact, findContacts, noteWritten, saveContact, type MailContact } from '../mail/contacts';
import { crmPeopleFor } from '../crm/emails';
import { recordTitle } from '../crm/schema';
import { asAgent, crmState, isPrivateSpace, requestApproval } from '../crm/store';
// Plain JavaScript, shared with the server.
import { allows } from './areas.mjs';
import { Refused, clean, textToHtml, type ConnectorJob, type People } from './shared';

/**
 * Mail for AI apps (Settings → AI connections, area `mail`; the tools are described in tools/mail.mjs): the person's own
 * mailboxes on this computer, through LiferOS's mail relay, as Workspace → Mail does it. Reading never marks an
 * email read unless asked; what's sent carries the person's signature, answers in the same conversation, and goes on
 * the CRM timelines of the CRM people it's to, as done by the agent. A mailbox's password and servers never leave
 * this module: no answer carries them.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

/** Files on one email, in all, as Mail's own Write email allows. */
const MAX_FILES_BYTES = 10 * 1024 * 1024;
/** Files read as text: as big as a document reasonably gets. */
const MAX_READ_BYTES = 10 * 1024 * 1024;

/** One call's world in Mail: the person, the connection, and their mailboxes it may use. */
class MailWork {
  constructor(
    readonly personId: PersonId,
    readonly people: People,
    readonly job: ConnectorJob,
  ) {}

  get c() {
    return this.job.connection;
  }

  get agent(): AgentRef {
    return { name: this.job.agent.name, ...(this.job.agent.via ? { via: this.job.agent.via } : {}), connectionId: this.c.id };
  }

  allows(need: string): boolean {
    return allows(this.c.access, 'mail', need);
  }

  get who(): string {
    return this.c.actsFor || 'The person';
  }

  mailboxes(): MailAccount[] {
    return mailboxesFor(this.personId, this.c.access.mail?.mailboxes ?? 'all');
  }

  mailbox(id: unknown): MailAccount {
    return mailboxFor(this.personId, this.c.access.mail?.mailboxes ?? 'all', id);
  }
}

function mailboxesFor(personId: PersonId, given: 'all' | string[]): MailAccount[] {
  const all = mailAccountsOf(personId);
  return given === 'all' ? all : all.filter((box) => given.includes(box.id));
}

function mailboxFor(personId: PersonId, given: 'all' | string[], id: unknown): MailAccount {
  if (!mailAccountsOf(personId).length) throw new Refused('No mailbox is set up in LiferOS on this computer yet (Workspace → Mail adds one).');
  const boxes = mailboxesFor(personId, given);
  if (!boxes.length) throw new Refused('This connection may not use any of the person’s mailboxes. The person can change that in LiferOS (Settings → AI connections).');
  const wanted = clean(id, 200).toLowerCase();
  if (!wanted) return boxes[0]!;
  const box = boxes.find((b) => b.id.toLowerCase() === wanted || b.email.toLowerCase() === wanted);
  if (!box) throw new Refused('This connection may not use that mailbox (or there’s none with that id). mail_list_mailboxes gives the ones it may use.');
  return box;
}

const ROLES: NonNullable<FolderRole>[] = ['inbox', 'sent', 'drafts', 'trash', 'junk', 'archive', 'all', 'flagged'];
const roleOf = (given: string): NonNullable<FolderRole> | null => {
  const word = given.trim().toLowerCase();
  const role = word === 'spam' ? 'junk' : word === 'deleted' || word === 'bin' ? 'trash' : word === 'starred' ? 'flagged' : word;
  return ROLES.includes(role as NonNullable<FolderRole>) ? (role as NonNullable<FolderRole>) : null;
};

/** A folder by its path or by what it is (inbox, sent, archive…), as the mailbox calls it. */
async function folderOf(box: MailAccount, given: unknown): Promise<string> {
  const wanted = clean(given, 300);
  if (!wanted) return 'INBOX';
  const role = roleOf(wanted);
  if (!role) return wanted;
  if (role === 'inbox') return 'INBOX';
  const path = (await folderRoles(box))[role];
  if (!path) throw new Refused(`${box.email} has no ${role} folder. mail_list_folders lists its folders.`);
  return path;
}

/** The Inbox, Sent and Archive: where a search looks when no folder is given. */
async function mainFolders(box: MailAccount): Promise<string[]> {
  const roles = await folderRoles(box).catch(() => ({}) as Partial<Record<NonNullable<FolderRole>, string>>);
  return [...new Set(['INBOX', roles.sent, roles.archive].filter((f): f is string => Boolean(f)))];
}

const addressText = (a: MailAddress) => (a.name ? `${a.name} <${a.address}>` : a.address);

function uidOf(value: unknown): number {
  const uid = Number(value);
  if (!Number.isInteger(uid) || uid < 1) throw new Refused('uid is the email’s number in its folder, as mail_list_emails or mail_search gives it.');
  return uid;
}

function uidsOf(value: unknown): number[] {
  if (!Array.isArray(value) || !value.length) throw new Refused('uids is a list of the emails’ numbers in the folder.');
  return [...new Set((value as unknown[]).map(uidOf))].slice(0, 500);
}

/** An email as one short line for the agent. */
function emailLine(m: MailSummary, folder?: string) {
  return {
    uid: m.uid,
    ...(folder ? { folder } : {}),
    from: m.from ? addressText(m.from) : 'unknown',
    to: m.to.map(addressText),
    ...(m.cc?.length ? { cc: m.cc.map(addressText) } : {}),
    subject: m.subject || '(no subject)',
    date: m.date,
    ...(m.seen ? {} : { unread: true }),
    ...(m.flagged ? { starred: true } : {}),
    ...(m.answered ? { answered: true } : {}),
    ...(m.attachments ? { hasFiles: true } : {}),
  };
}

/** Who on an email is in the CRM, when this connection may see the CRM (and only its spaces). */
function crmMatches(work: MailWork, m: MailMessage) {
  const access = work.c.access;
  if (!allows(access, 'crm', 'records.read') || crmState().status !== 'ready') return {};
  const addresses = [m.from, ...m.to, ...m.cc, ...m.replyTo].filter((a): a is MailAddress => Boolean(a)).map((a) => a.address);
  const spaces = access.crm?.spaces ?? 'all';
  const found = crmPeopleFor(crmState(), work.personId, addresses).filter((x) => (spaces === 'all' || spaces.includes(x.space.id)) && allows(access, 'crm', `${x.record.type}.read`));
  return found.length ? { inCrm: found.map((x) => ({ id: x.record.id, type: x.record.type, name: recordTitle(x.record), email: x.record.email, space: x.space.name })) } : {};
}

// ---- Reading -------------------------------------------------------------------------------------------

function listMailboxes(work: MailWork): Answer {
  const mailboxes = work.mailboxes().map((box, i) => ({ id: box.id, address: box.email, name: box.name, ...(i === 0 ? { usedWhenNoneIsGiven: true } : {}) }));
  return {
    result: { mailboxes, ...(mailboxes.length ? {} : { note: mailAccountsOf(work.personId).length ? 'This connection may not use any of the person’s mailboxes.' : 'No mailbox is set up in LiferOS on this computer yet (Workspace → Mail adds one).' }) },
    summary: `Listed ${mailboxes.length} mailbox${mailboxes.length === 1 ? '' : 'es'}`,
  };
}

async function listFoldersTool(work: MailWork, args: Args): Promise<Answer> {
  const box = work.mailbox(args.mailboxId);
  const { folders } = await listFolders(box);
  const list = folders.filter((f) => f.selectable).map((f) => ({ path: f.path, name: f.name, ...(f.role ? { is: f.role } : {}), ...(f.total !== null ? { emails: f.total } : {}), ...(f.unread ? { unread: f.unread } : {}) }));
  return { result: { mailbox: box.email, folders: list }, summary: `Listed ${list.length} folders of ${box.email}` };
}

async function listEmails(work: MailWork, args: Args): Promise<Answer> {
  const box = work.mailbox(args.mailboxId);
  const folder = await folderOf(box, args.folder);
  const page = Math.max(0, Math.floor(Number(args.page) || 0));
  const got = await listMessages(box, folder, page);
  let list = got.messages;
  if (args.unreadOnly) list = list.filter((m) => !m.seen);
  if (args.starredOnly) list = list.filter((m) => m.flagged);
  return {
    result: { mailbox: box.email, folder, total: got.total, page, ...(got.more ? { more: `page ${page + 1} has older ones` } : {}), emails: list.map((m) => emailLine(m)) },
    summary: `Listed ${list.length} emails in ${folder} of ${box.email}`,
  };
}

async function searchMail(work: MailWork, args: Args): Promise<Answer> {
  const box = work.mailbox(args.mailboxId);
  const query = clean(args.query, 200);
  const address = clean(args.address, 200);
  if (!query && !address) throw new Refused('What to look for? Give query (words) or address (someone’s email address).');
  const folders = args.folder ? [await folderOf(box, args.folder)] : await mainFolders(box);
  const found: { m: MailSummary; folder: string }[] = [];
  for (const folder of folders) {
    const got = address ? await searchByAddress(box, folder, address) : await searchMessages(box, folder, query);
    found.push(...got.messages.map((m) => ({ m, folder })));
  }
  let list = found;
  // An address and words: the emails with them that have the words in the subject.
  if (address && query) list = list.filter(({ m }) => m.subject.toLowerCase().includes(query.toLowerCase()));
  list.sort((a, b) => b.m.date.localeCompare(a.m.date));
  return {
    result: { mailbox: box.email, searched: folders, found: list.length, emails: list.slice(0, 80).map(({ m, folder }) => emailLine(m, folder)) },
    summary: `Searched ${box.email} for “${address || query}”: ${list.length} found`,
  };
}

async function readEmail(work: MailWork, args: Args): Promise<Answer> {
  const box = work.mailbox(args.mailboxId);
  const folder = await folderOf(box, args.folder);
  const uid = uidOf(args.uid);
  if (args.markRead && !work.allows('emails.edit')) throw new Refused('This connection may not mark emails read.');
  const m = await openMessage(box, folder, uid);
  let text = (m.text ?? '').trim() || (m.html ? htmlToText(m.html).trim() : '');
  const long = text.length > 30_000;
  if (long) text = text.slice(0, 30_000);
  if (args.markRead && !m.seen) await setFlags(box, folder, [uid], { add: ['\\Seen'] });
  return {
    result: {
      ...emailLine(m, folder),
      ...(args.markRead ? { unread: undefined, markedRead: true } : {}),
      ...(m.replyTo.length ? { replyTo: m.replyTo.map(addressText) } : {}),
      messageId: m.messageId,
      text,
      ...(long ? { cut: 'The email is longer: this is its first 30,000 characters.' } : {}),
      files: m.files.map((f) => ({ index: f.index, name: f.name, type: f.type, size: fileSize(f.size) })),
      ...(m.tooBig ? { tooBig: 'The email is too big to open whole here; its files are listed.' } : {}),
      ...(m.listUnsubscribe ? { mailingList: true } : {}),
      ...crmMatches(work, m),
    },
    summary: `Read “${m.subject || '(no subject)'}” in ${box.email}`,
  };
}

async function getConversation(work: MailWork, args: Args): Promise<Answer> {
  const box = work.mailbox(args.mailboxId);
  const folder = await folderOf(box, args.folder);
  const m = await openMessage(box, folder, uidOf(args.uid));
  const people = [m.from, ...m.to, ...m.cc].filter((a): a is MailAddress => Boolean(a)).map((a) => a.address);
  const { messages } = await conversationOf(box, m, people);
  const emails = [...messages].sort((a, b) => a.date.localeCompare(b.date)).map((t) => emailLine(t, t.folder));
  return { result: { subject: m.subject, emails }, summary: `Read the conversation “${m.subject || '(no subject)'}” (${emails.length} emails)` };
}

async function readFile(work: MailWork, args: Args): Promise<Answer> {
  const box = work.mailbox(args.mailboxId);
  const folder = await folderOf(box, args.folder);
  const uid = uidOf(args.uid);
  const m = await openMessage(box, folder, uid);
  const index = Number(args.file);
  const file = m.files.find((f) => f.index === index);
  if (!file) throw new Refused(`That email has no file ${clean(args.file, 6)}. mail_read_email lists its files.`);
  if (file.size > MAX_READ_BYTES) throw new Refused(`“${file.name}” is ${fileSize(file.size)}: too big to read here.`);
  const got = await fetchMailFile(box, folder, uid, file);
  const name = got.name.toLowerCase();
  const type = got.type.toLowerCase();
  let text: string;
  try {
    if (type.includes('pdf') || name.endsWith('.pdf') || name.endsWith('.docx') || type.includes('wordprocessingml')) {
      text = await readCvFile(new File([got.bytes], name.endsWith('.pdf') || name.endsWith('.docx') ? got.name : `${got.name}${type.includes('pdf') ? '.pdf' : '.docx'}`, { type: got.type }));
    } else if (type.startsWith('text/html') || /\.html?$/.test(name)) {
      text = htmlToText(new TextDecoder().decode(got.bytes));
    } else if (type.startsWith('text/') || /\.(txt|csv|tsv|md|ics|vcf|json|xml|log|eml)$/.test(name) || /json|xml|calendar|vcard|csv/.test(type)) {
      text = new TextDecoder().decode(got.bytes);
    } else {
      throw new Refused(`“${file.name}” is a ${got.type} file: LiferOS reads text, CSV, HTML, calendar, contact, PDF and Word files, not this kind.`);
    }
  } catch (error) {
    if (error instanceof Refused) throw error;
    throw new Refused(`“${file.name}” couldn’t be read: ${error instanceof Error ? error.message : String(error)}`);
  }
  const long = text.length > 60_000;
  return {
    result: { name: file.name, type: got.type, size: fileSize(got.bytes.length), text: long ? text.slice(0, 60_000) : text, ...(long ? { cut: 'The file is longer: this is its first 60,000 characters.' } : {}) },
    summary: `Read the file ${file.name}`,
  };
}

// ---- Changing ------------------------------------------------------------------------------------------

async function markEmails(work: MailWork, args: Args): Promise<Answer> {
  const box = work.mailbox(args.mailboxId);
  const folder = await folderOf(box, args.folder);
  const uids = uidsOf(args.uids);
  const add: string[] = [];
  const remove: string[] = [];
  if (args.read === true) add.push('\\Seen');
  if (args.read === false) remove.push('\\Seen');
  if (args.starred === true) add.push('\\Flagged');
  if (args.starred === false) remove.push('\\Flagged');
  if (!add.length && !remove.length) throw new Refused('Say what to mark: read (true or false) and/or starred (true or false).');
  await setFlags(box, folder, uids, { add, remove });
  const said = [args.read === true ? 'read' : args.read === false ? 'unread' : '', args.starred === true ? 'starred' : args.starred === false ? 'not starred' : ''].filter(Boolean).join(' and ');
  return { result: { changed: true, emails: uids.length }, summary: `Marked ${uids.length} email${uids.length === 1 ? '' : 's'} ${said}` };
}

async function moveEmails(work: MailWork, args: Args): Promise<Answer> {
  const box = work.mailbox(args.mailboxId);
  const folder = await folderOf(box, args.folder);
  const uids = uidsOf(args.uids);
  const to = clean(args.to, 300);
  if (!to) throw new Refused('Say where to (to): archive, junk, inbox, or a folder’s path.');
  const role = roleOf(to);
  if (role === 'trash' && !work.allows('emails.delete')) throw new Refused('Moving emails to the Trash is deleting them, which this connection may not do.');
  let path: string;
  let create = false;
  if (role) {
    const found = role === 'inbox' ? 'INBOX' : (await folderRoles(box))[role];
    if (found) path = found;
    else if (role === 'archive' && args.createFolder) {
      path = 'Archive';
      create = true;
    } else throw new Refused(`${box.email} has no ${role} folder.${role === 'archive' ? ' Set createFolder to make one.' : ''}`);
  } else {
    const { folders } = await listFolders(box);
    const known = folders.find((f) => f.path === to) ?? folders.find((f) => f.name.toLowerCase() === to.toLowerCase());
    if (known) path = known.path;
    else if (args.createFolder) {
      path = to;
      create = true;
    } else throw new Refused(`${box.email} has no folder “${to}”. mail_list_folders lists its folders; createFolder makes a new one.`);
  }
  if (create && !work.allows('emails.create')) throw new Refused('This connection may not make folders.');
  if (path === folder) throw new Refused(`They’re in ${folder} already.`);
  await moveMessages(box, folder, uids, path, create);
  return { result: { moved: uids.length, to: path, ...(create ? { madeFolder: path } : {}) }, summary: `Moved ${uids.length} email${uids.length === 1 ? '' : 's'} to ${path}` };
}

async function deleteEmails(work: MailWork, args: Args): Promise<Answer> {
  const box = work.mailbox(args.mailboxId);
  const folder = await folderOf(box, args.folder);
  const uids = uidsOf(args.uids);
  const trash = (await folderRoles(box)).trash;
  if (trash && folder === trash) {
    if (!args.forever) throw new Refused('These are in the Trash already: set forever to delete them for good.');
    await deleteForever(box, folder, uids);
    return { result: { deletedForGood: uids.length }, summary: `Deleted ${uids.length} email${uids.length === 1 ? '' : 's'} for good` };
  }
  if (!trash) throw new Refused(`${box.email} has no Trash folder, so nothing was deleted.`);
  await moveMessages(box, folder, uids, trash);
  return { result: { movedToTrash: uids.length, trash }, summary: `Moved ${uids.length} email${uids.length === 1 ? '' : 's'} to the Trash` };
}

// ---- Sending -------------------------------------------------------------------------------------------

/** What an agent asked to send, as it's kept while it waits for the person's yes (and what the phone sends). */
export interface SendRequest {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
  replyTo?: { folder?: string; uid: number };
  replyAll?: boolean;
  forward?: { folder?: string; uid: number };
  quote?: boolean;
}

const list = (value: unknown): string[] => (Array.isArray(value) ? (value as unknown[]).map((v) => clean(v, 300)).filter(Boolean) : typeof value === 'string' && value.trim() ? [clean(value, 2000)] : []);
const source = (value: unknown): { folder?: string; uid: number } | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as { folder?: unknown; uid?: unknown };
  return { ...(v.folder ? { folder: clean(v.folder, 300) } : {}), uid: uidOf(v.uid) };
};

function requestFrom(args: Args): SendRequest {
  return {
    to: list(args.to),
    cc: list(args.cc),
    bcc: list(args.bcc),
    subject: clean(args.subject, 300),
    body: String(args.body ?? '').trim().slice(0, 50_000),
    ...(source(args.replyTo) ? { replyTo: source(args.replyTo) } : {}),
    ...(args.replyAll ? { replyAll: true } : {}),
    ...(source(args.forward) ? { forward: source(args.forward) } : {}),
    ...(args.quote ? { quote: true } : {}),
  };
}

/** The email to send from a request, as Write email makes it (the signature, the earlier email under it, a forward's files). */
export async function compose(box: MailAccount, request: SendRequest): Promise<{ mail: OutgoingMail; original?: MailMessage; from?: string; kind: 'new' | 'reply' | 'forward'; note?: string }> {
  if (request.replyTo && request.forward) throw new Refused('An email is a reply or a forward, not both.');
  if (!request.body) throw new Refused('The email is empty (body).');
  const kind = request.replyTo ? 'reply' : request.forward ? 'forward' : 'new';
  const answered = request.replyTo ?? request.forward;
  const from = answered ? await folderOf(box, answered.folder) : undefined;
  const original = answered && from ? await openMessage(box, from, answered.uid) : undefined;
  const parse = (given: string[]) => {
    const { valid, invalid } = parseAddresses(given.join(', '));
    if (invalid.length) throw new Refused(`These aren’t email addresses: ${invalid.join(', ')}.`);
    return valid;
  };
  const start = original ? replyStart(original, kind === 'forward' ? 'forward' : request.replyAll ? 'replyAll' : 'reply', box.email) : { to: [] as MailAddress[], cc: [] as MailAddress[], subject: '' };
  const to = request.to.length ? parse(request.to) : start.to;
  const cc = request.cc.length ? parse(request.cc) : start.cc;
  const bcc = parse(request.bcc);
  if (!to.length) throw new Refused('Who is it to? Give at least one address (to).');
  const subject = request.subject || start.subject;
  if (!subject) throw new Refused('A new email needs a subject.');
  const written = `${textToHtml(request.body)}${signatureHtml(box.signature)}`;
  const quoting = original && (kind === 'forward' || request.quote);
  const html = `${written}${quoting ? quotedOriginal(original, kind === 'forward' ? 'forward' : 'reply') : ''}`;
  let files: OutgoingFile[] = [];
  let note: string | undefined;
  if (kind === 'forward' && original?.files.length && from) {
    const total = original.files.reduce((sum, f) => sum + f.size, 0);
    if (total > MAX_FILES_BYTES) note = `The original’s files are ${fileSize(total)} together, more than an email from LiferOS carries (${fileSize(MAX_FILES_BYTES)}), so they weren’t included.`;
    else
      files = await Promise.all(
        original.files.map(async (f) => {
          const got = await fetchMailFile(box, from, original.uid, f);
          return { name: got.name, type: got.type, size: got.bytes.length, data: bytesToBase64(got.bytes) };
        }),
      );
  }
  const replying = kind === 'reply' && original;
  const mail: OutgoingMail = {
    to,
    cc,
    bcc,
    subject,
    html,
    text: htmlToText(html),
    inReplyTo: replying ? original.messageId : null,
    ...(replying ? { references: [...original.references, ...(original.messageId ? [original.messageId] : [])], answeredUid: original.uid, answeredFolder: from } : {}),
    files,
  };
  return { mail, original, from, kind, note };
}

/**
 * Sends what an agent wrote from the person's mailbox (at once, or when the person approves), marks what it answers,
 * and puts it on the CRM timelines of the CRM people it's to, as done by the agent. Answers a sentence.
 */
async function sendNow(personId: PersonId, agent: AgentRef, box: MailAccount, request: SendRequest): Promise<{ said: string; note?: string }> {
  const { mail, original, from, kind, note } = await compose(box, request);
  const sent = await sendMail(box, mail, (await folderRoles(box).catch(() => ({}) as Partial<Record<NonNullable<FolderRole>, string>>)).sent);
  noteWritten(personId, [...mail.to, ...mail.cc, ...mail.bcc].map((a) => a.address));
  if (kind === 'reply' && original && from) await answeredEmail(personId, box, original.messageId, { folder: from, uid: original.uid });
  const logged = crmState().status === 'ready' ? asAgent(agent, () => logSentEmail(personId, box, { mail, text: request.body, messageId: sent.messageId, date: new Date().toISOString() })) : 0;
  const where = logged === 1 ? ' It’s on the CRM timeline.' : logged > 1 ? ` It’s on ${logged} CRM timelines.` : '';
  return { said: `Sent “${mail.subject}” to ${addressLine(mail.to)} from ${box.email}.${where}`, note };
}

async function sendTool(work: MailWork, args: Args): Promise<Answer> {
  const how = work.c.access.mail?.outward?.sending ?? 'never';
  if (how === 'never') throw new Refused('This connection doesn’t send email.');
  const box = work.mailbox(args.mailboxId);
  const request = requestFrom(args);
  if ((request.replyTo || request.forward) && !work.allows('emails.read')) throw new Refused('Replying or forwarding needs the right to read emails.');
  // Contacts' names become their addresses (only for a connection that may see the contacts).
  if (work.allows('contacts.read')) {
    request.to = withContacts(work.personId, request.to);
    request.cc = withContacts(work.personId, request.cc);
    request.bcc = withContacts(work.personId, request.bcc);
  }
  // Checked now, so the person is never asked about an email that couldn't go.
  const { mail, note } = await compose(box, request);
  if (how === 'ask') {
    const s = crmState();
    const own = s.spaces.find((sp) => sp.ownerId === work.personId && isPrivateSpace(sp)) ?? s.spaces.find((sp) => sp.ownerId === work.personId);
    if (!own) throw new Refused('LiferOS couldn’t ask the person right now: their CRM, where approvals are shown, isn’t open yet. Try again in a moment.');
    const names = mail.to.map((a) => a.name || a.address);
    const asked = requestApproval(
      work.personId,
      { spaceId: own.id },
      work.agent,
      { connectionId: work.c.id, action: 'send_mail', to: addressLine([...mail.to, ...mail.cc]), address: box.email, channel: 'email', subject: mail.subject, text: request.body, details: { mailboxId: box.id, mail: JSON.stringify(request) } },
      `wants to email ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''} from ${box.email}`,
    );
    return {
      result: { sent: false, waitingForApproval: true, requestId: asked.id, message: `${work.who} was asked to approve it in LiferOS (CRM → Notifications). It goes out when they do; get_request tells what became of it. Don’t send it again.`, ...(note ? { note } : {}) },
      summary: `Asked to email ${names.join(', ')} (waiting for approval)`,
    };
  }
  const { said } = await sendNow(work.personId, work.agent, box, request);
  return { result: { sent: true, message: said, ...(note ? { note } : {}) }, summary: said };
}

/** The person said yes to an email an agent wrote (NotificationsPanel → approveRequest). */
export async function sendMailNow(personId: PersonId, agent: AgentRef, details: Record<string, string>): Promise<string> {
  const box = mailboxFor(personId, 'all', details.mailboxId);
  let request: SendRequest;
  try {
    request = JSON.parse(details.mail ?? '') as SendRequest;
  } catch {
    throw new Refused('What was to be sent couldn’t be read.');
  }
  return (await sendNow(personId, agent, box, request)).said;
}

// ---- Contacts --------------------------------------------------------------------------------------------

/** A name written where an address goes, as the one contact it names ("Ingrid" → "Ingrid Halvorsen <ingrid@…>"). */
function withContacts(personId: PersonId, given: string[]): string[] {
  return given
    .flatMap((g) => g.split(/[,;\n]/))
    .map((g) => g.trim())
    .filter(Boolean)
    .map((g) => {
      if (parseAddresses(g).valid.length) return g;
      const found = findContacts(personId, g);
      const exact = found.filter((c) => c.name.toLowerCase() === g.toLowerCase());
      const one = exact.length === 1 ? exact[0] : found.length === 1 ? found[0] : undefined;
      if (one) return `${one.name.replace(/[,;<>"]/g, ' ').replace(/\s+/g, ' ').trim()} <${one.email}>`;
      if (found.length > 1) throw new Refused(`“${g}” could be ${found.slice(0, 4).map((c) => `${c.name} <${c.email}>`).join(', ')}${found.length > 4 ? ` and ${found.length - 4} more` : ''}. Give the address.`);
      return g;
    });
}

const contactLine = (c: MailContact) => ({
  id: c.id,
  name: c.name,
  email: c.email,
  ...(c.company ? { company: c.company } : {}),
  ...(c.phone ? { phone: c.phone } : {}),
  ...(c.notes ? { notes: c.notes } : {}),
  ...(c.lastWrittenAt ? { lastWrittenTo: c.lastWrittenAt } : {}),
});

function listContacts(work: MailWork, args: Args): Answer {
  const query = clean(args.query, 200);
  const found = findContacts(work.personId, query);
  return {
    result: { contacts: found.slice(0, 200).map(contactLine), ...(found.length > 200 ? { more: found.length - 200 } : {}), ...(contactsOf(work.personId).length ? {} : { note: 'The person has no contacts in Mail yet.' }) },
    summary: query ? `Found ${found.length} contact${found.length === 1 ? '' : 's'} for “${query}”` : `Listed ${found.length} contact${found.length === 1 ? '' : 's'}`,
  };
}

/** What was given of a contact's fields (left out stays as it is; '' clears it). */
function contactInput(args: Args) {
  const given = (key: string, max: number) => (typeof args[key] === 'string' ? clean(args[key], max) : undefined);
  return { name: given('name', 120), email: given('email', 254), company: given('company', 120), phone: given('phone', 40), notes: typeof args.notes === 'string' ? String(args.notes).trim().slice(0, 2000) : undefined };
}

function attempt<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    throw new Refused(error instanceof Error ? error.message : String(error));
  }
}

function addContact(work: MailWork, args: Args): Answer {
  const input = contactInput(args);
  if (!input.email) throw new Refused('email is their address.');
  const there = contactWithAddress(work.personId, input.email);
  if (there) return { result: { added: false, contact: contactLine(there), message: `${there.name} already has ${there.email}; mail_update_contact changes them.` }, summary: `${there.name} was in the contacts already` };
  const contact = attempt(() => saveContact(work.personId, { ...input, email: input.email! }));
  return { result: { added: true, contact: contactLine(contact) }, summary: `Added ${contact.name} to Mail’s contacts` };
}

function contactById(work: MailWork, id: unknown): MailContact {
  const wanted = clean(id, 120);
  const contact = contactsOf(work.personId).find((c) => c.id === wanted);
  if (!contact) throw new Refused('There’s no contact with that id. mail_list_contacts lists them.');
  return contact;
}

function updateContact(work: MailWork, args: Args): Answer {
  const contact = contactById(work, args.id);
  const input = contactInput(args);
  if (input.name === '') throw new Refused('A contact keeps a name.');
  const saved = attempt(() => saveContact(work.personId, { ...input, id: contact.id, email: input.email || contact.email, name: input.name ?? contact.name }));
  return { result: { contact: contactLine(saved) }, summary: `Changed ${saved.name} in Mail’s contacts` };
}

function deleteContactTool(work: MailWork, args: Args): Answer {
  const contact = contactById(work, args.id);
  attempt(() => deleteContact(work.personId, contact.id));
  return { result: { deleted: true, name: contact.name }, summary: `Took ${contact.name} out of Mail’s contacts` };
}

// ---- The tools, by name ---------------------------------------------------------------------------------

const HANDLERS: Record<string, (work: MailWork, args: Args) => Answer | Promise<Answer>> = {
  mail_list_mailboxes: listMailboxes,
  mail_list_folders: listFoldersTool,
  mail_list_emails: listEmails,
  mail_search: searchMail,
  mail_read_email: readEmail,
  mail_get_conversation: getConversation,
  mail_read_file: readFile,
  mail_mark: markEmails,
  mail_move: moveEmails,
  mail_delete: deleteEmails,
  mail_send: sendTool,
  mail_list_contacts: listContacts,
  mail_add_contact: addContact,
  mail_update_contact: updateContact,
  mail_delete_contact: deleteContactTool,
};

/** Runs one of Mail's tools (its rights are checked by the caller, mayUse, and again here per action). */
export async function runMailTool(personId: PersonId, people: People, job: ConnectorJob): Promise<Answer> {
  const handler = HANDLERS[job.tool];
  if (!handler) throw new Refused(`LiferOS doesn’t know ${job.tool}.`);
  return handler(new MailWork(personId, people, job), job.args ?? {});
}
