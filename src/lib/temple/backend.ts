import {
  cleanCard,
  cleanDay,
  cleanItem,
  cleanJournalDay,
  cleanTotals,
  NEW_TOTALS,
  type JournalDay,
  type TempleCard,
  type TempleDay,
  type TempleEntry,
  type TempleItem,
  type TempleTotals,
} from './record';

/**
 * Where a person's Temple is kept: IndexedDB in this browser, or Supabase
 * online (supabaseBackend.ts), behind one interface. Days merge entry by
 * entry (an entry already there stays, unless it's one that's replaced
 * through the day), so two windows or devices never overwrite each other.
 */

export interface DayChange {
  day: string;
  /** Entries added; one already there under the same key stays as it was. */
  add?: Record<string, TempleEntry>;
  /** Entries set, replacing any there (words written, counted up through the day). */
  replace?: Record<string, TempleEntry>;
  /** Keys taken out (a habit unticked). */
  remove?: string[];
}

export interface TempleData {
  days: TempleDay[];
  items: TempleItem[];
  totals: TempleTotals;
  /** Journal days from `journalFrom` on (older ones are read when opened). */
  journal: JournalDay[];
  cards: TempleCard[];
}

export type TempleChange =
  | { type: 'day'; day: TempleDay }
  | { type: 'day-removed'; day: string }
  | { type: 'item'; item: TempleItem }
  | { type: 'item-removed'; id: string }
  | { type: 'totals'; totals: TempleTotals }
  | { type: 'journal'; day: JournalDay }
  | { type: 'card'; card: TempleCard }
  | { type: 'card-removed'; id: string };

export interface TempleBackend {
  readonly persistent: boolean;
  /** Everything, with the journal's days from `journalFrom` (YYYY-MM-DD) on. */
  load(personId: string, journalFrom: string): Promise<TempleData>;
  /** Merges a change into its day and answers the day as saved. */
  record(personId: string, change: DayChange): Promise<TempleDay>;
  putItem(personId: string, item: TempleItem): Promise<void>;
  removeItem(personId: string, id: string): Promise<void>;
  /** Saves the totals only while they're still at `expected` (no other device folded first); answers whether it did. */
  saveTotals(personId: string, totals: TempleTotals, expected: number): Promise<boolean>;
  removeDays(personId: string, days: string[]): Promise<void>;
  saveJournal(personId: string, day: JournalDay): Promise<void>;
  /** One journal day (an older one, opened). */
  loadJournalDay(personId: string, day: string): Promise<JournalDay | null>;
  putCards(personId: string, cards: TempleCard[]): Promise<void>;
  removeCards(personId: string, ids: string[]): Promise<void>;
  /** Changes made in other windows or on other devices. */
  subscribe?(personId: string, onChange: (change: TempleChange) => void): () => void;
}

/** The merge both stores make: added entries never replace, replaced ones always do, removed ones go. */
export function mergeDay(entries: Record<string, TempleEntry>, change: DayChange): Record<string, TempleEntry> {
  const out = { ...(change.add ?? {}), ...entries, ...(change.replace ?? {}) };
  for (const key of change.remove ?? []) delete out[key];
  return out;
}

// ---- This browser -----------------------------------------------------------------------

const DB_NAME = 'liferos-temple';
const DB_VERSION = 2;

interface DayRow {
  key: string;
  personId: string;
  day: string;
  entries: Record<string, TempleEntry>;
}
interface ItemRow {
  key: string;
  personId: string;
  item: TempleItem;
}
interface TotalsRow {
  personId: string;
  totals: TempleTotals;
}
interface JournalRow {
  key: string;
  personId: string;
  day: string;
  journal: JournalDay;
}
interface CardRow {
  key: string;
  personId: string;
  card: TempleCard;
}

