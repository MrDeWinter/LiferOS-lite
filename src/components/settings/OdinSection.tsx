import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Mic, RefreshCw, Sparkles, TrendingUp, Volume2 } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { openSettings } from '../../lib/settings';
import { businessAgents, startBusiness, type BusinessAgents, type ChatAgent } from '../../lib/chat/agents';
import { useConnections } from '../../lib/connector/client';
import { canListen, inDesktopApp, setOdinVoice, useOdinVoice, VOICE_LANGUAGES, type OdinVoiceChoice } from '../../lib/odin/voice';
import { DEFAULT_KOKORO_VOICE, holdLocalSpeech, KOKORO_VOICES, loadLocalVoice, releaseLocalSpeech, speakLocally, type Speaking } from '../../lib/odin/speechLocal';
import { MODELS_HOST, keepVoiceFiles, voiceFileKeys, voiceFilesState, voiceSetup, type VoiceFilesState } from '../../lib/odin/voiceFiles';
import { SegmentedControl } from '../ui/SegmentedControl';
import { ForecastSetupCard, useForecastStatus } from '../odin/ForecastSetup';
import { SectionHead } from './SectionHead';
import '../phone/phone.css';

const ODIN_CRIMSON = 'linear-gradient(145deg, #ff6961, #c7362f)';
const VOICE_PURPLE = 'linear-gradient(145deg, #bf5af2, #8944ab)';

