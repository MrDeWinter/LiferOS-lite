import type { CrmActivity, CrmCampaign, CrmFile, CrmNote, CrmNotification, CrmRecord, CrmSpace, CrmTask, CrmView } from '../../types/crm';

/**
 * Where CRM data is kept. Today: IndexedDB in this browser (localStorage's
 * ~5 MB cap is too small once email and attachments arrive). A Supabase
 * implementation of the same interface replaces it later, so nothing above
 * the store has to change.
 */
export interface CrmData {
  spaces: CrmSpace[];
  records: CrmRecord[];
  activities: CrmActivity[];
  notes: CrmNote[];
  tasks: CrmTask[];
  views: CrmView[];
  notifications: CrmNotification[];
  /** Attachments' details; their contents live in the blob store. */
  files: CrmFile[];
  /** Email campaigns (Mailjet), with what happened to each email. */
  campaigns: CrmCampaign[];
}

export type Collection = keyof CrmData;
export const COLLECTIONS: Collection[] = ['spaces', 'records', 'activities', 'notes', 'tasks', 'views', 'notifications', 'files', 'campaigns'];

export interface CrmBackend {
  /** False when the browser refuses storage (private mode, blocked site data): data then lives only until the tab closes. */
  readonly persistent: boolean;
  loadAll(): Promise<CrmData>;
  put<C extends Collection>(collection: C, items: CrmData[C]): Promise<void>;
  remove(collection: Collection, ids: string[]): Promise<void>;
  /** Attachment contents (kept apart, so loading the CRM never loads files). Online they're filed by space. */
  putBlob(file: BlobRef, blob: Blob): Promise<void>;
  getBlob(file: BlobRef): Promise<Blob | undefined>;
  removeBlobs(files: BlobRef[]): Promise<void>;
  /** Changes made elsewhere (other people, other devices), when the backend can tell. Returns a stop function. */
  subscribe?(onChange: (change: RemoteChange) => void): () => void;
}

export interface BlobRef {
  id: string;
  spaceId: string;
}

export type RemoteChange = { [C in Collection]: { collection: C; item: CrmData[C][number] } | { collection: C; deletedId: string } }[Collection];

const DB_NAME = 'liferos-crm';
const DB_VERSION = 4;
const BLOBS = 'blobs';

export const emptyData = (): CrmData => ({ spaces: [], records: [], activities: [], notes: [], tasks: [], views: [], notifications: [], files: [], campaigns: [] });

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
    // Additive upgrades only: stores that exist (and their data) are kept.
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of COLLECTIONS) {
        if (db.objectStoreNames.contains(name)) continue;
        const store = db.createObjectStore(name, { keyPath: 'id' });
        store.createIndex('spaceId', 'spaceId');
      }
      if (!db.objectStoreNames.contains(BLOBS)) db.createObjectStore(BLOBS);
    };
    req.onsuccess = () => {
      const db = req.result;
      // A newer LiferOS (another tab, or this one after an update) needs the database: give it way.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('The CRM database is open in an older LiferOS tab — close it and reload.'));
  });
}

/** This tab, so what it tells the others doesn't come back to it. */
const TAB = Math.random().toString(36).slice(2);

type TabMessage = { tab: string; collection: Collection } & ({ items: { id: string }[] } | { deletedIds: string[] });

/**
 * The CRM in this browser, shared by every LiferOS tab: each change is told to
 * the other tabs as soon as it's saved (BroadcastChannel), so they show it at
 * once, as the online CRM does with live changes. Without it, a tab showed only
 * what was there when it opened (and background work done by another tab, like
 * putting new WhatsApp messages on a timeline, showed only after a reload).
 */
class IndexedDbBackend implements CrmBackend {
  readonly persistent = true;
  private readonly tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('liferos-crm');
  constructor(private readonly db: IDBDatabase) {}

  private tell(message: TabMessage) {
    try {
      this.tabs?.postMessage(message);
    } catch {
      // The other tabs catch up when they reload.
    }
  }

  subscribe(onChange: (change: RemoteChange) => void): () => void {
    const tabs = this.tabs;
    if (!tabs) return () => undefined;
    const listener = (event: MessageEvent<TabMessage>) => {
      const message = event.data;
      if (!message || message.tab === TAB || !COLLECTIONS.includes(message.collection)) return;
      if ('items' in message) for (const item of message.items) onChange({ collection: message.collection, item } as RemoteChange);
      else for (const id of message.deletedIds) onChange({ collection: message.collection, deletedId: id } as RemoteChange);
    };
    tabs.addEventListener('message', listener);
    return () => tabs.removeEventListener('message', listener);
  }

  async loadAll(): Promise<CrmData> {
    const tx = this.db.transaction(COLLECTIONS, 'readonly');
    const lists = await Promise.all(COLLECTIONS.map((name) => request(tx.objectStore(name).getAll())));
    const data = emptyData();
    COLLECTIONS.forEach((name, i) => ((data as unknown as Record<Collection, unknown[]>)[name] = lists[i]));
    return data;
  }

  async put<C extends Collection>(collection: C, items: CrmData[C]) {
    if (items.length === 0) return;
    const tx = this.db.transaction(collection, 'readwrite');
    const store = tx.objectStore(collection);
    (items as { id: string }[]).forEach((item) => store.put(item));
    await done(tx);
    this.tell({ tab: TAB, collection, items: items as { id: string }[] });
  }

  async remove(collection: Collection, ids: string[]) {
    if (ids.length === 0) return;
    const tx = this.db.transaction(collection, 'readwrite');
    const store = tx.objectStore(collection);
    ids.forEach((id) => store.delete(id));
    await done(tx);
    this.tell({ tab: TAB, collection, deletedIds: ids });
  }

  async putBlob(file: BlobRef, blob: Blob) {
    const tx = this.db.transaction(BLOBS, 'readwrite');
    tx.objectStore(BLOBS).put(blob, file.id);
    await done(tx);
  }

  async getBlob(file: BlobRef) {
    return (await request(this.db.transaction(BLOBS, 'readonly').objectStore(BLOBS).get(file.id))) as Blob | undefined;
  }

  async removeBlobs(files: BlobRef[]) {
    if (files.length === 0) return;
    const tx = this.db.transaction(BLOBS, 'readwrite');
    files.forEach((f) => tx.objectStore(BLOBS).delete(f.id));
    await done(tx);
  }
}

/** Keeps data for this tab only — used when the browser won't give LiferOS storage. */
class MemoryBackend implements CrmBackend {
  readonly persistent = false;
  private blobs = new Map<string, Blob>();
  async loadAll() {
    return emptyData();
  }
  async put() {}
  async remove() {}
  async putBlob(file: BlobRef, blob: Blob) {
    this.blobs.set(file.id, blob);
  }
  async getBlob(file: BlobRef) {
    return this.blobs.get(file.id);
  }
  async removeBlobs(files: BlobRef[]) {
    files.forEach((f) => this.blobs.delete(f.id));
  }
}

export async function openCrmBackend(): Promise<CrmBackend> {
  try {
    if (typeof indexedDB === 'undefined') throw new Error('IndexedDB unavailable');
    return new IndexedDbBackend(await openDatabase());
  } catch (error) {
    console.warn('[crm] storage unavailable, keeping CRM data for this tab only:', error);
    return new MemoryBackend();
  }
}
