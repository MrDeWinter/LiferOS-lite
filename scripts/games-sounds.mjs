#!/usr/bin/env node
// The games' sound effects (src/lib/games/sounds.ts): public/games/sounds/<name>.ogg, Ogg Vorbis, mono, 48 kHz.
//
//   node scripts/games-sounds.mjs                  makes a placeholder for every sound that has no file yet
//   node scripts/games-sounds.mjs --placeholders   makes every placeholder again (writes over your own sounds!)
//   node scripts/games-sounds.mjs --from <folder>  brings in your own sounds: <folder>/<name>.wav (or .mp3,
//                                                  .flac, .ogg, .m4a), silence at the start cut, loudness evened out
//
// The placeholders are made here from scratch (tones and filtered noise), so they're LiferOS's own, MIT like the
// rest. ffmpeg encodes them (on the PATH, or LIFEROS_FFMPEG).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'public', 'games', 'sounds');
const FFMPEG = process.env.LIFEROS_FFMPEG || 'ffmpeg';
const SR = 48000;

// ---- A small synthesiser ---------------------------------------------------------------------------------------

let seed = 7;
const rnd = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed / 4294967296) * 2 - 1;
};

const make = (sec) => new Float32Array(Math.round(sec * SR));

/** An envelope: rises over `attack`, then falls by e every `decay` seconds (or holds, then releases). */
function envAt(t, { attack = 0.004, decay = 0.2, hold = 0 }) {
  if (t < 0) return 0;
  if (t < attack) return t / attack;
  if (t < attack + hold) return 1;
  return Math.exp(-(t - attack - hold) / decay);
}

const WAVES = {
  sine: (p) => Math.sin(2 * Math.PI * p),
  triangle: (p) => 1 - 4 * Math.abs(((p + 0.25) % 1) - 0.5),
  square: (p) => (p % 1 < 0.5 ? 1 : -1) * 0.6,
  saw: (p) => ((p % 1) * 2 - 1) * 0.6,
};

/** A tone gliding from f0 to f1 (exponentially), with an optional vibrato and its own low-pass. */
function tone(out, { at = 0, dur, f0, f1 = f0, wave = 'sine', gain = 1, attack, decay, hold, vibrato = 0, vibratoHz = 6, lp = 0 }) {
  const start = Math.round(at * SR);
  const n = Math.min(out.length - start, Math.round(dur * SR));
  let phase = 0;
  let y = 0;
  const a = lp ? 1 - Math.exp((-2 * Math.PI * lp) / SR) : 1;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = f0 * Math.pow(f1 / f0, t / dur) * (1 + vibrato * Math.sin(2 * Math.PI * vibratoHz * t));
    phase += f / SR;
    const x = WAVES[wave](phase) * envAt(t, { attack, decay: decay ?? dur / 4, hold });
    y += a * (x - y);
    out[start + i] += y * gain;
  }
}

/** Noise through a low-pass sweeping from lp0 to lp1 and a high-pass at hp. */
function noise(out, { at = 0, dur, gain = 1, attack, decay, hold, lp0 = 8000, lp1 = lp0, hp = 0 }) {
  const start = Math.round(at * SR);
  const n = Math.min(out.length - start, Math.round(dur * SR));
  let low = 0;
  let lowForHigh = 0;
  const b = hp ? 1 - Math.exp((-2 * Math.PI * hp) / SR) : 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const cut = lp0 * Math.pow(lp1 / lp0, t / dur);
    const a = 1 - Math.exp((-2 * Math.PI * cut) / SR);
    low += a * (rnd() - low);
    lowForHigh += b * (low - lowForHigh);
    const x = hp ? low - lowForHigh : low;
    out[start + i] += x * envAt(t, { attack, decay: decay ?? dur / 4, hold }) * gain;
  }
}

