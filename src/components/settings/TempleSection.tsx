import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarDays, CheckCircle2, Clock, HeartPulse, KeyRound, Mic, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { dateLocale } from '../../lib/region';
import { HEALTH_KINDS } from '../../lib/temple/health';
import { forgetHealth, useHealth } from '../../lib/temple/healthStore';
import { usePeople } from '../../lib/people';
import { openSettings, useSettings } from '../../lib/settings';
import { addJournalCompanion, businessStatus, connectionName, type BusinessStatus } from '../../lib/business';
import { canListen, inDesktopApp, VOICE_LANGUAGES } from '../../lib/odin/voice';
import { DEFAULT_KOKORO_VOICE, KOKORO_VOICES } from '../../lib/odin/speechLocal';
import { DEFAULT_PAUSE_MS, PAUSE_CHOICES, READ_CHOICES, setCompanion, useCompanion, type CompanionChoice } from '../../lib/temple/companion';
import type { BusinessAgents } from '../../lib/chat/agents';
import { confirmAction } from '../../lib/confirm';
import { computerSeen, computerTimeChanged, duration, forgetCounted, labelTime, type TimeRow } from '../../lib/temple/computer';
import { openFocus, useFocus } from '../../lib/temple/focus';
import { KIND_COLOR, KindSelect } from '../temple/ComputerPanel';
import '../temple/temple.css';
import { SegmentedControl } from '../ui/SegmentedControl';
import { AgentOptions, HearIt, NoAgents, useBusinessAgents, VoiceFilesNote } from './OdinSection';
import { SectionHead } from './SectionHead';
import { GamemasterCard } from './GamemasterCard';
import { CoachCard } from './CoachCard';
import { FoodCard } from './FoodCard';
import { readCalendarDays, setCalendars, useCalendars, type CalendarLink } from '../../lib/temple/calendar';
import { addDays, dayKey } from '../../lib/temple/days';
import '../phone/phone.css';

const TEMPLE_GLOW = 'linear-gradient(145deg, #7c4dff, #d6359f)';

