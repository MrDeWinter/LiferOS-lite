// LiferOS's focus sessions, and the watch of time on this computer during them (the focus clock in the top bar,
// src/lib/temple/focus.ts). It runs in the desktop suite and looks only while someone's session runs (Work, open-ended
// or timed, or Deep focus, timed), for one person at a time per computer: every few seconds ActivityWatch.cs says
// which app is in front, its window title, how long since the keyboard or mouse was last used, and whether the
// screen is locked. Those become spans of time (the app, the title, whether someone was there), kept on this
// computer in a file a day for 30 days; titles never leave it. Each session that ends is kept too (sessions.jsonl:
// how long, whether it ran its course, what its time went on), and a timed one ends by itself. LiferOS's pages ask
// for each day's summary (computerKinds.mjs: minutes of work, reading and distraction, and their blocks) and the
// sessions, and turn them into XP themselves. Input that arrives at an even beat for minutes with nothing else
// changing (a mouse jiggler) doesn't count. One LiferOS per computer watches (lock.json); the others only read.
// LIFEROS_ACTIVITY_DIR keeps it in another folder (tests); tests hand in their own sampler and clock (startActivity).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PRESENT_MS, TIME_KINDS, classify, steadyInput, summarizeDay } from '../../src/lib/temple/computerKinds.mjs';

const CS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ActivityWatch.cs');
const EVERY_MS = 5000;
/** Spans are written at least this often (a hard stop loses at most this much). */
const SPAN_MAX_MS = 5 * 60_000;
/** Samples further apart than this (sleep, a restart) end a span. */
const GAP_MS = 30_000;
const KEEP_DAYS = 30;
const LOCK_STALE_MS = 2 * 60_000;

const SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$ProgressPreference = 'SilentlyContinue'",
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
  'Add-Type -Path $env:LIFEROS_ACTIVITY_CS',
  '[LiferosActivityWatch]::Run([int]$env:LIFEROS_ACTIVITY_PARENT, [int]$env:LIFEROS_ACTIVITY_EVERY)',
].join('\n');

const dir = () => process.env.LIFEROS_ACTIVITY_DIR || path.join(os.homedir(), '.liferos', 'activity');
const settingsFile = () => path.join(dir(), 'settings.json');
const lockFile = () => path.join(dir(), 'lock.json');
const safe = (person) => String(person ?? '').replace(/[^\w-]/g, '').slice(0, 80);
const personDir = (person) => path.join(dir(), 'people', safe(person));
const daysDir = (person) => path.join(personDir(person), 'days');
const labelsFile = (person) => path.join(personDir(person), 'labels.json');
const sessionsFile = (person) => path.join(personDir(person), 'sessions.jsonl');
/** The longest a session runs (an open-ended one left on overnight ends here). */
const SESSION_MAX_MS = 12 * 3_600_000;

const pad = (n) => String(n).padStart(2, '0');
/** The day a moment falls on, in this computer's time. */
export function dayOf(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
const startOfDay = (ms) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
const nextDay = (ms) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
};
const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2));
  fs.renameSync(temp, file);
}

// ---- State ------------------------------------------------------------------------------------------------------

/**
 * The session running now, if any: whose, Work or Deep focus, since when, how long it's meant to run (null: as long as
 * the person works), and its pauses.
 * @typedef {{ id: string, person: string, kind: 'work' | 'deep', startedAt: number, minutes: number | null, pausedAt: number | null, pausedMs: number }} Session
 */
/** @type {{ machine: string, session: Session | null }} */
let settings = { machine: '', session: null };
let started = false;
let makeSampler = defaultSampler;
let clock = () => Date.now();
let sampler = null;
let holding = false;
let lockTimer = null;
let cleanTimer = null;
let sessionTimer = null;
/** The session that ended last, for its person's screens to sum up (a timed one ends with nobody pressing anything). */
let lastEnded = null;
let problem = null;
/** The span being watched now, and what was seen last. */
let current = null;
let seenNow = null;
let inputs = [];
let steady = false;
let writing = Promise.resolve();

