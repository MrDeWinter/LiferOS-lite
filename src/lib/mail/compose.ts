import type { MailAddress, MailMessage, OutgoingFile } from './types';

/** Answering an email that's open in Mail. */
export type ComposeKind = 'reply' | 'replyAll' | 'forward';

/** What was written, to open again as it was (Undo send, editing a scheduled email, a draft from The Company). */
export interface ComposeDraft {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  /** What the person wrote (the original it answers is added again when it's sent). */
  html: string;
  files: OutgoingFile[];
  includeOriginal: boolean;
  /** It was waiting to go at this time (a scheduled email being changed). */
  sendAt?: string;
  /** The outbox entry it came from (taken out when it's sent or scheduled again). */
  outboxId?: string;
}

/** An email to write: new, or answering one. */
export interface ComposeRequest {
  kind: 'new' | ComposeKind;
  /** The email being answered or forwarded, as Mail has it. */
  original?: MailMessage;
  /** The folder `original` is in, when it wasn't opened in Mail (e.g. from the CRM). */
  folder?: string;
  /** The mailbox to write from (the one `original` is in); otherwise the one used last. */
  accountId?: string;
  /** Who it's to, filled in already. */
  to?: MailAddress[];
  /** Answering an email the CRM's timeline knows (Mail doesn't have it open): its subject and conversation. */
  subject?: string;
  inReplyTo?: string;
  references?: string[];
  /** Written from this CRM record: the email goes on its timeline, and templates fill in from it. */
  recordId?: string;
  /** Opens with this already written (Undo send, a scheduled email, The Company's draft). */
  draft?: Partial<ComposeDraft>;
  /** A calendar invitation goes with it (the calendar's own invitations use this). */
  icalEvent?: { method: 'REQUEST' | 'REPLY' | 'CANCEL'; content: string };
}

const EVENT = 'liferos:compose';

/**
 * Opens a new email from anywhere in LiferOS (a CRM record's Write email),
 * written in the person's own mailbox. Without a mailbox on this device, they're
 * offered to add one or to use their email app.
 */
export function openCompose(request: ComposeRequest): void {
  window.dispatchEvent(new CustomEvent<ComposeRequest>(EVENT, { detail: request }));
}

export function onComposeRequest(listener: (request: ComposeRequest) => void): () => void {
  const handler = (e: Event) => listener((e as CustomEvent<ComposeRequest>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
