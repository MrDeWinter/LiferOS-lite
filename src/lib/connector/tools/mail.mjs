// Mail's tools (area `mail`, see ../areas.mjs): the person's own mailboxes in LiferOS (Workspace → Mail), through
// LiferOS's mail relay, and Mail's contact book. Same rules as crm.mjs: `needs` are all required, either `part.right`
// (`emails`, `contacts`) or an outward action (`sending`). Mailboxes' passwords and server settings are never part of
// any answer.

const read = { readOnlyHint: true };
const change = { readOnlyHint: false, destructiveHint: false, idempotentHint: true };
const remove = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };
const outward = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const text = (description) => ({ type: 'string', description });

const mailboxId = text('Which mailbox (mail_list_mailboxes gives them); the first one when left out.');
const folder = text('A folder by its path (mail_list_folders), or by what it is: inbox, sent, drafts, archive, junk or trash. The Inbox when left out.');
const uid = { type: 'integer', minimum: 1, description: 'The email’s number in its folder, as mail_list_emails or mail_search gives it.' };
const uids = { type: 'array', items: { type: 'integer', minimum: 1 }, description: 'The emails’ numbers in the folder.' };
const addresses = (description) => ({ type: 'array', items: { type: 'string' }, description });
const contactId = text('The contact’s id, from mail_list_contacts.');
const contactFields = {
  name: text('Their name.'),
  email: text('Their email address.'),
  company: text('Where they work.'),
  phone: text('Their phone number.'),
  notes: text('Anything worth remembering about them.'),
};

