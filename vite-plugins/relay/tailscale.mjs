// Tailscale on this computer (tailscale.com): LiferCompanion reaches LiferOS through it from any network, inside
// the person's own tailnet (their devices, signed in to their Tailscale account), with nothing opened to the
// internet. Read from Tailscale's own command (`tailscale status --json`), or, when that isn't there, from this
// computer's network adapters (Tailscale's addresses are in 100.64.0.0/10). Kept 20 seconds.
//
// LIFEROS_TAILSCALE_STATUS: a file standing in for `tailscale status --json` (tests).

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const KEEP_MS = 20_000;
const TAILNET_V4 = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./;
const TAILNET_V6 = /^fd7a:115c:a1e0:/i;

const bare = (address) => String(address ?? '').replace(/^::ffff:/, '');

/** Whether an address is one Tailscale gives out (this computer's, or a device's on the tailnet). */
export const isTailnetAddress = (address) => {
  const a = bare(address);
  return TAILNET_V4.test(a) || TAILNET_V6.test(a);
};

/** Where Tailscale's command is: its usual place on Windows, then the PATH. */
function command() {
  const candidates = [
    process.platform === 'win32' ? path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe') : null,
    process.platform === 'darwin' ? '/Applications/Tailscale.app/Contents/MacOS/Tailscale' : null,
    '/usr/bin/tailscale',
    '/usr/local/bin/tailscale',
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(c)) ?? null;
}

function run(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 4000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => (error && !stdout ? reject(error) : resolve(stdout)));
  });
}

/** This computer's Tailscale address from its network adapters, when Tailscale's command can't be asked. */
function adapterAddress() {
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const i of list ?? []) if (i.family === 'IPv4' && !i.internal && (TAILNET_V4.test(i.address) || /tailscale/i.test(name))) return i.address;
  }
  return null;
}

const STATES = { Running: 'running', NeedsLogin: 'signed-out', NeedsMachineAuth: 'signed-out', Stopped: 'stopped', Starting: 'starting', NoState: 'stopped' };

/** What `tailscale status --json` says, in LiferOS's words: never keys, only names and addresses. */
export function readStatus(json) {
  const self = json?.Self ?? {};
  const address = (self.TailscaleIPs ?? []).find((a) => TAILNET_V4.test(a)) ?? null;
  const phones = Object.values(json?.Peer ?? {})
    .filter((p) => /android|ios/i.test(String(p?.OS ?? '')))
    .map((p) => ({ name: String(p.HostName ?? p.DNSName ?? 'Phone').slice(0, 60), online: Boolean(p.Online), os: /ios/i.test(p.OS) ? 'ios' : 'android' }));
  return {
    installed: true,
    state: STATES[json?.BackendState] ?? 'stopped',
    address,
    name: String(self.DNSName ?? '').replace(/\.$/, '') || null,
    phones,
  };
}

let kept = null;
let asking = null;

async function ask() {
  const standIn = process.env.LIFEROS_TAILSCALE_STATUS;
  if (standIn) {
    try {
      return readStatus(JSON.parse(fs.readFileSync(standIn, 'utf8')));
    } catch {
      return { installed: false, state: 'missing', address: null, name: null, phones: [] };
    }
  }
  const file = command();
  if (file) {
    try {
      return readStatus(JSON.parse(await run(file, ['status', '--json'])));
    } catch {
      // Installed but not answering (its service stopped): what the adapters say.
    }
  }
  const address = adapterAddress();
  if (address) return { installed: true, state: 'running', address, name: null, phones: [] };
  return { installed: Boolean(file), state: file ? 'stopped' : 'missing', address: null, name: null, phones: [] };
}

/** Tailscale's status, asked again when it's older than 20 seconds (or when `fresh`). */
export async function tailscaleStatus(fresh = false) {
  if (!fresh && kept && Date.now() - kept.at < KEEP_MS) return kept.status;
  asking ??= ask()
    .then((status) => {
      kept = { at: Date.now(), status };
      return status;
    })
    .finally(() => {
      asking = null;
    });
  return asking;
}

/** The last status read, without waiting (null before the first); asks again in the background when it's old. */
export function tailscaleNow() {
  if (!kept || Date.now() - kept.at >= KEEP_MS) void tailscaleStatus();
  return kept?.status ?? null;
}
