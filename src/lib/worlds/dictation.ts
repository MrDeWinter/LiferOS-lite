import { canListen } from '../odin/voice';
import { loadLocalSpeech, transcribeLocally } from '../odin/speechLocal';

/**
 * Speaking instead of typing in Worlds (Stage 8: guided cards and voice memos). Where the browser can turn speech into
 * text itself (Chrome and Edge), it does so as the person speaks; elsewhere, and for a recording, Whisper on this
 * computer does it (the same model as Odin's and the journal's voice, `speechLocal.ts`).
 */

const lang = () => (typeof navigator !== 'undefined' ? navigator.language : 'en-US');

/** A recording of the microphone, until it's stopped. */
export async function startRecording(): Promise<{ stop: () => Promise<Blob>; cancel: () => void }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start(500);
  const end = () => stream.getTracks().forEach((t) => t.stop());
  return {
    stop: () =>
      new Promise<Blob>((resolve) => {
        rec.onstop = () => {
          end();
          resolve(new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' }));
        };
        rec.stop();
      }),
    cancel: () => {
      rec.onstop = null;
      try {
        rec.stop();
      } catch {
        // already stopped
      }
      end();
    },
  };
}

/** A recording as text, by Whisper on this computer (it's downloaded the first time). */
export async function transcribeRecording(blob: Blob, onStage?: (s: string) => void): Promise<string> {
  const ctx = new AudioContext({ sampleRate: 16000 });
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
    onStage?.('Getting Whisper ready on this computer…');
    await loadLocalSpeech();
    onStage?.('Writing down what was said…');
    return (await transcribeLocally(audio.getChannelData(0), lang().split('-')[0] ?? 'en')).trim();
  } finally {
    void ctx.close();
  }
}

export interface Dictation {
  stop: () => void;
}

/**
 * Dictation: what's said comes in as it's said (`onText` with each finished phrase) where the browser can; otherwise
 * it's recorded and written down by Whisper when stopped. `onState` says what's happening in words.
 */
export async function startDictation(onText: (text: string) => void, onState: (state: 'listening' | 'working' | 'idle', said?: string) => void): Promise<Dictation> {
  if (canListen()) {
    const Rec = (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition: new () => SpeechRecognitionLike }).webkitSpeechRecognition;
    const r = new Rec();
    r.lang = lang();
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i += 1) if (e.results[i]!.isFinal) onText(e.results[i]![0]!.transcript.trim());
    };
    r.onerror = (e) => onState('idle', e.error === 'not-allowed' ? 'The microphone isn’t allowed for LiferOS in this browser.' : e.error === 'no-speech' ? 'Nothing was heard.' : `Listening stopped (${e.error}).`);
    r.onend = () => onState('idle');
    r.start();
    onState('listening');
    return { stop: () => r.stop() };
  }
  const rec = await startRecording();
  onState('listening');
  return {
    stop: () => {
      onState('working', 'Writing down what was said…');
      void rec
        .stop()
        .then((blob) => transcribeRecording(blob, (s) => onState('working', s)))
        .then((text) => {
          if (text) onText(text);
          onState('idle');
        })
        .catch((e) => onState('idle', e instanceof Error ? e.message : String(e)));
    },
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: { isFinal: boolean; [i: number]: { transcript: string } }[] & { length: number } }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}
