/// <reference lib="webworker" />
/**
 * Odin's voice on this computer (speechLocal.ts talks to it): Whisper turns speech into text and Kokoro reads answers
 * out, both open models run by transformers.js in this worker, on the graphics card (WebGPU) when there is one, so
 * the globe never waits for them. Which models is voiceFiles.ts. In the desktop app they come from LiferOS's own store on
 * this computer (vite-plugins/models.mjs: each file from Hugging Face once, then from disk), because the browser's cache
 * quietly refused Whisper's 1.3 GB encoder and every start downloaded it again; on the website, from Hugging Face
 * through the browser's cache. Nothing that's said leaves the computer.
 */
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { KokoroTTS, TextSplitterStream } from 'kokoro-js';
import { MODELS_HOST, listenChoice, speakChoice, voiceSetup } from './voiceFiles';

export type SpeechRequest =
  | { id: number; type: 'load'; listen: boolean; speak: boolean }
  | { id: number; type: 'transcribe'; audio: Float32Array; language: string }
  | { id: number; type: 'speak'; text: string; voice: string; speed?: number };

export type SpeechReply =
  | { id: number; type: 'progress'; part: 'listen' | 'speak'; loaded: number; total: number }
  | { id: number; type: 'ready'; device: string; listenModel: string; speaks: boolean }
  | { id: number; type: 'text'; text: string; ms: number }
  | { id: number; type: 'audio'; samples: Float32Array; rate: number; text: string }
  | { id: number; type: 'done'; ms: number }
  | { id: number; type: 'error'; message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
env.allowLocalModels = false;
if (MODELS_HOST) {
  env.remoteHost = new URL(MODELS_HOST, scope.location.origin).href;
  env.useBrowserCache = false;
  // What the browser's cache kept before (half of it, without Whisper's encoder) is kept on disk now.
  void caches.delete('transformers-cache').catch(() => undefined);
}

type Device = 'webgpu' | 'wasm';
interface Setup {
  device: Device;
  f16: boolean;
}

let setup: Promise<Setup> | null = null;
let listener: Promise<AutomaticSpeechRecognitionPipeline> | null = null;
let listenModel = '';
let speaker: Promise<KokoroTTS> | null = null;

/** WebGPU when the browser gives a graphics card (with half precision if it can), else the processor. */
function deviceSetup(): Promise<Setup> {
  setup ||= voiceSetup();
  return setup;
}

/** Download progress of a model's files, summed, for "Getting the voice ready · 40 %". */
function progressOf(id: number, part: 'listen' | 'speak') {
  const files = new Map<string, { loaded: number; total: number }>();
  return (p: { status?: string; file?: string; loaded?: number; total?: number }) => {
    if (p.status !== 'progress' || !p.file) return;
    files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
    let loaded = 0;
    let total = 0;
    for (const f of files.values()) {
      loaded += f.loaded;
      total += f.total;
    }
    reply({ id, type: 'progress', part, loaded, total });
  };
}

/** Whisper, as voiceFiles.ts chooses it for this computer. */
function loadListener(id: number): Promise<AutomaticSpeechRecognitionPipeline> {
  listener ||= (async () => {
    const chosen = await deviceSetup();
    const { device } = chosen;
    const { model, dtype } = listenChoice(chosen);
    listenModel = model;
    // pipeline()'s own type is a union of every task, too big for TypeScript.
    const makePipeline = pipeline as unknown as (task: string, model: string, options: object) => Promise<AutomaticSpeechRecognitionPipeline>;
    const asr = await makePipeline('automatic-speech-recognition', model, {
      device,
      dtype,
      progress_callback: progressOf(id, 'listen'),
    });
    // The first run compiles the graphics card's programs: done now, not on the first question.
    await asr(new Float32Array(16000), { language: 'en', task: 'transcribe' } as never);
    return asr;
  })();
  listener.catch(() => {
    listener = null;
  });
  return listener;
}

/** Kokoro, as voiceFiles.ts chooses it for this computer. */
function loadSpeaker(id: number): Promise<KokoroTTS> {
  speaker ||= (async () => {
    const chosen = await deviceSetup();
    const { device } = chosen;
    const { model, dtype } = speakChoice(chosen);
    const tts = await KokoroTTS.from_pretrained(model, {
      dtype: dtype as never,
      device,
      progress_callback: progressOf(id, 'speak') as never,
    });
    // The first sentence compiles the graphics card's programs (3 s): done now, not on the first answer.
    await tts.generate('Ready.', { voice: 'af_heart' });
    return tts;
  })();
  speaker.catch(() => {
    speaker = null;
  });
  return speaker;
}

function reply(message: SpeechReply, transfer: Transferable[] = []) {
  scope.postMessage(message, transfer);
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

// One run at a time per model: the live caption's transcriptions and the final one share Whisper.
const queues = { transcribe: Promise.resolve(), speak: Promise.resolve(), load: Promise.resolve() };

scope.onmessage = (event: MessageEvent<SpeechRequest>) => {
  const request = event.data;
  queues[request.type] = queues[request.type].then(() => handle(request));
};

async function handle(request: SpeechRequest) {
  const { id } = request;
  try {
    if (request.type === 'load') {
      // Kokoro on the processor is slower than speech itself: there the browser's voices read the answers.
      const { device } = await deviceSetup();
      const speaks = request.speak && device === 'webgpu';
      await Promise.all([request.listen ? loadListener(id) : null, speaks ? loadSpeaker(id) : null]);
      reply({ id, type: 'ready', device, listenModel, speaks });
      return;
    }
    if (request.type === 'transcribe') {
      const started = performance.now();
      const asr = await loadListener(id);
      const out = (await asr(request.audio, { language: request.language || null, task: 'transcribe' } as never)) as { text?: string } | { text?: string }[];
      const text = (Array.isArray(out) ? out.map((o) => o.text ?? '').join(' ') : (out.text ?? '')).trim();
      reply({ id, type: 'text', text, ms: Math.round(performance.now() - started) });
      return;
    }
    if (request.type === 'speak') {
      const started = performance.now();
      const tts = await loadSpeaker(id);
      // A sentence at a time, so the first one plays while the rest are made. The splitter is closed before it's
      // handed over: kokoro-js 1.2.1's stream(text) never closes its own, so the last sentence never came.
      const splitter = new TextSplitterStream();
      splitter.push(request.text);
      splitter.close();
      for await (const part of tts.stream(splitter, { voice: request.voice as never, speed: request.speed ?? 1 })) {
        const samples = part.audio.audio as Float32Array;
        reply({ id, type: 'audio', samples, rate: part.audio.sampling_rate, text: part.text }, [samples.buffer]);
      }
      reply({ id, type: 'done', ms: Math.round(performance.now() - started) });
    }
  } catch (error) {
    reply({ id, type: 'error', message: errorText(error) });
  }
}
