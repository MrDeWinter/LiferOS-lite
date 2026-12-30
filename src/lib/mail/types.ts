/**
 * Mail: a person's own mailboxes, read and written through LiferOS's mail relay
 * (vite-plugins/mail/relay.mjs). Mail stays on the mail server; LiferOS keeps
 * only the mailbox's settings, on this device.
 */

export interface MailServer {
  host: string;
  port: number;
  /** TLS from the start (993, 465); otherwise the connection is upgraded (143, 587). */
  secure: boolean;
}

export interface MailAccount {
  id: string;
  email: string;
  /** The name people see on what you send. */
  name: string;
  username: string;
  /**
   * Kept on this device only. It goes with each request to LiferOS's mail
   * relay, which passes it to the mail server and keeps nothing.
   */
  password: string;
  imap: MailServer;
  smtp: MailServer;
  /** The provider keeps a copy of what's sent by itself (Gmail, Outlook, iCloud). */
  sentAutomatically: boolean;
  /** Added under what you write (plain text). With `signatures`, the one for new emails. */
  signature: string;
  /** More signatures to choose from (plain text each); which goes under new emails and replies by itself. */
  signatures?: MailSignature[];
  /** The signature for new emails and for replies and forwards: an id from `signatures`, '' for none, unset for `signature`. */
  signatureForNew?: string;
  signatureForReplies?: string;
  /** Emails with people in the CRM go on their timelines by themselves (on unless turned off). */
  logToCrm?: boolean;
  /** The Mail assistant (an agent in The Business): whether it sorts this mailbox, and what it may do. */
  assistant?: AssistantSettings;
  addedAt: string;
}

/**
 * What the Mail assistant may do with one mailbox (Settings → Mail). It's off
 * until the person turns it on, and each kind of move is a separate choice;
 * LiferOS makes the moves, and every one can be undone.
 */
export interface AssistantSettings {
  enabled: boolean;
  /** The organization in The Business, and the Mail assistant agent in it. */
  companyId?: string;
  agentId?: string;
  /** Move newsletters and promotions to a "Newsletters" folder. */
  sortNewsletters: boolean;
  /** Move obvious spam to Junk. */
  junkSpam: boolean;
  /** Star emails that need an answer. */
  starNeedsReply: boolean;
  /** Point out possible leads (the person adds them to the CRM, never LiferOS by itself). */
  spotLeads: boolean;
  /** What the person offers, in their own words: helps spot leads. */
  offer: string;
  /** How often new emails are sorted while LiferOS is open (also when it starts), or only when asked. */
  every?: 'ten-minutes' | 'hour' | 'asked';
  /** Ask Jev first (with an OpenRouter key in Settings): on unless switched off. */
  jev?: boolean;
}

export interface MailSignature {
  id: string;
  name: string;
  text: string;
}

export interface MailAddress {
  name: string;
  address: string;
}

export type FolderRole = 'inbox' | 'sent' | 'drafts' | 'trash' | 'junk' | 'archive' | 'all' | 'flagged' | null;

export interface MailFolder {
  path: string;
  name: string;
  delimiter: string;
  role: FolderRole;
  selectable: boolean;
  total: number | null;
  unread: number | null;
}

export interface MailSummary {
  uid: number;
  subject: string;
  from: MailAddress | null;
  to: MailAddress[];
  cc: MailAddress[];
  date: string;
  messageId: string | null;
  /** The email it answers (its Message-ID), when it says. */
  inReplyTo?: string | null;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  size: number;
  attachments: boolean;
  /** Carries a calendar invitation (or an answer to one). */
  invite?: boolean;
  /** Sent to a list or by a machine (List-Unsubscribe, List-Id, bulk): a mailing, not a person writing. */
  mailing?: boolean;
  /** How important the sender marked it. */
  importance?: 'high' | 'low' | null;
  /** LiferOS's labels kept on the mail server with it (`$LiferOS_<name>`), where the folder allows. */
  keywords?: string[];
}

/** A calendar invitation an email carries: what it asks (REQUEST, REPLY, CANCEL…) and its iCalendar text. */
export interface MailInvite {
  method: string;
  ics: string;
}

export interface MailFile {
  index: number;
  /** In bigger emails, the file's own part: only it is fetched when it's opened. */
  part?: string;
  name: string;
  type: string;
  size: number;
}

export interface MailMessage extends MailSummary {
  replyTo: MailAddress[];
  inReplyTo: string | null;
  references: string[];
  /** As the sender wrote it; cleaned before it's shown (lib/mail/display.ts). */
  html: string | null;
  text: string | null;
  files: MailFile[];
  /** A calendar invitation in it, shown as the invitation with Accept, Tentative and Decline. */
  calendar?: MailInvite | null;
  /** Over the size LiferOS opens (it's listed, with its size). */
  tooBig?: boolean;
  listUnsubscribe: string | null;
}

/** One email of a conversation, wherever it is (the Inbox, Sent, Archive). */
export interface ThreadEmail extends MailSummary {
  folder: string;
}

export interface OutgoingFile {
  name: string;
  type: string;
  /** Base64. */
  data: string;
  size: number;
}

export interface OutgoingMail {
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  subject: string;
  html: string;
  text: string;
  inReplyTo?: string | null;
  references?: string[];
  files: OutgoingFile[];
  /** Replying: the email to mark as answered. */
  answeredUid?: number;
  answeredFolder?: string;
  /** A calendar invitation, an answer to one, or a cancellation, carried as mail apps expect (lib/calendar/ics.ts). */
  icalEvent?: { method: 'REQUEST' | 'REPLY' | 'CANCEL'; content: string };
  /** Sent by a rule's automatic reply: marked so other automatic replies don't answer it. */
  autoReply?: boolean;
}

/** Search filters (all must hold), as Mail's search panel sets them. */
export interface MailFilters {
  from?: string;
  to?: string;
  subject?: string;
  /** Words anywhere in the email. */
  text?: string;
  hasFiles?: boolean;
  unread?: boolean;
  flagged?: boolean;
  /** Days, YYYY-MM-DD. */
  since?: string;
  before?: string;
}

/** What the relay found for an email address (lib/mail/relay.ts → discover). */
export interface DiscoveredServers {
  found: 'provider' | 'autoconfig' | 'mx' | 'guess';
  imap: MailServer;
  smtp: MailServer;
  username: string;
  /** Something the person needs to know (e.g. Gmail needs an app password). */
  note: string | null;
  sentAutomatically: boolean;
}
