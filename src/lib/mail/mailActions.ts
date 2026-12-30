import type { PersonId } from '../../types';
import type { Lead } from '../../types/crm';
import type { MailAccount, MailMessage, MailSummary, OutgoingMail } from './types';
import type { RuleAction } from './rules';
import { dueDay } from './rules';
import { fetchMailFile, moveMessages, openMessage, sendMail, setFlags } from './relay';
import { folderRoles } from './whereabouts';
import { bytesToBase64, escapeHtmlText, htmlToText, personName, quotedOriginal, replySubject, signatureHtml, textToHtml } from './display';
import { emailIdOf, putOnTimelines, recordsFor } from './crmMail';
import { categoryKeyword, mailPrefsOf } from './prefs';
import { changeExtras, emailKey, logUndo, setFollowUp, setLabels, extrasOf, takeOutward, type UndoEntry } from './extras';
import { askCopilot, copilotOf } from './copilot';
import { crmState, createRecord, ensurePersonalSpace, findDuplicate, isPrivateSpace, newId as crmId, normalizeEmail } from '../crm/store';
import { companyDomainOf, companyNameFrom, fillTemplate, namesFrom, newPartOf, templateValuesFor } from '../crm/emails';
import { statusesOf } from '../crm/schema';
import { workspaceBridge } from '../workspaceBridge';
import { createNewDocument } from '../documents';
import { boardsFor, changeBoard, newCardId } from '../kanbanStore';
import { cleanEmailHtml } from './display';
import { weekStartDay } from '../region';

/**
 * Doing what a rule, a quick step or one of Mail's buttons says, for one email (or a whole conversation in a
 * folder): moving it, marking it, labelling it, flagging it with a date, forwarding or answering it, putting it on a
 * CRM timeline, adding its sender as a lead, making a card or a page of it, or handing it to The Company. Moves are
 * logged so they can be undone. Each action that can't be done says why, and the rest still happen.
 */

export interface ActionTarget {
  account: MailAccount;
  folder: string;
  /** The emails (a conversation's, in this folder), newest first. */
  emails: MailSummary[];
  /** The newest email whole, when it's already open (otherwise it's fetched for actions that need it). */
  message?: MailMessage;
}

