import { canListen } from '../odin/voice';
import {
  createUtteranceListener,
  DEFAULT_KOKORO_VOICE,
  holdLocalSpeech,
  loadLocalSpeech,
  localSpeechLoaded,
  localSpeechSpeaks,
  releaseLocalSpeech,
  speakLocally,
  transcribeLocally,
  type Speaking,
} from '../odin/speechLocal';

/**
 * Listening and speaking for a spoken conversation with an agent, without any screen of its own (the Temple's
 * journal companion draws it; Odin's agent voice, odin/agentVoice.ts, shares its helpers). On this computer by
 * default: Whisper hears and Kokoro speaks (odin/speechLocal.ts), else the browser's speech recognition and voices.
 *
 * What was said is handed over after a pause (`onHeard`); on this computer Whisper starts on it as soon as the pause
 * begins, so the text is ready when the pause has lasted long enough. While an answer is read out, listening rests.
 * The microphone is opened by the page and, for the browser's recognizer, handed to it (`start(track)`): left to
 * itself, Chrome's recognizer opens the computer's default input and can hear nothing while the microphone light is
 * on. Chrome refuses a muted track, and a headset is muted for a moment after it's opened, so the recognizer waits
 * for it to unmute and otherwise opens the microphone itself.
 */

export interface VoiceNotice {
  title: string;
  text: string;
  /** hint: something to know, listening goes on; error: the voice stopped. */
  tone: 'hint' | 'error';
}

export type VoiceTurn = 'idle' | 'user' | 'ai';

export interface VoiceIOOptions {
  /** The language listened and spoken in (BCP 47, e.g. en-GB). */
  lang: string;
  /** On this computer (Whisper and Kokoro; the default) or the browser's own. */
  engine?: 'local' | 'browser';
  /** Kokoro's voice. */
  speaker?: string;
  /** How long a pause ends what was said. */
  pauseMs?: number;
  /** Where the language is chosen, for what's said when no words are heard ("Settings → The Temple"). */
  settingsPlace: string;
  /** What was said, once a pause ended it. */
  onHeard: (text: string) => void;
  /** What's being said so far (a live caption); '' when it's been handed over. */
  onSoFar?: (text: string) => void;
  /** Who is talking now. */
  onTurn?: (turn: VoiceTurn) => void;
  /** Something to tell the person (null: the last notice no longer holds). */
  onNotice?: (notice: VoiceNotice | null) => void;
  /** The voice is being downloaded or started (null: ready). */
  onLoading?: (text: string | null) => void;
}

export interface VoiceIO {
  /** Opens the microphone, gets the voice ready and starts listening. Throws with a sentence for the person. */
  start(): Promise<void>;
  /** Stops listening and speaking and lets go of the microphone. */
  stop(): void;
  /** Reads text out (listening rests meanwhile); resolves when it's been said or stopped. */
  say(text: string): Promise<void>;
  /** Stops what's being read out. */
  hush(): void;
  /** Rests listening (true) or listens again (false), e.g. while the person pauses the conversation. */
  rest(on: boolean): void;
  /** How loud it is now, 0–1: the microphone, or while an answer is read out, the voice. */
  level(): number;
  /** Whisper and Kokoro do it on this computer (false: the browser's own). */
  readonly local: boolean;
}

/** Microphone level (0–1, RMS) that counts as sound. */
const SOUND_LEVEL = 0.02;
/** How long the recognizer waits for a muted microphone to unmute before opening the microphone itself. */
const UNMUTE_WAIT_MS = 2000;
/** How long a microphone stays muted before it's said (a headset is muted for a moment when opened). */
const MUTED_NOTICE_MS = 1500;

/** Resolves once the track is unmuted, or after `ms`. */
export function unmuted(track: MediaStreamTrack, ms: number): Promise<void> {
  if (!track.muted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      track.removeEventListener('unmute', done);
      resolve();
    };
    const timer = window.setTimeout(done, ms);
    track.addEventListener('unmute', done);
  });
}

