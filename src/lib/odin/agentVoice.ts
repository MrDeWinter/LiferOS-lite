import { agentAnswering, agentMessages, openAgentChat, sendToAgent } from '../chat/agents';
import { canListen, VOICE_NOTE, type OdinVoiceChoice } from './voice';
import { ANTIGRAVITY_FORMS, ODIN_PLAYBOOK, TOOL_FORMS, regionLine } from './agentBrief';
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
} from './speechLocal';
import { micProblem, pickVoice, sentences, spokenText, unmuted } from '../voice/voiceIO';

export { pickVoice, spokenText };

/**
 * Odin's voice assistant answered by an agent in The Business (Settings → Odin), in place of OpenAI's realtime voice:
 * what the person says becomes text in the browser (the Web Speech API: Chrome and Edge use their own speech
 * service for it), goes to the agent as a message in their chat (Paperclip's Agent Chat, the same chat as LiferOS's
 * chat panel), and the agent's answer is read out loud on this computer (speech synthesis). The agent steers the
 * globe itself, with LiferOS's Odin tools through The Business's AI connection. Each answer takes as long as one of
 * the agent's runs, so this is slower than the realtime voice, with the agent's own AI and model. To keep a turn short,
 * "show me Malta…" flies there at once with Odin's own place search (`placeToShow`), and the question carries a brief
 * with the exact tool calls (`voiceMessage`); answers are read out whenever they come, for as long as the voice is on.
 *
 * The microphone is opened by the page (the one the browser uses for this site) and handed to the recognizer
 * (`start(track)`): left to itself, Chrome's recognizer opens the computer's default input, which may not be the
 * microphone the person talks into, and then hears nothing. Chrome refuses a track that's muted (InvalidStateError),
 * and a headset often is for a moment after it's opened (a Jabra for a second or more), so the recognizer waits for
 * it to unmute and otherwise opens the microphone itself. The voice bars follow the microphone, and a caption above
 * it says what was heard, who is answering and what they said, or why nothing is heard (a muted microphone too).
 *
 * An adapter for Odin's voice session (core/gods-eye-view/src/voice/session.js): start, stop, sendText, sendMapEvent.
 */

type VoiceEvent = { type: string; [key: string]: unknown };

