import { isWebEdition } from '../edition';

/**
 * Which models the voices on this computer use (speechWorker.ts loads them), and the files that brings: one list for
 * the worker and for Settings, which has LiferOS keep them on this computer as soon as a voice is chosen
 * (vite-plugins/models.mjs). On the website there's no computer of the person's to keep them on, so the browser's cache
 * does what it can.
 */

export type VoiceDevice = 'webgpu' | 'wasm';
export interface VoiceSetup {
  device: VoiceDevice;
  f16: boolean;
}

/** WebGPU when the browser gives a graphics card (with half precision if it can), else the processor. */
export async function voiceSetup(): Promise<VoiceSetup> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu;
    const adapter = await gpu?.requestAdapter();
    if (adapter) return { device: 'webgpu', f16: adapter.features.has('shader-f16') };
  } catch {
    // no WebGPU
  }
  return { device: 'wasm', f16: false };
}

interface Choice {
  model: string;
  dtype: Record<string, string> | string;
  files: string[];
}

const WHISPER_CONFIGS = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json'];

/**
 * Whisper Large v3 Turbo on a graphics card: the most accurate with accents and names, where Small dropped words
 * ("Show me something!" for "Show me Malta and tell me something interesting about it") and Base in half precision
 * made up text. A half-precision encoder hears a question in 0.85 s on an RTX 3060 Ti (1.27 GB); the 4-bit one
 * (370 MB) took 2.7 s. Base on the processor, where the larger ones are too slow.
 */
export function listenChoice(s: VoiceSetup): Choice {
  if (s.device === 'webgpu' && s.f16) {
    return { model: 'onnx-community/whisper-large-v3-turbo', dtype: { encoder_model: 'fp16', decoder_model_merged: 'q4f16' }, files: [...WHISPER_CONFIGS, 'onnx/encoder_model_fp16.onnx', 'onnx/decoder_model_merged_q4f16.onnx'] };
  }
  if (s.device === 'webgpu') {
    return { model: 'onnx-community/whisper-large-v3-turbo', dtype: { encoder_model: 'q4', decoder_model_merged: 'q4' }, files: [...WHISPER_CONFIGS, 'onnx/encoder_model_q4.onnx', 'onnx/decoder_model_merged_q4.onnx'] };
  }
  return { model: 'onnx-community/whisper-base', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q8' }, files: [...WHISPER_CONFIGS, 'onnx/encoder_model.onnx', 'onnx/decoder_model_merged_quantized.onnx'] };
}

/** Kokoro, in full precision on the graphics card (its smaller versions sound wrong there). */
export function speakChoice(s: VoiceSetup): Choice {
  return {
    model: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    dtype: s.device === 'webgpu' ? 'fp32' : 'q8',
    files: ['config.json', 'tokenizer.json', 'tokenizer_config.json', s.device === 'webgpu' ? 'onnx/model.onnx' : 'onnx/model_quantized.onnx'],
  };
}

/** The files a voice needs, as LiferOS's model store names them ("<model>:<file>"). Kokoro only on a graphics card. */
export function voiceFileKeys(s: VoiceSetup, { listen = true, speak = true } = {}): string[] {
  const parts = [listen ? listenChoice(s) : null, speak && s.device === 'webgpu' ? speakChoice(s) : null].filter((c): c is Choice => Boolean(c));
  return parts.flatMap((c) => c.files.map((f) => `${c.model}:${f}`));
}

/** Where the worker gets models: LiferOS's own store on the desktop, Hugging Face on the website. */
export const MODELS_HOST = isWebEdition ? null : '/api/liferos/models/';

export interface VoiceFilesState {
  /** False on the website (nothing is kept on a computer there). */
  kept: boolean;
  files: number;
  here: number;
  bytesHere: number;
  downloading: { loaded: number; total: number } | null;
  queued: number;
  problem?: string;
}

const NOT_KEPT: VoiceFilesState = { kept: false, files: 0, here: 0, bytesHere: 0, downloading: null, queued: 0 };

/** Which of a voice's files this computer has, and a download going on. */
export async function voiceFilesState(keys: string[]): Promise<VoiceFilesState> {
  if (!MODELS_HOST) return NOT_KEPT;
  try {
    const response = await fetch(`${MODELS_HOST}status?files=${encodeURIComponent(keys.join(','))}`);
    if (!response.ok) return NOT_KEPT;
    return { kept: true, ...((await response.json()) as Omit<VoiceFilesState, 'kept'>) };
  } catch {
    return NOT_KEPT;
  }
}

/** Has LiferOS download a voice's files in the background and keep them on this computer. */
export async function keepVoiceFiles(keys: string[]): Promise<VoiceFilesState> {
  if (!MODELS_HOST) return NOT_KEPT;
  try {
    const response = await fetch(`${MODELS_HOST}fetch`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ files: keys }) });
    if (!response.ok) return NOT_KEPT;
    return { kept: true, ...((await response.json()) as Omit<VoiceFilesState, 'kept'>) };
  } catch {
    return NOT_KEPT;
  }
}