export const MAIL_TOOLS = [
  {
    name: 'mail_list_mailboxes',
    title: 'Mailboxes',
    description: 'The person’s mailboxes this connection may use: id, address and the name on what they send. (Their passwords stay in LiferOS.)',
    needs: ['emails.read'],
    annotations: read,
    inputSchema: obj({}),
  },
  {
    name: 'mail_list_folders',
    title: 'Mail folders',
    description: 'A mailbox’s folders: path, name, what it is (inbox, sent, drafts, archive, junk, trash) and how many emails it holds and how many are unread.',
    needs: ['emails.read'],
    annotations: read,
    inputSchema: obj({ mailboxId }),
  },
  {
    name: 'mail_list_emails',
    title: 'Emails in a folder',
    description:
      'A folder’s emails, newest first, 40 a page: each one’s number (uid), who it’s from and to, the subject, the date, whether it’s unread, starred or answered, and whether it has files. Reading the list marks nothing read.',
    needs: ['emails.read'],
    annotations: read,
    inputSchema: obj({
      mailboxId,
      folder,
      page: { type: 'integer', minimum: 0, description: '0 is the newest 40, 1 the 40 before them, and so on.' },
      unreadOnly: { type: 'boolean' },
      starredOnly: { type: 'boolean' },
    }),
  },
  {
    name: 'mail_search',
    title: 'Search email',
    description:
      'Finds emails by words (in who, the subject or the text) or with someone (address: emails from, to or copied to them), in one folder or, when left out, in the Inbox, Sent and Archive. Newest first, at most 40 a folder.',
    needs: ['emails.read'],
    annotations: read,
    inputSchema: obj({ mailboxId, query: text('Words to look for.'), address: text('An email address: emails from, to or copied to it.'), folder: text('Only this folder (path or what it is).') }),
  },
  {
    name: 'mail_read_email',
    title: 'Read an email',
    description:
      'One email whole: who it’s from, to and copied to, who replies go to, the subject, the date, its text, its files (index, name, type, size), and who on it is in the CRM (when this connection may see the CRM). Reading it doesn’t mark it read unless markRead is set.',
    needs: ['emails.read'],
    annotations: read,
    inputSchema: obj({ mailboxId, folder, uid, markRead: { type: 'boolean', description: 'Mark it read (needs the right to change emails).' } }, ['uid']),
  },
  {
    name: 'mail_get_conversation',
    title: 'An email’s conversation',
    description: 'The emails of the conversation an email belongs to, wherever they are (Inbox, Sent, Archive), oldest first: folder, number, who, date, subject. mail_read_email reads each one.',
    needs: ['emails.read'],
    annotations: read,
    inputSchema: obj({ mailboxId, folder, uid }, ['uid']),
  },
  {
    name: 'mail_read_file',
    title: 'Read a file on an email',
    description: 'The text of a file on an email: plain text, CSV, HTML, calendar invitations and contact cards, PDF and Word documents. Pictures and other kinds can’t be read as text.',
    needs: ['emails.read'],
    annotations: read,
    inputSchema: obj({ mailboxId, folder, uid, file: { type: 'integer', minimum: 0, description: 'The file’s index, from mail_read_email.' } }, ['uid', 'file']),
  },
  {
    name: 'mail_mark',
    title: 'Mark emails',
    description: 'Marks emails read or unread, and starred or not.',
    needs: ['emails.edit'],
    annotations: change,
    inputSchema: obj({ mailboxId, folder, uids, read: { type: 'boolean' }, starred: { type: 'boolean' } }, ['uids']),
  },
  {
    name: 'mail_move',
    title: 'Move emails',
    description:
      'Moves emails to another folder: archive, junk, inbox, or a folder by its path. A folder that isn’t there yet is made when createFolder is set (that needs the right to add).',
    needs: ['emails.edit'],
    annotations: change,
    inputSchema: obj({ mailboxId, folder, uids, to: text('Where: archive, junk, inbox, trash, or a folder’s path.'), createFolder: { type: 'boolean' } }, ['uids', 'to']),
  },
  {
    name: 'mail_delete',
    title: 'Delete emails',
    description: 'Moves emails to the Trash. Emails already in the Trash are deleted for good only with forever set.',
    needs: ['emails.delete'],
    annotations: remove,
    inputSchema: obj({ mailboxId, folder, uids, forever: { type: 'boolean', description: 'Only for emails in the Trash: delete them for good.' } }, ['uids']),
  },
  {
    name: 'mail_send',
    title: 'Send an email',
    description:
      'Sends an email from the person’s mailbox, with their signature: a new one, or a reply (replyTo: the email answered; it stays in the same conversation, and quote adds the earlier email under it) or a forward (forward: the email passed on, quoted). It goes on the CRM timelines of the CRM people it’s to. Depending on this connection it goes at once or first to the person for approval (see get_request).',
    needs: ['emails.read', 'sending'],
    annotations: outward,
    inputSchema: obj(
      {
        mailboxId,
        to: addresses('Addresses, e.g. "ingrid@nordlys.example" or "Ingrid Halvorsen <ingrid@nordlys.example>", or a contact’s name when this connection may see Mail’s contacts.'),
        cc: addresses('Copied to.'),
        bcc: addresses('Copied to without the others seeing.'),
        subject: text('The subject (a reply’s or forward’s is made from the email’s when left out).'),
        body: text('What it says, as plain text: blank lines start paragraphs.'),
        replyTo: obj({ folder: { type: 'string' }, uid: { type: 'integer', minimum: 1 } }, ['uid']),
        replyAll: { type: 'boolean', description: 'With replyTo: also to everyone else on it.' },
        forward: obj({ folder: { type: 'string' }, uid: { type: 'integer', minimum: 1 } }, ['uid']),
        quote: { type: 'boolean', description: 'With replyTo: the earlier email goes under the reply (a forward always has it).' },
      },
      ['body'],
    ),
  },
  {
    name: 'mail_list_contacts',
    title: 'Mail contacts',
    description:
      'The person’s contacts in Mail: people they write to outside the CRM (the CRM’s leads and contacts are in the CRM). Each one’s id, name, address, company, phone and notes, the people written to most recently first. query finds them by name, address or company.',
    needs: ['contacts.read'],
    annotations: read,
    inputSchema: obj({ query: text('Words in the name, address or company.') }),
  },
  {
    name: 'mail_add_contact',
    title: 'Add a Mail contact',
    description: 'Adds someone to Mail’s contacts. An address belongs to one contact: when it’s there already, nothing is added and the answer names that contact (mail_update_contact changes it).',
    needs: ['contacts.read', 'contacts.create'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    inputSchema: obj(contactFields, ['email']),
  },
  {
    name: 'mail_update_contact',
    title: 'Change a Mail contact',
    description: 'Changes a contact in Mail. Fields left out stay as they are; an empty one is cleared (the name and address can’t be).',
    needs: ['contacts.read', 'contacts.edit'],
    annotations: change,
    inputSchema: obj({ id: contactId, ...contactFields }, ['id']),
  },
  {
    name: 'mail_delete_contact',
    title: 'Delete a Mail contact',
    description: 'Takes someone out of Mail’s contacts. Emails with them stay in the mailbox.',
    needs: ['contacts.read', 'contacts.delete'],
    annotations: remove,
    inputSchema: obj({ id: contactId }, ['id']),
  },
];