const rowKey = (personId: string, id: string) => `${personId}|${id}`;

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('days')) db.createObjectStore('days', { keyPath: 'key' }).createIndex('personId', 'personId');
      if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'key' }).createIndex('personId', 'personId');
      if (!db.objectStoreNames.contains('totals')) db.createObjectStore('totals', { keyPath: 'personId' });
      // Version 2: the journal and flashcards (added; what's there stays).
      if (!db.objectStoreNames.contains('journal')) db.createObjectStore('journal', { keyPath: 'key' }).createIndex('personId', 'personId');
      if (!db.objectStoreNames.contains('cards')) db.createObjectStore('cards', { keyPath: 'key' }).createIndex('personId', 'personId');
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('The Temple’s storage is open in an older LiferOS tab. Close it and reload.'));
  });
}

/** This tab, so what it tells the others doesn't come back to it. */
const TAB = Math.random().toString(36).slice(2);
type TabMessage = { tab: string; personId: string; change: TempleChange };

/** The Temple in this browser, shared by every LiferOS tab (each change is told to the others at once). */
class IndexedDbBackend implements TempleBackend {
  readonly persistent = true;
  private readonly tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('liferos-temple');
  constructor(private readonly db: IDBDatabase) {}

  private tell(personId: string, change: TempleChange) {
    try {
      this.tabs?.postMessage({ tab: TAB, personId, change } satisfies TabMessage);
    } catch {
      // The other tabs catch up when they reload.
    }
  }

  subscribe(personId: string, onChange: (change: TempleChange) => void): () => void {
    const tabs = this.tabs;
    if (!tabs) return () => undefined;
    const listener = (event: MessageEvent<TabMessage>) => {
      const message = event.data;
      if (!message || message.tab === TAB || message.personId !== personId) return;
      onChange(message.change);
    };
    tabs.addEventListener('message', listener);
    return () => tabs.removeEventListener('message', listener);
  }

  async load(personId: string, journalFrom: string): Promise<TempleData> {
    const tx = this.db.transaction(['days', 'items', 'totals', 'journal', 'cards'], 'readonly');
    const [days, items, totals, journal, cards] = await Promise.all([
      request(tx.objectStore('days').index('personId').getAll(personId)) as Promise<DayRow[]>,
      request(tx.objectStore('items').index('personId').getAll(personId)) as Promise<ItemRow[]>,
      request(tx.objectStore('totals').get(personId)) as Promise<TotalsRow | undefined>,
      request(tx.objectStore('journal').index('personId').getAll(personId)) as Promise<JournalRow[]>,
      request(tx.objectStore('cards').index('personId').getAll(personId)) as Promise<CardRow[]>,
    ]);
    return {
      days: days.map((r) => cleanDay(r.day, r.entries)),
      items: items.map((r) => cleanItem(r.item)).filter((i): i is TempleItem => i !== null),
      totals: totals ? cleanTotals(totals.totals) : NEW_TOTALS,
      journal: journal.filter((r) => r.day >= journalFrom).map((r) => cleanJournalDay(r.day, r.journal)),
      cards: cards.map((r) => cleanCard(r.card)).filter((c): c is TempleCard => c !== null),
    };
  }

  async record(personId: string, change: DayChange): Promise<TempleDay> {
    const tx = this.db.transaction('days', 'readwrite');
    const store = tx.objectStore('days');
    const key = rowKey(personId, change.day);
    const existing = (await request(store.get(key))) as DayRow | undefined;
    const row: DayRow = { key, personId, day: change.day, entries: mergeDay(existing?.entries ?? {}, change) };
    store.put(row);
    await done(tx);
    const day = cleanDay(row.day, row.entries);
    this.tell(personId, { type: 'day', day });
    return day;
  }

  async putItem(personId: string, item: TempleItem) {
    const tx = this.db.transaction('items', 'readwrite');
    tx.objectStore('items').put({ key: rowKey(personId, item.id), personId, item } satisfies ItemRow);
    await done(tx);
    this.tell(personId, { type: 'item', item });
  }