export interface ActionOutcome {
  /** What was done, in words. */
  done: string[];
  /** What couldn't be done, and why. */
  problems: string[];
  /** Where the emails went, when they moved. */
  movedTo?: string;
  undo?: UndoEntry;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The person's own address and, for an email, everyone on it except them. */
const lower = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

async function wholeEmail(target: ActionTarget): Promise<MailMessage> {
  if (target.message) return target.message;
  const newest = target.emails[0];
  if (!newest) throw new Error('There’s no email to work with.');
  target.message = await openMessage(target.account, target.folder, newest.uid, true);
  return target.message;
}

/** The forwarded email's files, as an email from LiferOS can carry them (10 MB in all). */
async function filesOf(account: MailAccount, folder: string, message: MailMessage) {
  const total = message.files.reduce((sum, f) => sum + f.size, 0);
  if (!message.files.length || total > 10 * 1024 * 1024) return { files: [], left: message.files.length > 0 };
  const files = await Promise.all(
    message.files.map(async (f) => {
      const got = await fetchMailFile(account, folder, message.uid, f);
      return { name: got.name, type: got.type, size: got.bytes.length, data: bytesToBase64(got.bytes) };
    }),
  );
  return { files, left: false };
}

function parseList(value: string | undefined) {
  return (value ?? '')
    .split(/[,;\s]+/)
    .map((a) => a.trim().toLowerCase())
    .filter((a) => /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(a))
    .map((address) => ({ name: '', address }));
}

/**
 * Does the actions for an emails' target, in order. `by`: who's doing it, for the undo log and the notes ("Rule
 * “Receipts”", "Quick step “Done”", "You"). `outward`: rules may forward and answer only within the hour's limit.
 */
export async function runMailActions(personId: PersonId, target: ActionTarget, actions: RuleAction[], by: { label: string; rule?: boolean }): Promise<ActionOutcome> {
  const out: ActionOutcome = { done: [], problems: [] };
  const { account, folder } = target;
  const uids = target.emails.map((e) => e.uid);
  const newest = target.emails[0];
  if (!newest || !uids.length) return out;
  const roles = await folderRoles(account).catch(() => ({}) as Awaited<ReturnType<typeof folderRoles>>);
  const prefs = mailPrefsOf(personId);
  const s = crmState();
  const sender = newest.from;
  const fromMe = lower(sender?.address) === lower(account.email);

  const moveTo = async (to: string, label: string, create = false) => {
    if (to === folder) return;
    await moveMessages(account, folder, uids, to, create);
    out.movedTo = to;
    out.done.push(label);
    out.undo = logUndo(personId, {
      label: by.label,
      accountId: account.id,
      moves: target.emails.map((e) => ({ messageId: emailIdOf(e), subject: e.subject, from: personName(e.from), to, back: folder })),
    });
  };

  for (const action of actions) {
    try {
      switch (action.kind) {
        case 'markRead':
          await setFlags(account, folder, uids, { add: ['\\Seen'] });
          out.done.push('Marked as read');
          break;
        case 'flag': {
          await setFlags(account, folder, [newest.uid], { add: ['\\Flagged'] });
          setFollowUp(personId, account.id, folder, newest, dueDay(action.due, new Date(), weekStartDay()));
          out.done.push('Flagged');
          break;
        }
        case 'unflag': {
          await setFlags(account, folder, uids, { remove: ['\\Flagged'] });
          const keys = target.emails.map((e) => emailKey(account.id, e));
          changeExtras(personId, (x) => {
            const flags = { ...x.flags };
            for (const k of keys) if (flags[k]) flags[k] = { ...flags[k]!, completedAt: new Date().toISOString() };
            return { flags };
          });
          out.done.push('Flag taken off');
          break;
        }
        case 'category': {
          const category = prefs.categories.find((c) => c.id === action.categoryId);
          if (!category) throw new Error('That category isn’t there any more.');
          for (const e of target.emails) {
            const key = emailKey(account.id, e);
            setLabels(personId, key, [...(extrasOf(personId).labels[key] ?? []), category.id]);
          }
          // Kept on the mail server too where the folder allows labels (other LiferOS devices then see it).
          await setFlags(account, folder, uids, { add: [categoryKeyword(category.id)] }).catch(() => undefined);
          out.done.push(`Labelled “${category.name}”`);
          break;
        }
        case 'pin': {
          const key = emailKey(account.id, newest);
          changeExtras(personId, (x) => ({ pins: { ...x.pins, [key]: x.pins[key] ?? new Date().toISOString() } }));
          out.done.push('Pinned');
          break;
        }
        case 'focused':
        case 'other': {
          const place = action.kind;
          const keys = target.emails.map((e) => emailKey(account.id, e));
          changeExtras(personId, (x) => ({ placed: { ...x.placed, ...Object.fromEntries(keys.map((k) => [k, place])) } }));
          out.done.push(place === 'focused' ? 'In Focused' : 'In Other');
          break;
        }
        case 'notify': {
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(`New email from ${personName(sender)}`, { body: newest.subject || '(no subject)', tag: `mail-${emailKey(account.id, newest)}` });
          }
          out.done.push('Told you');
          break;
        }
        case 'forward': {
          const to = parseList(action.to);
          if (!to.length) throw new Error('A forward needs an address to go to.');
          if (by.rule && !takeOutward(personId)) throw new Error('Rules have forwarded and answered 20 emails this hour, the most they may: this one waits for you.');
          const message = await wholeEmail(target);
          const { files, left } = await filesOf(account, folder, message);
          const html = `${signatureHtml('')}${left ? '<p>(The original’s files were too big to come along.)</p>' : ''}${quotedOriginal(message, 'forward')}`;
          const mail: OutgoingMail = { to, cc: [], bcc: [], subject: replySubject(message.subject, 'forward'), html, text: htmlToText(html), files };
          await sendMail(account, mail);
          out.done.push(`Forwarded to ${to.map((a) => a.address).join(', ')}`);
          break;
        }
        case 'reply':
        case 'autoReply': {
          if (!sender || fromMe) break;
          if (action.kind === 'autoReply') {
            const already = extrasOf(personId).autoReplied[`${by.label}|${lower(sender.address)}`];
            // Each sender is answered once while the away message is on (from its first day, or ever without one).
            if (already && (!action.fromDay || already >= action.fromDay)) break;
          }
          if (by.rule && !takeOutward(personId)) throw new Error('Rules have forwarded and answered 20 emails this hour, the most they may: this one waits for you.');
          const message = await wholeEmail(target);
          let html: string;
          let subject = replySubject(message.subject, 'reply');
          if (action.kind === 'reply') {
            const template = prefs.templates.find((t) => t.id === action.templateId);
            if (!template) throw new Error('That template isn’t there any more.');
            const filled = fillTemplate(template, templateValuesFor(s, personId, account.name, undefined, sender.address));
            html = filled.html;
          } else {
            html = textToHtml(action.text?.trim() || 'Thank you for your email. I’m away at the moment and will answer when I’m back.');
            if (action.subject?.trim()) subject = `${action.subject.trim()}: ${message.subject}`;
          }
          const full = `${html}${signatureHtml(account.signature)}${quotedOriginal(message, 'reply')}`;
          const mail: OutgoingMail = {
            to: message.replyTo.length ? message.replyTo : [sender],
            cc: [],
            bcc: [],
            subject,
            html: full,
            text: htmlToText(full),
            files: [],
            inReplyTo: message.messageId,
            references: [...message.references, ...(message.messageId ? [message.messageId] : [])],
            answeredUid: message.uid,
            answeredFolder: folder,
            autoReply: action.kind === 'autoReply',
          };
          await sendMail(account, mail);
          if (action.kind === 'autoReply') changeExtras(personId, (x) => ({ autoReplied: { ...x.autoReplied, [`${by.label}|${lower(sender.address)}`]: today() } }));
          out.done.push(action.kind === 'reply' ? `Answered ${personName(sender)}` : `Answered ${personName(sender)} automatically`);
          break;
        }
        case 'timeline': {
          if (s.status !== 'ready') throw new Error('The CRM isn’t open yet.');
          const message = await wholeEmail(target);
          const records = recordsFor(personId, account, message);
          if (!records.length) {
            out.problems.push('Nobody on it is in the CRM, so it isn’t on a timeline.');
            break;
          }
          const added = putOnTimelines(personId, account, message, records);
          out.done.push(added ? `On ${added} CRM timeline${added === 1 ? '' : 's'}` : 'Already on the CRM timeline');
          break;
        }
        case 'addLead': {
          if (!sender || fromMe) break;
          if (s.status !== 'ready') throw new Error('The CRM isn’t open yet.');
          ensurePersonalSpace(personId);
          const spaces = crmState().spaces;
          const space = spaces.find((sp) => sp.id === action.spaceId) ?? spaces.find((sp) => sp.ownerId === personId && isPrivateSpace(sp)) ?? spaces.find((sp) => sp.ownerId === personId);
          if (!space) throw new Error('There’s no CRM space to add a lead to.');
          const names = namesFrom(sender);
          const domain = companyDomainOf(sender.address);
          const lead: Lead = {
            id: crmId('lead'),
            type: 'lead',
            spaceId: space.id,
            ownerId: personId,
            assignedTo: [personId],
            sharedWith: [],
            custom: {},
            createdAt: '',
            updatedAt: '',
            firstName: names.firstName,
            lastName: names.lastName || undefined,
            email: normalizeEmail(sender.address),
            organizationName: domain ? companyNameFrom(domain) : undefined,
            website: domain,
            status: statusesOf(space, 'lead')[0]?.id ?? 'new',
            source: space.sources.includes('Inbound email') ? 'Inbound email' : undefined,
          };
          if (findDuplicate(crmState(), lead)) {
            out.done.push(`${personName(sender)} is already in the CRM`);
            break;
          }
          const saved = createRecord(personId, lead);
          const message = await wholeEmail(target).catch(() => null);
          if (message) putOnTimelines(personId, account, message, [saved]);
          out.done.push(`Added ${personName(sender)} as a lead`);
          break;
        }
        case 'card': {
          const board = boardsFor(personId).find((b) => b.id === action.boardId);
          if (!board) throw new Error('That board isn’t there any more.');
          const column = board.columns.find((c) => c.id === action.columnId) ?? board.columns[0];
          if (!column) throw new Error(`“${board.title}” has no columns.`);
          const message = await wholeEmail(target).catch(() => null);
          const now = new Date().toISOString();
          const notes = [`From ${personName(sender)}${sender?.address ? ` <${sender.address}>` : ''}, ${new Date(newest.date).toLocaleString()}`, '', message ? newPartOf(message.text ?? htmlToText(message.html ?? '')).slice(0, 4000) : ''].join('\n').trim();
          const card = {
            id: newCardId(),
            title: newest.subject || `Email from ${personName(sender)}`,
            columnId: column.id,
            order: board.cards.filter((c) => c.columnId === column.id).length,
            energy: 'coffee' as const,
            categoryTags: ['Email'],
            subtasks: [],
            definitionOfReady: [],
            referenceLinks: [],
            notes,
            createdAt: now,
            movedToColumnAt: now,
            priorityLabel: 'medium' as const,
            assigneeIds: [],
          };
          const saved = changeBoard(board.id, { id: personId, name: by.label }, (b, log) => {
            log({ cardId: card.id, cardTitle: card.title, action: 'create', toColumn: card.columnId, details: `Made card "${card.title}" from an email` });
            return { ...b, availableTags: [...new Set([...(b.availableTags ?? []), 'Email'])], cards: [...b.cards, card] };
          });
          if (!saved) throw new Error('The board isn’t there any more.');
          out.done.push(`Card made on ${board.title}`);
          break;
        }
        case 'page': {
          const ws = workspaceBridge();
          if (!ws || ws.personId !== personId) throw new Error('Pages aren’t open in this window yet.');
          const message = await wholeEmail(target);
          const doc = createNewDocument('doc', action.notebookId || undefined);
          doc.id = `doc-mail-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          doc.title = message.subject || `Email from ${personName(message.from)}`;
          doc.tags = ['Email'];
          doc.content = emailAsPage(message);
          ws.addDoc(doc);
          out.done.push(`Page “${doc.title}” made`);
          break;
        }
        case 'askCompany': {
          if (!copilotOf(personId)) throw new Error('Pick your Copilot in Settings → Mail first.');
          const message = await wholeEmail(target).catch(() => null);
          await askCopilot(personId, 'rule', {
            title: `From a Mail rule: ${newest.subject || 'an email'}`.slice(0, 120),
            brief: `A Mail rule (“${by.label}”) hands you this email. What the person asks you to do with it: ${action.instruction?.trim() || 'read it and say what, if anything, they should do'}. Use LiferOS’s tools where your access allows; anything that reaches other people follows what they allowed.`,
            data: {
              mailbox: account.email,
              from: sender,
              to: newest.to,
              subject: newest.subject,
              date: newest.date,
              text: message ? newPartOf(message.text ?? htmlToText(message.html ?? '')).slice(0, 6000) : undefined,
              files: message?.files.map((f) => f.name),
            },
            shape: '{ "done": "what you did or suggest, in a sentence or two" }',
          });
          out.done.push('Handed to The Company');
          break;
        }
        case 'move':
          if (!action.folder) throw new Error('Which folder? The rule doesn’t say.');
          await moveTo(action.folder, `Moved to ${action.folder}`, true);
          break;
        case 'archive':
          if (!roles.archive) throw new Error('This mailbox has no Archive folder.');
          await moveTo(roles.archive, 'Archived');
          break;
        case 'junk':
          if (!roles.junk) throw new Error('This mailbox has no Junk folder.');
          await moveTo(roles.junk, 'Moved to Junk');
          break;
        case 'delete':
          if (!roles.trash) throw new Error('This mailbox has no Trash folder, so a rule won’t delete for good.');
          await moveTo(roles.trash, 'Moved to the Trash');
          break;
        default:
          break;
      }
    } catch (error) {
      out.problems.push(error instanceof Error ? error.message : String(error));
    }
    // After a move the emails are elsewhere: nothing more is done to them here.
    if (out.movedTo) break;
  }
  return out;
}

/** An email as a page in Pages: who, when, the subject, then what it says (cleaned, without scripts). */
export function emailAsPage(message: MailMessage): string {
  const who = escapeHtmlText(`${personName(message.from)}${message.from?.address ? ` <${message.from.address}>` : ''}`);
  const to = escapeHtmlText(message.to.map((a) => personName(a)).join(', '));
  const when = escapeHtmlText(new Date(message.date).toLocaleString());
  const body = message.html ? cleanEmailHtml(message.html, { hidePictures: true }) : textToHtml(message.text ?? '');
  const files = message.files.length ? `<p><strong>Files:</strong> ${escapeHtmlText(message.files.map((f) => f.name).join(', '))} (in the mailbox)</p>` : '';
  return `<p><strong>From:</strong> ${who}<br><strong>To:</strong> ${to}<br><strong>Sent:</strong> ${when}</p>${files}<hr>${body}`;
}
