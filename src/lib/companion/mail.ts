import type { PersonId } from '../../types/crm';
import { isCompanionHost } from './host';
import type { FolderRole, MailAccount, MailAddress, MailMessage, MailSummary, OutgoingFile } from '../mail/types';
import { mailAccountsOf } from '../mail/accounts';
import { conversationOf, deleteForever, fetchMailFile, listFolders, listMessages, moveMessages, openMessage, searchMessages, sendMail, setFlags } from '../mail/relay';
import { folderRoles } from '../mail/whereabouts';
import { bytesToBase64, emailDocument, folderLabel, hasRemotePictures, htmlToText, replyStart, sortFolders } from '../mail/display';
import { conversationsOf } from '../mail/threads';
import { logSentEmail } from '../mail/crmMail';
import { answeredEmail } from '../mail/assistant';
import { noteWritten, suggestAddresses } from '../mail/contacts';
import { crmPeopleFor } from '../crm/emails';
import { recordTitle } from '../crm/schema';
import { crmState } from '../crm/store';
import { compose, type SendRequest } from '../connector/mail';
import type { CompanionJob } from './answers';

/**
 * Mail on LiferCompanion: the person's mailboxes on this computer, through LiferOS's mail relay as Workspace → Mail
 * reaches them (passwords and servers never leave this window; no answer carries them). Lists are conversations as
 * Mail shows them; an email comes as Mail's own sealed document (cleaned, no scripts, web pictures off until the person
 * asks), with its files fetched one at a time. Writing, answering and forwarding are Write email's own steps (the
 * signature, the email answered quoted under it, a forward's files) and go out as the person, marking what they answer
 * and going on the CRM timelines of the CRM people they're to, as Mail's own Send does.
 */

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
/** A whole email the phone draws itself; bigger ones come as text. */
const MAX_DOCUMENT = 600_000;
/** The most a file can be to open on the phone (it travels in one answer). */
const MAX_FILE = 5_500_000;
/** Files on one email, in all, as Mail's own Write email allows. */
const MAX_FILES_BYTES = 10 * 1024 * 1024;
const MAIN_ROLES: NonNullable<FolderRole>[] = ['inbox', 'flagged', 'drafts', 'sent', 'archive', 'all', 'junk', 'trash'];

function mailboxOf(personId: PersonId, id: unknown): MailAccount {
  const boxes = mailAccountsOf(personId);
  if (!boxes.length) {
    // The phone's own LiferOS has only the mailboxes added on the phone (LiferCompanion's page) or sent from the computer.
    throw new Error(isCompanionHost() ? 'No mailbox is set up on this phone yet: add one on LiferCompanion’s page (With your computer off), or send yours from the computer (Settings → Phone).' : 'No mailbox is set up in LiferOS on your computer yet. Add one in Workspace → Mail there.');
  }
  const wanted = text(id, 120);
  const box = wanted ? boxes.find((b) => b.id === wanted) : boxes[0];
  if (!box) throw new Error('That mailbox isn’t set up in LiferOS any more.');
  return box;
}

const party = (a: MailAddress | null | undefined) => (a ? { name: a.name, address: a.address } : null);

function uidsOf(v: unknown): number[] {
  const list = Array.isArray(v) ? v : [v];
  const uids = list.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!uids.length) throw new Error('Which emails wasn’t said.');
  return uids.slice(0, 200);
}

/** People in the CRM on an email (for the Lead and Contact tags, and opening them). */
function inCrm(personId: PersonId, addresses: string[]) {
  const s = crmState();
  if (s.status !== 'ready') return [];
  return crmPeopleFor(s, personId, addresses).map((x) => ({ id: x.record.id, type: x.record.type, name: recordTitle(x.record), email: x.record.email ?? '' }));
}

const addressesOf = (m: Pick<MailSummary, 'from' | 'to' | 'cc'>) => [m.from, ...m.to, ...m.cc].filter((a): a is MailAddress => Boolean(a)).map((a) => a.address);