function loadSettings() {
  const saved = readJson(settingsFile(), {});
  const s = saved.session;
  settings = {
    machine: typeof saved.machine === 'string' && saved.machine ? saved.machine : randomUUID(),
    session:
      s && typeof s.person === 'string' && Number.isFinite(s.startedAt) && (s.kind === 'work' || s.kind === 'deep')
        ? { id: String(s.id || randomUUID()), person: s.person, kind: s.kind, startedAt: s.startedAt, minutes: Number.isFinite(s.minutes) ? s.minutes : null, pausedAt: Number.isFinite(s.pausedAt) ? s.pausedAt : null, pausedMs: Number(s.pausedMs) || 0 }
        : null,
  };
  if (!saved.machine || 'person' in saved) writeJson(settingsFile(), settings);
}
const saveSettings = () => writeJson(settingsFile(), settings);

// ---- Spans --------------------------------------------------------------------------------------------------------

function append(person, span) {
  const line = `${JSON.stringify({ s: span.s, e: span.e, exe: span.exe, app: span.app, title: span.title, on: span.on, ...(span.steady ? { steady: true } : {}) })}\n`;
  const file = path.join(daysDir(person), `${dayOf(span.s)}.jsonl`);
  writing = writing.then(() => fsp.mkdir(path.dirname(file), { recursive: true }).then(() => fsp.appendFile(file, line))).catch(() => undefined);
}

/** A note beside the spans (a beat found after it began). */
function mark(person, note) {
  const file = path.join(daysDir(person), `${dayOf(note.s)}.jsonl`);
  const line = `${JSON.stringify(note)}\n`;
  writing = writing.then(() => fsp.mkdir(path.dirname(file), { recursive: true }).then(() => fsp.appendFile(file, line))).catch(() => undefined);
}

/** Ends the span being watched (at `at` when the next sample came soon after), split at midnight. */
function close(at) {
  if (!current) return;
  const span = current;
  current = null;
  if (at !== undefined && at > span.e && at - span.e <= GAP_MS) span.e = at;
  let s = span.s;
  while (s < span.e) {
    const e = Math.min(span.e, nextDay(s));
    if (e > s) append(span.person, { ...span, s, e });
    s = e;
  }
}

const sameSpan = (a, b) => a.exe === b.exe && a.title === b.title && a.on === b.on && Boolean(a.steady) === Boolean(b.steady);

/** One sample from the watcher. */
export function onSample(o) {
  const t = Number(o?.t) || clock();
  problem = typeof o?.problem === 'string' ? o.problem : null;
  checkSession();
  const person = settings.session && !settings.session.pausedAt ? settings.session.person : null;
  if (!person || o.locked || !o.exe) {
    close(t);
    seenNow = o.locked ? { locked: true, t } : null;
    return;
  }
  // When input last happened: a new moment each time something was touched.
  const input = t - (Number(o.idle) || 0);
  if (!inputs.length || Math.abs(input - inputs[inputs.length - 1]) > 1500) {
    inputs.push(input);
    if (inputs.length > 20) inputs.shift();
  }
  const next = { person, exe: String(o.exe), app: String(o.app ?? o.exe), title: String(o.title ?? '').slice(0, 300), on: (Number(o.idle) || 0) < PRESENT_MS };
  // A steady beat counts only while nothing else changes (the same window, no new title).
  const wasSteady = steady;
  steady = Boolean(current && current.exe === next.exe && current.title === next.title && steadyInput(inputs));
  if (!steady && current && (current.exe !== next.exe || current.title !== next.title)) inputs = inputs.slice(-1);
  // Told apart only after several beats: the time since the beat began in this window doesn't count either.
  if (steady && !wasSteady) mark(person, { mark: 'steady', s: inputs[inputs.length - 9], e: t, exe: next.exe, title: next.title });
  next.steady = steady;
  seenNow = { ...next, t };
  if (current && sameSpan(current, next) && current.person === person && t - current.e <= GAP_MS && dayOf(current.s) === dayOf(t) && t - current.s < SPAN_MAX_MS) {
    current.e = t;
    return;
  }
  const contiguous = current && t - current.e <= GAP_MS;
  close(contiguous ? t : undefined);
  current = { ...next, s: t, e: t };
}

