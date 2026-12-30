// A browser's storage, small enough to read: IndexedDB with the few calls Social's store makes (transactions run one after
// another, as a browser's do, so two windows can't interleave a read and a write), localStorage, the window and the
// relay's address answered by the relay's own module.

// @ts-expect-error plain JavaScript
import { handleSocialAction, SocialError } from '../../../vite-plugins/social/relay.mjs';

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

class Request<T = unknown> {
  result!: T;
  error: unknown = null;
  onsuccess: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onupgradeneeded: (() => void) | null = null;
}

type Rows = Map<unknown, unknown>;

class Transaction {
  oncomplete: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  error: unknown = null;
  private queue: (() => void)[] = [];
  constructor(
    private readonly stores: Map<string, { rows: Rows; keyPath?: string }>,
    chain: { last: Promise<void> },
  ) {
    chain.last = chain.last.then(async () => {
      await tick();
      while (this.queue.length) {
        this.queue.shift()!();
        await tick();
      }
      this.oncomplete?.();
    });
  }
  objectStore(name: string) {
    const store = this.stores.get(name);
    if (!store) throw new Error(`no store ${name}`);
    const ask = <T,>(run: () => T) => {
      const req = new Request<T>();
      this.queue.push(() => {
        req.result = run();
        req.onsuccess?.();
      });
      return req;
    };
    return {
      get: (key: unknown) => ask(() => store.rows.get(key)),
      getAll: () => ask(() => [...store.rows.values()]),
      put: (value: any, key?: unknown) => ask(() => void store.rows.set(store.keyPath ? value[store.keyPath] : key, value)),
      delete: (key: unknown) => ask(() => void store.rows.delete(key)),
    };
  }
}

export function installBrowser() {
  const databases = new Map<string, Map<string, { rows: Rows; keyPath?: string }>>();
  const chain = { last: Promise.resolve() };
  const g = globalThis as any;
  g.indexedDB = {
    open(name: string) {
      const req = new Request<any>();
      setTimeout(() => {
        let stores = databases.get(name);
        const fresh = !stores;
        if (!stores) databases.set(name, (stores = new Map()));
        const db = {
          objectStoreNames: { contains: (n: string) => stores!.has(n) },
          createObjectStore: (n: string, options?: { keyPath?: string }) => void stores!.set(n, { rows: new Map(), keyPath: options?.keyPath }),
          transaction: (_names: string | string[], _mode?: string) => new Transaction(stores!, chain),
        };
        req.result = db;
        if (fresh) req.onupgradeneeded?.();
        req.onsuccess?.();
      }, 0);
      return req;
    },
  };

  const pages = new EventTarget();
  g.window = Object.assign(pages, { addEventListener: pages.addEventListener.bind(pages), removeEventListener: pages.removeEventListener.bind(pages), dispatchEvent: pages.dispatchEvent.bind(pages) });
  const documentEvents = new EventTarget();
  g.document = Object.assign(documentEvents, { visibilityState: 'visible' });
  const storage = new Map<string, string>();
  Object.defineProperty(g, 'localStorage', { configurable: true, value: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k), clear: () => storage.clear() } });
  return { storage, databases };
}

/** Sends calls to LiferOS's social address to the relay's own module, as the desktop server does. */
export function installRelayFetch() {
  const real = globalThis.fetch;
  const log: { action: string; body: any }[] = [];
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input);
    const at = url.indexOf('/api/liferos/social/');
    if (at === -1) return real(input, init);
    const action = url.slice(at + '/api/liferos/social/'.length);
    const body = JSON.parse(init.body);
    log.push({ action, body });
    try {
      return new Response(JSON.stringify(await handleSocialAction(action, body)), { status: 200, headers: { 'content-type': 'application/json' } });
    } catch (error) {
      if (error instanceof SocialError) return new Response(JSON.stringify({ error: error.message }), { status: error.status, headers: { 'content-type': 'application/json' } });
      throw error;
    }
  }) as typeof fetch;
  return { log, restore: () => void (globalThis.fetch = real) };
}

/** A clock the test moves. */
export function installClock(start: string) {
  let now = Date.parse(start);
  const real = Date.now;
  Date.now = () => now;
  return {
    set: (iso: string) => void (now = Date.parse(iso)),
    advance: (ms: number) => void (now += ms),
    iso: () => new Date(now).toISOString(),
    restore: () => void (Date.now = real),
  };
}
