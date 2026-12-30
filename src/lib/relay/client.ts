import { useSyncExternalStore } from 'react';

/**
 * LiferOS's side of LiferCompanion (the Android app that was Relay) as the page sees it
 * (vite-plugins/relay.mjs): the person's Android phone, paired with the computer LiferOS runs on,
 * sends its texts and calls with CRM people, sends the texts written in LiferOS, and opens the
 * person's things in its own screens (src/lib/companion/). The web version has no such connection
 * and says so. One watch per person per window keeps it up to date; Settings, the CRM and the
 * background logging all read it. (The names in code stay Relay's.)
 */

/** What a phone's companion may open, each turned on or off in Settings → Phone. */
export interface CompanionAccess {
  temple: boolean;
  workspace: boolean;
  crm: boolean;
  mail: boolean;
  chat: boolean;
  /** Notifications, and answering what agents ask to do (sending, sharing, running). */
  notifications: boolean;
  /** The Academy's games: playing them, and hearing of invitations and games that ended. */
  games?: boolean;
}

/** Tailscale on this computer, as LiferOS reads it (vite-plugins/relay/tailscale.mjs). */
export interface TailscaleStatus {
  installed: boolean;
  state: 'running' | 'signed-out' | 'stopped' | 'starting' | 'missing';
  /** This computer's address on the tailnet. */
  address: string | null;
  /** Its name there (MagicDNS). */
  name: string | null;
  /** Phones on the same tailnet, by the name Tailscale shows. */
  phones: { name: string; online: boolean; os: 'android' | 'ios' }[];
}

export interface RelayDevice {
  id: string;
  name: string;
  model?: string;
  android?: string;
  app?: { versionCode: number; versionName: string } | null;
  pairedAt: string;
  lastSeen: string;
  /** What Relay may do on the phone, as it last said. */
  /** longTexts: texts in several parts (long ones, and ones with emoji), which Android lets apps send only with the Phone permission. */
  /** health: Health Connect lets it read something for the Temple; healthBackground: also when LiferCompanion isn't open. */
  permissions: { texts?: boolean; longTexts?: boolean; calls?: boolean; notifications?: boolean; battery?: boolean; health?: boolean; healthBackground?: boolean };
  problem?: string;
  /** What Relay says about updating itself; missing on a Relay too old to update itself. */
  update?: RelayUpdate;
  /** When LiferOS last offered the newest Relay to it again. */
  offerAt?: string;
  /** What its companion may open. */
  access: CompanionAccess;
  /** How it last reached this computer: the home network, or Tailscale. */
  via?: 'home' | 'tailscale';
}

/** What a phone's Relay says about updating itself (Relay from 1.0.399910 on). */
export interface RelayUpdate {
  /** The version its notification last offered, and when. */
  offered?: number;
  offeredAt?: string;
  /** Its notifications about new versions show (false: turned off on the phone). */
  notices: boolean;
  /** Android lets Relay install its own updates (it asks once, the first time). */
  canInstall: boolean;
  step?: 'downloading' | 'installing' | 'confirming' | 'failed';
  problem?: string;
}

/** Something the phone sent, waiting to go on the CRM timelines. */
export interface RelayItem {
  /** What it's acknowledged by, once it's on the timelines. */
  ref: string;
  kind: 'sms' | 'call' | 'call-notes';
  /** The phone's id for it ("<device>/sms-123", "<device>/call-45"). */
  id: string;
  number: string;
  at: string;
  direction?: 'in' | 'out' | 'missed' | 'declined';
  text?: string;
  seconds?: number;
  notes?: string;
  /** From the phone's last 30 days, when Relay was set up. */
  history?: boolean;
  /** A text the phone sent for LiferOS: which one (LiferOS put it on the timeline when the phone said it went). */
  outbox?: string;
  device: string;
}

/** A text written in LiferOS, and what happened to it. */
export interface RelayText {
  id: string;
  number: string;
  text: string;
  status: 'waiting' | 'sending' | 'sent' | 'failed' | 'unknown';
  error?: string;
  createdAt: string;
  at?: string;
  device?: string;
}

export interface RelayApk {
  versionCode: number;
  versionName: string;
  builtAt: string;
  size: number;
  sha256?: string;
}

export interface RelaySnapshot {
  seq: number;
  devices: RelayDevice[];
  items: RelayItem[];
  outbox: RelayText[];
  /** The connection has been told who's in the CRM. */
  peopleKnown: boolean;
  /** A fingerprint of the people it has (lib/crm/phones.ts listFingerprint), so a window can tell when its CRM's differ. */
  peopleFingerprint?: string;
  /** The Relay this computer hands out, once built. */
  apk: RelayApk | null;
  build: { running: boolean; problem?: string; at?: string } | null;
  /** This computer's addresses on the home network. */
  addresses: string[];
  /** Tailscale on this computer (null until it's been read). */
  tailscale: TailscaleStatus | null;
  /** A LiferOS window of the person's answers their phone's questions now. */
  window: boolean;
  /** When the list of phones set up on this computer was found damaged (until a phone is set up again). */
  damaged?: string;
  port: number | null;
}

export interface Pairing {
  url: string;
  /** The code to scan, as a picture. */
  qr: string;
  expires: string;
  address: string;
  addresses: string[];
}

/** A code (and link) for installing the newest Relay by hand, over an older one. */
export interface RelayUpdateLink {
  url: string;
  qr: string;
  address: string;
  addresses: string[];
}

const BASE = '/api/liferos/relay/';