async function homeOf(personId: PersonId, mailbox: unknown) {
  const boxes = mailAccountsOf(personId);
  if (!boxes.length) return { mailboxes: [], folders: [] };
  const box = mailboxOf(personId, mailbox);
  const { folders } = await listFolders(box);
  const shown = sortFolders(folders.filter((f) => f.selectable));
  return {
    mailboxes: boxes.map((b) => ({ id: b.id, email: b.email, name: b.name })),
    mailbox: box.id,
    folders: shown.map((f) => ({ path: f.path, name: folderLabel(f), role: f.role ?? '', unread: f.unread ?? 0, main: Boolean(f.role && MAIN_ROLES.includes(f.role)) || f.path === 'INBOX' })),
  };
}

/** A folder's emails as conversations, one line each (newest first), with who in the CRM they're with. */
function conversationLines(personId: PersonId, box: MailAccount, messages: MailSummary[]) {
  return conversationsOf(messages, box.email).map((c) => {
    const newest = c.newest;
    const people = [...new Set(c.emails.flatMap((m) => [m.from, ...m.to]).filter((a): a is MailAddress => Boolean(a) && a!.address.toLowerCase() !== box.email.toLowerCase()).map((a) => a.name || a.address))];
    return {
      key: c.key,
      uid: newest.uid,
      uids: c.emails.map((m) => m.uid),
      subject: newest.subject || '(no subject)',
      from: party(newest.from),
      fromMe: newest.from?.address.toLowerCase() === box.email.toLowerCase(),
      people: people.slice(0, 4),
      date: newest.date,
      unread: c.emails.some((m) => !m.seen),
      starred: c.emails.some((m) => m.flagged),
      answered: c.emails.some((m) => m.answered),
      files: c.emails.some((m) => m.attachments),
      count: c.emails.length,
      crm: inCrm(personId, c.emails.flatMap(addressesOf)).slice(0, 3),
    };
  });
}

async function readEmail(personId: PersonId, job: CompanionJob) {
  const a = job.args;
  const box = mailboxOf(personId, a.mailbox);
  const folder = text(a.folder, 300) || 'INBOX';
  const uid = uidsOf(a.uid)[0]!;
  const m = await openMessage(box, folder, uid);
  if (a.markRead === true && !m.seen) await setFlags(box, folder, [uid], { add: ['\\Seen'] }).catch(() => undefined);
  const pictures = a.pictures === true;
  let document = emailDocument(m, { showPictures: pictures, dark: a.dark === true });
  const plain = (m.text ?? '').trim() || (m.html ? htmlToText(m.html).trim() : '');
  if (document.length > MAX_DOCUMENT) document = emailDocument({ html: null, text: plain.slice(0, 200_000) }, { showPictures: false, dark: a.dark === true });
  // The rest of its conversation, wherever it is (the Inbox, Sent, Archive), one line each.
  let others: { uid: number; folder: string; from: ReturnType<typeof party>; date: string; subject: string; unread: boolean }[] = [];
  try {
    const { messages } = await conversationOf(box, m, addressesOf(m));
    others = messages
      .filter((t) => !(t.uid === m.uid && t.folder === folder))
      .sort((x, y) => x.date.localeCompare(y.date))
      .map((t) => ({ uid: t.uid, folder: t.folder, from: party(t.from), date: t.date, subject: t.subject, unread: !t.seen }));
  } catch {
    // Without the rest of the conversation, the email itself still shows.
  }
  const reply = replyStart(m, 'reply', box.email);
  const all = replyStart(m, 'replyAll', box.email);
  return {
    email: {
      uid: m.uid,
      folder,
      subject: m.subject || '(no subject)',
      from: party(m.from),
      to: m.to.map(party),
      cc: m.cc.map(party),
      date: m.date,
      starred: m.flagged,
      document,
      remotePictures: Boolean(m.html && hasRemotePictures(m.html)),
      picturesShown: pictures,
      files: m.files.map((f) => ({ index: f.index, name: f.name, type: f.type, size: f.size })),
      ...(m.tooBig ? { tooBig: true } : {}),
      crm: inCrm(personId, [...addressesOf(m), ...m.replyTo.map((r) => r.address)]),
      conversation: others,
      reply: { to: reply.to.map(party), subject: reply.subject },
      replyAll: { to: all.to.map(party), cc: all.cc.map(party), subject: all.subject },
      forward: { subject: replyStart(m, 'forward', box.email).subject },
    },
  };
}