interface VoiceUi {
  root: HTMLElement;
  detail: HTMLElement;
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

/** How long a pause ends what was said (it then goes to the agent): people pause mid-sentence, and each send is a run. */
const PAUSE_MS = 1500;
/** How often the chat is looked at while the agent works (Odin waits for as long as it takes, while the voice is on). */
const POLL_MS = 2000;
/** How long the question waits for Odin's own flight to find the place, so the agent is told it's done. */
const FLY_WAIT_MS = 2500;
/** Microphone level (0–1, RMS) that counts as sound. */
const SOUND_LEVEL = 0.02;
/** How long the recognizer waits for a muted microphone to unmute before opening the microphone itself. */
const UNMUTE_WAIT_MS = 2000;
/** How long a microphone stays muted before the caption says so (a headset is muted for a moment when opened). */
const MUTED_NOTICE_MS = 1500;


/**
 * The place in "show me Malta and tell me…", "fly to Lisbon", "where is Gdańsk?", which Odin flies to at once (its own
 * place search, no AI) while the agent writes the answer. Null for anything else, and for layers and things
 * ("show me flights over London", "where is the ISS"), which are the agent's.
 */
export function placeToShow(said: string): string | null {
  const match = said
    .trim()
    .match(/^(?:(?:ok(?:ay)?|hey|so|now|and|no|please|can you|could you|would you)[\s,]+)*(?:show me|fly me to|fly to|take me to|go to|zoom (?:in )?(?:on|to)|where(?:'s| is))\s+(.+?)(?=[,.;!?]|\s+(?:and|please|then|so|because|but|for|with)\b|$)/i);
  if (!match) return null;
  const place = match[1].replace(/^(?:the city of|the town of)\s+/i, '').trim();
  if (place.length < 2 || place.split(/\s+/).length > 6) return null;
  if (/\b(?:flights?|planes?|aircraft|ships?|boats?|vessels?|fires?|satellites?|iss|space station|earthquakes?|quakes?|weather|news|traffic|markets?|me|it|that|this|there|here|around|more|again)\b/i.test(place)) return null;
  return place;
}

/**
 * A spoken question as it goes to the agent: what was said, where the globe is, the person's language and region,
 * how to answer (read out, one comment), and how to show it — one odin_show call with all its steps, in the agent's
 * own form (PowerShell for Antigravity). The first question of a voice session carries the whole playbook
 * (agentBrief.ts); later ones the short form, since the agent's chat keeps the first.
 */
export function voiceMessage(
  said: string,
  { where, shown, antigravity, lang = 'en', first = false }: { where: string; shown: string; antigravity: boolean; lang?: string; first?: boolean },
): string {
  const lines = [
    said,
    '',
    `${VOICE_NOTE}${where ? `; the globe is at ${where}` : ''}${shown ? `; Odin is already flying to ${shown}, so move it only if that’s the wrong place` : ''}.)_`,
    `_The person: ${regionLine(lang)}._`,
    '_Answer to be read out: one to three short sentences, no lists, links or Markdown. Show it on the globe first with ONE odin_show call holding every step (layers, camera, marks, story, market view, scene), plus a data tool before it when the answer needs live facts. Don’t look up tool schemas or read skills: the forms are here. Post exactly one answer as your comment, then stop; if a step failed, say so in the answer instead of retrying._',
  ];
  if (first) lines.push('', ODIN_PLAYBOOK, '');
  else lines.push('_The Odin playbook is in the first voice message in this chat._');
  lines.push(antigravity ? ANTIGRAVITY_FORMS : TOOL_FORMS);
  return lines.join('\n');
}

/** "12 s", "1 min 05 s". */
function waited(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}

/** Where the globe is looking, for the agent ("38.72, -9.14, 12 km up"). */
function whereNow(): string {
  const view = (window as unknown as { __godsEyeView?: { viewer?: { camera?: { positionCartographic?: { latitude: number; longitude: number; height: number } } } } }).__godsEyeView;
  const c = view?.viewer?.camera?.positionCartographic;
  if (!c || !Number.isFinite(c.latitude)) return '';
  const deg = (r: number) => ((r * 180) / Math.PI).toFixed(2);
  const km = c.height / 1000;
  return `${deg(c.latitude)}, ${deg(c.longitude)}, ${km >= 100 ? Math.round(km).toLocaleString('en') : km.toFixed(1)} km up`;
}

/** The session adapter for an agent (OdinVoiceChoice with mode 'agent'). */
export function agentVoiceSession(choice: OdinVoiceChoice) {
  const agent = choice.agent!;
  const lang = choice.lang || navigator.language || 'en-GB';
  // On this computer (Whisper hears, Kokoro speaks: speechLocal.ts) unless the person chose the browser's.
  const wantsLocal = (choice.engine ?? 'local') === 'local';
  const whisperLang = lang.split('-')[0]!.toLowerCase();
  // Kokoro speaks English; other languages are read out by the browser's voices.
  const kokoroSpeaks = whisperLang === 'en';
  const kokoroVoice = choice.speaker || DEFAULT_KOKORO_VOICE;

  return function createSession({
    emit,
    runAction,
    signal,
    ui,
  }: {
    emit: (event: VoiceEvent) => void;
    /** Odin's own actions (fly_to_location…), the ones its realtime voice uses. */
    runAction?: (name: string, args: Record<string, unknown>) => Promise<unknown>;
    signal?: AbortSignal;
    ui?: VoiceUi;
  }) {
    let active = false;
    let issueId: string | null = null;
    // Which kind of agent answers (antigravity_local gets its PowerShell forms in the brief).
    let agentAdapter = '';
    // The agent has been seen working on the question (so a run that ends without answering is noticed), and how
    // many looks in a row since found it not working.
    let sawAnswering = false;
    let idlePolls = 0;
    // The playbook went with this session's first question (agentBrief.ts).
    let briefed = false;
    let recognition: Recognition | null = null;
    // A recognizer is being started (waiting for the microphone to unmute).
    let starting = false;
    let speaking = false;
    let heard = '';
    let sendTimer = 0;
    let pollTimer = 0;
    let waitingSince = 0;
    let waitingFor = '';
    let answered = false;
    let tickTimer = 0;
    // The microphone, its level for the bars, and whether it has heard sound lately.
    let stream: MediaStream | null = null;
    let audio: AudioContext | null = null;
    let meterFrame = 0;
    let lastSoundAt = 0;
    let silentRounds = 0;
    let mutedTimer = 0;
    let mutedSaid = false;
    const seen = new Set<string>();
    // The voice on this computer: off when the browser's was chosen or it couldn't load; what catches speech, the
    // answer being read out and its loudness (for the bars), and which thing said the live caption belongs to.
    // (The browser's own only where this browser can listen: never in the desktop app.)
    let localOff = !wantsLocal && canListen();
    let utterances: ReturnType<typeof createUtteranceListener> | null = null;
    let saying: Speaking | null = null;
    let answerLevel = 0;
    let heardSeq = 0;
    let interimBusy = false;
    // This session holds the speech worker (from start until it stops).
    let holding = false;

    // ---- What the person sees: the status, the bars and the caption ------------------------------------------

    const state = (name: string, detail: string) => emit({ type: 'state', state: name, detail });
    const speaker = (who: 'idle' | 'user' | 'ai') => {
      if (ui?.root) ui.root.dataset.speaker = who;
    };
    const show = (text: string) => {
      if (ui?.detail) ui.detail.textContent = text;
    };
    let caption: HTMLElement | null = null;
    function say(who: string, text: string, tone: 'normal' | 'hint' = 'normal') {
      if (!ui?.root) return;
      if (!caption) {
        caption = document.createElement('div');
        caption.className = 'gev-voice-caption';
        caption.setAttribute('role', 'status');
        caption.setAttribute('aria-live', 'polite');
        caption.innerHTML = '<span class="gev-voice-caption__who"></span><span class="gev-voice-caption__text"></span>';
        ui.root.appendChild(caption);
      }
      caption.dataset.tone = tone;
      caption.dataset.shown = '';
      caption.querySelector('.gev-voice-caption__who')!.textContent = who;
      caption.querySelector('.gev-voice-caption__text')!.textContent = text;
    }
    function hideCaption() {
      if (caption) delete caption.dataset.shown;
    }
    const listeningCaption = () => say('Listening', `Speak to ${agent.name}`);

    /** The dock's bars follow the microphone (and stand still while the answer is read out). */
    function startMeter(source: MediaStream) {
      const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      const bars = Array.from(ui?.root.querySelectorAll<HTMLElement>('.gev-voice-visualizer span') ?? []);
      if (!AudioContextClass) return;
      try {
        audio = new AudioContextClass();
        void audio.resume().catch(() => undefined);
        const analyser = audio.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.6;
        audio.createMediaStreamSource(source).connect(analyser);
        const wave = new Float32Array(analyser.fftSize);
        const freq = new Uint8Array(analyser.frequencyBinCount);
        const render = () => {
          if (!active || !audio) return;
          analyser.getFloatTimeDomainData(wave);
          let sum = 0;
          for (const v of wave) sum += v * v;
          const level = Math.sqrt(sum / wave.length);
          if (level > SOUND_LEVEL && !speaking) lastSoundAt = Date.now();
          analyser.getByteFrequencyData(freq);
          const bins = Math.floor(freq.length / 3);
          const now = performance.now() / 180;
          bars.forEach((bar, i) => {
            const start = Math.floor((i / bars.length) * bins);
            const end = Math.max(start + 1, Math.floor(((i + 1) / bars.length) * bins));
            let energy = 0;
            for (let b = start; b < end; b++) energy += freq[b]!;
            // While Kokoro reads the answer, the bars follow its voice instead of the microphone.
            const shaped = speaking
              ? Math.min(1, answerLevel) * (0.55 + 0.45 * Math.abs(Math.sin(i * 1.7 + now)))
              : Math.pow(Math.min(1, energy / (end - start) / 170), 0.72);
            bar.style.setProperty('--audio-level', `${Math.round(5 + shaped * 29)}px`);
            bar.style.setProperty('--audio-opacity', `${(0.5 + shaped * 0.5).toFixed(2)}`);
          });
          meterFrame = requestAnimationFrame(render);
        };
        render();
      } catch {
        stopMeter();
      }
    }

    function stopMeter() {
      cancelAnimationFrame(meterFrame);
      void audio?.close().catch(() => undefined);
      audio = null;
      ui?.root.querySelectorAll<HTMLElement>('.gev-voice-visualizer span').forEach((bar) => {
        bar.style.removeProperty('--audio-level');
        bar.style.removeProperty('--audio-opacity');
      });
    }

    function fail(message: string) {
      stop();
      say('Voice stopped', message, 'hint');
      state('error', message);
    }

    // ---- Listening ----------------------------------------------------------------------------------------------

    const micMuted = () => Boolean(stream?.getAudioTracks()[0]?.muted);

    /** A microphone muted for a while (the headset's mute, or Windows') is said; unmuting takes it back. */
    function watchMute(track: MediaStreamTrack) {
      const check = () => {
        window.clearTimeout(mutedTimer);
        if (!track.muted) {
          if (mutedSaid && active && !waitingSince && !speaking) listeningCaption();
          mutedSaid = false;
          return;
        }
        mutedTimer = window.setTimeout(() => {
          if (!track.muted || !active || waitingSince || speaking || stream?.getAudioTracks()[0] !== track) return;
          mutedSaid = true;
          say('Microphone muted', 'Your microphone is muted: the headset’s mute (on a Jabra, the microphone arm up) or Windows’. Unmute it, then speak.', 'hint');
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

    /**
     * On this computer: each thing said, cut at a pause, goes to Whisper (createUtteranceListener); while it's
     * being said, the caption shows what Whisper makes of it so far.
     */
    async function listenLocal() {
      if (!active || speaking) return;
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
        pauseMs: PAUSE_MS,
        onSpeaking: (on) => {
          speaker(on ? 'user' : 'idle');
          if (on && !waitingSince) say('You', '…');
        },
        onSoFar: (sound) => {
          if (interimBusy) return;
          interimBusy = true;
          const seq = heardSeq;
          void transcribeLocally(sound, whisperLang)
            .then(
              (text) => {
                if (!text || seq !== heardSeq || !active || speaking) return;
                show(`“${text}…”`);
                if (!waitingSince) say('You', `“${text}…”`);
              },
              () => undefined,
            )
            .finally(() => {
              interimBusy = false;
            });
        },
        onUtterance: (sound) => {
          heardSeq += 1;
          void transcribeLocally(sound, whisperLang).then(
            (text) => {
              if (!active) return;
              if (!text) {
                if (!waitingSince) listeningCaption();
                return;
              }
              heard = `${heard} ${text}`.trim();
              show(`“${heard}”`);
              if (!waitingSince) say('You', `“${heard}”`);
              void flush();
            },
            (error) => say('Didn’t catch that', `Whisper couldn’t make it out (${error instanceof Error ? error.message : String(error)}). Say it again.`, 'hint'),
          );
        },
      });
    }

    async function listen() {
      if (!localOff) {
        await listenLocal();
        return;
      }
      if (!active || speaking || recognition || starting) return;
      const w = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
      const Make = w.SpeechRecognition ?? w.webkitSpeechRecognition;
      if (!Make) return;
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
      if (!active || speaking || recognition) return;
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
      r.onresult = (event) => {
        silentRounds = 0;
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i]!;
          if (result.isFinal) heard = `${heard} ${result[0].transcript}`.trim();
          else interim += result[0].transcript;
        }
        speaker(interim ? 'user' : 'idle');
        const said = `${heard} ${interim}`.trim();
        if (said) {
          show(`“${said}”`);
          if (!waitingSince) say('You', `“${said}”`);
        }
        window.clearTimeout(sendTimer);
        if (heard && !interim.trim()) sendTimer = window.setTimeout(() => void flush(), PAUSE_MS);
      };
      r.onerror = (event) => {
        if (event.error === 'aborted') return;
        if (event.error === 'no-speech') {
          // Nothing heard for a while. Say why, plainly, when it keeps happening.
          silentRounds += 1;
          if (waitingSince || micMuted()) return;
          const soundLately = lastSoundAt >= startedAt;
          if (!soundLately) say('No sound', 'The microphone gives no sound. Check it’s on, and that it’s the one chosen for this site (the icon at the left of the address bar).', 'hint');
          else if (silentRounds >= 2) say('No words heard', `There’s sound, but no words in ${lang}. Speak a little closer, or choose the language in Settings → Odin.`, 'hint');
          return;
        }
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') fail('LiferOS may not use the microphone. Allow it for this site (the icon at the left of the address bar), then try again.');
        else if (event.error === 'audio-capture') fail('No microphone was found.');
        else if (event.error === 'network') fail('The browser’s speech service couldn’t be reached. Check the internet connection.');
        else if (event.error === 'language-not-supported') fail(`The browser can’t listen in ${lang}. Choose another language in Settings → Odin.`);
        else say('Listening', `The browser’s speech recognition said “${event.error}”; listening again.`, 'hint');
      };
      // The browser stops listening now and then (after a long silence): listen again.
      r.onend = () => {
        if (recognition === r) recognition = null;
        if (active && !speaking) window.setTimeout(() => void listen(), 250);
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

    /** Stops listening (while an answer is read out, or for good). */
    function quiet() {
      const r = recognition;
      recognition = null;
      try {
        r?.abort();
      } catch {
        // already stopped
      }
      utterances?.pause(true);
    }

    // ---- Talking with the agent ---------------------------------------------------------------------------------

    /** Kokoro reads the answer on this computer; false when it couldn't (then the browser's voice does). */
    async function sayLocally(words: string): Promise<boolean> {
      if (localOff || !kokoroSpeaks || !localSpeechSpeaks()) return false;
      saying = speakLocally(words, kokoroVoice, (level) => {
        answerLevel = level;
      });
      const { played } = await saying.done;
      saying = null;
      answerLevel = 0;
      return played || !active;
    }

    /** The browser's own voice (the most natural it has), a sentence at a time. */
    function sayInBrowser(words: string): Promise<void> {
      if (!('speechSynthesis' in window)) return Promise.resolve();
      const voice = pickVoice(window.speechSynthesis.getVoices(), lang);
      const parts = sentences(words);
      return new Promise((resolve) => {
        window.speechSynthesis.cancel();
        parts.forEach((part, i) => {
          const u = new SpeechSynthesisUtterance(part);
          u.lang = lang;
          if (voice) u.voice = voice;
          if (i === parts.length - 1) {
            u.onend = () => resolve();
            u.onerror = () => resolve();
          }
          window.speechSynthesis.speak(u);
        });
      });
    }

    async function speak(text: string): Promise<void> {
      const words = spokenText(text);
      if (!words) return;
      show(`${agent.name}: ${words.length > 160 ? `${words.slice(0, 160)}…` : words}`);
      say(agent.name, words.length > 280 ? `${words.slice(0, 280)}…` : words);
      speaking = true;
      quiet();
      speaker('ai');
      if (!(await sayLocally(words)) && active) await sayInBrowser(words);
      speaking = false;
      speaker('idle');
      void listen();
    }

    async function flush() {
      const text = heard.trim();
      heard = '';
      if (text && active) await send(text);
    }

    function showWaiting() {
      window.clearTimeout(tickTimer);
      if (!waitingSince || !active) return;
      const ms = Date.now() - waitingSince;
      say(`Asking ${agent.name}${ms >= 3000 ? ` · ${waited(ms)}` : ''}`, `“${waitingFor}”`);
      tickTimer = window.setTimeout(showWaiting, 1000);
    }

    /** "Show me Malta…": Odin flies there itself at once. The place it found, if found in time to tell the agent. */
    async function showPlace(text: string): Promise<string> {
      const place = placeToShow(text);
      if (!place || !runAction) return '';
      const flight = runAction('fly_to_location', { query: place }).then(
        (result) => {
          const r = result as { ok?: boolean; label?: string } | null;
          return r?.ok ? String(r.label || place) : '';
        },
        () => '',
      );
      return Promise.race([flight, new Promise<string>((resolve) => window.setTimeout(() => resolve(''), FLY_WAIT_MS))]);
    }

    async function send(text: string) {
      if (!issueId) return;
      state('executing', `Asking ${agent.name}: “${text}”`);
      waitingFor = text.length > 140 ? `${text.slice(0, 140)}…` : text;
      waitingSince = Date.now();
      showWaiting();
      const where = whereNow();
      const shown = await showPlace(text);
      if (!active) return;
      try {
        await sendToAgent(issueId, voiceMessage(text, { where, shown, antigravity: agentAdapter === 'antigravity_local', lang, first: !briefed }));
        briefed = true;
      } catch (error) {
        fail(`${agent.name} couldn’t be asked: ${error instanceof Error ? error.message : String(error)}`);
        return;
      }
      answered = false;
      sawAnswering = false;
      idlePolls = 0;
      window.clearTimeout(pollTimer);
      pollTimer = window.setTimeout(() => void poll(), POLL_MS);
    }

    function doneWaiting(text?: string) {
      waitingSince = 0;
      window.clearTimeout(tickTimer);
      if (!active) return;
      state('listening', `Listening: speak to ${agent.name}`);
      if (text) say(agent.name, text, 'hint');
    }

    async function poll() {
      if (!active || !issueId || !waitingSince) return;
      try {
        const messages = await agentMessages(issueId);
        const fresh = messages.filter((m) => m.fromAgent && !seen.has(m.id));
        for (const m of messages) seen.add(m.id);
        if (fresh.length) {
          answered = true;
          window.clearTimeout(tickTimer);
          await speak(fresh.map((m) => m.body).join('\n\n'));
        }
        const working = await agentAnswering(issueId);
        sawAnswering ||= working;
        idlePolls = working ? 0 : idlePolls + 1;
        if (answered && !working) {
          doneWaiting();
          return;
        }
        // The agent stopped without answering (its run failed; twice in a row, as a retry can pause it): say so
        // instead of waiting for ever.
        if (!answered && sawAnswering && idlePolls >= 2) {
          doneWaiting(`${agent.name} stopped without answering. What happened is in your chat with ${agent.name}; ask again when you’re ready.`);
          return;
        }
      } catch {
        // The Business busy or restarting: look again shortly.
      }
      if (!active) return;
      // No time limit: an agent's run can take minutes, and its answer is read out whenever it comes.
      if (!answered) showWaiting();
      pollTimer = window.setTimeout(() => void poll(), POLL_MS);
    }

    // ---- The session ----------------------------------------------------------------------------------------------

    /** Whisper and Kokoro, downloaded the first time (the caption says how far), else the browser's voice. */
    async function loadLocal() {
      if (localOff) return;
      if (!holding) holdLocalSpeech();
      holding = true;
      if (!localSpeechLoaded()) say('Getting the voice ready', 'Whisper and Kokoro, on this computer.');
      try {
        await loadLocalSpeech(({ loaded, total }) => {
          if (!active) return;
          const mb = (n: number) => Math.round(n / 1e6);
          say('Getting the voice ready', total > loaded ? `${Math.floor((loaded / total) * 100)} % of ${mb(total)} MB, the first time only` : `${mb(loaded)} MB, the first time only`);
        });
      } catch (error) {
        localOff = true;
        if (!canListen()) throw new Error(`The voice on this computer couldn’t load (${error instanceof Error ? error.message : String(error)}), and this browser can’t turn speech into text itself.`);
        say('Using the browser’s voice', `The voice on this computer couldn’t load (${error instanceof Error ? error.message : String(error)}).`, 'hint');
        await new Promise((resolve) => window.setTimeout(resolve, 2500));
      }
    }

    async function start() {
      if (localOff && !canListen()) throw new Error('This browser can’t turn speech into text. Use Chrome or Edge for the agent’s voice, or write to the agent in the chat.');
      if (!agent?.id) throw new Error('Choose the agent for Odin’s voice in Settings → Odin.');
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser doesn’t give pages a microphone.');
      try {
        issueId = await openAgentChat({ id: agent.id, companyId: agent.companyId });
        for (const m of await agentMessages(issueId)) seen.add(m.id);
        agentAdapter = await fetch(`/api/agents/${agent.id}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((a: { adapterType?: string } | null) => String(a?.adapterType ?? ''))
          .catch(() => '');
      } catch (error) {
        throw new Error(`The chat with ${agent.name} couldn’t be opened (${error instanceof Error ? error.message : String(error)}). Is The Business running?`);
      }
      try {
        active = true;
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
      await loadLocal();
      if (!active) return;
      // While the voice is on, a playing scene's stories are read out too (globeActions.ts' attachScenePlayback).
      (window as unknown as { __odinNarrate?: (t: string) => void }).__odinNarrate = narrate;
      state('listening', `Listening: speak to ${agent.name}`);
      listeningCaption();
      void listen();
    }

    /** A scene's story, read out between questions (not over an answer). */
    function narrate(words: string) {
      if (!active || waitingSince || speaking) return;
      void speak(words);
    }

    function stop() {
      const w = window as unknown as { __odinNarrate?: (t: string) => void };
      if (w.__odinNarrate === narrate) delete w.__odinNarrate;
      active = false;
      waitingSince = 0;
      window.clearTimeout(sendTimer);
      window.clearTimeout(pollTimer);
      window.clearTimeout(tickTimer);
      heard = '';
      quiet();
      utterances?.close();
      utterances = null;
      saying?.stop();
      saying = null;
      answerLevel = 0;
      if (holding) releaseLocalSpeech();
      holding = false;
      closeMic();
      speaking = false;
      try {
        window.speechSynthesis?.cancel();
      } catch {
        // nothing being said
      }
      speaker('idle');
      hideCaption();
    }

    signal?.addEventListener(
      'abort',
      () => {
        stop();
        caption?.remove();
        caption = null;
      },
      { once: true },
    );

    return {
      capabilities: { costControls: false, pushToTalk: false },
      start,
      stop,
      sendText: (text: string) => {
        if (active && text.trim()) void send(text.trim());
      },
      // The agent looks at the globe through its tools; map clicks aren't sent to it.
      sendMapEvent: () => undefined,
    };
  };
}
