import { useSyncExternalStore } from 'react';
import type { PersonId } from '../../types';

/**
 * Who answers Odin's voice assistant, per person on this device: OpenAI's realtime voice (Odin's own, with the
 * OpenAI key in its POWER UP panel), or an agent in The Business (agentVoice.ts). Read when Odin opens.
 */
export interface OdinVoiceChoice {
  mode: 'openai' | 'agent';
  /** The agent, when mode is 'agent'. */
  agent?: { id: string; companyId: string; name: string };
  /** The language it listens and speaks in ('' = the browser's own). */
  lang?: string;
  /**
   * Who turns speech into text and reads answers out, for an agent: 'local' (Whisper and Kokoro on this computer,
   * speechLocal.ts; the default) or 'browser' (the browser's speech recognition and voices).
   */
  engine?: 'local' | 'browser';
  /** Kokoro's voice for answers (speechLocal.ts's KOKORO_VOICES). */
  speaker?: string;
}

const keyFor = (personId: PersonId) => `liferos.odin.voice.v1.${personId}`;
const EVENT = 'liferos:odin-voice';
const DEFAULT: OdinVoiceChoice = { mode: 'openai' };
const cache = new Map<string, { raw: string | null; value: OdinVoiceChoice }>();

export function odinVoiceOf(personId: PersonId): OdinVoiceChoice {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(keyFor(personId));
  } catch {
    return DEFAULT;
  }
  const kept = cache.get(personId);
  if (kept && kept.raw === raw) return kept.value;
  let value = DEFAULT;
  try {
    const parsed = raw ? (JSON.parse(raw) as Partial<OdinVoiceChoice>) : null;
    if (parsed && (parsed.mode === 'openai' || parsed.mode === 'agent')) {
      value = {
        mode: parsed.mode === 'agent' && parsed.agent?.id ? 'agent' : 'openai',
        ...(parsed.agent?.id ? { agent: { id: String(parsed.agent.id), companyId: String(parsed.agent.companyId ?? ''), name: String(parsed.agent.name ?? 'the agent') } } : {}),
        ...(typeof parsed.lang === 'string' ? { lang: parsed.lang } : {}),
        ...(parsed.engine === 'local' || parsed.engine === 'browser' ? { engine: parsed.engine } : {}),
        ...(typeof parsed.speaker === 'string' && parsed.speaker ? { speaker: parsed.speaker } : {}),
      };
    }
  } catch {
    value = DEFAULT;
  }
  cache.set(personId, { raw, value });
  return value;
}

export function setOdinVoice(personId: PersonId, choice: OdinVoiceChoice): void {
  try {
    localStorage.setItem(keyFor(personId), JSON.stringify(choice));
  } catch {
    // Storage full or blocked: Odin keeps OpenAI's voice.
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useOdinVoice(personId: PersonId): OdinVoiceChoice {
  return useSyncExternalStore(
    (onChange) => {
      const fromElsewhere = (e: StorageEvent) => {
        if (e.key === keyFor(personId)) onChange();
      };
      window.addEventListener(EVENT, onChange);
      window.addEventListener('storage', fromElsewhere);
      return () => {
        window.removeEventListener(EVENT, onChange);
        window.removeEventListener('storage', fromElsewhere);
      };
    },
    () => odinVoiceOf(personId),
    () => DEFAULT,
  );
}

/** The languages offered for listening and speaking ('' = the browser's own). */
export const VOICE_LANGUAGES: { value: string; label: string }[] = [
  { value: '', label: 'This browser’s language' },
  { value: 'en-GB', label: 'English (UK)' },
  { value: 'en-US', label: 'English (US)' },
  { value: 'nb-NO', label: 'Norwegian (Bokmål)' },
  { value: 'sv-SE', label: 'Swedish' },
  { value: 'da-DK', label: 'Danish' },
  { value: 'fi-FI', label: 'Finnish' },
  { value: 'de-DE', label: 'German' },
  { value: 'nl-NL', label: 'Dutch' },
  { value: 'fr-FR', label: 'French' },
  { value: 'es-ES', label: 'Spanish' },
  { value: 'pt-PT', label: 'Portuguese' },
  { value: 'it-IT', label: 'Italian' },
  { value: 'pl-PL', label: 'Polish' },
];

/** Where the brief Odin adds to a spoken question for the agent begins (agentVoice.ts's `voiceMessage`). */
export const VOICE_NOTE = '_(Said to Odin by voice';
/** Where what the Temple's journal adds for its companion begins (temple/companion.ts). */
export const JOURNAL_NOTE = '_(From the journal in LiferOS';

/**
 * A message as the person said or wrote it, without the brief LiferOS added for the agent; `from` says where it
 * came from (Odin's voice or the Temple's journal), `byVoice` when it was spoken in Odin.
 */
export function spokenPart(body: string): { text: string; byVoice: boolean; from: 'odin' | 'journal' | null } {
  const odin = body.indexOf(`\n\n${VOICE_NOTE}`);
  if (odin >= 0) return { text: body.slice(0, odin).trim(), byVoice: true, from: 'odin' };
  const journal = body.indexOf(`\n\n${JOURNAL_NOTE}`);
  if (journal >= 0) return { text: body.slice(0, journal).trim(), byVoice: false, from: 'journal' };
  return { text: body, byVoice: false, from: null };
}

/**
 * Whether this browser can turn speech into text (Chrome and Edge can; Firefox can't). The desktop app's built-in
 * browser (Electron) has the recognizer but not the service behind it, so there it can't: listening there is
 * always Whisper on this computer.
 */
export const canListen = () =>
  typeof window !== 'undefined' &&
  !navigator.userAgent.includes('Electron/') &&
  Boolean((window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition);

/** The desktop app (Electron), where the browser's own speech recognition doesn't work. */
export const inDesktopApp = () => typeof navigator !== 'undefined' && navigator.userAgent.includes('Electron/');