// ---- The sampler (ActivityWatch.cs through PowerShell) ----------------------------------------------------------

function defaultSampler(sample, ended) {
  if (process.platform !== 'win32') return null;
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], {
    windowsHide: true,
    // No input: PowerShell given an input pipe waits for it to close.
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, LIFEROS_ACTIVITY_CS: CS, LIFEROS_ACTIVITY_PARENT: String(process.pid), LIFEROS_ACTIVITY_EVERY: String(EVERY_MS) },
  });
  let buffer = '';
  let err = '';
  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let at;
    while ((at = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, at).trim();
      buffer = buffer.slice(at + 1);
      if (!line) continue;
      try {
        sample(JSON.parse(line));
      } catch {
        // not a sample
      }
    }
  });
  child.stderr.on('data', (chunk) => (err += chunk.toString('utf8')));
  child.on('error', (error) => ended(error.message));
  child.on('close', (code) => ended(code ? err.replace(/#< CLIXML/g, '').replace(/<Objs[\s\S]*?<\/Objs>/g, '').trim().split(/\r?\n/)[0] || `stopped (${code})` : null));
  return { stop: () => child.kill() };
}

function ensureSampler() {
  const wanted = started && holding && Boolean(settings.session) && !settings.session.pausedAt;
  if (wanted && !sampler) {
    sampler = makeSampler(onSample, (why) => {
      sampler = null;
      close();
      if (why) problem = `The watch stopped: ${why}`;
      // Started again in a moment while it's still wanted.
      if (started) setTimeout(ensureSampler, 10_000).unref?.();
    });
  } else if (!wanted && sampler) {
    const s = sampler;
    sampler = null;
    close();
    s.stop();
  }
}

// ---- One watcher per computer -------------------------------------------------------------------------------------

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
};

function takeLock() {
  const lock = readJson(lockFile(), null);
  const mine = lock?.pid === process.pid;
  const free = !lock || mine || !Number.isFinite(lock.at) || Date.now() - lock.at > LOCK_STALE_MS || !alive(lock.pid);
  holding = free;
  if (free) writeJson(lockFile(), { pid: process.pid, at: Date.now() });
  ensureSampler();
}

function dropLock() {
  const lock = readJson(lockFile(), null);
  if (lock?.pid === process.pid) fs.rmSync(lockFile(), { force: true });
  holding = false;
}

/** Day files older than KEEP_DAYS go, for everyone. */
function cleanOld() {
  const oldest = dayOf(Date.now() - KEEP_DAYS * 86_400_000);
  let people = [];
  try {
    people = fs.readdirSync(path.join(dir(), 'people'));
  } catch {
    return;
  }
  for (const p of people) {
    let files = [];
    try {
      files = fs.readdirSync(path.join(dir(), 'people', p, 'days'));
    } catch {
      continue;
    }
    for (const f of files) if (f.slice(0, 10) < oldest) fs.rmSync(path.join(dir(), 'people', p, 'days', f), { force: true });
  }
}

/** Starts the watch with this dev server (sampling only while a session runs). Tests hand in a sampler and a clock. */
export function startActivity({ sampler: custom, now } = {}) {
  if (started) return;
  started = true;
  if (custom) makeSampler = custom;
  if (now) clock = now;
  loadSettings();
  cleanOld();
  takeLock();
  // Kept fresh while held; taken over within 15 s when the LiferOS holding it stops (a dev server restarting in place).
  lockTimer = setInterval(takeLock, 15_000);
  lockTimer.unref?.();
  cleanTimer = setInterval(cleanOld, 6 * 3_600_000);
  cleanTimer.unref?.();
  // A timed session ends when its time is up, whatever the samples are doing.
  sessionTimer = setInterval(checkSession, 5000);
  sessionTimer.unref?.();
}

export async function stopActivity() {
  if (!started) return;
  started = false;
  clearInterval(lockTimer);
  clearInterval(cleanTimer);
  clearInterval(sessionTimer);
  ensureSampler();
  close();
  dropLock();
  await writing;
}

// ---- What the pages ask ---------------------------------------------------------------------------------------------

function readLabels(person) {
  const raw = readJson(labelsFile(person), {});
  const clean = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => k && TIME_KINDS.includes(v)));
  return { apps: clean(raw.apps), sites: clean(raw.sites) };
}