/** A bell: a few inharmonic partials. */
function bell(out, { at = 0, f, dur = 1, gain = 1, decay = 0.3 }) {
  for (const [ratio, g, d] of [
    [1, 1, 1],
    [2.76, 0.45, 0.6],
    [5.4, 0.25, 0.35],
    [8.93, 0.12, 0.2],
  ]) {
    tone(out, { at, dur, f0: f * ratio, gain: gain * g, attack: 0.002, decay: decay * d });
  }
}

/** A thump: a falling sine and a short click of noise. */
function thump(out, { at = 0, f0 = 150, f1 = 50, gain = 1, decay = 0.09, click = 0.5, clickLp = 2500 }) {
  tone(out, { at, dur: 0.35, f0, f1, gain, attack: 0.002, decay });
  noise(out, { at, dur: 0.08, gain: gain * click, attack: 0.001, decay: 0.02, lp0: clickLp });
}

/** A short echo, for space. */
function echo(out, { delay = 0.11, feedback = 0.3, mix = 0.35 }) {
  const d = Math.round(delay * SR);
  const wet = new Float32Array(out.length);
  for (let i = d; i < out.length; i++) wet[i] = out[i - d] + wet[i - d] * feedback;
  for (let i = 0; i < out.length; i++) out[i] += wet[i] * mix;
}

/** Peak at -1 dBFS (times `level`), with the last 8 ms faded out. */
function finish(out, level = 1) {
  let peak = 0;
  for (const x of out) peak = Math.max(peak, Math.abs(x));
  const k = peak > 0 ? (0.89 * level) / peak : 0;
  const fade = Math.round(0.008 * SR);
  for (let i = 0; i < out.length; i++) out[i] *= k * Math.min(1, (out.length - i) / fade);
  return out;
}

const note = (name) => {
  const m = /^([A-G])(#?)(\d)$/.exec(name);
  const semis = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 }[m[1]] + (m[2] ? 1 : 0) + (Number(m[3]) - 4) * 12;
  return 440 * Math.pow(2, semis / 12);
};

// ---- The placeholders ------------------------------------------------------------------------------------------

