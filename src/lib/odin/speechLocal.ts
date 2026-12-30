import type { SpeechReply, SpeechRequest } from './speechWorker';

/**
 * Odin's voice on this computer, page side: one speech worker (speechWorker.ts: Whisper and Kokoro) for the page,
 * started when the voice starts and closed ten minutes after it was last used (an idle LiferOS leaves a laptop
 * idle), so leaving Odin and coming back doesn't load the models again. Plus what the page does itself: catching
 * the microphone at 16 kHz and cutting it into what was said (`createUtteranceListener`), and playing Kokoro's
 * sentences one after another (`speakLocally`).
 */

const IDLE_CLOSE_MS = 10 * 60_000;

type Pending = { onReply: (reply: SpeechReply) => void };
/** A request before it's given its id (each kind keeps its own fields). */
type Unsent<T> = T extends unknown ? Omit<T, 'id'> : never;

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();
let idleTimer = 0;
type Loaded = { device: string; listenModel: string; speaks: boolean };
let loaded: Promise<Loaded> | null = null;
let speaks = false;

function ensureWorker(): Worker {
  window.clearTimeout(idleTimer);
  if (worker) return worker;
  worker = new Worker(new URL('./speechWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent<SpeechReply>) => pending.get(event.data.id)?.onReply(event.data);
  worker.onerror = (event) => {
    const message = event.message || 'The voice on this computer stopped.';
    for (const [id, p] of pending) p.onReply({ id, type: 'error', message });
    closeWorker();
  };
  return worker;
}

function closeWorker() {
  worker?.terminate();
  worker = null;
  loaded = null;
  voiceLoaded = null;
  speaks = false;
  pending.clear();
}

// Who is using the voice now (Odin's voice while it's on, Settings' Hear it while it plays).
let holders = 0;

/** Keeps the worker while something uses it (pair with releaseLocalSpeech). */
export function holdLocalSpeech() {
  holders += 1;
  window.clearTimeout(idleTimer);
}

/** Lets go of the worker: closed (freeing the graphics card) once nothing has held it for a while. */
export function releaseLocalSpeech() {
  holders = Math.max(0, holders - 1);
  window.clearTimeout(idleTimer);
  if (holders) return;
  idleTimer = window.setTimeout(() => {
    if (!pending.size && !holders) closeWorker();
  }, IDLE_CLOSE_MS);
}

function ask(request: Unsent<SpeechRequest>, onPart?: (reply: SpeechReply) => void): Promise<SpeechReply> {
  const w = ensureWorker();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, {
      onReply: (reply) => {
        if (reply.type === 'progress' || reply.type === 'audio') {
          onPart?.(reply);
          return;
        }
        pending.delete(id);
        if (reply.type === 'error') reject(new Error(reply.message));
        else resolve(reply);
      },
    });
    w.postMessage({ ...request, id } as SpeechRequest, request.type === 'transcribe' ? [request.audio.buffer] : []);
  });
}

export interface LoadProgress {
  loaded: number;
  total: number;
}

/** Loads Whisper and Kokoro (downloading them the first time); progress is summed over both. */
export function loadLocalSpeech(onProgress?: (p: LoadProgress) => void): Promise<Loaded> {
  if (!loaded) {
    const parts = { listen: { loaded: 0, total: 0 }, speak: { loaded: 0, total: 0 } };
    loaded = ask({ type: 'load', listen: true, speak: true }, (reply) => {
      if (reply.type !== 'progress') return;
      parts[reply.part] = { loaded: reply.loaded, total: reply.total };
      onProgress?.({ loaded: parts.listen.loaded + parts.speak.loaded, total: parts.listen.total + parts.speak.total });
    }).then((reply) => {
      const r = reply as Extract<SpeechReply, { type: 'ready' }>;
      speaks = r.speaks;
      return { device: r.device, listenModel: r.listenModel, speaks: r.speaks };
    });
    loaded.catch(() => {
      loaded = null;
    });
  }
  return loaded;
}

let voiceLoaded: Promise<Loaded> | null = null;

/** Loads Kokoro alone (Settings' Hear it: 326 MB the first time, without Whisper's 1.5 GB). */
export function loadLocalVoice(onProgress?: (p: LoadProgress) => void): Promise<Loaded> {
  if (loaded) return loaded;
  if (!voiceLoaded) {
    voiceLoaded = ask({ type: 'load', listen: false, speak: true }, (reply) => {
      if (reply.type === 'progress') onProgress?.({ loaded: reply.loaded, total: reply.total });
    }).then((reply) => {
      const r = reply as Extract<SpeechReply, { type: 'ready' }>;
      speaks = r.speaks;
      return { device: r.device, listenModel: r.listenModel, speaks: r.speaks };
    });
    voiceLoaded.catch(() => {
      voiceLoaded = null;
    });
  }
  return voiceLoaded;
}

/** Whether Whisper and Kokoro are loaded already (then the voice starts at once). */
export const localSpeechLoaded = () => Boolean(loaded);