/** A day's spans for a person: what's written, plus the one being watched. */
function spansOf(person, day) {
  let text = '';
  try {
    text = fs.readFileSync(path.join(daysDir(person), `${day}.jsonl`), 'utf8');
  } catch {
    text = '';
  }
  const spans = [];
  const beats = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const s = JSON.parse(line);
      if (!Number.isFinite(s.s) || !Number.isFinite(s.e)) continue;
      if (s.mark === 'steady') beats.push(s);
      else spans.push(s);
    } catch {
      // a line cut short
    }
  }
  if (current && current.person === person && dayOf(current.s) === day && current.e > current.s) spans.push({ ...current });
  // A window's time during a beat found later counts as the beat (a span is split where the beat began and ended).
  let out = spans;
  for (const b of beats) {
    out = out.flatMap((span) => {
      if (span.steady || span.exe !== b.exe || span.title !== b.title || span.s >= b.e || span.e <= b.s) return [span];
      const parts = [];
      if (span.s < b.s) parts.push({ ...span, e: b.s });
      parts.push({ ...span, s: Math.max(span.s, b.s), e: Math.min(span.e, b.e), steady: true });
      if (span.e > b.e) parts.push({ ...span, s: b.e });
      return parts;
    });
  }
  return out;
}

const daysBetween = (from, to) => {
  const out = [];
  const end = new Date(`${to}T12:00:00`);
  for (let d = new Date(`${from}T12:00:00`); d <= end && out.length < 32; d.setDate(d.getDate() + 1)) out.push(dayOf(d.getTime()));
  return out;
};

const plain = (status, error) => ({ status, json: { error } });

/** How long a session has run, without its pauses. */
const elapsedOf = (session, now = clock()) => Math.max(0, (session.pausedAt ?? now) - session.startedAt - session.pausedMs);

/** A session's spans: those of its days that fall between its start and its end. */
function sessionSpans(person, from, to) {
  return daysBetween(dayOf(from), dayOf(to))
    .flatMap((day) => spansOf(person, day))
    .filter((span) => span.e > from && span.s < to)
    .map((span) => ({ ...span, s: Math.max(span.s, from), e: Math.min(span.e, to) }));
}

/** What a session's time went on (no titles). */
function sessionTime(person, from, to) {
  const summary = summarizeDay(sessionSpans(person, from, to), readLabels(person));
  return { ms: summary.ms, blocks: summary.blocks, top: summary.top.slice(0, 5), steadyMs: summary.steadyMs };
}

/**
 * Ends the session running now (completed: it ran its course): the looking stops at once, and its record is made
 * once its last spans are written (answers it).
 */
function endSession(completed) {
  const session = settings.session;
  if (!session) return Promise.resolve(null);
  const now = clock();
  close(now);
  const endedAt = session.pausedAt ?? now;
  const activeMs = elapsedOf(session, now);
  settings = { ...settings, session: null };
  saveSettings();
  ensureSampler();
  const done = writing.then(async () => {
    const record = { id: session.id, kind: session.kind, startedAt: session.startedAt, endedAt, minutes: session.minutes, completed, activeMs, ...sessionTime(session.person, session.startedAt, endedAt) };
    lastEnded = { person: session.person, record };
    await fsp.mkdir(personDir(session.person), { recursive: true });
    await fsp.appendFile(sessionsFile(session.person), `${JSON.stringify(record)}\n`);
    return record;
  });
  writing = done.then(
    () => undefined,
    () => undefined,
  );
  return done;
}

