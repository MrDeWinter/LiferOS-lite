import DOMPurify from 'dompurify';
import { dateLocale } from '../region';
import type { MailAddress, MailFolder, MailMessage } from './types';

/**
 * How Mail shows things: folder names, dates, people, and — most important —
 * other people's email. An email is cleaned (DOMPurify) and drawn in a sealed
 * frame where nothing in it can run; pictures from the web stay blocked until
 * you choose to show them, so a sender can't see when you opened it.
 */

const ROLE_LABELS: Record<string, string> = { inbox: 'Inbox', sent: 'Sent', drafts: 'Drafts', archive: 'Archive', junk: 'Junk', trash: 'Trash', all: 'All Mail', flagged: 'Starred' };
const ROLE_ORDER = ['inbox', 'flagged', 'drafts', 'sent', 'archive', 'all', 'junk', 'trash'];

export const folderLabel = (folder: Pick<MailFolder, 'role' | 'name'>) => (folder.role ? ROLE_LABELS[folder.role] : folder.name);

/** Inbox first, then the usual folders in the usual order, then the person's own folders A–Z. */
export function sortFolders(folders: MailFolder[]): MailFolder[] {
  const rank = (f: MailFolder) => (f.role ? ROLE_ORDER.indexOf(f.role) : ROLE_ORDER.length);
  return [...folders].filter((f) => f.selectable).sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path));
}

/** Today: the time. This year: the day. Older: the full date. */
export function mailDate(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const locale = dateLocale();
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (date.getFullYear() === now.getFullYear()) return date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
}

export const fullMailDate = (iso: string) => new Date(iso).toLocaleString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Addresses that send automatically (no person to answer or to add to a CRM). */
export const AUTOMATED_ADDRESS = /^(no-?reply|do-?not-?reply|notifications?|mailer-daemon|postmaster|bounces?)([@+._-])/i;

export const personName = (a: MailAddress | null | undefined) => (a ? a.name || a.address : 'Unknown sender');

export const addressLine = (list: MailAddress[]) => list.map((a) => (a.name ? `${a.name} <${a.address}>` : a.address)).join(', ');

export function initialsFor(a: MailAddress | null | undefined): string {
  const source = a?.name || a?.address?.split('@')[0] || '?';
  return source.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Reads addresses typed into a To/Cc field ("Ann <ann@x.com>, bob@y.com"). */
export function parseAddresses(value: string): { valid: MailAddress[]; invalid: string[] } {
  const valid: MailAddress[] = [];
  const invalid: string[] = [];
  for (const piece of value.split(/[,;\n]/).map((p) => p.trim()).filter(Boolean)) {
    const m = /^(?:"?([^"<]*?)"?\s*)?<([^<>\s]+@[^<>\s]+\.[^<>\s]+)>$/.exec(piece) || /^()([^<>\s]+@[^<>\s]+\.[^<>\s]+)$/.exec(piece);
    if (m) valid.push({ name: (m[1] || '').trim(), address: m[2]!.toLowerCase() });
    else invalid.push(piece);
  }
  return { valid, invalid };
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Text made safe to put in HTML. */
export const escapeHtmlText = escapeHtml;

/** A plain-text email as HTML: escaped, links clickable, line breaks kept. */
export function textToHtml(text: string): string {
  return escapeHtml(text)
    .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, '<a href="$1">$1</a>')
    .replace(/\r?\n/g, '<br>');
}

/** What an HTML email says, as plain text (for the plain part of what's sent). */
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  doc.querySelectorAll('p, div, li, blockquote, h1, h2, h3, tr').forEach((el) => el.append('\n'));
  doc.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href') ?? '';
    if (/^https?:/.test(href) && a.textContent?.trim() !== href) a.append(` (${href})`);
  });
  return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
}

const FORBID_TAGS = ['script', 'form', 'input', 'button', 'select', 'textarea', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'base', 'link', 'meta'];

/** An invisible picture, standing in for one from the web until the person shows pictures. */
const BLANK_PICTURE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/**
 * An email's HTML with anything that could act removed, and links set to open
 * in a new tab. With `hidePictures`, pictures from the web aren't even asked
 * for (the frame's rules would block them anyway; this keeps them from trying).
 */
export function cleanEmailHtml(html: string, options: { hidePictures?: boolean } = {}): string {
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
    if (options.hidePictures && node.tagName === 'IMG' && /^\s*(https?:)?\/\//i.test(node.getAttribute('src') ?? '')) {
      node.setAttribute('src', BLANK_PICTURE);
    }
  });
  try {
    return DOMPurify.sanitize(html, { FORBID_TAGS, FORBID_ATTR: ['srcset', 'ping', 'formaction', 'action'], WHOLE_DOCUMENT: false, ADD_ATTR: ['target'] });
  } finally {
    DOMPurify.removeHook('afterSanitizeAttributes');
  }
}

