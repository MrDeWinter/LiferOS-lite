import { useSyncExternalStore } from 'react';
import type { TimelineFile } from '../../types/crm';

/**
 * LiferOS's WhatsApp connector as the page sees it (vite-plugins/whatsapp.mjs).
 * Each person's WhatsApp is linked to the computer LiferOS runs on (the desktop
 * suite); the web version has no connector and says so. One watch per person
 * per window keeps the connection's state and the messages waiting for the CRM
 * up to date; Settings, the CRM and the background logging all read it.
 */

export type WaState = 'unlinked' | 'connecting' | 'qr' | 'open' | 'reconnecting' | 'replaced' | 'closed' | 'elsewhere';
/** Personal: only CRM people's messages are kept. Work: strangers' messages are kept too, so they can be added. */
export type WaMode = 'personal' | 'work';

export interface WaStatus {
  state: WaState;
  /** The code to scan while linking, as a picture. */
  qr?: string;
  /** The linked number and its WhatsApp name. */
  me?: { number: string; name?: string };
  /** What's wrong, in a sentence. */
  problem?: string;
  /** Connected since. */
  since?: string;
  /** Another LiferOS on this computer has it: its port. */
  elsewhere?: number;
  mode: WaMode;
  /** Messages waiting to go on the CRM timelines. */
  pending: number;
  /** A work number's messages from people who aren't in the CRM. */
  strangers: number;
  /** The connector has been told who's in the CRM since it started. */
  allowKnown: boolean;
  /** A fingerprint of the numbers it has (lib/crm/phones.ts listFingerprint), so a window can tell when its CRM's differ. */
  allowFingerprint?: string;
}

/** A message from the connector: waiting for the CRM, or (a work number) from someone who isn't in it. */
export interface WaItem {
  /** What it's acknowledged by, once it's on the timelines. */
  ref?: string;
  /** WhatsApp's id for the message. */
  id: string;
  number: string;
  direction: 'in' | 'out';
  at: string;
  text?: string;
  media?: string;
  /** Their WhatsApp name (received messages). */
  name?: string;
  /** Came with the history WhatsApp sends when it's linked. */
  history?: boolean;
  /** Deleted for everyone. */
  removed?: boolean;
  /** New words for a message sent earlier. */
  edited?: boolean;
  /** A GIF sent from LiferOS: the GIF itself (an address on GIPHY), shown on the timeline. */
  gif?: string;
  /** A file it carried (a photo, a document, a voice message…): opened through waFileUrl. */
  file?: TimelineFile;
}

const BASE = '/api/liferos/whatsapp/';

/** This LiferOS can't reach WhatsApp: it's the web version, or another device than the computer it's linked to. */
export class WhatsAppUnavailable extends Error {}

async function call<T>(action: string, body: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('LiferOS’s WhatsApp connection didn’t answer. Is LiferOS still running?');
  }
  const json = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!json || typeof json !== 'object') throw new WhatsAppUnavailable('WhatsApp is linked in LiferOS on your computer (the desktop app).');
  // A refusal from LiferOS's own server (not the connector) means this isn't the computer it's linked to.
  if (response.status === 403 && action !== 'send') throw new WhatsAppUnavailable(json.error ?? 'WhatsApp is linked to the computer LiferOS runs on.');
  if (!response.ok) throw Object.assign(new Error(json.error ?? 'WhatsApp didn’t answer as expected.'), { status: response.status });
  return json;
}

/** A GIF to send: GIPHY's MP4 of it (WhatsApp plays GIFs as short videos), and how it shows on the timeline. */
export interface WaGif {
  mp4: string;
  url: string;
}

interface Snapshot {
  seq: number;
  status: WaStatus;
  items: WaItem[];
}

/** Links WhatsApp (shows a code to scan) or reconnects it; `numbers`: the CRM people's, so its history can be sorted. */
export const startWhatsApp = (person: string, numbers?: string[]) => call<Snapshot>('start', { person, ...(numbers ? { numbers } : {}) });
/** Tells the connector the numbers of the CRM people whose messages are kept. */
export const allowNumbers = (person: string, numbers: string[]) => call<{ ok: true }>('allow', { person, numbers });
/** These messages are on the timelines now: the connector forgets them. */
export const ackMessages = (person: string, refs: string[]) => call<{ ok: true }>('ack', { person, refs });
/** Sends a message (and a GIF, with the text as its caption). */
export const sendWhatsApp = (person: string, number: string, text: string, gif?: WaGif) => call<{ item: WaItem }>('send', { person, number, text, ...(gif ? { gif } : {}) });
export const setWhatsAppMode = (person: string, mode: WaMode) => call<{ status: WaStatus }>('settings', { person, mode });
export const strangersOf = (person: string) => call<{ items: WaItem[] }>('strangers', { person });
/** Someone who wrote to a work number was added to the CRM: their messages go on the timeline. */
export const adoptStranger = (person: string, number: string) => call<{ moved: number }>('adopt', { person, number });
export const forgetStranger = (person: string, number: string) => call<{ ok: true }>('forget', { person, number });
export const unlinkWhatsApp = (person: string) => call<{ ok: true; removedFromPhone: boolean }>('unlink', { person });