/** This LiferOS can't reach Relay's connection: it's the web version, or not the computer it's set up on. */
export class RelayUnavailable extends Error {}

async function call<T>(action: string, body: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('LiferOS’s connection to your phone didn’t answer. Is LiferOS still running?');
  }
  const json = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!json || typeof json !== 'object') throw new RelayUnavailable('LiferCompanion connects to LiferOS on your computer (the desktop app).');
  // A refusal from LiferOS's own server (not the phone connection) means this isn't the computer it's set up on.
  if (response.status === 403 && action !== 'send') throw new RelayUnavailable(json.error ?? 'LiferCompanion is set up on the computer LiferOS runs on.');
  if (!response.ok) throw Object.assign(new Error(json.error ?? 'The phone connection didn’t answer as expected.'), { status: response.status });
  return json;
}

/** Tells the connection who's in the CRM (numbers and names): the phone only sends texts and calls with them. */
export const allowRelayPeople = (person: string, people: { number: string; name: string }[]) => call<{ ok: true }>('allow', { person, people });
/** These are on the timelines now: the connection forgets them. */
export const ackRelay = (person: string, refs: string[]) => call<{ ok: true }>('ack', { person, refs });
/** A text to send from the person's phone. */
/** `id`: a text written in the online account (relay/phoneTexts.ts), passed on to the phone under its own id. */
export const sendText = (person: string, number: string, text: string, id?: string) => call<{ item: RelayText }>('send', { person, number, text, ...(id ? { id } : {}) });
/** A text that didn't go (or the phone never said): it goes again, as a new text. */
export const retryText = (person: string, id: string) => call<{ item: RelayText }>('retry', { person, id });
/** A text that didn't go is let go of. */
export const discardText = (person: string, id: string) => call<{ ok: true }>('discard', { person, id });
/** A code (and link) for setting up one phone. */
export const pairPhone = (person: string, name: string, address?: string) => call<Pairing>('pair', { person, name, ...(address ? { address } : {}) });
export const unpairPhone = (person: string, device: string) => call<{ ok: true }>('unpair', { person, device });
/** Builds Relay on this computer (a few minutes; the snapshot says when it's done). */
export const buildRelay = (person: string) => call<RelaySnapshot>('build', { person });
/** Offers the newest Relay to a phone again: it shows its notification once more. */
export const offerRelayUpdate = (person: string, device: string) => call<RelaySnapshot>('offer', { person, device });
/** The code for installing the newest Relay by hand (a phone whose Relay can't update itself yet). */
export const relayUpdateLink = (person: string, address?: string) => call<RelayUpdateLink>('update-link', { person, ...(address ? { address } : {}) });
/**
 * Sends this person's mailboxes, with their passwords, to one phone, so Mail works there with the computer off (the
 * person's choice). Over the phone's sealed link only; LiferOS keeps them in memory until the phone has them.
 */
export const sendMailboxesToPhone = (person: string, device: string, mailboxes: unknown[]) => call<{ ok: true; count: number }>('mailboxes-to-phone', { person, device, mailboxes });
/** Turns parts of a phone's companion on or off. */
export const setPhoneAccess = (person: string, device: string, access: Partial<CompanionAccess>) => call<RelaySnapshot>('access', { person, device, access });
/** Tailscale on this computer, read again now (Settings' Check again). */
export const checkTailscale = (person: string) => call<{ tailscale: TailscaleStatus }>('tailscale', { person });

// ---- The live view of each person's Relay -------------------------------------------------------

export interface RelayLive {
  /** Null until the connection has answered once; false where there is none (the web version). */
  available: boolean | null;
  snapshot: RelaySnapshot | null;
  problem?: string;
}

interface Watch {
  live: RelayLive;
  seq: number;
  listeners: Set<() => void>;
  running: boolean;
}

const watches = new Map<string, Watch>();
const START: RelayLive = { available: null, snapshot: null };
const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

function watchOf(person: string): Watch {
  let w = watches.get(person);
  if (!w) {
    w = { live: START, seq: 0, listeners: new Set(), running: false };
    watches.set(person, w);
  }
  return w;
}

function publish(w: Watch, live: RelayLive) {
  w.live = live;
  for (const listener of w.listeners) listener();
}

async function run(person: string, w: Watch) {
  if (w.running) return;
  w.running = true;
  let failures = 0;
  try {
    while (w.listeners.size > 0) {
      try {
        const next = await call<RelaySnapshot>(w.live.snapshot ? 'watch' : 'status', { person, since: w.seq });
        failures = 0;
        w.seq = next.seq;
        publish(w, { available: true, snapshot: next });
      } catch (error) {
        if (error instanceof RelayUnavailable) {
          publish(w, { available: false, snapshot: null, problem: error.message });
          return;
        }
        failures += 1;
        if (failures >= 3) publish(w, { ...w.live, problem: error instanceof Error ? error.message : String(error) });
        await sleep(Math.min(30_000, 1500 * failures));
      }
    }
  } finally {
    w.running = false;
  }
}

/** Asks for the state right away (after setting up, removing a phone or sending), without waiting for the watch. */
export async function refreshRelay(person: string): Promise<void> {
  const w = watchOf(person);
  try {
    const next = await call<RelaySnapshot>('status', { person });
    w.seq = next.seq;
    publish(w, { available: true, snapshot: next });
  } catch (error) {
    if (error instanceof RelayUnavailable) publish(w, { available: false, snapshot: null, problem: error.message });
  }
}

/** The person's Relay, kept up to date while the component is shown. */
export function useRelay(person: string): RelayLive {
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