/** Whether Kokoro reads answers here (it needs a graphics card; elsewhere the browser's voices do). */
export const localSpeechSpeaks = () => speaks;

/** What Whisper heard in 16 kHz mono audio ('' for nothing worth sending). */
export async function transcribeLocally(audio: Float32Array, language: string): Promise<string> {
  const reply = (await ask({ type: 'transcribe', audio, language })) as Extract<SpeechReply, { type: 'text' }>;
  return cleanTranscript(reply.text);
}

/**
 * Whisper's text without what it makes up from noise and silence ("Thank you.", "[Music]"), which is never a
 * question for the agent.
 */
export function cleanTranscript(text: string): string {
  const t = text
    .replace(/\[[^\]]*\]|\([^)]*\)|♪/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const bare = t.toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, '').trim();
  if (bare.length < 2) return '';
  if (/^(?:thank you|thanks|thank you very much|thanks for watching|thank you for watching|bye|you|okay|ok|so|um|uh|hmm|subtitles by.*|please subscribe.*)$/.test(bare)) return '';
  return t;
}

/** The Kokoro voices worth offering, best first (Kokoro's own grades), for Settings → Odin. */
export const KOKORO_VOICES: { id: string; label: string }[] = [
  { id: 'af_heart', label: 'Heart (American, warm)' },
  { id: 'af_bella', label: 'Bella (American)' },
  { id: 'af_nicole', label: 'Nicole (American, soft)' },
  { id: 'bf_emma', label: 'Emma (British)' },
  { id: 'am_michael', label: 'Michael (American)' },
  { id: 'am_fenrir', label: 'Fenrir (American, deep)' },
  { id: 'bm_george', label: 'George (British)' },
  { id: 'bm_fable', label: 'Fable (British)' },
];
export const DEFAULT_KOKORO_VOICE = 'af_heart';

export interface Speaking {
  /** Resolves when the last sentence has played or speaking was stopped; played is false when Kokoro made nothing. */
  done: Promise<{ played: boolean }>;
  stop(): void;
}

/** Reads text out with Kokoro, a sentence at a time: the first plays while the rest are made. */
export function speakLocally(text: string, voice: string, onLevel?: (level: number) => void): Speaking {
  const context = new AudioContext();
  void context.resume().catch(() => undefined);
  const analyser = context.createAnalyser();
  analyser.fftSize = 256;
  analyser.connect(context.destination);
  const sources: AudioBufferSourceNode[] = [];
  let stopped = false;
  let at = 0;
  let frame = 0;
  const level = new Uint8Array(analyser.frequencyBinCount);
  const meter = () => {
    if (stopped) return;
    analyser.getByteFrequencyData(level);
    let sum = 0;
    for (const v of level) sum += v;
    onLevel?.(sum / level.length / 160);
    frame = requestAnimationFrame(meter);
  };
  if (onLevel) meter();
  let finish: (result: { played: boolean }) => void = () => undefined;
  const done = new Promise<{ played: boolean }>((resolve) => {
    finish = resolve;
  });
  const close = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    onLevel?.(0);
    for (const s of sources) {
      try {
        s.stop();
      } catch {
        // already ended
      }
    }
    void context.close().catch(() => undefined);
    finish({ played: sources.length > 0 });
  };
  ask({ type: 'speak', text, voice }, (reply) => {
    if (stopped || reply.type !== 'audio') return;
    const buffer = context.createBuffer(1, reply.samples.length, reply.rate);
    buffer.copyToChannel(reply.samples as Float32Array<ArrayBuffer>, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(analyser);
    at = Math.max(at, context.currentTime + 0.05);
    source.start(at);
    at += buffer.duration;
    sources.push(source);
  }).then(
    () => {
      // Everything is made: finished when the last sentence has played.
      const last = sources[sources.length - 1];
      if (!last || stopped) close();
      else last.onended = close;
    },
    () => close(),
  );
  return { done, stop: close };
}

/** How an utterance ended (createUtteranceListener's `onUtterance`). */
export interface UtteranceEnd {
  /** Nothing was said since `onEarly` last handed over the speech: its audio holds every word of this one. */
  early: boolean;
  /** Cut at the length limit (25 s) while still speaking, not at a pause: more is coming. */
  cut: boolean;
}

/**
 * Catches the microphone at 16 kHz and hands over each thing said, cut where a pause of `pauseMs` follows speech
 * (sound clearly above the room's own noise, learned as it listens). `onSpeaking` says when speech starts and stops
 * (for the caption), and every `interimMs` while speaking `onSoFar` gets the speech so far (for a live caption).
 * `onEarly` gets the speech as soon as a pause begins (`earlyMs` of quiet), so it can be transcribed while the pause
 * runs on: when the pause ends the utterance with nothing said since, `onUtterance` says so (`early`), and that
 * transcript is the utterance's.
 */