// ---- Sending once ------------------------------------------------------------------------------------

const sentKey = (personId: string) => `liferos.companion.sent.${personId}`;

/** Emails the phone sent already (by its own id for each): sent again, they'd go twice. */
function sentAlready(personId: string, opId: string): boolean {
  try {
    return (JSON.parse(localStorage.getItem(sentKey(personId)) ?? '[]') as string[]).includes(opId);
  } catch {
    return false;
  }
}

function rememberSent(personId: string, opId: string): void {
  try {
    const list = JSON.parse(localStorage.getItem(sentKey(personId)) ?? '[]') as string[];
    localStorage.setItem(sentKey(personId), JSON.stringify([...list, opId].slice(-200)));
  } catch {
    // Without storage, an email whose answer was lost could be sent again.
  }
}

const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => text(x, 300).trim()).filter(Boolean) : typeof v === 'string' && v.trim() ? [v.slice(0, 2000)] : []);
const sourceOf = (v: unknown): { folder?: string; uid: number } | undefined => {
  if (!v || typeof v !== 'object') return undefined;
  const s = v as { folder?: unknown; uid?: unknown };
  const uid = Number(s.uid);
  return Number.isInteger(uid) && uid > 0 ? { ...(s.folder ? { folder: text(s.folder, 300) } : {}), uid } : undefined;
};

async function send(personId: PersonId, job: CompanionJob) {
  const a = job.args;
  const opId = text(a.opId, 80);
  if (opId && sentAlready(personId, opId)) return { sent: true, again: true };
  const box = mailboxOf(personId, a.mailbox);
  const request: SendRequest = {
    to: listOf(a.to),
    cc: listOf(a.cc),
    bcc: listOf(a.bcc),
    subject: text(a.subject, 300).trim(),
    body: text(a.body, 50_000).trim(),
    ...(sourceOf(a.replyTo) ? { replyTo: sourceOf(a.replyTo) } : {}),
    ...(a.replyAll === true ? { replyAll: true } : {}),
    ...(sourceOf(a.forward) ? { forward: sourceOf(a.forward) } : {}),
    // A reply quotes the email it answers, as Mail's own Reply does.
    quote: true,
  };
  const { mail, original, from, kind, note } = await compose(box, request);
  // Files from the phone, with a forward's own, as Write email allows.
  const added: OutgoingFile[] = (Array.isArray(a.files) ? (a.files as Record<string, unknown>[]) : []).slice(0, 10).map((f) => {
    const data = text(f.data, 15_000_000);
    return { name: text(f.name, 200) || 'file', type: text(f.type, 100) || 'application/octet-stream', data, size: Math.floor((data.length * 3) / 4) };
  });
  mail.files = [...mail.files, ...added];
  if (mail.files.reduce((sum, f) => sum + f.size, 0) > MAX_FILES_BYTES) throw new Error('The files are more than an email from LiferOS carries (10 MB together).');
  const sentFolder = (await folderRoles(box).catch(() => ({}) as Partial<Record<NonNullable<FolderRole>, string>>)).sent;
  const sent = await sendMail(box, mail, sentFolder);
  if (opId) rememberSent(personId, opId);
  noteWritten(personId, [...mail.to, ...mail.cc, ...mail.bcc].map((x) => x.address));
  if (kind === 'reply' && original && from) await answeredEmail(personId, box, original.messageId, { folder: from, uid: original.uid }).catch(() => undefined);
  // Written from a record on the phone: it goes on that record's timeline, as Write email from a record does.
  const fromRecord = text(a.fromRecord, 160) || undefined;
  const logged = crmState().status === 'ready' ? logSentEmail(personId, box, { mail, text: request.body, messageId: sent.messageId, date: new Date().toISOString() }, fromRecord) : 0;
  return { sent: true, logged, ...(note ? { note } : {}) };
}