  async removeItem(personId: string, id: string) {
    const tx = this.db.transaction('items', 'readwrite');
    tx.objectStore('items').delete(rowKey(personId, id));
    await done(tx);
    this.tell(personId, { type: 'item-removed', id });
  }

  async saveTotals(personId: string, totals: TempleTotals, expected: number): Promise<boolean> {
    const tx = this.db.transaction('totals', 'readwrite');
    const store = tx.objectStore('totals');
    const existing = (await request(store.get(personId))) as TotalsRow | undefined;
    if ((existing ? cleanTotals(existing.totals).version : 0) !== expected) {
      tx.abort();
      return false;
    }
    store.put({ personId, totals } satisfies TotalsRow);
    await done(tx);
    this.tell(personId, { type: 'totals', totals });
    return true;
  }

  async removeDays(personId: string, days: string[]) {
    if (!days.length) return;
    const tx = this.db.transaction('days', 'readwrite');
    for (const day of days) tx.objectStore('days').delete(rowKey(personId, day));
    await done(tx);
    for (const day of days) this.tell(personId, { type: 'day-removed', day });
  }

  async saveJournal(personId: string, journal: JournalDay) {
    const tx = this.db.transaction('journal', 'readwrite');
    tx.objectStore('journal').put({ key: rowKey(personId, journal.day), personId, day: journal.day, journal } satisfies JournalRow);
    await done(tx);
    this.tell(personId, { type: 'journal', day: journal });
  }

  async loadJournalDay(personId: string, day: string) {
    const row = (await request(this.db.transaction('journal', 'readonly').objectStore('journal').get(rowKey(personId, day)))) as JournalRow | undefined;
    return row ? cleanJournalDay(row.day, row.journal) : null;
  }

  async putCards(personId: string, cards: TempleCard[]) {
    if (!cards.length) return;
    const tx = this.db.transaction('cards', 'readwrite');
    for (const card of cards) tx.objectStore('cards').put({ key: rowKey(personId, card.id), personId, card } satisfies CardRow);
    await done(tx);
    for (const card of cards) this.tell(personId, { type: 'card', card });
  }

  async removeCards(personId: string, ids: string[]) {
    if (!ids.length) return;
    const tx = this.db.transaction('cards', 'readwrite');
    for (const id of ids) tx.objectStore('cards').delete(rowKey(personId, id));
    await done(tx);
    for (const id of ids) this.tell(personId, { type: 'card-removed', id });
  }
}

/** For this tab only, when the browser won't give LiferOS storage. */
class MemoryBackend implements TempleBackend {
  readonly persistent = false;
  private days = new Map<string, TempleDay>();
  private totals: TempleTotals = NEW_TOTALS;
  async load(): Promise<TempleData> {
    return { days: [], items: [], totals: NEW_TOTALS, journal: [], cards: [] };
  }
  async record(_personId: string, change: DayChange): Promise<TempleDay> {
    const day = { day: change.day, entries: mergeDay(this.days.get(change.day)?.entries ?? {}, change) };
    this.days.set(change.day, day);
    return day;
  }
  async putItem() {}
  async removeItem() {}
  async saveTotals(_personId: string, totals: TempleTotals, expected: number) {
    if (this.totals.version !== expected) return false;
    this.totals = totals;
    return true;
  }
  async removeDays(_personId: string, days: string[]) {
    for (const day of days) this.days.delete(day);
  }
  async saveJournal() {}
  async loadJournalDay() {
    return null;
  }
  async putCards() {}
  async removeCards() {}
}

let local: Promise<TempleBackend> | null = null;

/** The Temple in this browser (one connection for the whole tab). */
export function localTempleBackend(): Promise<TempleBackend> {
  local ??= (async () => {
    try {
      if (typeof indexedDB === 'undefined') throw new Error('IndexedDB unavailable');
      return new IndexedDbBackend(await openDatabase());
    } catch (error) {
      console.warn('[temple] storage unavailable, keeping the Temple for this tab only:', error);
      return new MemoryBackend();
    }
  })();
  return local;
}
