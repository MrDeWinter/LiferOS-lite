import type { PersonId } from '../../types';
import { isWebEdition } from '../edition';
import { connectGoogle, googleCall, googleOf, GoogleProblem } from './account';

/**
 * Google Docs and Sheets in the Workspace (File → Import from Google / Export to Google), through the person's own
 * Google sign-in (Settings → Calendar → Google) and LiferOS's Google relay. A Doc comes in as the Word file Google
 * makes of it, and a page goes out as a Word file that Google Drive turns into a Doc, so text, formatting, tables,
 * pictures and comments travel both ways; a Sheet comes and goes as an Excel file. Nothing is kept by the relay, and
 * LiferOS only ever reads the files the person picks.
 */

export type GoogleKind = 'document' | 'spreadsheet';

export interface GoogleFile {
  id: string;
  name: string;
  /** A real Google Doc or Sheet (else a Word or Excel file kept in Drive). */
  google: boolean;
  modifiedAt: string;
  url: string;
  owner: string;
}

/** On the website a file travels through a Netlify function, which answers about 6 MB at most. */
const MAX_BYTES = isWebEdition ? 4 * 1024 * 1024 : 15 * 1024 * 1024;
export const GOOGLE_MAX_MB = Math.round(MAX_BYTES / 1024 / 1024);

export type GoogleDocsState = 'no-app' | 'not-connected' | 'needs-docs' | 'needs-sign-in' | 'ready';

/** How far the person is from using Google Docs here. */
export function googleDocsState(personId: PersonId): GoogleDocsState {
  const g = googleOf(personId);
  if (!g.app?.clientId) return 'no-app';
  if (!g.account) return 'not-connected';
  if (g.account.needsSignIn) return 'needs-sign-in';
  if (!g.account.drive) return 'needs-docs';
  return 'ready';
}

/** Asks Google to allow Docs and Sheets for LiferOS (the person's own Google app, already set up). */
export async function allowGoogleDocs(personId: PersonId, signal: AbortSignal) {
  const app = googleOf(personId).app;
  if (!app?.clientId) throw new GoogleProblem('Set up your Google app first, in Settings → Calendar → Google.');
  const had = googleOf(personId).account;
  const account = await connectGoogle(personId, app, signal, { drive: true, calendar: had ? had.calendar : false });
  if (!account.drive) throw new GoogleProblem('Google didn’t allow Docs and Sheets. Tick both Google Drive boxes when Google asks, and check that your Google app has the Drive scopes on its consent screen.');
  return account;
}

/** A Docs or Sheets link (or a bare id), as the file's id. */
export function googleFileIdFrom(text: string): string | null {
  const t = text.trim();
  const m = t.match(/\/(?:document|spreadsheets|file)\/d\/([A-Za-z0-9_-]{10,})/) ?? t.match(/[?&]id=([A-Za-z0-9_-]{10,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(t) ? t : null;
}

export async function listGoogleFiles(personId: PersonId, kind: GoogleKind, query = ''): Promise<GoogleFile[]> {
  const got = await googleCall<{ files: GoogleFile[] }>(personId, 'drive-files', { kind, query });
  return got.files;
}

const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** A Doc as a Word file (a Sheet as an Excel file), to open as a page. */
export async function readGoogleFile(personId: PersonId, fileId: string, kind: GoogleKind): Promise<{ name: string; data: ArrayBuffer; url: string }> {
  const got = await googleCall<{ name: string; data: string; url: string }>(personId, 'drive-read', { fileId, kind, maxBytes: MAX_BYTES });
  return { name: got.name, data: fromBase64(got.data), url: got.url };
}

/** A page's Word (or Excel) file into Google Drive as a Doc (or Sheet); `fileId` updates the copy made before. */
export async function writeGoogleFile(personId: PersonId, file: { kind: GoogleKind; name: string; blob: Blob; fileId?: string }): Promise<{ id: string; url: string; updated: boolean }> {
  if (file.blob.size > MAX_BYTES) throw new GoogleProblem(`The page is more than ${GOOGLE_MAX_MB} MB as a file (its pictures, mostly), too big to send to Google from here. Download it as Word and upload that to Google Drive instead.`, 'rejected');
  return googleCall<{ id: string; url: string; updated: boolean }>(personId, 'drive-write', { kind: file.kind, name: file.name, data: await toBase64(file.blob), fileId: file.fileId });
}
