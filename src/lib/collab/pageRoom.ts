import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';

/**
 * Live editing of one page by the people it is shared with: everyone who has the page open meets in a "room", and the
 * page's text lives in a Yjs document that every window holds a copy of. Typing in one window reaches the others in a
 * moment and merges with what they are typing (that is what Yjs is for), and each person's cursor shows in the others'
 * windows (the awareness).
 *
 * The page's saved text (its HTML, in the page's row) stays what everything else reads: search, the AI apps, the phone.
 * The room only exists while people have the page open. When the first person opens it, they put the saved text in
 * (`needsSeed`); everyone after takes the document from whoever is there.
 *
 * The room talks through a transport (a Supabase Realtime channel online: src/lib/collab/transports.ts), so this file
 * is plain logic that runs the same in a test with two rooms joined by a function call.
 */

export type RoomMessage =
  | { t: 'hello'; from: string }
  | { t: 'here'; from: string; update: string }
  | { t: 'update'; from: string; update: string }
  | { t: 'need'; from: string; sv: string }
  | { t: 'aware'; from: string; update: string }
  | { t: 'part'; from: string; id: string; i: number; n: number; data: string; head?: string };

export interface RoomHandlers {
  message(message: RoomMessage): void;
  /** The connection is up: the first time, and each time it came back after dropping. */
  up(): void;
  /** The room can't be joined at all (not allowed, or no live connection here). */
  failed(reason: string): void;
}
export interface RoomTransport {
  send(message: RoomMessage): void;
  close(): void;
}
export type RoomConnector = (handlers: RoomHandlers) => RoomTransport;

export type RoomStatus = 'joining' | 'live' | 'unavailable' | 'closed';

export interface RoomUser {
  id: string;
  name: string;
  color: string;
}
/** Someone in the room, as the awareness has them. */
export interface RoomPeer {
  clientId: number;
  user: RoomUser;
  /** Where their pointer is over the page, in percent. */
  pointer?: { x: number; y: number };
}

/** How long a joiner waits for someone already in the room to answer before it takes the page as its own to start. */
export const JOIN_WAIT_MS = 450;
/** The longest a joiner waits for another joiner who is about to start the page. */
export const JOIN_WAIT_MAX_MS = 4000;
const BATCH_MS = 30;
/** How long a window that took the page from the room waits for its text before it starts the page itself. */
export const SEED_WAIT_MS = 3000;
/** A message bigger than this goes in parts (Realtime's messages are limited to a few hundred KB). */
export const PART_CHARS = 120_000;

export const toBase64 = (bytes: Uint8Array): string => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};
export const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

