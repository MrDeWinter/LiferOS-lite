import type { FolderRole, MailAccount } from './types';
import { listFolders } from './relay';

/**
 * Where emails are in a mailbox (folder and uid), remembered by Message-ID on
 * this device, so an email opened from the CRM opens straight away instead of
 * being searched for first. A hint only: it's checked against the email that
 * comes back, and a wrong one (moved, deleted) falls back to searching.
 */

const KEY = 'liferos.mail.whereabouts.v1';
const KEEP = 2000;
type Where = { folder: string; uid: number };
let known: Map<string, Where> | null = null;
let saveTimer: number | null = null;

const bare = (id: string) => id.trim().replace(/^<|>$/g, '').toLowerCase();

function load(): Map<string, Where> {
  if (!known) {
    try {
      known = new Map(Object.entries(JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, Where>));
    } catch {
      known = new Map();
    }
  }
  return known;
}

function save() {
  if (saveTimer !== null) return;
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    try {
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(load())));
    } catch {
      // storage full or blocked: it's only a hint
    }
  }, 1000);
}

export function rememberWhere(accountId: string, messageId: string, folder: string, uid: number): void {
  if (!messageId.trim()) return;
  const map = load();
  const key = `${accountId}|${bare(messageId)}`;
  map.delete(key);
  map.set(key, { folder, uid });
  while (map.size > KEEP) map.delete(map.keys().next().value!);
  save();
}

export function whereIs(accountId: string, messageId: string): Where | undefined {
  return load().get(`${accountId}|${bare(messageId)}`);
}

/** The mailbox's special folders (Inbox, Sent, Archive, Junk…), looked up once per session. */
const roles = new Map<string, Promise<Partial<Record<NonNullable<FolderRole>, string>>>>();
export function folderRoles(account: MailAccount): Promise<Partial<Record<NonNullable<FolderRole>, string>>> {
  let got = roles.get(account.id);
  if (!got) {
    got = listFolders(account).then(({ folders }) => {
      const found: Partial<Record<NonNullable<FolderRole>, string>> = {};
      for (const f of folders) if (f.role && !found[f.role]) found[f.role] = f.path;
      return found;
    });
    got.catch(() => roles.delete(account.id));
    roles.set(account.id, got);
  }
  return got;
}
