/**
 * Keeping a person's keys the same on every device (vault/store.ts), worked out without any I/O so it can be tested:
 * what this device has, what the account has, and what both had at the last sync (as fingerprints, so no second copy
 * of a secret is kept) give what to write here and what to send.
 *
 * Each item is one entry ({ value, at }). Changed only here: sent. Changed only in the account: taken here. Changed in
 * both: the newer change wins, and lists of accounts are joined by id (two devices each adding a mailbox keep both).
 * A device that has never synced lets the account win a clash, but still joins its own mailboxes in and sends what the
 * account doesn't have. Taking something out is an entry too (value null), so it leaves every device.
 */

export interface VaultEntry {
  /** The item as this device stores it (localStorage's text), or null when it was taken out. */
  value: string | null;
  /** When it changed (ISO). */
  at: string;
}
export type VaultEntries = Record<string, VaultEntry>;

/** How clashing copies are put together: by id for lists of accounts, or the newer whole. */
export type MergeKind = 'accounts' | 'list' | 'whole';

export interface SyncBase {
  vaultId: string;
  /** Each item's fingerprint at the last sync. */
  prints: Record<string, string>;
  /** When a change here was first seen, until it's sent. */
  dirty: Record<string, string>;
}

export interface SyncInput {
  names: { name: string; merge: MergeKind }[];
  local: Record<string, string | null>;
  localPrints: Record<string, string>;
  remote: VaultEntries | null;
  remotePrints: Record<string, string>;
  /** Null on a device that has never synced with this vault. */
  base: SyncBase | null;
  now: string;
}

export interface SyncPlan {
  /** Items to write on this device. */
  toLocal: Record<string, string | null>;
  /** The account's entries after this sync. */
  entries: VaultEntries;
  /** Whether they differ from what the account has (so they're sent). */
  send: boolean;
  /** Each item's value on both sides once this is done (its fingerprint becomes the new base). */
  final: Record<string, string | null>;
}

const parse = (text: string | null): unknown => {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const idOf = (x: unknown) => (x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string' ? (x as { id: string }).id : null);

/** The winner's items, then the loser's whose ids the winner doesn't have. */
function joinById(winner: unknown[], loser: unknown[]): unknown[] {
  const seen = new Set(winner.map(idOf).filter((id): id is string => id !== null));
  return [...winner, ...loser.filter((x) => {
    const id = idOf(x);
    return id !== null && !seen.has(id);
  })];
}

/** Two clashing copies put together, the winner first. */
export function joined(kind: MergeKind, winner: string | null, loser: string | null): string | null {
  if (kind === 'whole' || winner === null || loser === null) return winner;
  const w = parse(winner);
  const l = parse(loser);
  if (kind === 'list') return Array.isArray(w) && Array.isArray(l) ? JSON.stringify(joinById(w, l)) : winner;
  const wa = w && typeof w === 'object' ? (w as { accounts?: unknown }).accounts : undefined;
  const la = l && typeof l === 'object' ? (l as { accounts?: unknown }).accounts : undefined;
  if (!Array.isArray(wa) || !Array.isArray(la)) return winner;
  return JSON.stringify({ ...(w as object), accounts: joinById(wa, la) });
}

export function planSync(input: SyncInput): SyncPlan {
  const { names, local, localPrints, remote, remotePrints, base, now } = input;
  const toLocal: Record<string, string | null> = {};
  const entries: VaultEntries = { ...(remote ?? {}) };
  const final: Record<string, string | null> = {};
  let send = remote === null;
  for (const { name, merge } of names) {
    const mine = local[name] ?? null;
    const lp = localPrints[name] ?? 'none';
    const theirs = remote?.[name];
    const b = base?.prints[name];
    if (!theirs) {
      // The account has never had it: sent if there's something here.
      if (mine !== null) {
        entries[name] = { value: mine, at: base?.dirty[name] ?? now };
        send = true;
      }
      final[name] = mine;
      continue;
    }
    const rp = remotePrints[name] ?? 'none';
    if (lp === rp) {
      final[name] = mine;
      continue;
    }
    const changedHere = b === undefined ? mine !== null : lp !== b;
    const changedThere = b === undefined ? true : rp !== b;
    if (changedHere && !changedThere) {
      entries[name] = { value: mine, at: base?.dirty[name] ?? now };
      send = true;
      final[name] = mine;
    } else if (!changedHere && changedThere) {
      toLocal[name] = theirs.value;
      final[name] = theirs.value;
    } else {
      // Both changed. Never synced here: the account wins, this device's accounts joined in.
      const hereAt = b === undefined ? '' : (base?.dirty[name] ?? now);
      const hereWins = hereAt > theirs.at;
      const value = hereWins ? joined(merge, mine, theirs.value) : joined(merge, theirs.value, mine);
      if (value !== mine) toLocal[name] = value;
      if (value !== theirs.value) {
        entries[name] = { value, at: now };
        send = true;
      }
      final[name] = value;
    }
  }
  return { toLocal, entries, send, final };
}