/** Whether an email loads pictures from the web (hidden until the person allows it). */
export const hasRemotePictures = (html: string) => /<img[^>]+src\s*=\s*["']?\s*(https?:)?\/\//i.test(html) || /url\(\s*["']?\s*(https?:)?\/\//i.test(html);

/** The document drawn in the email's sealed frame. */
export function emailDocument(message: Pick<MailMessage, 'html' | 'text'>, options: { showPictures: boolean; dark: boolean }): string {
  const pictures = options.showPictures ? 'data: https: http:' : 'data:';
  const csp = `default-src 'none'; img-src ${pictures}; style-src 'unsafe-inline'; font-src data:; media-src data:`;
  // HTML email is designed for a light page; plain text follows the look LiferOS is in.
  const plain = !message.html;
  const colors = plain && options.dark ? 'color:#e5e5ea;background:#1c1c1e' : 'color:#1d1d1f;background:#ffffff';
  const body = plain ? `<div class="plain">${textToHtml(message.text ?? '')}</div>` : cleanEmailHtml(message.html ?? '', { hidePictures: !options.showPictures });
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>
html,body{margin:0}
body{padding:18px 20px;font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;${colors};overflow-wrap:anywhere}
img{max-width:100%;height:auto}
table{max-width:100%}
blockquote{margin:0.6em 0 0.6em 0.4em;padding-left:0.9em;border-left:2px solid rgba(128,128,128,.45);color:inherit;opacity:.85}
pre{white-space:pre-wrap}
.plain{white-space:normal}
a{color:${plain && options.dark ? '#64d2ff' : '#0066cc'}}
</style></head><body>${body}</body></html>`;
}

/** The original under a reply or forward. */
export function quotedOriginal(message: MailMessage, kind: 'reply' | 'forward'): string {
  const original = message.html ? cleanEmailHtml(message.html) : textToHtml(message.text ?? '');
  if (kind === 'forward') {
    const lines = [
      `From: ${escapeHtml(addressLine(message.from ? [message.from] : []))}`,
      `Date: ${escapeHtml(fullMailDate(message.date))}`,
      `Subject: ${escapeHtml(message.subject)}`,
      `To: ${escapeHtml(addressLine(message.to))}`,
    ];
    return `<p></p><p>---------- Forwarded message ----------<br>${lines.join('<br>')}</p>${original}`;
  }
  return `<p></p><p>On ${escapeHtml(fullMailDate(message.date))}, ${escapeHtml(personName(message.from))} wrote:</p><blockquote>${original}</blockquote>`;
}

/** "Re: …" / "Fwd: …" without piling them up. */
export function replySubject(subject: string, kind: 'reply' | 'forward'): string {
  const bare = subject.replace(/^((re|fwd?|aw|wg|sv|vs)\s*:\s*)+/i, '');
  return `${kind === 'reply' ? 'Re' : 'Fwd'}: ${bare}`;
}

/** The mailbox's signature under what's written (an empty line when there's none). */
export const signatureHtml = (signature: string) => (signature.trim() ? `<p></p><p>-- <br>${signature.trim().split(/\r?\n/).map(escapeHtml).join('<br>')}</p>` : '<p></p>');

const notMe = (me: string) => (a: MailAddress) => a.address.toLowerCase() !== me.toLowerCase();

/** Who a reply (to the sender, or to all) or a forward goes to, and its subject, from the email answered. */
export function replyStart(original: MailMessage, kind: 'reply' | 'replyAll' | 'forward', me: string): { to: MailAddress[]; cc: MailAddress[]; subject: string } {
  if (kind === 'forward') return { to: [], cc: [], subject: replySubject(original.subject, 'forward') };
  const sender = original.replyTo.length ? original.replyTo : original.from ? [original.from] : [];
  if (kind === 'reply') return { to: sender, cc: [], subject: replySubject(original.subject, 'reply') };
  const to = [...sender, ...original.to].filter(notMe(me));
  const seen = new Set<string>();
  const unique = (list: MailAddress[]) => list.filter((a) => !seen.has(a.address) && seen.add(a.address));
  return { to: unique(to), cc: unique(original.cc.filter(notMe(me))), subject: replySubject(original.subject, 'reply') };
}

/** A file's bytes as base64, the way emails carry them. */
export const bytesToBase64 = (bytes: Uint8Array) => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};