const randomId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export class PageRoom {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);
  /** This window's id in the room; also what decides who starts the page when two open it at the same moment. */
  readonly me = randomId();
  status: RoomStatus = 'joining';
  /** Nobody else had the page: the editor puts the saved text in (then calls `markSeeded`). Read it once the room is live. */
  needsSeed = false;
  /** Why the room couldn't be joined, when it couldn't. */
  reason = '';

  private transport: RoomTransport;
  private listeners = new Set<() => void>();
  private pending: Uint8Array[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private joinTimer: ReturnType<typeof setTimeout> | null = null;
  private seedTimer: ReturnType<typeof setTimeout> | null = null;
  private wasUp = false;
  private joinedAt = 0;
  /** Windows that opened the page at the same moment and start it before us (they have the smaller id). */
  private waitingFor = new Set<string>();
  private parts = new Map<string, { n: number; got: string[]; count: number; head: string }>();

  constructor(connect: RoomConnector, user: RoomUser) {
    this.awareness.setLocalStateField('user', user);
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === this || this.status === 'closed') return;
      this.pending.push(update);
      this.flushTimer ??= setTimeout(() => this.flush(), BATCH_MS);
    });
    this.awareness.on('update', ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      if (origin === this || this.status !== 'live') return;
      this.send({ t: 'aware', from: this.me, update: toBase64(encodeAwarenessUpdate(this.awareness, [...added, ...updated, ...removed])) });
    });
    this.transport = connect({
      message: (m) => this.receive(m),
      up: () => this.onUp(),
      failed: (reason) => this.fail(reason),
    });
  }

  /** The page's text is in the document (put there by whoever started the page): the editor can open on it. */
  get seeded(): boolean {
    return this.doc.getMap('meta').get('seeded') === true;
  }

  /** Whether the editor can be opened: the room is live and the page's text is, or is about to be, in it. */
  get ready(): boolean {
    return this.status === 'live' && (this.needsSeed || this.seeded);
  }

  /** The starter calls this once the page's text is in, so the others open their editors on it. */
  markSeeded() {
    this.doc.getMap('meta').set('seeded', true);
    this.needsSeed = false;
    this.emit();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private emit() {
    this.listeners.forEach((l) => l());
  }

  /** The people here besides this window. */
  peers(): RoomPeer[] {
    const out: RoomPeer[] = [];
    this.awareness.getStates().forEach((state, clientId) => {
      const s = state as { user?: RoomUser; pointer?: { x: number; y: number } };
      if (clientId !== this.doc.clientID && s.user) out.push({ clientId, user: s.user, pointer: s.pointer });
    });
    return out;
  }

  setPointer(pointer: { x: number; y: number } | null) {
    this.awareness.setLocalStateField('pointer', pointer);
  }

  destroy() {
    if (this.status === 'closed') return;
    const wasLive = this.status === 'live';
    if (this.flushTimer) this.flush();
    if (wasLive) removeAwarenessStates(this.awareness, [this.doc.clientID], 'closed');
    this.status = 'closed';
    if (this.joinTimer) clearTimeout(this.joinTimer);
    if (this.seedTimer) clearTimeout(this.seedTimer);
    const transport = this.transport;
    // A moment for the last messages to leave before the connection goes.
    setTimeout(() => transport.close(), 150);
    this.emit();
  }

  // ---- Joining ---------------------------------------------------------------------------------------

  /** Gives up on joining (it took too long): the page is edited without a room. */
  abandon(reason: string) {
    this.fail(reason);
  }

  private onUp() {
    if (this.status === 'closed') return;
    // A connector that is up at once calls this before the transport has been handed back.
    if (!this.transport) {
      queueMicrotask(() => this.onUp());
      return;
    }
    if (!this.wasUp) {
      this.wasUp = true;
      this.joinedAt = Date.now();
      this.send({ t: 'hello', from: this.me });
      this.joinTimer = setTimeout(() => this.settle(), JOIN_WAIT_MS);
      return;
    }
    // Back after a drop: what was missed isn't replayed, so swap what each side has.
    if (this.status !== 'live') return;
    this.send({ t: 'update', from: this.me, update: toBase64(Y.encodeStateAsUpdate(this.doc)) });
    this.send({ t: 'need', from: this.me, sv: toBase64(Y.encodeStateVector(this.doc)) });
    this.send({ t: 'aware', from: this.me, update: toBase64(encodeAwarenessUpdate(this.awareness, [this.doc.clientID])) });
  }

  /** Nobody answered in time: this window starts the page (unless an earlier-ordered window is about to). */
  private settle() {
    this.joinTimer = null;
    if (this.status !== 'joining') return;
    if (this.waitingFor.size > 0 && Date.now() - this.joinedAt < JOIN_WAIT_MAX_MS) {
      this.joinTimer = setTimeout(() => this.settle(), 150);
      return;
    }
    this.goLive(true);
  }

  private goLive(seed: boolean) {
    if (this.status !== 'joining') return;
    this.status = 'live';
    this.needsSeed = seed;
    if (this.joinTimer) clearTimeout(this.joinTimer);
    this.joinTimer = null;
    // Took the page from someone who is still putting its text in: if it never comes, start it here.
    if (!seed && !this.seeded) {
      this.seedTimer = setTimeout(() => {
        this.seedTimer = null;
        if (this.status === 'live' && !this.seeded) {
          this.needsSeed = true;
          this.emit();
        }
      }, SEED_WAIT_MS);
    }
    // Windows still joining wait on whoever is ready: say so (the page's text follows as it's typed in).
    this.send({ t: 'here', from: this.me, update: toBase64(Y.encodeStateAsUpdate(this.doc)) });
    this.send({ t: 'aware', from: this.me, update: toBase64(encodeAwarenessUpdate(this.awareness, [this.doc.clientID])) });
    this.emit();
  }

  private fail(reason: string) {
    if (this.status === 'closed' || this.status === 'live') return;
    this.status = 'unavailable';
    this.reason = reason;
    if (this.joinTimer) clearTimeout(this.joinTimer);
    this.joinTimer = null;
    this.emit();
  }

  // ---- Messages --------------------------------------------------------------------------------------

  private receive(message: RoomMessage) {
    if (this.status === 'closed' || message.from === this.me) return;
    switch (message.t) {
      case 'hello':
        if (this.status === 'live') {
          this.send({ t: 'here', from: this.me, update: toBase64(Y.encodeStateAsUpdate(this.doc)) });
          this.send({ t: 'aware', from: this.me, update: toBase64(encodeAwarenessUpdate(this.awareness, [...this.awareness.getStates().keys()])) });
        } else if (this.status === 'joining' && message.from < this.me) {
          this.waitingFor.add(message.from);
        }
        break;
      case 'here':
        this.waitingFor.delete(message.from);
        Y.applyUpdate(this.doc, fromBase64(message.update), this);
        // Someone had the page: take it from them, whoever else is joining.
        this.goLive(false);
        break;
      case 'update':
        Y.applyUpdate(this.doc, fromBase64(message.update), this);
        // The starter's text may have just arrived.
        if (this.status === 'live' && !this.needsSeed && this.seeded) this.emit();
        break;
      case 'need':
        this.send({ t: 'update', from: this.me, update: toBase64(Y.encodeStateAsUpdate(this.doc, fromBase64(message.sv))) });
        break;
      case 'aware':
        applyAwarenessUpdate(this.awareness, fromBase64(message.update), this);
        this.emit();
        break;
      case 'part': {
        const key = `${message.from}:${message.id}`;
        const entry = this.parts.get(key) ?? { n: message.n, got: new Array<string>(message.n).fill(''), count: 0, head: '' };
        if (!entry.got[message.i]) entry.count += 1;
        entry.got[message.i] = message.data;
        if (message.head) entry.head = message.head;
        this.parts.set(key, entry);
        if (entry.count === entry.n && entry.head) {
          this.parts.delete(key);
          this.receive({ ...(JSON.parse(entry.head) as RoomMessage), update: entry.got.join('') } as RoomMessage);
        }
        break;
      }
    }
  }

  private flush() {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    const updates = this.pending;
    this.pending = [];
    if (updates.length === 0 || this.status === 'unavailable') return;
    this.send({ t: 'update', from: this.me, update: toBase64(updates.length === 1 ? updates[0] : Y.mergeUpdates(updates)) });
  }

  private send(message: RoomMessage) {
    if (this.status === 'unavailable') return;
    const big = 'update' in message && message.update.length > PART_CHARS;
    if (!big) return this.transport.send(message);
    // Realtime's messages are small: a big one (a picture pasted in) goes in parts the others put back together.
    const { update, ...rest } = message as Extract<RoomMessage, { update: string }>;
    const n = Math.ceil(update.length / PART_CHARS);
    const id = randomId();
    for (let i = 0; i < n; i++) {
      this.transport.send({ t: 'part', from: this.me, id, i, n, data: update.slice(i * PART_CHARS, (i + 1) * PART_CHARS), ...(i === 0 ? { head: JSON.stringify(rest) } : {}) });
    }
  }
}