/** Where a message's file opens (fetched from WhatsApp the first time, then kept on this computer); `download` saves it instead. */
export const waFileUrl = (person: string, messageId: string, download = false) =>
  `${BASE}file?${new URLSearchParams({ person, id: messageId, ...(download ? { download: '1' } : {}) })}`;

/** The most words that go with a file (longer ones go as their own message). */
export const CAPTION_LIMIT = 1000;

/** Sends a file (with the words as its caption): photos, videos and voice notes as WhatsApp sends them, anything else as a document. */
export async function sendWhatsAppFile(person: string, number: string, file: File, caption = ''): Promise<{ item: WaItem }> {
  let response: Response;
  try {
    response = await fetch(`${BASE}upload?${new URLSearchParams({ person, number, name: file.name, ...(caption ? { caption } : {}) })}`, {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    });
  } catch {
    throw new Error('LiferOS’s WhatsApp connection didn’t answer. Is LiferOS still running?');
  }
  const json = (await response.json().catch(() => null)) as { item?: WaItem; error?: string } | null;
  if (!json || typeof json !== 'object') throw new WhatsAppUnavailable('WhatsApp is linked in LiferOS on your computer (the desktop app).');
  if (!response.ok || !json.item) throw Object.assign(new Error(json.error ?? 'WhatsApp didn’t take the file.'), { status: response.status });
  return { item: json.item };
}

// ---- The live view of each person's WhatsApp --------------------------------------------------

export interface WhatsAppLive {
  /** Null until the connector has answered once; false where there is none (the web version). */
  available: boolean | null;
  status: WaStatus | null;
  items: WaItem[];
  /** Why it can't be reached, when it can't. */
  problem?: string;
}

interface Watch {
  live: WhatsAppLive;
  seq: number;
  listeners: Set<() => void>;
  running: boolean;
}

const watches = new Map<string, Watch>();
const START: WhatsAppLive = { available: null, status: null, items: [] };
const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

function watchOf(person: string): Watch {
  let w = watches.get(person);
  if (!w) {
    w = { live: START, seq: 0, listeners: new Set(), running: false };
    watches.set(person, w);
  }
  return w;
}

function publish(w: Watch, live: WhatsAppLive) {
  w.live = live;
  for (const listener of w.listeners) listener();
}

/** Asks the connector again and again (it answers when something changes, or after 25 s) while anyone is looking. */
async function run(person: string, w: Watch) {
  if (w.running) return;
  w.running = true;
  let failures = 0;
  try {
    while (w.listeners.size > 0) {
      try {
        const next = await call<Snapshot>(w.live.status ? 'watch' : 'status', { person, since: w.seq });
        failures = 0;
        w.seq = next.seq;
        publish(w, { available: true, status: next.status, items: next.items });
      } catch (error) {
        if (error instanceof WhatsAppUnavailable) {
          publish(w, { available: false, status: null, items: [], problem: error.message });
          return;
        }
        // LiferOS restarting: ask again in a moment.
        failures += 1;
        if (failures >= 3) publish(w, { ...w.live, problem: error instanceof Error ? error.message : String(error) });
        await sleep(Math.min(30_000, 1500 * failures));
      }
    }
  } finally {
    w.running = false;
  }
}

/** Asks for the state right away (after linking, unlinking or a change in Settings), without waiting for the watch. */
export async function refreshWhatsApp(person: string): Promise<void> {
  const w = watchOf(person);
  try {
    const next = await call<Snapshot>('status', { person });
    w.seq = next.seq;
    publish(w, { available: true, status: next.status, items: next.items });
  } catch (error) {
    if (error instanceof WhatsAppUnavailable) publish(w, { available: false, status: null, items: [], problem: error.message });
  }
}

/** The person's WhatsApp, kept up to date while the component is shown. */
export function useWhatsApp(person: string): WhatsAppLive {
  return useSyncExternalStore(
    (listener) => {
      const w = watchOf(person);
      w.listeners.add(listener);
      void run(person, w);
      return () => {
        w.listeners.delete(listener);
      };
    },
    () => watchOf(person).live,
  );
}
