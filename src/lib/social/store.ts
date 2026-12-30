import { useEffect, useSyncExternalStore } from 'react';
import type { PersonId } from '../../types';
import { PROVIDERS } from './providers';
import { isVariableName } from './variables';
import type { AudiencePoint, HashtagGroup, PostingSlot, PostStats, SocialAccount, SocialDevice, SocialMedia, SocialPost, SocialPrefs, SocialTag, SocialTemplate, SocialVariable } from './types';

/**
 * Where Social keeps things. Posts, tags and pictures are in this browser's IndexedDB (a post's pictures are too big
 * for localStorage), one database per person. The accounts and the sign-ins they carry stay on this device in
 * localStorage, like mailboxes: they never go online and no agent is ever shown one. Windows of one browser follow
 * each other through a BroadcastChannel. (An online copy for the website and phones comes in the next stage.)
 */

const newId = (prefix: string) =>
  `${prefix}-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`}`;

// ---- Accounts and choices (this device) -----------------------------------------------------------------

const deviceKey = (personId: PersonId) => `liferos.social.v1.${personId}`;
const DEVICE_EVENT = 'liferos:social-device';
const EMPTY_DEVICE: SocialDevice = { accounts: [], prefs: { defaultAccountIds: [], variables: [], slots: [] } };
const deviceCache = new Map<string, SocialDevice>();

/** Choices as stored, with anything missing or damaged made safe (older copies have no variables or slots). */
function cleanPrefs(stored: Partial<SocialPrefs> | undefined): SocialPrefs {
  const variables = (Array.isArray(stored?.variables) ? stored!.variables : []).filter((v): v is SocialVariable => Boolean(v) && typeof v.name === 'string' && typeof v.value === 'string' && isVariableName(v.name));
  const slots = (Array.isArray(stored?.slots) ? stored!.slots : []).filter((x): x is PostingSlot => Boolean(x) && typeof x.id === 'string' && Number.isInteger(x.day) && x.day >= 0 && x.day <= 6 && /^\d{2}:\d{2}$/.test(x.time));
  return { defaultAccountIds: Array.isArray(stored?.defaultAccountIds) ? stored!.defaultAccountIds : [], variables, slots };
}

function readDevice(personId: PersonId): SocialDevice {
  const hit = deviceCache.get(personId);
  if (hit) return hit;
  let device: SocialDevice = EMPTY_DEVICE;
  try {
    const raw = localStorage.getItem(deviceKey(personId));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SocialDevice>;
      device = {
        accounts: (Array.isArray(parsed.accounts) ? parsed.accounts : []).filter((a) => a && PROVIDERS[a.provider] && typeof a.id === 'string').map((a) => ({ ...a, secret: a.secret ?? {} })),
        prefs: cleanPrefs(parsed.prefs),
      };
    }
  } catch {
    device = EMPTY_DEVICE;
  }
  deviceCache.set(personId, device);
  return device;
}

function writeDevice(personId: PersonId, next: SocialDevice) {
  deviceCache.set(personId, next);
  try {
    localStorage.setItem(deviceKey(personId), JSON.stringify(next));
  } catch {
    // storage blocked: the accounts last until the page is closed
  }
  window.dispatchEvent(new Event(DEVICE_EVENT));
}

function subscribeDevice(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (!e.key?.startsWith('liferos.social.v1.')) return;
    deviceCache.clear();
    onChange();
  };
  window.addEventListener(DEVICE_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(DEVICE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** This person's accounts and choices on this device (outside React: the publisher, the agents' tools). */
export const socialDevice = (personId: PersonId): SocialDevice => readDevice(personId);

export function useSocialDevice(personId: PersonId): SocialDevice {
  return useSyncExternalStore(subscribeDevice, () => readDevice(personId));
}

export function addAccount(personId: PersonId, account: Omit<SocialAccount, 'id' | 'addedAt'>): SocialAccount {
  const device = readDevice(personId);
  // The same account added again signs it in afresh instead of making a second one.
  const same = device.accounts.find((a) => a.provider === account.provider && a.handle.toLowerCase() === account.handle.toLowerCase());
  if (same) {
    const renewed: SocialAccount = { ...same, ...account, id: same.id, addedAt: same.addedAt, needsSignIn: false };
    writeDevice(personId, { ...device, accounts: device.accounts.map((a) => (a.id === same.id ? renewed : a)) });
    return renewed;
  }
  const added: SocialAccount = { ...account, id: newId('soc'), addedAt: new Date().toISOString() };
  writeDevice(personId, { ...device, accounts: [...device.accounts, added] });
  return added;
}

export function updateAccount(personId: PersonId, id: string, patch: Partial<Omit<SocialAccount, 'id'>>): void {
  const device = readDevice(personId);
  if (!device.accounts.some((a) => a.id === id)) return;
  writeDevice(personId, { ...device, accounts: device.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)) });
}

export function removeAccount(personId: PersonId, id: string): void {
  const device = readDevice(personId);
  writeDevice(personId, { accounts: device.accounts.filter((a) => a.id !== id), prefs: { ...device.prefs, defaultAccountIds: device.prefs.defaultAccountIds.filter((x) => x !== id) } });
}

export function setPrefs(personId: PersonId, prefs: Partial<SocialPrefs>): void {
  const device = readDevice(personId);
  writeDevice(personId, { ...device, prefs: { ...device.prefs, ...prefs } });
}

/** An account as an agent or a list may see it: everything but the sign-in. */
export const withoutSecret = ({ secret: _secret, ...rest }: SocialAccount): Omit<SocialAccount, 'secret'> => rest;

// ---- Posts, tags and pictures (this browser) -------------------------------------------------------------

export interface SocialData {
  status: 'loading' | 'ready' | 'unavailable';
  posts: SocialPost[];
  tags: SocialTag[];
  media: SocialMedia[];
  templates: SocialTemplate[];
  groups: HashtagGroup[];
  audience: AudiencePoint[];
  stats: PostStats[];
}

const EMPTY: SocialData = { status: 'loading', posts: [], tags: [], media: [], templates: [], groups: [], audience: [], stats: [] };
// Version 2 added templates, hashtag groups and the reports' numbers; upgrades only add stores.
const DB_VERSION = 2;
const COLLECTIONS = ['posts', 'tags', 'media', 'templates', 'groups', 'audience', 'stats'] as const;
type Collection = (typeof COLLECTIONS)[number];

class Store {
  data: SocialData = EMPTY;
  private listeners = new Set<() => void>();
  private db: Promise<IDBDatabase> | null = null;
  private channel: BroadcastChannel | null = null;
  private reloading: Promise<void> | null = null;
  /** Pictures read this session, so a calendar of posts doesn't read the same blob again and again. */
  readonly blobUrls = new Map<string, string>();

  constructor(readonly personId: PersonId) {
    try {
      this.channel = new BroadcastChannel(`liferos-social-${personId}`);
      this.channel.onmessage = () => void this.reload();
    } catch {
      this.channel = null;
    }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  snapshot = () => this.data;

  private set(next: SocialData) {
    this.data = next;
    for (const l of this.listeners) l();
  }

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('This browser keeps nothing between visits.'));
      const req = indexedDB.open(`liferos-social-${this.personId}`, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const name of COLLECTIONS) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this.db;
  }

  async load(): Promise<void> {
    try {
      const db = await this.open();
      const read = <T,>(name: Collection) =>
        new Promise<T[]>((resolve, reject) => {
          const req = db.transaction(name).objectStore(name).getAll();
          req.onsuccess = () => resolve(req.result as T[]);
          req.onerror = () => reject(req.error);
        });
      const [posts, tags, media, templates, groups, audience, stats] = await Promise.all([
        read<SocialPost>('posts'),
        read<SocialTag>('tags'),
        read<SocialMedia>('media'),
        read<SocialTemplate>('templates'),
        read<HashtagGroup>('groups'),
        read<AudiencePoint>('audience'),
        read<PostStats>('stats'),
      ]);
      this.set({
        status: 'ready',
        posts: posts.sort(byNewest),
        tags: tags.sort((a, b) => a.name.localeCompare(b.name)),
        media: media.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        templates: templates.sort((a, b) => a.name.localeCompare(b.name)),
        groups: groups.sort((a, b) => a.name.localeCompare(b.name)),
        audience,
        stats,
      });
    } catch {
      this.set({ ...this.data, status: 'unavailable' });
    }
  }

  reload(): Promise<void> {
    this.reloading ??= this.load().finally(() => {
      this.reloading = null;
    });
    return this.reloading;
  }

  private announce() {
    try {
      this.channel?.postMessage('changed');
    } catch {
      // closed channel
    }
  }

  /** Writes under one transaction, then tells this window and the others. */
  private async write(work: (tx: IDBTransaction) => void, stores: string[]): Promise<void> {
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite');
      work(tx);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Saving was interrupted.'));
    });
    await this.load();
    this.announce();
  }

  put(collection: Collection, item: SocialPost | SocialTag | SocialMedia | SocialTemplate | HashtagGroup | AudiencePoint | PostStats): Promise<void> {
    return this.putAll(collection, [item]);
  }

  /** Saves several items in one go (the reports' numbers come many at a time). */
  putAll(collection: Collection, items: (SocialPost | SocialTag | SocialMedia | SocialTemplate | HashtagGroup | AudiencePoint | PostStats)[]): Promise<void> {
    if (!items.length) return Promise.resolve();
    return this.write((tx) => {
      for (const item of items) tx.objectStore(collection).put(item);
    }, [collection]);
  }

  async remove(collection: Collection, ids: string[]): Promise<void> {
    if (!ids.length) return;
    const stores = collection === 'media' ? ['media', 'blobs'] : [collection];
    await this.write((tx) => {
      for (const id of ids) {
        tx.objectStore(collection).delete(id);
        if (collection === 'media') tx.objectStore('blobs').delete(id);
      }
    }, stores);
    for (const id of ids) this.forgetUrl(id);
  }

  /**
   * Changes one post from what is stored right now (not what this window last saw), in one transaction, so two
   * windows can't overwrite each other. `change` returns the new post, or null to leave it. Answers the stored post.
   */
  async update(id: string, change: (post: SocialPost) => SocialPost | null): Promise<SocialPost | null> {
    const db = await this.open();
    const saved = await new Promise<SocialPost | null>((resolve, reject) => {
      const tx = db.transaction('posts', 'readwrite');
      const store = tx.objectStore('posts');
      let result: SocialPost | null = null;
      const get = store.get(id);
      get.onsuccess = () => {
        const current = get.result as SocialPost | undefined;
        if (!current) return;
        const next = change(current);
        if (next) {
          store.put(next);
          result = next;
        } else result = current;
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Saving was interrupted.'));
    });
    await this.load();
    this.announce();
    return saved;
  }

  async putBlob(id: string, blob: Blob): Promise<void> {
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('blobs', 'readwrite');
      tx.objectStore('blobs').put(blob, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getBlob(id: string): Promise<Blob | undefined> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const req = db.transaction('blobs').objectStore('blobs').get(id);
      req.onsuccess = () => resolve(req.result as Blob | undefined);
      req.onerror = () => reject(req.error);
    });
  }

  private forgetUrl(id: string) {
    const url = this.blobUrls.get(id);
    if (url) URL.revokeObjectURL(url);
    this.blobUrls.delete(id);
  }

  /** An address a screen can show a picture from. */
  async urlOf(id: string): Promise<string | undefined> {
    const known = this.blobUrls.get(id);
    if (known) return known;
    const blob = await this.getBlob(id);
    if (!blob) return undefined;
    const url = URL.createObjectURL(blob);
    this.blobUrls.set(id, url);
    return url;
  }
}

const byNewest = (a: SocialPost, b: SocialPost) => (b.scheduledAt ?? b.updatedAt).localeCompare(a.scheduledAt ?? a.updatedAt);

const stores = new Map<string, Store>();
export function storeOf(personId: PersonId): Store {
  let store = stores.get(personId);
  if (!store) {
    store = new Store(personId);
    stores.set(personId, store);
    void store.load();
  }
  return store;
}

/** Waits until this person's posts have been read (for the agents' tools, which may run as the window opens). */
export async function ensureSocial(personId: PersonId): Promise<SocialData> {
  const store = storeOf(personId);
  if (store.data.status === 'loading') await store.reload();
  return store.data;
}

/** Posts, tags and pictures of this person, live. */
export function useSocialData(personId: PersonId): SocialData {
  const store = storeOf(personId);
  useEffect(() => {
    // The browser may have changed under a hidden tab: read again when it comes back.
    const onVisible = () => document.visibilityState === 'visible' && void store.reload();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [store]);
  return useSyncExternalStore(store.subscribe, store.snapshot);
}

// ---- Changing things ------------------------------------------------------------------------------------

export const savePost = (personId: PersonId, post: SocialPost) => storeOf(personId).put('posts', post);
export const deletePosts = (personId: PersonId, ids: string[]) => storeOf(personId).remove('posts', ids);
export const changePost = (personId: PersonId, id: string, change: (post: SocialPost) => SocialPost | null) => storeOf(personId).update(id, change);

export const saveTag = (personId: PersonId, tag: SocialTag) => storeOf(personId).put('tags', tag);

/** Deletes a tag and takes it off every post. */
export async function deleteTag(personId: PersonId, id: string): Promise<void> {
  const store = storeOf(personId);
  for (const post of store.data.posts.filter((p) => p.tagIds.includes(id))) await store.update(post.id, (p) => ({ ...p, tagIds: p.tagIds.filter((t) => t !== id) }));
  await store.remove('tags', [id]);
}

export const saveTemplate = (personId: PersonId, template: SocialTemplate) => storeOf(personId).put('templates', template);
export const deleteTemplates = (personId: PersonId, ids: string[]) => storeOf(personId).remove('templates', ids);
export const saveGroup = (personId: PersonId, group: HashtagGroup) => storeOf(personId).put('groups', group);
export const deleteGroups = (personId: PersonId, ids: string[]) => storeOf(personId).remove('groups', ids);
export const saveAudience = (personId: PersonId, points: AudiencePoint[]) => storeOf(personId).putAll('audience', points);
export const saveStats = (personId: PersonId, stats: PostStats[]) => storeOf(personId).putAll('stats', stats);
export const removeAudience = (personId: PersonId, ids: string[]) => storeOf(personId).remove('audience', ids);
export const removeStats = (personId: PersonId, ids: string[]) => storeOf(personId).remove('stats', ids);
export const newTemplateId = () => newId('tpl');
export const newGroupId = () => newId('grp');
export const newSlotId = () => newId('slot');
export const newPostId = () => newId('post');
export const newTagId = () => newId('tag');

export async function saveMedia(personId: PersonId, meta: SocialMedia, blob: Blob): Promise<void> {
  const store = storeOf(personId);
  await store.putBlob(meta.id, blob);
  await store.put('media', meta);
}

export const saveMediaMeta = (personId: PersonId, meta: SocialMedia) => storeOf(personId).put('media', meta);
export const removeMedia =(personId: PersonId, ids: string[]) => storeOf(personId).remove('media', ids);
export const mediaBlob = (personId: PersonId, id: string) => storeOf(personId).getBlob(id);
export const mediaUrl = (personId: PersonId, id: string) => storeOf(personId).urlOf(id);
export const newMediaId = () => newId('pic');