/** The agents of The Business, by organization, as a select's options. */
export const AgentOptions: React.FC<{ agents: ChatAgent[] }> = ({ agents }) => {
  const byCompany = new Map<string, ChatAgent[]>();
  for (const a of agents) byCompany.set(a.companyName, [...(byCompany.get(a.companyName) ?? []), a]);
  if (byCompany.size === 1)
    return (
      <>
        {agents.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
            {a.title ? ` · ${a.title}` : ''}
          </option>
        ))}
      </>
    );
  return (
    <>
      {[...byCompany].map(([company, list]) => (
        <optgroup key={company} label={company}>
          {list.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
              {a.title ? ` · ${a.title}` : ''}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
};

/** The Business's agents, or a sentence (and a button) when there are none to choose from. */
export function useBusinessAgents() {
  const [found, setFound] = useState<BusinessAgents | null>(null);
  const load = useCallback(async () => {
    setFound(null);
    setFound(await businessAgents().catch(() => ({ kind: 'stopped' }) as BusinessAgents));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return { found, load };
}

export const NoAgents: React.FC<{ found: BusinessAgents | null; onCheck: () => void }> = ({ found, onCheck }) => {
  const [starting, setStarting] = useState(false);
  if (!found) return <span className="settings-note">Looking for The Business…</span>;
  if (found.kind === 'none') return <span className="settings-note">The Business runs in the LiferOS desktop app. Open LiferOS on your computer to choose an agent.</span>;
  if (found.kind === 'stopped')
    return (
      <>
        <span className="settings-note">The Business isn’t running right now.</span>
        <div className="settings-row" style={{ justifyContent: 'flex-start', gap: '0.5rem' }}>
          <button
            type="button"
            className="btn-modern-secondary"
            disabled={starting}
            onClick={async () => {
              setStarting(true);
              await startBusiness();
              setStarting(false);
              onCheck();
            }}
          >
            {starting ? 'Starting The Business…' : 'Start it'}
          </button>
          <button type="button" className="btn-modern-ghost" onClick={onCheck}>
            <RefreshCw size={13} /> Check again
          </button>
        </div>
      </>
    );
  return <span className="settings-note">The Business has no agents yet. Add one there (The Company), then check again.</span>;
};

interface AnalystChoice {
  chosen: { companyId: string; agentId: string } | null;
  agent?: { id: string; name: string; status: string; connection: string } | null;
  problem?: string;
}

/** Explain outlook, What could this affect? and What could happen next?: which agent writes them. */
const AnalysesCard: React.FC<{ found: BusinessAgents | null; onCheck: () => void }> = ({ found, onCheck }) => {
  const [choice, setChoice] = useState<AnalystChoice | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/liferos/odin/analyst');
      setChoice(response.ok ? ((await response.json()) as AnalystChoice) : null);
    } catch {
      setChoice(null);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const choose = async (agentId: string) => {
    const agent = found?.kind === 'ready' ? found.agents.find((a) => a.id === agentId) : undefined;
    setBusy(true);
    setProblem(null);
    try {
      const response = await fetch('/api/liferos/odin/analyst', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(agent ? { companyId: agent.companyId, agentId: agent.id } : {}) });
      const body = (await response.json().catch(() => null)) as (AnalystChoice & { error?: string }) | null;
      if (!response.ok) throw new Error(body?.error ?? 'That couldn’t be saved.');
      setChoice(body);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const current = choice?.chosen?.agentId ?? '';
  const agents = found?.kind === 'ready' ? found.agents : [];
  return (
    <section className="settings-card" aria-label="Analyses">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: ODIN_CRIMSON }}>
          <Sparkles size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">Analyses</div>
          <div className="t-footnote">Explain outlook, What could this affect? and What could happen next?</div>
        </div>
      </div>
      <span className="settings-note">
        An agent in The Business writes them, with its own AI and model; Odin gathers the headlines, prices and forecasts it works from. Each one is a task for that agent, so its answer takes a minute or two. Odin keeps no AI key for this.
      </span>
      {choice === undefined ? (
        <span className="settings-note">Looking…</span>
      ) : choice === null ? (
        <span className="settings-note">Analyses are written in the LiferOS desktop app, where The Business runs.</span>
      ) : agents.length ? (
        <>
          <label className="settings-field">
            <span className="settings-field__label">Written by</span>
            <select className="settings-input" value={agents.some((a) => a.id === current) ? current : ''} disabled={busy} onChange={(e) => void choose(e.target.value)}>
              <option value="">Nobody yet (Odin says so when asked)</option>
              <AgentOptions agents={agents} />
            </select>
          </label>
          {choice.agent && (
            <span className="settings-note" data-tone="ok">
              <CheckCircle2 size={12} /> {choice.agent.name} writes Odin’s analyses, using {choice.agent.connection || 'its AI connection'}.{choice.agent.status === 'paused' ? ' It’s paused in The Business right now.' : ''} Change its model in The Company.
            </span>
          )}
          {choice.chosen && !choice.agent && (
            <span className="settings-note" data-tone="error">
              <AlertTriangle size={12} /> {choice.problem ?? 'That agent isn’t in The Business any more.'} Choose another.
            </span>
          )}
        </>
      ) : (
        <NoAgents found={found} onCheck={onCheck} />
      )}
      {problem && (
        <span className="settings-note" data-tone="error">
          {problem}
        </span>
      )}
    </section>
  );
};

/** Plays a sentence in a Kokoro voice, getting the voice ready first (downloading it the first time). */
const gb = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toLocaleString(undefined, { maximumFractionDigits: 1 })} GB` : `${Math.round(bytes / 1e6)} MB`);

/**
 * Whether the voices are kept on this computer (vite-plugins/models.mjs), with the download's progress. Picking a
 * voice (`picked` changes) starts the download at once, so the first talk doesn't wait; until then there's a button.
 * The website keeps nothing on a computer, so it says nothing here.
 */
export const VoiceFilesNote: React.FC<{ speak: boolean; picked: string }> = ({ speak, picked }) => {
  const [state, setState] = useState<VoiceFilesState | null>(null);
  const [keys, setKeys] = useState<string[] | null>(null);
  const first = useRef(true);

  useEffect(() => {
    if (!MODELS_HOST) return;
    let gone = false;
    void voiceSetup().then((setup) => {
      if (!gone) setKeys(voiceFileKeys(setup, { listen: true, speak }));
    });
    return () => {
      gone = true;
    };
  }, [speak]);

  const keep = useCallback(async () => {
    if (keys) setState(await keepVoiceFiles(keys));
  }, [keys]);

  // A voice picked (not the card first showing): its files come now.
  useEffect(() => {
    if (!keys) return;
    if (first.current) {
      first.current = false;
      void voiceFilesState(keys).then(setState);
      return;
    }
    void keep();
  }, [keys, picked, keep]);

  // Every second while they download.
  const busy = Boolean(state?.downloading || state?.queued);
  useEffect(() => {
    if (!keys || !busy) return;
    const timer = setInterval(() => void voiceFilesState(keys).then(setState), 1000);
    return () => clearInterval(timer);
  }, [keys, busy]);

  if (!MODELS_HOST || !state?.kept) return null;
  if (state.here === state.files && state.files > 0) {
    return (
      <span className="settings-note" data-tone="ok">
        <CheckCircle2 size={12} /> Kept on this computer ({gb(state.bytesHere)}), so talking starts in seconds.
      </span>
    );
  }
  if (busy) {
    const d = state.downloading;
    return (
      <span className="settings-note">
        Downloading the voices to keep on this computer{d && d.total ? ` · ${Math.floor((d.loaded / d.total) * 100)} % of this part (${gb(d.loaded)} of ${gb(d.total)})` : '…'} · {state.here} of {state.files} files here. You can leave Settings; it carries on.
      </span>
    );
  }
  return (
    <>
      <span className="settings-note">
        {state.problem ? (
          <>
            <AlertTriangle size={12} /> The voices couldn’t download: {state.problem}
          </>
        ) : (
          `The voices aren’t on this computer yet (about ${speak ? '1.8 GB' : '1.5 GB'}, downloaded once and kept). Without them, the first talk waits while they download.`
        )}
      </span>
      <div className="settings-row" style={{ justifyContent: 'flex-start' }}>
        <button type="button" className="btn-modern-secondary" onClick={() => void keep()}>
          {state.problem ? 'Try again' : 'Download them now'}
        </button>
      </div>
    </>
  );
};

export const HearIt: React.FC<{ voice: string; sentence?: string }> = ({ voice, sentence = 'Here is Lisbon, on the Atlantic coast of Portugal. Ask me anything about it.' }) => {
  const [state, setState] = useState<{ kind: 'idle' | 'loading' | 'playing' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const [progress, setProgress] = useState('');
  const playing = useRef<Speaking | null>(null);
  useEffect(
    () => () => {
      playing.current?.stop();
    },
    [],
  );
  const hear = async () => {
    playing.current?.stop();
    holdLocalSpeech();
    try {
      setState({ kind: 'loading' });
      const ready = await loadLocalVoice(({ loaded, total }) => setProgress(total > loaded ? ` · ${Math.floor((loaded / total) * 100)} %` : ` · ${Math.round(loaded / 1e6)} MB`));
      if (!ready.speaks) {
        setState({ kind: 'error', message: 'This computer has no graphics card the browser can use (WebGPU), so answers are read out by the browser’s voices.' });
        return;
      }
      setState({ kind: 'playing' });
      playing.current = speakLocally(sentence, voice);
      await playing.current.done;
      playing.current = null;
      setState({ kind: 'idle' });
    } catch (error) {
      setState({ kind: 'error', message: `The voice couldn’t load: ${error instanceof Error ? error.message : String(error)}` });
    } finally {
      setProgress('');
      releaseLocalSpeech();
    }
  };
  return (
    <>
      <div className="settings-row" style={{ justifyContent: 'flex-start', gap: '0.5rem' }}>
        <button type="button" className="btn-modern-secondary" disabled={state.kind === 'loading'} onClick={() => void hear()}>
          <Volume2 size={13} /> {state.kind === 'loading' ? `Getting the voice ready${progress}` : state.kind === 'playing' ? 'Playing…' : 'Hear it'}
        </button>
      </div>
      {state.kind === 'error' && (
        <span className="settings-note" data-tone="error">
          <AlertTriangle size={12} /> {state.message}
        </span>
      )}
    </>
  );
};

/** Odin's voice assistant: OpenAI's realtime voice, or an agent in The Business. */
const VoiceCard: React.FC<{ personId: string; found: BusinessAgents | null; onCheck: () => void }> = ({ personId, found, onCheck }) => {
  const voice = useOdinVoice(personId);
  const connections = useConnections(personId);
  const agents = found?.kind === 'ready' ? found.agents : [];
  const save = (patch: Partial<OdinVoiceChoice>) => setOdinVoice(personId, { ...voice, ...patch });
  const pick = (agentId: string) => {
    const agent = agents.find((a) => a.id === agentId);
    save(agent ? { agent: { id: agent.id, companyId: agent.companyId, name: agent.name } } : { agent: undefined });
  };
  const agentId = voice.agent?.id ?? '';
  // Whether The Business's AI connection (in the agent's organization) may steer the globe.
  const business = connections.connections.find((c) => c.app === 'business' && (!voice.agent || c.business?.companyId === voice.agent.companyId));
  const steers = Boolean(business?.access.odin?.rights.globe?.edit);
  const listens = canListen();
  // The desktop app can only listen on this computer (Electron has no browser recognizer service).
  const local = (voice.engine ?? 'local') === 'local' || inDesktopApp();
  const english = (voice.lang || navigator.language || 'en').toLowerCase().startsWith('en');
  const speakerId = KOKORO_VOICES.some((v) => v.id === voice.speaker) ? voice.speaker! : DEFAULT_KOKORO_VOICE;

  return (
    <section className="settings-card" aria-label="Voice assistant">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: VOICE_PURPLE }}>
          <Mic size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">Voice assistant</div>
          <div className="t-footnote">Who answers when you talk to Odin. It changes the next time you open Odin.</div>
        </div>
        <SegmentedControl
          ariaLabel="Who answers"
          size="small"
          value={voice.mode}
          onChange={(mode) => save({ mode, ...(mode === 'agent' && !voice.agent && agents[0] ? { agent: { id: agents[0].id, companyId: agents[0].companyId, name: agents[0].name } } : {}) })}
          options={[
            { value: 'openai', label: 'OpenAI voice' },
            { value: 'agent', label: 'An agent' },
          ]}
        />
      </div>
      {voice.mode === 'openai' ? (
        <span className="settings-note">OpenAI’s realtime voice answers as you speak and steers the globe itself. It needs the OpenAI key in Odin’s POWER UP panel, and costs a little per minute of talking.</span>
      ) : (
        <>
          <ul className="phone-points">
            {local ? (
              <li>What you say is turned into text on this computer by Whisper, and answers are read out by Kokoro, a natural voice. Nothing you say leaves the computer. They’re downloaded once (about 1.8 GB) and kept on this computer.</li>
            ) : (
              <li>What you say is turned into text by this browser ({/Edg\//.test(navigator.userAgent) ? 'Edge uses Microsoft’s speech service' : 'Chrome uses Google’s speech service'}) and answers are read out by its voices.</li>
            )}
            <li>It goes to the agent as a message in your chat with it. The agent answers with its own AI and model, and moves the globe with LiferOS’s Odin tools; each answer is one of its runs, usually 15 to 30 seconds. “Show me Lisbon…” flies there at once while it answers.</li>
            <li>The conversation stays in your chat with the agent (the chat button in the toolbar).</li>
          </ul>
          {agents.length ? (
            <label className="settings-field">
              <span className="settings-field__label">Agent</span>
              <select className="settings-input" value={agents.some((a) => a.id === agentId) ? agentId : ''} onChange={(e) => pick(e.target.value)}>
                {!agents.some((a) => a.id === agentId) && <option value="">Choose an agent</option>}
                <AgentOptions agents={agents} />
              </select>
            </label>
          ) : (
            <NoAgents found={found} onCheck={onCheck} />
          )}
          <label className="settings-field">
            <span className="settings-field__label">Language it listens and speaks in</span>
            <select className="settings-input" value={voice.lang ?? ''} onChange={(e) => save({ lang: e.target.value })}>
              {VOICE_LANGUAGES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          <label className="settings-field">
            <span className="settings-field__label">Listening and speaking</span>
            <select className="settings-input" value={local ? 'local' : 'browser'} onChange={(e) => save({ engine: e.target.value as 'local' | 'browser' })}>
              <option value="local">On this computer</option>
              <option value="browser" disabled={inDesktopApp()}>
                {inDesktopApp() ? 'The browser’s own (not in the desktop app)' : 'The browser’s own'}
              </option>
            </select>
          </label>
          {local && english && (
            <>
              <label className="settings-field">
                <span className="settings-field__label">Voice</span>
                <select className="settings-input" value={speakerId} onChange={(e) => save({ speaker: e.target.value })}>
                  {KOKORO_VOICES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
              <HearIt voice={speakerId} />
            </>
          )}
          {local && !english && <span className="settings-note">Kokoro speaks English, so answers in this language are read out by the browser’s voices; Whisper still listens on this computer.</span>}
          {local && <VoiceFilesNote speak={english} picked={`${speakerId}:${voice.engine ?? 'local'}:${voice.lang ?? ''}`} />}
          {!local && !listens && (
            <span className="settings-note" data-tone="error">
              <AlertTriangle size={12} /> This browser can’t turn speech into text. Use Chrome or Edge for the agent’s voice.
            </span>
          )}
          {connections.available !== false &&
            voice.agent &&
            (steers ? (
              <span className="settings-note" data-tone="ok">
                <CheckCircle2 size={12} /> The Business may move the globe (Settings → AI connections).
              </span>
            ) : (
              <span className="settings-note">
                <AlertTriangle size={12} /> {voice.agent.name} can answer, but can’t move the globe until The Business may use Odin’s globe.{' '}
                <button type="button" className="settings-link" onClick={() => openSettings('connections')}>
                  {business ? 'Allow it in AI connections' : 'Connect The Business in AI connections'}
                </button>
              </span>
            ))}
        </>
      )}
    </section>
  );
};

/** Settings → Odin: who writes Odin's analyses, and who answers its voice assistant. */
/** Odin's price forecasts: the model that runs on this computer, and setting it up. */
const ForecastingCard: React.FC = () => {
  const { status, install } = useForecastStatus();
  return (
    <section className="settings-card" aria-label="Forecasting">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: ODIN_CRIMSON }}>
          <TrendingUp size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">Forecasting</div>
          <div className="t-footnote">The 30-day price forecasts beside the globe and in market analysis</div>
        </div>
      </div>
      <span className="settings-note">Google’s TimesFM model runs on this computer, free, with no key. It looks at past prices only: it can’t see news.</span>
      {status ? <ForecastSetupCard status={status} install={install} /> : <span className="settings-note">Looking…</span>}
    </section>
  );
};

export const OdinSection: React.FC = () => {
  const { me } = usePeople();
  const { found, load } = useBusinessAgents();
  return (
    <>
      <SectionHead title="Odin" scope="On this computer" intro="Odin’s AI help: who writes its analyses, and who answers when you talk to it." />
      <AnalysesCard found={found} onCheck={() => void load()} />
      <VoiceCard personId={me.id} found={found} onCheck={() => void load()} />
      <ForecastingCard />
    </>
  );
};