async function move(personId: PersonId, job: CompanionJob) {
  const a = job.args;
  const box = mailboxOf(personId, a.mailbox);
  const folder = text(a.folder, 300) || 'INBOX';
  const uids = uidsOf(a.uids);
  const to = text(a.to, 20);
  const roles = await folderRoles(box);
  if (to === 'trash') {
    if (roles.trash && folder === roles.trash) {
      await deleteForever(box, folder, uids);
      return { moved: uids.length, deletedForGood: true };
    }
    if (!roles.trash) throw new Error(`${box.email} has no Trash folder, so nothing was deleted.`);
    await moveMessages(box, folder, uids, roles.trash);
    return { moved: uids.length, to: roles.trash };
  }
  const path = to === 'inbox' ? 'INBOX' : to === 'archive' ? roles.archive : to === 'junk' ? roles.junk : undefined;
  if (!path) throw new Error(`${box.email} has no ${to === 'archive' ? 'Archive' : to === 'junk' ? 'Junk' : 'such'} folder.`);
  if (path === folder) return { moved: 0, to: path };
  await moveMessages(box, folder, uids, path);
  return { moved: uids.length, to: path };
}

/** One of Mail's questions or changes from the phone (undefined: not one of these). */
export async function answerMail(job: CompanionJob, personId: PersonId): Promise<unknown> {
  const a = job.args;
  switch (job.op) {
    case 'home':
      return homeOf(personId, a.mailbox);
    case 'list': {
      const box = mailboxOf(personId, a.mailbox);
      const folder = text(a.folder, 300) || 'INBOX';
      const query = text(a.query, 200).trim();
      if (query) {
        const { messages } = await searchMessages(box, folder, query);
        return { mailbox: box.id, folder, query, total: messages.length, more: false, conversations: conversationLines(personId, box, messages.slice(0, 120)) };
      }
      const page = Math.max(0, Math.floor(Number(a.page) || 0));
      const got = await listMessages(box, folder, page);
      return { mailbox: box.id, folder, page, total: got.total, more: got.more, conversations: conversationLines(personId, box, got.messages) };
    }
    case 'read':
      return readEmail(personId, job);
    case 'file': {
      const box = mailboxOf(personId, a.mailbox);
      const folder = text(a.folder, 300) || 'INBOX';
      const uid = uidsOf(a.uid)[0]!;
      const m: MailMessage = await openMessage(box, folder, uid);
      const file = m.files.find((f) => f.index === Number(a.file));
      if (!file) throw new Error('That file isn’t on the email.');
      if (file.size > MAX_FILE) throw new Error(`“${file.name}” is too big to open on the phone. Open it in Mail on your computer.`);
      const got = await fetchMailFile(box, folder, uid, file);
      return { file: { name: got.name, type: got.type, data: bytesToBase64(got.bytes) } };
    }
    case 'flags': {
      const box = mailboxOf(personId, a.mailbox);
      const folder = text(a.folder, 300) || 'INBOX';
      const uids = uidsOf(a.uids);
      const add: string[] = [];
      const remove: string[] = [];
      if (a.read === true) add.push('\\Seen');
      if (a.read === false) remove.push('\\Seen');
      if (a.starred === true) add.push('\\Flagged');
      if (a.starred === false) remove.push('\\Flagged');
      if (add.length || remove.length) await setFlags(box, folder, uids, { add, remove });
      return { changed: uids.length };
    }
    case 'move':
      return move(personId, job);
    case 'send':
      return send(personId, job);
    case 'suggest':
      return { people: suggestAddresses(personId, text(a.query, 120), listOf(a.skip)).map((s) => ({ name: s.name, address: s.address, from: s.from, detail: s.detail ?? '' })) };
    default:
      return undefined;
  }
}

export const MAIL_OPS = new Set(['home', 'list', 'read', 'file', 'flags', 'move', 'send', 'suggest']);