const PLACEHOLDERS = {
  'hit-1': () => {
    const o = make(0.32);
    thump(o, { f0: 170, f1: 55, click: 0.8 });
    return finish(o, 0.9);
  },
  'hit-2': () => {
    const o = make(0.32);
    thump(o, { f0: 150, f1: 48, click: 0.6, clickLp: 3200 });
    return finish(o, 0.9);
  },
  'hit-3': () => {
    const o = make(0.32);
    thump(o, { f0: 190, f1: 60, click: 0.9, clickLp: 2000, decay: 0.07 });
    return finish(o, 0.9);
  },
  critical: () => {
    const o = make(0.7);
    thump(o, { f0: 200, f1: 45, click: 1, decay: 0.12 });
    thump(o, { at: 0.08, f0: 140, f1: 40, click: 0.5, gain: 0.7 });
    bell(o, { at: 0.02, f: 1250, gain: 0.35, decay: 0.25 });
    return finish(o, 1);
  },
  charge: () => {
    const o = make(0.6);
    tone(o, { dur: 0.55, f0: 260, f1: 900, wave: 'saw', gain: 0.6, attack: 0.05, hold: 0.3, decay: 0.08, lp: 2200 });
    tone(o, { dur: 0.55, f0: 520, f1: 1800, gain: 0.3, attack: 0.05, hold: 0.3, decay: 0.08 });
    return finish(o, 0.7);
  },
  block: () => {
    const o = make(0.35);
    tone(o, { dur: 0.3, f0: 430, gain: 0.8, attack: 0.001, decay: 0.05 });
    tone(o, { dur: 0.3, f0: 690, gain: 0.5, attack: 0.001, decay: 0.035 });
    noise(o, { dur: 0.05, gain: 0.6, attack: 0.001, decay: 0.012, lp0: 1800 });
    return finish(o, 0.85);
  },
  victory: () => {
    const o = make(2.8);
    const line = [
      ['C4', 0, 0.14],
      ['E4', 0.14, 0.14],
      ['G4', 0.28, 0.14],
      ['C5', 0.42, 0.3],
      ['G4', 0.75, 0.14],
      ['C5', 0.9, 1.6],
    ];
    for (const [n, at, len] of line) {
      tone(o, { at, dur: len + 0.4, f0: note(n), wave: 'square', gain: 0.35, attack: 0.01, hold: len * 0.8, decay: 0.2, lp: 2600 });
      tone(o, { at, dur: len + 0.4, f0: note(n) * 2, gain: 0.15, attack: 0.01, hold: len * 0.8, decay: 0.2 });
    }
    for (const n of ['E4', 'G4']) tone(o, { at: 0.9, dur: 1.9, f0: note(n), wave: 'triangle', gain: 0.3, attack: 0.02, hold: 1.1, decay: 0.3 });
    echo(o, { delay: 0.14, feedback: 0.25, mix: 0.25 });
    return finish(o, 0.9);
  },
  coin: () => {
    const o = make(0.5);
    bell(o, { f: 1950, gain: 0.6, decay: 0.18 });
    bell(o, { at: 0.075, f: 2600, gain: 0.5, decay: 0.2 });
    return finish(o, 0.6);
  },
  rally: () => {
    const o = make(0.9);
    tone(o, { dur: 0.85, f0: 70, f1: 110, wave: 'saw', gain: 0.8, attack: 0.08, hold: 0.35, decay: 0.15, vibrato: 0.05, vibratoHz: 10, lp: 650 });
    noise(o, { dur: 0.85, gain: 0.5, attack: 0.08, hold: 0.35, decay: 0.15, lp0: 400, lp1: 700 });
    return finish(o, 0.9);
  },
  escape: () => {
    const o = make(1.2);
    noise(o, { dur: 0.6, gain: 0.8, attack: 0.15, decay: 0.12, lp0: 3500, lp1: 400, hp: 200 });
    tone(o, { at: 0.1, dur: 1, f0: 300, f1: 90, wave: 'triangle', gain: 0.5, attack: 0.05, decay: 0.3 });
    return finish(o, 0.75);
  },
  whoosh: () => {
    const o = make(0.35);
    noise(o, { dur: 0.33, gain: 1, attack: 0.12, decay: 0.06, lp0: 800, lp1: 5000, hp: 400 });
    return finish(o, 0.55);
  },
  boost: () => {
    const o = make(0.65);
    tone(o, { dur: 0.6, f0: 300, f1: 1400, wave: 'triangle', gain: 0.6, attack: 0.02, hold: 0.25, decay: 0.1 });
    noise(o, { dur: 0.6, gain: 0.4, attack: 0.15, hold: 0.15, decay: 0.1, lp0: 1500, lp1: 7000, hp: 600 });
    return finish(o, 0.7);
  },
  stumble: () => {
    const o = make(0.55);
    thump(o, { f0: 130, f1: 45, gain: 0.9, decay: 0.1 });
    tone(o, { at: 0.08, dur: 0.4, f0: 500, f1: 200, wave: 'triangle', gain: 0.4, attack: 0.01, decay: 0.12 });
    return finish(o, 0.85);
  },
  item: () => {
    const o = make(0.45);
    ['C6', 'G6', 'C7'].forEach((n, i) => tone(o, { at: i * 0.06, dur: 0.25, f0: note(n), wave: 'square', gain: 0.3, attack: 0.002, decay: 0.06, lp: 5000 }));
    return finish(o, 0.55);
  },
  fizzle: () => {
    const o = make(0.7);
    noise(o, { dur: 0.65, gain: 0.7, attack: 0.01, decay: 0.2, lp0: 6000, lp1: 1500, hp: 1200 });
    tone(o, { dur: 0.5, f0: 700, f1: 180, gain: 0.4, attack: 0.01, decay: 0.15 });
    return finish(o, 0.6);
  },
  lose: () => {
    const o = make(1.6);
    ['E4', 'D#4', 'D4'].forEach((n, i) => tone(o, { at: i * 0.32, dur: i === 2 ? 1.1 : 0.4, f0: note(n), f1: i === 2 ? note('C#4') : note(n), wave: 'triangle', gain: 0.6, attack: 0.01, hold: i === 2 ? 0.4 : 0.2, decay: 0.2 }));
    return finish(o, 0.75);
  },
  // Gear: a drop for each rarity, brighter and longer as it gets rarer; putting a piece on, mending, salvaging,
  // a warning that a piece is wearing out, and a break.
  'drop-common': () => {
    const o = make(0.4);
    thump(o, { f0: 220, f1: 110, gain: 0.6, decay: 0.05, click: 0.6, clickLp: 3500 });
    return finish(o, 0.5);
  },
  'drop-magic': () => {
    const o = make(0.8);
    thump(o, { f0: 220, f1: 110, gain: 0.5, decay: 0.05, click: 0.5, clickLp: 3500 });
    ['A5', 'E6'].forEach((n, i) => tone(o, { at: 0.06 + i * 0.07, dur: 0.5, f0: note(n), gain: 0.35, attack: 0.004, decay: 0.15 }));
    echo(o, { delay: 0.1, feedback: 0.25, mix: 0.25 });
    return finish(o, 0.6);
  },
  'drop-rare': () => {
    const o = make(1.1);
    thump(o, { f0: 240, f1: 120, gain: 0.5, decay: 0.05, click: 0.5, clickLp: 3500 });
    ['D5', 'A5', 'D6', 'F#6'].forEach((n, i) => bell(o, { at: 0.06 + i * 0.08, f: note(n), gain: 0.35, decay: 0.3 }));
    echo(o, { delay: 0.12, feedback: 0.3, mix: 0.3 });
    return finish(o, 0.7);
  },
  'drop-set': () => {
    const o = make(1.2);
    thump(o, { f0: 240, f1: 120, gain: 0.5, decay: 0.05, click: 0.5, clickLp: 3500 });
    ['G5', 'B5', 'D6', 'G6'].forEach((n, i) => tone(o, { at: 0.06 + i * 0.09, dur: 0.7, f0: note(n), wave: 'triangle', gain: 0.4, attack: 0.01, decay: 0.25, vibrato: 0.004 }));
    echo(o, { delay: 0.13, feedback: 0.3, mix: 0.3 });
    return finish(o, 0.75);
  },
  'drop-legendary': () => {
    const o = make(2.6);
    noise(o, { dur: 1.2, gain: 0.35, attack: 0.6, decay: 0.3, lp0: 800, lp1: 9000, hp: 400 });
    thump(o, { at: 0.55, f0: 120, f1: 45, gain: 0.9, decay: 0.2, click: 0.4 });
    ['C5', 'G5', 'C6', 'E6', 'G6', 'C7'].forEach((n, i) => bell(o, { at: 0.6 + i * 0.09, f: note(n), gain: 0.4, decay: 0.6 }));
    for (const n of ['C4', 'G4', 'E5']) tone(o, { at: 0.6, dur: 1.9, f0: note(n), wave: 'triangle', gain: 0.25, attack: 0.05, hold: 0.8, decay: 0.4 });
    echo(o, { delay: 0.16, feedback: 0.35, mix: 0.35 });
    return finish(o, 0.9);
  },
  equip: () => {
    const o = make(0.45);
    noise(o, { dur: 0.12, gain: 0.5, attack: 0.002, decay: 0.03, lp0: 5000, hp: 1200 });
    thump(o, { at: 0.08, f0: 300, f1: 150, gain: 0.5, decay: 0.04, click: 0.7, clickLp: 6000 });
    tone(o, { at: 0.09, dur: 0.3, f0: 1800, gain: 0.2, attack: 0.002, decay: 0.07 });
    return finish(o, 0.55);
  },
  mend: () => {
    const o = make(1);
    for (let i = 0; i < 3; i++) {
      thump(o, { at: i * 0.22, f0: 900, f1: 600, gain: 0.35, decay: 0.03, click: 0.9, clickLp: 7000 });
      bell(o, { at: i * 0.22, f: 1400 + i * 120, gain: 0.25, decay: 0.12 });
    }
    return finish(o, 0.6);
  },
  salvage: () => {
    const o = make(0.7);
    noise(o, { dur: 0.4, gain: 0.8, attack: 0.002, decay: 0.08, lp0: 7000, lp1: 1500, hp: 800 });
    for (let i = 0; i < 5; i++) tone(o, { at: 0.05 + i * 0.05, dur: 0.15, f0: 2400 + ((i * 397) % 900), gain: 0.15, attack: 0.001, decay: 0.03 });
    return finish(o, 0.6);
  },
  'wear-warning': () => {
    const o = make(0.7);
    ['E5', 'C5'].forEach((n, i) => tone(o, { at: i * 0.18, dur: 0.3, f0: note(n), wave: 'triangle', gain: 0.45, attack: 0.005, decay: 0.08 }));
    return finish(o, 0.55);
  },
  break: () => {
    const o = make(1);
    noise(o, { dur: 0.6, gain: 1, attack: 0.001, decay: 0.12, lp0: 9000, lp1: 1200, hp: 600 });
    thump(o, { f0: 180, f1: 60, gain: 0.7, decay: 0.12, click: 0.5 });
    tone(o, { at: 0.05, dur: 0.6, f0: 900, f1: 300, wave: 'saw', gain: 0.2, attack: 0.002, decay: 0.15, lp: 3000 });
    return finish(o, 0.8);
  },
};

