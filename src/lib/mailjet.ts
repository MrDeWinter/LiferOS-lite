import { getSettings } from './settings';
import { signedInHeaders } from './supabase';

/**
 * Mailjet, for CRM campaigns: through LiferOS's relay at /api/liferos/mailjet/<action>
 * (vite-plugins/mailjet/relay.mjs), because Mailjet's API can't be called from
 * a web page. The person's API key and secret key (Settings → Keys &
 * connections, kept in this browser) go with each request and on to Mailjet only.
 */

export const MAILJET_KEYS_URL = 'https://app.mailjet.com/account/apikeys';
export const MAILJET_SENDERS_URL = 'https://app.mailjet.com/account/sender';
/** Emails per call (Send API v3.1's limit). */
export const MAILJET_BATCH = 50;

export interface MailjetKeys {
  apiKey: string;
  secretKey: string;
}

export interface MailjetSender {
  email: string;
  name: string;
  /** Validated in Mailjet (it may send from this address, or from any address at a domain like "*@acme.example"). */
  active: boolean;
}

export interface MailjetMessage {
  from: { email: string; name: string };
  to: { email: string; name: string };
  subject: string;
  html: string;
  text: string;
  /** LiferOS's tag for it (campaign, email and person), so its results find their way back. */
  customId: string;
  /** The name it's grouped under in Mailjet (one per campaign email); no one gets it twice. */
  campaign: string;
  track: boolean;
  /** Where "unsubscribe" emails go (a List-Unsubscribe header). */
  unsubscribeTo?: string;
}

export interface MailjetSendResult {
  customId: string;
  ok: boolean;
  messageId: string | null;
  error: string | null;
}

export interface MailjetResult {
  campaign: string;
  customId: string;
  messageId: string;
  email: string;
  status: 'sent' | 'opened' | 'clicked' | 'bounced' | 'spam' | 'unsubscribed' | 'blocked';
  at: string | null;
  /** A bounce that won't go away (the address doesn't exist). */
  permanent: boolean;
}

export class MailjetProblem extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function mailjetKeys(): MailjetKeys | null {
  const s = getSettings();
  return s.mailjetApiKey && s.mailjetSecretKey ? { apiKey: s.mailjetApiKey, secretKey: s.mailjetSecretKey } : null;
}

async function relay<T>(action: string, body: Record<string, unknown>, keys = mailjetKeys()): Promise<T> {
  if (!keys) throw new MailjetProblem('Add your Mailjet API key and secret key in Settings → Keys & connections.', 400);
  let response: Response;
  try {
    response = await fetch(`/api/liferos/mailjet/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await signedInHeaders()) }, body: JSON.stringify({ ...body, keys }) });
  } catch {
    throw new MailjetProblem('LiferOS couldn’t reach its Mailjet relay. Is LiferOS still running?', 0);
  }
  const json = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !json) throw new MailjetProblem(json?.error ?? `The Mailjet relay answered ${response.status}.`, response.status);
  return json;
}

/** Checks keys (without saving them) and answers the account's senders. */
export const checkMailjet = (keys?: MailjetKeys) => relay<{ senders: MailjetSender[] }>('check', {}, keys ?? mailjetKeys()).then((r) => r.senders);

export const sendWithMailjet = (messages: MailjetMessage[], sandbox = false) => relay<{ results: MailjetSendResult[] }>('send', { messages, sandbox }).then((r) => r.results);

export const mailjetResults = (campaigns: string[]) => relay<{ messages: MailjetResult[] }>('results', { campaigns }).then((r) => r.messages);

/** Whether Mailjet may send from this address: the address itself, or its whole domain, is validated. */
export function senderValidated(senders: MailjetSender[], address: string): boolean {
  const email = address.trim().toLowerCase();
  const domain = email.split('@')[1];
  return senders.some((s) => s.active && (s.email.toLowerCase() === email || (domain && s.email.toLowerCase() === `*@${domain}`)));
}