export function createUtteranceListener(
  stream: MediaStream,
  {
    pauseMs,
    interimMs = 1200,
    earlyMs = 300,
    onUtterance,
    onSoFar,
    onEarly,
    onSpeaking,
  }: {
    pauseMs: number;
    interimMs?: number;
    earlyMs?: number;
    onUtterance: (audio: Float32Array, end: UtteranceEnd) => void;
    onSoFar?: (audio: Float32Array) => void;
    onEarly?: (audio: Float32Array) => void;
    onSpeaking?: (speaking: boolean) => void;
  },
): { pause(paused: boolean): void; close(): void } {
  const RATE = 16000;
  const FRAME = 512; // 32 ms
  const PRE_ROLL = 12; // frames kept from before speech started (~0.4 s)
  const MIN_VOICED = 10; // frames of speech for it to count (~0.3 s)
  const MAX_FRAMES = Math.round((25 * RATE) / FRAME);
  let context: AudioContext;
  try {
    // Chrome and Edge resample the microphone to the context's rate.
    context = new AudioContext({ sampleRate: RATE });
  } catch {
    context = new AudioContext();
  }
  void context.resume().catch(() => undefined);
  const rate = context.sampleRate;
  const source = context.createMediaStreamSource(stream);
  // ScriptProcessor keeps this in one file; 4096 samples is 0.26 s at 16 kHz.
  const processor = context.createScriptProcessor(4096, 1, 1);
  const mute = context.createGain();
  mute.gain.value = 0;
  source.connect(processor);
  processor.connect(mute);
  mute.connect(context.destination);

  let paused = false;
  let floor = 0.004; // the room's noise level
  let speaking = false;
  let voiced = 0;
  let quietMs = 0;
  let sinceInterim = 0;
  // onEarly has the speech up to this pause (cleared by the next loud frame).
  let earlyGiven = false;
  let frames: Float32Array[] = [];
  const before: Float32Array[] = [];
  let carry = new Float32Array(0);

  const toRate = (input: Float32Array): Float32Array => {
    if (rate === RATE) return input;
    const ratio = rate / RATE;
    const out = new Float32Array(Math.floor(input.length / ratio));
    for (let i = 0; i < out.length; i++) out[i] = input[Math.floor(i * ratio)]!;
    return out;
  };
  const joined = (list: Float32Array[]) => {
    const out = new Float32Array(list.reduce((n, f) => n + f.length, 0));
    let o = 0;
    for (const f of list) {
      out.set(f, o);
      o += f.length;
    }
    return out;
  };
  const end = (cut: boolean) => {
    const enough = voiced >= MIN_VOICED;
    const audio = joined(frames);
    const early = earlyGiven && !cut;
    speaking = false;
    voiced = 0;
    quietMs = 0;
    earlyGiven = false;
    frames = [];
    onSpeaking?.(false);
    if (enough) onUtterance(audio, { early, cut });
  };

  processor.onaudioprocess = (event) => {
    if (paused) return;
    const incoming = toRate(event.inputBuffer.getChannelData(0));
    const all = new Float32Array(carry.length + incoming.length);
    all.set(carry);
    all.set(incoming, carry.length);
    let offset = 0;
    for (; offset + FRAME <= all.length; offset += FRAME) {
      const frame = all.slice(offset, offset + FRAME);
      let sum = 0;
      for (const v of frame) sum += v * v;
      const rms = Math.sqrt(sum / FRAME);
      // The noise floor follows quiet stretches quickly and loud ones slowly.
      floor = rms < floor ? floor * 0.9 + rms * 0.1 : floor * 0.998 + rms * 0.002;
      const loud = rms > Math.max(0.012, floor * 3);
      if (!speaking) {
        before.push(frame);
        if (before.length > PRE_ROLL) before.shift();
        if (loud) {
          voiced += 1;
          if (voiced >= 2) {
            speaking = true;
            frames = [...before];
            before.length = 0;
            quietMs = 0;
            sinceInterim = 0;
            earlyGiven = false;
            onSpeaking?.(true);
          }
        } else voiced = 0;
        continue;
      }
      frames.push(frame);
      if (loud) {
        voiced += 1;
        quietMs = 0;
        earlyGiven = false;
      } else quietMs += (FRAME / RATE) * 1000;
      sinceInterim += (FRAME / RATE) * 1000;
      if (onEarly && !earlyGiven && quietMs >= earlyMs && quietMs < pauseMs && voiced >= MIN_VOICED) {
        earlyGiven = true;
        onEarly(joined(frames));
      } else if (onSoFar && sinceInterim >= interimMs && voiced >= MIN_VOICED && !earlyGiven) {
        sinceInterim = 0;
        onSoFar(joined(frames));
      }
      if (quietMs >= pauseMs) end(false);
      else if (frames.length >= MAX_FRAMES) end(true);
    }
    carry = all.slice(offset);
  };

  return {
    pause(value: boolean) {
      paused = value;
      if (value && speaking) {
        speaking = false;
        voiced = 0;
        earlyGiven = false;
        frames = [];
        onSpeaking?.(false);
      }
    },
    close() {
      processor.onaudioprocess = null;
      try {
        source.disconnect();
        processor.disconnect();
        mute.disconnect();
      } catch {
        // already disconnected
      }
      void context.close().catch(() => undefined);
    },
  };
}