/** The Journal companion LiferOS adds to The Business: whether it's there, and adding it (or giving it the key again). */
const CompanionSetup: React.FC<{ status: BusinessStatus | null | undefined; onAdded: (agent: { id: string; companyId: string; name: string }) => void; onCheck: () => void }> = ({ status, onAdded, onCheck }) => {
  const key = useSettings().openRouterKey;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const there = status?.journalCompanion ?? null;

  const add = async () => {
    if (!status?.companyId || !key) return;
    setBusy(true);
    setProblem(null);
    setNote(null);
    try {
      const result = await addJournalCompanion(status.companyId, key);
      onAdded({ id: result.agentId, companyId: status.companyId, name: there?.name ?? 'Journal companion' });
      setNote(result.created ? 'The Journal companion is in The Business now.' : 'It has your current OpenRouter key now.');
      onCheck();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  if (status === undefined) return <span className="settings-note">Looking for The Business…</span>;
  if (status === null || !status.running || !status.companyId) return null;
  return (
    <>
      {there ? (
        <span className="settings-note" data-tone="ok">
          <CheckCircle2 size={12} /> {there.name} is in The Business, answering with {connectionName(there)}. Change its model or instructions there (The Company → {there.name}).
        </span>
      ) : (
        <span className="settings-note">
          The Journal companion answers in about a second (Claude Haiku 5.5 through OpenRouter, a fraction of a cent an answer), fast enough to talk with. Agents on a command-line AI take 15 seconds or more.
        </span>
      )}
      {key ? (
        <div className="settings-row" style={{ justifyContent: 'flex-start', gap: '0.5rem' }}>
          <button type="button" className={there ? 'btn-modern-ghost' : 'btn-modern-secondary'} disabled={busy} onClick={() => void add()}>
            {there ? (
              <>
                <KeyRound size={13} /> {busy ? 'Giving it your key…' : 'Give it my current OpenRouter key'}
              </>
            ) : busy ? (
              'Adding the Journal companion…'
            ) : (
              'Add the Journal companion to The Business'
            )}
          </button>
        </div>
      ) : (
        <span className="settings-note">
          <KeyRound size={12} /> It answers with your OpenRouter key, kept as a secret in The Business.{' '}
          <button type="button" className="settings-link" onClick={() => openSettings('api')}>
            Add a key in Keys &amp; connections
          </button>
        </span>
      )}
      {note && (
        <span className="settings-note" data-tone="ok">
          <CheckCircle2 size={12} /> {note}
        </span>
      )}
      {problem && (
        <span className="settings-note" data-tone="error">
          <AlertTriangle size={12} /> {problem}
        </span>
      )}
    </>
  );
};

/** Settings → The Temple → Journal companion: whether it's on, who answers, what it may read, and its voice. */
const CompanionCard: React.FC<{ personId: string; found: BusinessAgents | null; onCheck: () => void }> = ({ personId, found, onCheck }) => {
  const choice = useCompanion(personId);
  const [status, setStatus] = useState<BusinessStatus | null | undefined>(undefined);
  const save = useCallback((patch: Partial<CompanionChoice>) => setCompanion(personId, { ...choice, ...patch }), [personId, choice]);
  const agents = found?.kind === 'ready' ? found.agents : [];

  const loadStatus = useCallback(async () => {
    setStatus(await businessStatus(choice.agent?.companyId));
  }, [choice.agent?.companyId]);
  useEffect(() => {
    if (choice.on) void loadStatus();
  }, [choice.on, loadStatus]);

  // The Journal companion answers unless the person picked another agent.
  useEffect(() => {
    const companion = status?.journalCompanion;
    if (!choice.on || !companion || !status?.companyId || choice.agent) return;
    save({ agent: { id: companion.id, companyId: status.companyId, name: companion.name } });
  }, [choice.on, choice.agent, status, save]);

  const pick = (agentId: string) => {
    const agent = agents.find((a) => a.id === agentId);
    save(agent ? { agent: { id: agent.id, companyId: agent.companyId, name: agent.name } } : { agent: undefined });
  };
  const agentId = choice.agent?.id ?? '';
  const slow = Boolean(choice.agent && status?.journalCompanion && status.journalCompanion.id !== choice.agent.id);
  // The desktop app can only listen on this computer (Electron has no browser recognizer service).
  const local = (choice.engine ?? 'local') === 'local' || inDesktopApp();
  const english = (choice.lang || navigator.language || 'en').toLowerCase().startsWith('en');
  const speakerId = KOKORO_VOICES.some((v) => v.id === choice.speaker) ? choice.speaker! : DEFAULT_KOKORO_VOICE;

  return (
    <section className="settings-card" aria-label="Journal companion">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: TEMPLE_GLOW }}>
          <Sparkles size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">Journal companion</div>
          <div className="t-footnote">Questions that help you think, and a voice to talk your day through with.</div>
        </div>
        <SegmentedControl
          ariaLabel="Journal companion"
          size="small"
          value={choice.on ? 'on' : 'off'}
          onChange={(value) => save({ on: value === 'on' })}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'on', label: 'On' },
          ]}
        />
      </div>
      {!choice.on ? (
        <span className="settings-note">
          Off: the journal companion sees nothing, and you write everything yourself (an agent reads your journal only where you tick it, as for the Gamemaster below). On, an agent in The Business asks you questions about your day, and you can talk it through by voice, plan your morning or review your evening; your words go on the page as you speak.
        </span>
      ) : (
        <>
          <ul className="phone-points">
            <li>An agent in The Business answers, with its own AI and model. Each talk is a conversation in your chat with it (the chat button in the toolbar); the journal page keeps your words and its questions.</li>
            <li>Talking, planning and reviewing are on today’s journal page. When you plan or review by talking, it fills in your morning preview or evening review for you to check and save.</li>
          </ul>

          <CompanionSetup status={status} onAdded={(agent) => save({ agent })} onCheck={() => {
            onCheck();
            void loadStatus();
          }} />

          {agents.length ? (
            <label className="settings-field">
              <span className="settings-field__label">Who answers</span>
              <select className="settings-input" value={agents.some((a) => a.id === agentId) ? agentId : ''} onChange={(e) => pick(e.target.value)}>
                {!agents.some((a) => a.id === agentId) && <option value="">Choose an agent</option>}
                <AgentOptions agents={agents} />
              </select>
            </label>
          ) : (
            <NoAgents found={found} onCheck={onCheck} />
          )}
          {slow && <span className="settings-note">This agent may take a while to answer each time. For a talk that flows, choose {status?.journalCompanion?.name ?? 'the Journal companion'}.</span>}

          <label className="settings-field">
            <span className="settings-field__label">What it may read of your journal</span>
            <select className="settings-input" value={choice.readsDays} onChange={(e) => save({ readsDays: Number(e.target.value) })}>
              {READ_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <span className="settings-note">
            {choice.readsDays === 0
              ? 'It asks without knowing what you wrote. Only what you say in a talk reaches it.'
              : 'When you talk or ask for questions, these pages, previews and reviews go with your first message, so it can follow up on what you wrote. They go to The Business on this computer and from there to the AI its agent uses (for the Journal companion: OpenRouter and Anthropic), and stay in your chat with it.'}
          </span>

          <div className="t-subheadline" style={{ marginTop: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Mic size={13} /> Talking
          </div>
          <label className="settings-field">
            <span className="settings-field__label">Language it listens and speaks in</span>
            <select className="settings-input" value={choice.lang ?? ''} onChange={(e) => save({ lang: e.target.value })}>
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
          {local ? (
            <span className="settings-note">Whisper turns what you say into text on this computer and Kokoro reads its answers out: nothing you say is sent anywhere until it’s text. They’re downloaded once (about 1.8 GB) and kept on this computer; Odin’s voice uses the same.</span>
          ) : (
            <span className="settings-note">This browser turns what you say into text ({/Edg\//.test(navigator.userAgent) ? 'Edge uses Microsoft’s speech service' : 'Chrome uses Google’s speech service'}) and reads answers out with its voices.</span>
          )}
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
              <HearIt voice={speakerId} sentence="Good morning. What’s the one thing that would make today feel worthwhile?" />
            </>
          )}
          {local && !english && <span className="settings-note">Kokoro speaks English, so answers in this language are read out by the browser’s voices; Whisper still listens on this computer.</span>}
          {local && <VoiceFilesNote speak={english} picked={`${speakerId}:${choice.engine ?? 'local'}:${choice.lang ?? ''}`} />}
          {!local && !canListen() && (
            <span className="settings-note" data-tone="error">
              <AlertTriangle size={12} /> This browser can’t turn speech into text. Use Chrome or Edge to talk, or choose On this computer.
            </span>
          )}
          <label className="settings-field">
            <span className="settings-field__label">Pause before it answers</span>
            <select className="settings-input" value={choice.pauseMs ?? DEFAULT_PAUSE_MS} onChange={(e) => save({ pauseMs: Number(e.target.value) })}>
              {PAUSE_CHOICES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <span className="settings-note">How long you stay quiet before it takes its turn. If you go on talking before its answer is read out, it waits and answers what you said since.</span>
        </>
      )}
    </section>
  );
};

/** Settings → The Temple → Focus sessions: what's looked at and where it's kept, what counts as what, and forgetting. */
const FocusCard: React.FC<{ personId: string }> = ({ personId }) => {
  const focus = useFocus(personId);
  const [seen, setSeen] = useState<TimeRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const available = focus.status?.available;

  const load = useCallback(async () => {
    setSeen((await computerSeen(personId, 30).catch(() => null))?.items ?? []);
  }, [personId]);
  useEffect(() => {
    if (available) void load();
  }, [available, load]);

  const act = async (run: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await run();
      computerTimeChanged();
      await load();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const forget = async () => {
    if (await confirmAction({ title: 'Forget what your sessions kept?', description: 'Every app, title and minute your focus sessions kept on this computer goes. XP they already gave stays.', confirmLabel: 'Forget it' })) await act(() => forgetCounted(personId));
  };

  return (
    <section className="settings-card" aria-label="Focus sessions">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #f2b33d, #c98a00)' }}>
          <Clock size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">Focus sessions</div>
          <div className="t-footnote">Started from the clock in the top bar. Work and Deep focus grow Dexterity and Knowledge.</div>
        </div>
        {available && (
          <button type="button" className="btn-modern-secondary" onClick={openFocus}>
            Open the clock
          </button>
        )}
      </div>
      {focus.status === undefined ? (
        <span className="settings-note">Looking…</span>
      ) : !available ? (
        <span className="settings-note">Focus sessions run in the LiferOS desktop app on Windows, where LiferOS can see which app you’re working in.</span>
      ) : (
        <>
          <ul className="phone-points">
            <li>Only while a session runs, every few seconds, LiferOS looks at which app is in front, its window’s title, and whether you’ve used the keyboard or mouse in the last 3 minutes. Never what you type or what’s on the screen.</li>
            <li>Titles stay on this computer and go after 30 days; the Temple keeps only minutes. One person’s session runs at a time on a computer.</li>
            <li>Deep focus runs for a set time: LiferOS points out a distraction that comes to the front (a notification, if you allow them), and a session kept clear earns a bonus.</li>
          </ul>
          <div className="t-subheadline" style={{ marginTop: '0.4rem' }}>
            What counts as what (apps and sites in your sessions, the last 30 days)
          </div>
          {seen === null ? (
            <span className="settings-note">Looking…</span>
          ) : !seen.length ? (
            <span className="settings-note">Nothing yet. Apps and sites show up here after your first session; tell LiferOS what each one is when its guess is wrong.</span>
          ) : (
            <ul className="temple-seen temple-scope">
              {seen.map((row) => (
                <li key={`${row.type}:${row.key}`}>
                  <span className="temple-computer__dot" style={{ background: KIND_COLOR[row.kind] }} aria-hidden="true" />
                  <span className="temple-seen__name">{row.name}</span>
                  <span className="temple-seen__time tabular">{duration(row.ms / 60_000)}</span>
                  <KindSelect value={row.kind} guessed={row.guessed} label={row.name} disabled={busy} onChange={(kind) => void act(() => labelTime(personId, row.type, row.key, kind))} />
                </li>
              ))}
            </ul>
          )}
          <div className="settings-row" style={{ justifyContent: 'flex-start' }}>
            <button type="button" className="btn-modern-ghost" disabled={busy} onClick={() => void forget()}>
              Forget what my sessions kept
            </button>
          </div>
        </>
      )}
      {problem && (
        <span className="settings-note" data-tone="error">
          <AlertTriangle size={12} /> {problem}
        </span>
      )}
    </section>
  );
};

/** Settings → The Temple → Health: where it comes from (the phone's Health Connect), what's kept where, and forgetting. */
const HealthCard: React.FC<{ personId: string }> = ({ personId }) => {
  const days = useHealth((s) => s.days);
  const phone = useHealth((s) => s.phone);
  const onlineMissing = useHealth((s) => s.onlineMissing);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const count = Object.keys(days).length;
  const kinds = phone ? HEALTH_KINDS.filter((k) => phone.granted.includes(k.key)).map((k) => k.label.toLowerCase()) : [];
  const forget = async () => {
    if (!(await confirmAction({ title: 'Forget your health data?', description: 'The days your phone brought go from this computer, and from your account online. XP they already gave stays. Your phone sends them again the next time it reads Health Connect, unless you turn that off there.', confirmLabel: 'Forget it' }))) return;
    setBusy(true);
    setProblem(null);
    try {
      await forgetHealth(personId);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="settings-card" aria-label="Health">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #ff6b7f, #d23a55)' }}>
          <HeartPulse size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">Health</div>
          <div className="t-footnote">From Health Connect on your phone, through LiferCompanion. It grows Vitality and gives you your Energy.</div>
        </div>
      </div>
      {phone ? (
        <span className="settings-note">
          <CheckCircle2 size={12} /> {phone.name} last sent {new Date(phone.at).toLocaleString(dateLocale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
          {kinds.length ? `: ${kinds.join(', ')}` : ''}
          {phone.background ? '. It reads in the background too.' : '. It reads when LiferCompanion is open.'}
        </span>
      ) : (
        <span className="settings-note">Nothing from a phone yet. In LiferCompanion, open the Temple, then Body, and connect Health Connect (Settings → Phone sets the phone up).</span>
      )}
      <ul className="phone-points">
        <li>Steps, workouts, sleep, water and the rest turn into Vitality XP by fixed rules (the Temple’s Body tab lists them). Entries you type into Health Connect yourself count too.</li>
        <li>Energy is LiferOS’s own estimate from your sleep, heart and activity against your normal, worked out here. No AI reads your health unless you tick it for an agent (the Gamemaster above, or Settings → AI connections).</li>
        <li>{count ? `${count} days are kept in this browser (120 at most).` : 'Days are kept in this browser, 120 at most.'} Online, only each day’s totals go to your account, private to you{onlineMissing ? ' (once the latest setup is run there)' : ''}; the hour by hour and each workout’s times stay on your devices.</li>
      </ul>
      {count > 0 && (
        <div className="settings-row" style={{ justifyContent: 'flex-start' }}>
          <button type="button" className="btn-modern-ghost" disabled={busy} onClick={() => void forget()}>
            Forget my health data
          </button>
        </div>
      )}
      {problem && (
        <span className="settings-note" data-tone="error">
          <AlertTriangle size={12} /> {problem}
        </span>
      )}
    </section>
  );
};

/** What a calendar gave over the next week, or why it didn't. */
type CalendarCheck = { state: 'reading' } | { state: 'ok'; events: number } | { state: 'problem'; problem: string };

/**
 * Settings → The Temple → Calendar: the person's calendars by their iCal addresses (kept on this device, like a key),
 * what each gives, and how to find the address in Google, Outlook and Apple's calendars.
 */
const CalendarCard: React.FC<{ personId: string }> = ({ personId }) => {
  const calendars = useCalendars(personId);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [checks, setChecks] = useState<Record<string, CalendarCheck>>({});

  const check = useCallback(async (c: CalendarLink) => {
    setChecks((now) => ({ ...now, [c.id]: { state: 'reading' } }));
    const today = dayKey();
    const r = await readCalendarDays([c], today, addDays(today, 6));
    setChecks((now) => ({ ...now, [c.id]: r.problems.length ? { state: 'problem', problem: r.problems[0]!.problem } : { state: 'ok', events: r.events.length } }));
  }, []);
  useEffect(() => {
    for (const c of calendars) if (!checks[c.id]) void check(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendars]);

  const address = url.trim();
  const looksRight = /^(https|webcals?):\/\/\S+$/i.test(address);
  const add = () => {
    if (!looksRight) return;
    const c = { id: `cal-${Date.now().toString(36)}`, name: name.trim() || (calendars.length ? `Calendar ${calendars.length + 1}` : 'My calendar'), url: address };
    setCalendars(personId, [...calendars, c]);
    setName('');
    setUrl('');
  };
  const remove = async (c: CalendarLink) => {
    if (await confirmAction({ title: `Take out “${c.name}”?`, description: 'LiferOS stops reading it. The calendar itself isn’t touched.', confirmLabel: 'Take it out' })) setCalendars(personId, calendars.filter((x) => x.id !== c.id));
  };

  return (
    <section className="settings-card" aria-label="Calendar">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #5ac8fa, #2f7fd6)' }}>
          <CalendarDays size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">Calendar</div>
          <div className="t-footnote">What’s on your day, in your morning preview and evening review, and for the Gamemaster if you let it read it.</div>
        </div>
      </div>
      <ul className="phone-points">
        <li>Add your calendar’s private iCal address. Google Calendar: Settings → your calendar → Integrate calendar → Secret address in iCal format. Outlook: Settings → Calendar → Shared calendars → Publish a calendar → ICS. Apple: share the calendar as a public calendar (anyone with its address can then see it).</li>
        <li>Anyone with the address can read the calendar, so it’s kept on this device only, like a key, and goes nowhere but to your calendar’s own server, through LiferOS. LiferOS only reads it; it never changes your calendar.</li>
      </ul>
      {calendars.map((c) => {
        const ch = checks[c.id];
        return (
          <div key={c.id} className="settings-row" style={{ alignItems: 'flex-start' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="t-subheadline">{c.name}</div>
              {ch?.state === 'problem' ? (
                <span className="settings-note" data-tone="error">
                  <AlertTriangle size={12} /> {ch.problem}
                </span>
              ) : ch?.state === 'ok' ? (
                <span className="settings-note" data-tone="ok">
                  <CheckCircle2 size={12} /> Read: {ch.events === 0 ? 'nothing in the next 7 days' : `${ch.events} ${ch.events === 1 ? 'event' : 'events'} in the next 7 days`}.
                </span>
              ) : (
                <span className="settings-note">Reading…</span>
              )}
            </div>
            <button type="button" className="btn-modern-ghost" onClick={() => void check(c)} aria-label={`Read ${c.name} again`}>
              <RefreshCw size={13} />
            </button>
            <button type="button" className="btn-modern-ghost" onClick={() => void remove(c)} aria-label={`Take out ${c.name}`}>
              <Trash2 size={13} />
            </button>
          </div>
        );
      })}
      <label className="settings-field">
        <span className="settings-field__label">{calendars.length ? 'Another calendar' : 'Its name'}</span>
        <input className="settings-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={calendars.length ? 'Work' : 'My calendar'} maxLength={60} />
      </label>
      <label className="settings-field">
        <span className="settings-field__label">Its iCal address</span>
        <input className="settings-input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" autoComplete="off" spellCheck={false} />
      </label>
      {address && !looksRight && <span className="settings-note">An iCal address starts with https:// or webcal:// and often ends in .ics.</span>}
      <div className="settings-row" style={{ justifyContent: 'flex-start' }}>
        <button type="button" className="btn-modern-secondary" disabled={!looksRight || calendars.length >= 10} onClick={add}>
          Add calendar
        </button>
      </div>
    </section>
  );
};

/** Settings → The Temple: the journal companion, the Gamemaster, the calendar, focus sessions, and health from the phone. */
export const TempleSection: React.FC = () => {
  const { me } = usePeople();
  const { found, load } = useBusinessAgents();
  return (
    <>
      <SectionHead title="The Temple" scope="On this computer" intro="AI in your journal, a Gamemaster for your quests and a Training coach, only if you want them, your calendar, your focus sessions on this computer, and health from your phone." />
      <CompanionCard personId={me.id} found={found} onCheck={() => void load()} />
      <GamemasterCard personId={me.id} name={me.name} found={found} onCheck={() => void load()} />
      <CoachCard personId={me.id} name={me.name} found={found} onCheck={() => void load()} />
      <FoodCard personId={me.id} />
      <CalendarCard personId={me.id} />
      <FocusCard personId={me.id} />
      <HealthCard personId={me.id} />
      {found?.kind === 'stopped' && (
        <button type="button" className="btn-modern-ghost" onClick={() => void load()}>
          <RefreshCw size={13} /> Check The Business again
        </button>
      )}
    </>
  );
};