/** An answer as it's said: no Markdown, links or code; long ones end with a pointer to the chat. */
export function spokenText(markdown: string): string {
  const text = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/[*_~>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > 700 ? `${text.slice(0, 700).replace(/\s+\S*$/, '')}… The rest is in the chat.` : text;
}

/** Sentences of at most ~220 characters: Chrome cuts off one long utterance after about 15 seconds. */
export function sentences(text: string): string[] {
  const parts = text.match(/[^.!?]+[.!?]*\s*/g) ?? [text];
  const out: string[] = [];
  for (const part of parts) {
    const last = out[out.length - 1];
    if (last && last.length + part.length < 220) out[out.length - 1] = last + part;
    else out.push(part);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Why the microphone couldn't be opened, in words. */
export function micProblem(error: unknown): string {
  const name = (error as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'LiferOS may not use the microphone. Allow it for this site (the icon at the left of the address bar), then try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found. Plug one in, or choose one for this site in the browser’s settings.';
  if (name === 'NotReadableError') return 'The microphone is busy in another app, or Windows doesn’t let the browser use it (Settings → Privacy → Microphone).';
  return `The microphone couldn’t be opened (${error instanceof Error ? error.message : String(error)}).`;
}

/**
 * The most natural voice this browser has for the language: Edge's online "Natural" voices, then Chrome's Google
 * voices, then any other online voice, before the computer's own (Windows' desktop voices sound robotic).
 */
export function pickVoice(voices: SpeechSynthesisVoice[], lang: string): SpeechSynthesisVoice | undefined {
  const base = lang.split('-')[0]!.toLowerCase();
  const fits = voices.filter((v) => v.lang.replace('_', '-').toLowerCase().startsWith(base));
  const rank = (v: SpeechSynthesisVoice) => (/natural/i.test(v.name) ? 0 : /google/i.test(v.name) ? 1 : !v.localService ? 2 : 3) * 2 + (v.lang.replace('_', '-').toLowerCase() === lang.toLowerCase() ? 0 : 1);
  return [...fits].sort((a, b) => rank(a) - rank(b))[0];
}

interface SpeechAlternative {
  transcript: string;
}
interface SpeechResult {
  isFinal: boolean;
  0: SpeechAlternative;
}
interface SpeechResultEvent {
  resultIndex: number;
  results: ArrayLike<SpeechResult>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(track?: MediaStreamTrack): void;
  abort(): void;
}
type RecognitionConstructor = new () => Recognition;

export function createVoiceIO(options: VoiceIOOptions): VoiceIO {
  const lang = options.lang || navigator.language || 'en-GB';
  const pauseMs = options.pauseMs ?? 1500;
  const whisperLang = lang.split('-')[0]!.toLowerCase();
  // Kokoro speaks English; other languages are read out by the browser's voices.
  const kokoroSpeaks = whisperLang === 'en';
  const kokoroVoice = options.speaker || DEFAULT_KOKORO_VOICE;
  const notice = (title: string, text: string, tone: VoiceNotice['tone'] = 'hint') => options.onNotice?.({ title, text, tone });

  let active = false;
  let resting = false;
  let speaking = false;
  // The browser's own, when chosen and this browser can listen (not the desktop app's, which can't).
  let localOff = (options.engine ?? 'local') !== 'local' && canListen();
  let holding = false;
  // The microphone, and what measures it.
  let stream: MediaStream | null = null;
  let meterContext: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let wave: Float32Array<ArrayBuffer> | null = null;
  let lastSoundAt = 0;
  let mutedTimer = 0;
  let mutedSaid = false;
  // On this computer: what catches speech, Whisper's work in hand, and the text of a turn cut at the length limit.
  let utterances: ReturnType<typeof createUtteranceListener> | null = null;
  let early: Promise<string> | null = null;
  let interimBusy = false;
  let heardSeq = 0;
  let pending: Promise<void> = Promise.resolve();
  // The browser's recognizer.
  let recognition: Recognition | null = null;
  let starting = false;
  let silentRounds = 0;
  let sendTimer = 0;
  // What's been said in this turn (the browser's final results, or Whisper's for a turn longer than 25 s).
  let heard = '';
  // Reading out, and whether the person stopped it.
  let saying: Speaking | null = null;
  let voiceLevel = 0;
  let hushed = false;
  // The browser's recognizer only says "no speech": the microphone is sampled meanwhile, to tell silence from words.
  let soundTimer = 0;

  const turn = (who: VoiceTurn) => options.onTurn?.(who);

  // ---- The microphone ---------------------------------------------------------------------------------------------

  function startMeter(source: MediaStream) {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      meterContext = new AudioContextClass();
      void meterContext.resume().catch(() => undefined);
      analyser = meterContext.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.6;
      meterContext.createMediaStreamSource(source).connect(analyser);
      wave = new Float32Array(analyser.fftSize);
    } catch {
      stopMeter();
    }
  }

  function stopMeter() {
    void meterContext?.close().catch(() => undefined);
    meterContext = null;
    analyser = null;
    wave = null;
  }

  function micLevel(): number {
    if (!analyser || !wave) return 0;
    analyser.getFloatTimeDomainData(wave);
    let sum = 0;
    for (const v of wave) sum += v * v;
    const rms = Math.sqrt(sum / wave.length);
    if (rms > SOUND_LEVEL && !speaking) lastSoundAt = Date.now();
    return rms;
  }

  /** A microphone muted for a while (the headset's mute, or Windows') is said; unmuting takes it back. */
  function watchMute(track: MediaStreamTrack) {
    const check = () => {
      window.clearTimeout(mutedTimer);
      if (!track.muted) {
        if (mutedSaid) options.onNotice?.(null);
        mutedSaid = false;
        return;
      }
      mutedTimer = window.setTimeout(() => {
        if (!track.muted || !active || speaking || stream?.getAudioTracks()[0] !== track) return;
        mutedSaid = true;
        notice('Microphone muted', 'Your microphone is muted: the headset’s mute (on a Jabra, the microphone arm up) or Windows’. Unmute it, then speak.');
      }, MUTED_NOTICE_MS);
    };
    track.addEventListener('mute', check);
    track.addEventListener('unmute', check);
    check();
  }

  async function openMic(): Promise<MediaStreamTrack> {
    const live = stream?.getAudioTracks().find((t) => t.readyState === 'live');
    if (live) return live;
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    stopMeter();
    startMeter(stream);
    const track = stream.getAudioTracks()[0]!;
    watchMute(track);
    return track;
  }

  function closeMic() {
    stopMeter();
    window.clearTimeout(mutedTimer);
    mutedSaid = false;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  }

  const micMuted = () => Boolean(stream?.getAudioTracks()[0]?.muted);

  function fail(message: string) {
    stop();
    notice('Voice stopped', message, 'error');
  }

  // ---- Listening on this computer -----------------------------------------------------------------------------------

  /** Whisper's text for a stretch of speech, in the order things were said. */
  function whisper(audio: Float32Array): Promise<string> {
    return transcribeLocally(audio, whisperLang);
  }

  async function listenLocal() {
    if (utterances) {
      utterances.pause(false);
      return;
    }
    try {
      await openMic();
    } catch (error) {
      fail(micProblem(error));
      return;
    }
    if (!active || utterances || !stream) return;
    utterances = createUtteranceListener(stream, {
      pauseMs,
      onSpeaking: (on) => {
        if (!speaking) turn(on ? 'user' : 'idle');
      },
      onSoFar: (sound) => {
        if (interimBusy) return;
        interimBusy = true;
        const seq = heardSeq;
        void whisper(sound)
          .then(
            (text) => {
              if (text && seq === heardSeq && active && !speaking) options.onSoFar?.(`${heard} ${text}`.trim());
            },
            () => undefined,
          )
          .finally(() => {
            interimBusy = false;
          });
      },
      // A pause has begun: Whisper starts now, so the words are ready if the pause lasts.
      onEarly: (sound) => {
        early = whisper(sound);
        early.catch(() => undefined);
      },
      onUtterance: (sound, end) => {
        heardSeq += 1;
        const words = end.early && early ? early : whisper(sound);
        early = null;
        // One after another, so a turn longer than 25 s keeps its order.
        pending = pending.then(() =>
          words.then(
            (text) => {
              if (!active) return;
              if (text) heard = `${heard} ${text}`.trim();
              if (end.cut) {
                if (heard) options.onSoFar?.(heard);
                return;
              }
              const said = heard;
              heard = '';
              options.onSoFar?.('');
              if (said) options.onHeard(said);
            },
            (error) => notice('Didn’t catch that', `Whisper couldn’t make it out (${error instanceof Error ? error.message : String(error)}). Say it again.`),
          ),
        );
      },
    });
  }

  // ---- Listening in the browser -----------------------------------------------------------------------------------

  function flushBrowser() {
    const said = heard.trim();
    heard = '';
    options.onSoFar?.('');
    if (said && active) options.onHeard(said);
  }

  async function listenBrowser() {
    if (recognition || starting) return;
    const w = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
    const Make = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Make) return;
    if (!soundTimer) soundTimer = window.setInterval(micLevel, 200);
    starting = true;
    let track: MediaStreamTrack;
    try {
      track = await openMic();
      // Chrome refuses a muted track, and a headset is muted for a moment after it's opened.
      await unmuted(track, UNMUTE_WAIT_MS);
    } catch (error) {
      starting = false;
      fail(micProblem(error));
      return;
    }
    starting = false;
    if (!active || speaking || resting || recognition) return;
    // Stopped and started again while it waited: listen on the microphone opened since.
    if (track.readyState !== 'live') {
      void listen();
      return;
    }
    const r = new Make();
    r.lang = lang;
    r.continuous = true;
    r.interimResults = true;
    const startedAt = Date.now();
    // When words were last coming in: Chrome gives its final result about a second after the person stops, so the
    // pause is counted from the last words, not from that.
    let wordsAt = 0;
    r.onresult = (event) => {
      silentRounds = 0;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]!;
        if (result.isFinal) heard = `${heard} ${result[0].transcript}`.trim();
        else interim += result[0].transcript;
      }
      turn(interim ? 'user' : 'idle');
      const said = `${heard} ${interim}`.trim();
      if (said) options.onSoFar?.(said);
      window.clearTimeout(sendTimer);
      if (interim.trim()) wordsAt = Date.now();
      else if (heard) sendTimer = window.setTimeout(flushBrowser, Math.max(250, pauseMs - (wordsAt ? Date.now() - wordsAt : 0)));
    };
    r.onerror = (event) => {
      if (event.error === 'aborted') return;
      if (event.error === 'no-speech') {
        // Nothing heard for a while. Say why, plainly, when it keeps happening.
        silentRounds += 1;
        if (micMuted()) return;
        const soundLately = lastSoundAt >= startedAt;
        if (!soundLately) notice('No sound', 'The microphone gives no sound. Check it’s on, and that it’s the one chosen for this site (the icon at the left of the address bar).');
        else if (silentRounds >= 2) notice('No words heard', `There’s sound, but no words in ${lang}. Speak a little closer, or choose the language in ${options.settingsPlace}.`);
        return;
      }
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') fail('LiferOS may not use the microphone. Allow it for this site (the icon at the left of the address bar), then try again.');
      else if (event.error === 'audio-capture') fail('No microphone was found.');
      else if (event.error === 'network') fail('The browser’s speech service couldn’t be reached. Check the internet connection.');
      else if (event.error === 'language-not-supported') fail(`The browser can’t listen in ${lang}. Choose another language in ${options.settingsPlace}.`);
      else notice('Listening', `The browser’s speech recognition said “${event.error}”; listening again.`);
    };
    // The browser stops listening now and then (after a long silence): listen again.
    r.onend = () => {
      if (recognition === r) recognition = null;
      if (active && !speaking && !resting) window.setTimeout(() => void listen(), 250);
    };
    // Hand it the page's microphone. Refused (a track still muted: InvalidStateError) or not taken (browsers
    // without it ignore the argument or throw a TypeError), the recognizer opens the microphone itself.
    try {
      r.start(track);
    } catch {
      try {
        r.start();
      } catch (error) {
        fail(`The browser’s speech recognition wouldn’t start (${error instanceof Error ? error.message : String(error)}).`);
        return;
      }
    }
    recognition = r;
  }

  async function listen() {
    if (!active || speaking || resting) return;
    if (localOff) await listenBrowser();
    else await listenLocal();
  }

  /** Stops listening (while an answer is read out, or for good). */
  function quiet() {
    const r = recognition;
    recognition = null;
    try {
      r?.abort();
    } catch {
      // already stopped
    }
    window.clearTimeout(sendTimer);
    utterances?.pause(true);
  }

  // ---- Speaking ---------------------------------------------------------------------------------------------------

  /** Kokoro reads it on this computer; false when it couldn't (then the browser's voice does). */
  async function sayLocally(words: string): Promise<boolean> {
    if (localOff || !kokoroSpeaks || !localSpeechSpeaks()) return false;
    saying = speakLocally(words, kokoroVoice, (level) => {
      voiceLevel = level;
    });
    const { played } = await saying.done;
    saying = null;
    voiceLevel = 0;
    return played || !active;
  }

  /** The browser's own voice (the most natural it has), a sentence at a time. */
  function sayInBrowser(words: string): Promise<void> {
    if (!('speechSynthesis' in window)) return Promise.resolve();
    const voice = pickVoice(window.speechSynthesis.getVoices(), lang);
    const parts = sentences(words);
    return new Promise<void>((resolve) => {
      window.speechSynthesis.cancel();
      if (!parts.length) {
        resolve();
        return;
      }
      parts.forEach((part, i) => {
        const u = new SpeechSynthesisUtterance(part);
        u.lang = lang;
        if (voice) u.voice = voice;
        // Something for the visualiser to follow (the browser's voice gives no sound to measure).
        u.onstart = () => {
          voiceLevel = 0.5;
        };
        if (i === parts.length - 1) {
          u.onend = () => resolve();
          u.onerror = () => resolve();
        }
        window.speechSynthesis.speak(u);
      });
    }).then(() => {
      voiceLevel = 0;
    });
  }

  async function say(text: string): Promise<void> {
    const words = text.trim();
    if (!words || !active) return;
    hushed = false;
    speaking = true;
    quiet();
    turn('ai');
    if (!(await sayLocally(words)) && active && !hushed) await sayInBrowser(words);
    speaking = false;
    voiceLevel = 0;
    if (!active) return;
    turn('idle');
    void listen();
  }

  function hush() {
    hushed = true;
    saying?.stop();
    saying = null;
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // nothing being said
    }
  }

  // ---- The session ------------------------------------------------------------------------------------------------

  /** Whisper and Kokoro, downloaded the first time (onLoading says how far), else the browser's voice. */
  async function loadLocal() {
    if (localOff) return;
    if (!holding) holdLocalSpeech();
    holding = true;
    if (!localSpeechLoaded()) options.onLoading?.('Getting the voice ready: Whisper and Kokoro, on this computer.');
    try {
      await loadLocalSpeech(({ loaded, total }) => {
        if (!active) return;
        const mb = (n: number) => Math.round(n / 1e6);
        options.onLoading?.(total > loaded ? `Getting the voice ready: ${Math.floor((loaded / total) * 100)} % of ${mb(total)} MB, the first time only.` : `Getting the voice ready: ${mb(loaded)} MB, the first time only.`);
      });
      options.onLoading?.(null);
    } catch (error) {
      localOff = true;
      options.onLoading?.(null);
      if (!canListen()) throw new Error(`The voice on this computer couldn’t load (${error instanceof Error ? error.message : String(error)}), and this browser can’t turn speech into text itself.`);
      notice('Using the browser’s voice', `The voice on this computer couldn’t load (${error instanceof Error ? error.message : String(error)}).`);
    }
  }

  async function start() {
    if (localOff && !canListen()) throw new Error('This browser can’t turn speech into text. Use Chrome or Edge to talk, or write instead.');
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser doesn’t give pages a microphone.');
    active = true;
    resting = false;
    try {
      await openMic();
    } catch (error) {
      active = false;
      closeMic();
      throw new Error(micProblem(error));
    }
    silentRounds = 0;
    lastSoundAt = 0;
    // Chrome fills in its voices after the first ask; asked now, they're there for the first answer.
    window.speechSynthesis?.getVoices();
    try {
      await loadLocal();
    } catch (error) {
      stop();
      throw error;
    }
  }

  function stop() {
    active = false;
    speaking = false;
    window.clearTimeout(sendTimer);
    window.clearInterval(soundTimer);
    soundTimer = 0;
    heard = '';
    early = null;
    quiet();
    utterances?.close();
    utterances = null;
    hush();
    voiceLevel = 0;
    if (holding) releaseLocalSpeech();
    holding = false;
    closeMic();
    turn('idle');
  }

  function rest(on: boolean) {
    resting = on;
    if (on) {
      quiet();
      heard = '';
      options.onSoFar?.('');
      turn(speaking ? 'ai' : 'idle');
    } else void listen();
  }

  return {
    start: async () => {
      await start();
      void listen();
    },
    stop,
    say,
    hush,
    rest,
    level: () => (speaking ? voiceLevel : micLevel()),
    get local() {
      return !localOff;
    },
  };
}