// The names sounds.ts plays (SOUNDS, with `hit` in three takes). test:games checks every one has its file.
const NAMES = Object.keys(PLACEHOLDERS);

// ---- Writing --------------------------------------------------------------------------------------------------

function ffmpeg(args, input) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { input, maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`ffmpeg couldn't start (${r.error.message}). Install it, or point LIFEROS_FFMPEG at it.`);
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr.toString().trim()}`);
}

const outFile = (name) => path.join(OUT, `${name}.ogg`);

function writePlaceholder(name) {
  seed = [...name].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7);
  const samples = PLACEHOLDERS[name]();
  ffmpeg(['-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', 'pipe:0', '-c:a', 'libvorbis', '-q:a', '3', outFile(name)], Buffer.from(samples.buffer));
}

function bringIn(from, name) {
  const found = ['wav', 'flac', 'mp3', 'ogg', 'm4a', 'webm'].map((ext) => path.join(from, `${name}.${ext}`)).find(existsSync);
  if (!found) return false;
  // Silence before the sound starts is cut (so it's heard on time), and loudness is evened out across the set.
  const filter = 'silenceremove=start_periods=1:start_threshold=-50dB,loudnorm=I=-16:TP=-1.5:LRA=11';
  ffmpeg(['-i', found, '-af', filter, '-ac', '1', '-ar', String(SR), '-c:a', 'libvorbis', '-q:a', '4', outFile(name)]);
  return true;
}

const argv = process.argv.slice(2);
const fromAt = argv.indexOf('--from');
if (fromAt >= 0) {
  const from = path.resolve(argv[fromAt + 1] ?? '');
  if (!existsSync(from)) throw new Error(`No folder at ${from}.`);
  const brought = NAMES.filter((n) => bringIn(from, n));
  const unknown = readdirSync(from).filter((f) => /\.(wav|flac|mp3|ogg|m4a|webm)$/i.test(f) && !NAMES.includes(f.replace(/\.[^.]+$/, '')));
  console.log(`Brought in ${brought.length}: ${brought.join(', ') || 'none'}.`);
  if (unknown.length) console.log(`Not a sound the games play (left out): ${unknown.join(', ')}. The names are: ${NAMES.join(', ')}.`);
} else {
  const all = argv.includes('--placeholders');
  const made = [];
  for (const name of Object.keys(PLACEHOLDERS)) {
    if (!all && existsSync(outFile(name))) continue;
    writePlaceholder(name);
    made.push(name);
  }
  console.log(made.length ? `Made ${made.length}: ${made.join(', ')}.` : 'Every sound has its file.');
}