/** A timed session whose time is up ends by itself; an open-ended one ends after SESSION_MAX_MS. */
function checkSession() {
  const session = settings.session;
  if (!session || session.pausedAt) return;
  const elapsed = elapsedOf(session);
  if (session.minutes && elapsed >= session.minutes * 60_000) void endSession(true);
  else if (elapsed >= SESSION_MAX_MS) void endSession(false);
}

function readSessions(person) {
  let text = '';
  try {
    text = fs.readFileSync(sessionsFile(person), 'utf8');
  } catch {
    return [];
  }
  const list = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      if (r && typeof r.id === 'string' && Number.isFinite(r.startedAt)) list.push(r);
    } catch {
      // a line cut short
    }
  }
  return list;
}

/** Looks at the lock now (tests; the watch itself looks every 15 seconds). */
export const lookAtLock = () => takeLock();

export async function handleActivity(action, body = {}) {
  // What's been written is read back whole.
  await writing;
  checkSession();
  const person = typeof body.person === 'string' ? safe(body.person) : '';
  const session = settings.session;
  const mine = Boolean(person) && session?.person === person;
  const now = clock();
  switch (action) {
    case 'status': {
      let showing = null;
      if (mine && seenNow && !session.pausedAt) {
        if (seenNow.locked) showing = { locked: true };
        else {
          const c = classify(seenNow, readLabels(person));
          showing = { name: c.name, kind: c.kind, title: seenNow.title, present: seenNow.on, steady: Boolean(seenNow.steady) };
        }
      }
      const elapsed = mine ? elapsedOf(session, now) : 0;
      const ended = lastEnded && lastEnded.person === person && now - lastEnded.record.endedAt < 30 * 60_000 ? lastEnded.record : null;
      return {
        status: 200,
        json: {
          available: process.platform === 'win32' || makeSampler !== defaultSampler,
          session: mine
            ? {
                id: session.id,
                kind: session.kind,
                startedAt: session.startedAt,
                minutes: session.minutes,
                paused: Boolean(session.pausedAt),
                elapsedMs: elapsed,
                remainingMs: session.minutes ? Math.max(0, session.minutes * 60_000 - elapsed) : null,
                soFar: sessionTime(person, session.startedAt, now).ms,
              }
            : null,
          // Someone else's session runs on this computer (one at a time).
          busy: Boolean(session) && !mine,
          ended,
          watching: mine && Boolean(sampler),
          // Another LiferOS on this computer watches (a second dev server): this one only reads.
          elsewhere: Boolean(session) && !holding,
          now: showing,
          machine: settings.machine,
          computer: os.hostname(),
          problem: mine ? problem : null,
        },
      };
    }
    case 'begin': {
      if (!person) return plain(400, 'Who is it for?');
      if (session && !mine) return { status: 409, json: { error: 'Someone else’s focus session is running on this computer.' } };
      const kind = body.kind === 'deep' ? 'deep' : 'work';
      const minutes = Number(body.minutes);
      const planned = Number.isFinite(minutes) && minutes > 0 ? Math.min(Math.round(minutes), 12 * 60) : null;
      if (kind === 'deep' && !planned) return plain(400, 'Deep focus runs for a set time.');
      if (mine) await endSession(false);
      close();
      settings = { ...settings, session: { id: randomUUID(), person, kind, startedAt: now, minutes: planned, pausedAt: null, pausedMs: 0 } };
      saveSettings();
      lastEnded = null;
      ensureSampler();
      return handleActivity('status', { person });
    }
    case 'pause':
    case 'resume': {
      if (!mine) return plain(403, 'You have no focus session running on this computer.');
      if (action === 'pause' && !session.pausedAt) {
        close(now);
        settings = { ...settings, session: { ...session, pausedAt: now } };
      } else if (action === 'resume' && session.pausedAt) {
        settings = { ...settings, session: { ...session, pausedAt: null, pausedMs: session.pausedMs + (now - session.pausedAt) } };
      }
      saveSettings();
      ensureSampler();
      return handleActivity('status', { person });
    }
    case 'end': {
      if (!mine) return plain(403, 'You have no focus session running on this computer.');
      const record = await endSession(false);
      return { status: 200, json: { ended: record } };
    }
    case 'sessions': {
      if (!person) return plain(400, 'Who is it for?');
      const to = isDay(body.to) ? body.to : dayOf(now);
      const from = isDay(body.from) ? body.from : to;
      return { status: 200, json: { machine: settings.machine, sessions: readSessions(person).filter((r) => dayOf(r.startedAt) >= from && dayOf(r.startedAt) <= to) } };
    }
    case 'forget': {
      if (!person) return plain(400, 'Who is it for?');
      if (mine) {
        current = null;
        seenNow = null;
      }
      await writing;
      fs.rmSync(daysDir(person), { recursive: true, force: true });
      fs.rmSync(sessionsFile(person), { force: true });
      if (lastEnded?.person === person) lastEnded = null;
      return { status: 200, json: { forgotten: true } };
    }
    case 'summary': {
      if (!person) return plain(400, 'Who is it for?');
      const to = isDay(body.to) ? body.to : dayOf(now);
      const from = isDay(body.from) ? body.from : to;
      const labels = readLabels(person);
      const days = daysBetween(from, to).map((day) => ({ day, ...summarizeDay(spansOf(person, day), labels) }));
      return { status: 200, json: { machine: settings.machine, days } };
    }
    case 'details': {
      if (!person) return plain(400, 'Who is it for?');
      const day = isDay(body.day) ? body.day : dayOf(now);
      const labels = readLabels(person);
      const rows = [];
      for (const span of spansOf(person, day).sort((a, b) => a.s - b.s)) {
        const c = classify(span, labels);
        const last = rows[rows.length - 1];
        // Neighbouring spans of the same window read as one row.
        if (last && last.key === `${c.type}:${c.key}` && last.title === span.title && last.steady === Boolean(span.steady) && span.s - last.e <= GAP_MS) {
          last.e = span.e;
          if (span.on) last.presentMs += span.e - span.s;
          continue;
        }
        rows.push({ s: span.s, e: span.e, name: c.name, kind: c.kind, type: c.type, key: `${c.type}:${c.key}`, labelKey: c.key, guessed: c.guessed, title: span.title, presentMs: span.on ? span.e - span.s : 0, steady: Boolean(span.steady) });
      }
      return { status: 200, json: { day, rows: rows.slice(-2000) } };
    }
    case 'seen': {
      if (!person) return plain(400, 'Who is it for?');
      const labels = readLabels(person);
      const days = Math.min(30, Math.max(1, Number(body.days) || 7));
      const total = new Map();
      for (const day of daysBetween(dayOf(now - (days - 1) * 86_400_000), dayOf(now))) {
        for (const span of spansOf(person, day)) {
          if (!span.on) continue;
          const c = classify(span, labels);
          const key = `${c.type}:${c.key}`;
          const row = total.get(key) ?? { type: c.type, key: c.key, name: c.name, kind: c.kind, guessed: c.guessed, ms: 0 };
          row.ms += span.e - span.s;
          total.set(key, row);
        }
      }
      return { status: 200, json: { items: [...total.values()].sort((a, b) => b.ms - a.ms).slice(0, 60), labels } };
    }
    case 'label': {
      if (!person) return plain(400, 'Who is it for?');
      const type = body.type === 'site' ? 'sites' : body.type === 'app' ? 'apps' : null;
      const key = typeof body.key === 'string' ? body.key.toLowerCase().slice(0, 120) : '';
      if (!type || !key) return plain(400, 'Which app or site?');
      const labels = readLabels(person);
      if (TIME_KINDS.includes(body.kind)) labels[type][key] = body.kind;
      else delete labels[type][key];
      writeJson(labelsFile(person), labels);
      return { status: 200, json: { labels } };
    }
    default:
      return plain(404, 'There’s no such thing to ask the watch.');
  }
}
