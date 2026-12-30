import type { DiscoveredServers, MailAccount, MailFilters, MailFolder, MailMessage, MailServer, MailSummary, OutgoingMail, ThreadEmail } from './types';
import { signedInHeaders } from '../supabase';
import { isWebEdition } from '../edition';

/**
 * Calls LiferOS's mail relay (/api/liferos/mail/<action>), which talks IMAP and
 * SMTP for the browser. Every message it can fail with is already plain words.
 */

const BASE = '/api/liferos/mail/';

export class MailProblem extends Error {
  /** The relay's answer (404: not there), or 0 when it couldn't be reached. */
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

/** Only what the relay needs from an account (never the signature or other local details). */
const connection = (a: MailAccount) => ({ email: a.email, name: a.name, username: a.username, password: a.password, imap: a.imap, smtp: a.smtp, sentAutomatically: a.sentAutomatically });

async function call(action: string, body: unknown): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await signedInHeaders()) }, body: JSON.stringify(body) });
  } catch {
    throw new MailProblem('Couldn’t reach LiferOS’s mail relay. Check your internet connection.');
  }
  if (res.ok) return res;
  const json = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!json?.error && res.status === 404) throw new MailProblem('Mail needs LiferOS’s mail relay, which comes with LiferOS on your computer. (The hosted version gets it when it’s set up.)');
  throw new MailProblem(json?.error ?? `The mail relay answered ${res.status}.`, res.status);
}

const json = async <T,>(action: string, body: unknown): Promise<T> => (await (await call(action, body)).json()) as T;

export const discoverServers = (email: string) => json<DiscoveredServers>('discover', { email });

/** Signs in to both servers (trying the other usual sending port if needed); returns what worked. */
export const testMailbox = (account: MailAccount) => json<{ folders: MailFolder[]; smtp: MailServer }>('test', { account: connection(account), tryAlternatives: true });

export const listFolders = (account: MailAccount) => json<{ folders: MailFolder[] }>('folders', { account: connection(account) });

/** `keywords`: the folder keeps LiferOS's labels on the mail server. */
export const listMessages = (account: MailAccount, folder: string, page = 0) => json<{ total: number; messages: MailSummary[]; more: boolean; keywords?: boolean }>('list', { account: connection(account), folder, page });

/** Words (from, to, subject or anywhere), and the search panel's filters, which must all hold. */
export const searchMessages = (account: MailAccount, folder: string, query: string, filters?: MailFilters) => json<{ messages: MailSummary[] }>('search', { account: connection(account), folder, query, filters });

/** Which of these emails (Message-IDs) someone has answered (an email in the Inbox or Archive replying to it). */
export const answeredOf = (account: MailAccount, messageIds: string[]) => json<{ answered: string[] }>('answers', { account: connection(account), messageIds });

/** Emails from, to or copied to one address (the newest 40), without looking at what they say. */
export const searchByAddress = (account: MailAccount, folder: string, address: string) => json<{ messages: MailSummary[] }>('search', { account: connection(account), folder, address });

/**
 * Reads an email. Reading never marks it read (so emails can be fetched ahead); the mailbox marks
 * it read once it's on screen. `ahead`: fetched before anyone asked, on its own connection.
 */
export const openMessage = (account: MailAccount, folder: string, uid: number, ahead = false) => json<MailMessage>('message', { account: connection(account), folder, uid, ahead });

/**
 * Signs in the reading connection early, so the first email opened doesn't wait for it. Not on the website: its
 * function closes every connection when a request ends, so there's nothing to keep warm.
 */
export const warmMailbox = (account: MailAccount) => (isWebEdition ? Promise.resolve({ ok: true as const }) : json<{ ok: true }>('warm', { account: connection(account) }));

export const setFlags = (account: MailAccount, folder: string, uids: number[], change: { add?: string[]; remove?: string[] }) => json<{ ok: true }>('flags', { account: connection(account), folder, uids, ...change });

/** `create`: the folder is made first if the mailbox doesn't have it yet. */
export const moveMessages = (account: MailAccount, folder: string, uids: number[], to: string, create = false) => json<{ ok: true }>('move', { account: connection(account), folder, uids, to, create });

/** Only ever from Trash, after asking. */
export const deleteForever = (account: MailAccount, folder: string, uids: number[]) => json<{ ok: true }>('move', { account: connection(account), folder, uids, deleteForever: true });

/** Sends an email; answers with its Message-ID (what the CRM's timeline knows it by). */
export const sendMail = (account: MailAccount, mail: OutgoingMail, sentFolder?: string) => json<{ ok: true; messageId: string | null; savedTo: string | null }>('send', { account: connection(account), mail, sentFolder });

/** Where an email is in this mailbox, found by its Message-ID (null: it isn't, or isn't any more). `folders`: only there. */
export async function locateEmail(account: MailAccount, messageId: string, folders?: string[]): Promise<{ folder: string; uid: number } | null> {
  try {
    return await json<{ folder: string; uid: number }>('locate', { account: connection(account), messageId, folders });
  } catch (error) {
    if (error instanceof MailProblem && error.status === 404) return null;
    throw error;
  }
}

/**
 * The conversation an email belongs to (the emails it answers and those answering it) in the
 * Inbox, Sent and Archive, oldest first. `people`: the addresses on it, for apps that leave out
 * what they answer (then the same subject between the same people counts).
 */
export const conversationOf = (account: MailAccount, email: Pick<MailMessage, 'messageId' | 'inReplyTo' | 'references' | 'subject'>, people: string[]) =>
  json<{ messages: ThreadEmail[] }>('thread', { account: connection(account), messageId: email.messageId, inReplyTo: email.inReplyTo, references: email.references, subject: email.subject, people });

/** Emails that came into a folder after this uid (the newest 40 at most). */
export const newerMessages = (account: MailAccount, folder: string, after: number) => json<{ messages: MailSummary[] }>('newer', { account: connection(account), folder, after });

/** What other mail servers can check about an address's domain (see the relay's `deliverability`). */
export interface DeliverabilityCheck {
  domain: string;
  /** Gmail, Outlook and the like: the service looks after this itself. */
  personal: boolean;
  /** The mail service behind the domain, when LiferOS knows it. */
  service: string | null;
  /** Where that service sets these up. */
  help?: string | null;
  spf?: { ok: boolean; record: string | null; coversService: boolean | null; suggested: string };
  dkim?: { ok: boolean; selector: string | null };
  dmarc?: { ok: boolean; record: string | null; suggested: string };
}

export const checkDeliverability = (email: string) => json<DeliverabilityCheck>('deliverability', { email });

/** An attached file's bytes, with its name and type as the email gives them. */
export async function fetchMailFile(account: MailAccount, folder: string, uid: number, file: { index: number; part?: string }): Promise<{ bytes: Uint8Array<ArrayBuffer>; name: string; type: string }> {
  const res = await call('attachment', { account: connection(account), folder, uid, index: file.index, part: file.part });
  return {
    bytes: new Uint8Array(await res.arrayBuffer()),
    name: decodeURIComponent(res.headers.get('X-Mail-File-Name') || 'attachment'),
    type: res.headers.get('X-Mail-File-Type') || 'application/octet-stream',
  };
}
