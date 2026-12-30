import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ExternalLink, Minimize2, Pause, Play, Square, Star, Wind, X } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { EASE, gsap, prefersReducedMotion } from '../../lib/motion';
import { deleteItem, saveItem, useTemple } from '../../lib/temple/store';
import { newTempleId } from '../../lib/temple/actions';
import type { BreathPattern, RitualStyle, TempleRitual } from '../../lib/temple/record';
import {
  FEELINGS,
  MIN_RITUAL_MINUTES,
  PATTERNS,
  RITUAL_INTERVALS,
  RITUAL_MINUTES,
  RITUAL_STYLES,
  RITUAL_XP_PER_MINUTE,
  cancelChime,
  checkRitual,
  clock,
  closeRitualSetup,
  connectRitual,
  dismissRitual,
  finishRitual,
  minimizeRitual,
  openRitual,
  pauseRitual,
  prepareSound,
  remainingMs,
  resumeRitual,
  ritualState,
  scheduleRitualSounds,
  setFeel,
  startRitual,
  useRitual,
  type RitualSettings,
  type RunningRitual,
} from '../../lib/temple/ritual';
import { SegmentedControl } from '../ui/SegmentedControl';
import './temple.css';

/**
 * The Ritual Timer, above all of LiferOS: setting one up, the calm full-screen
 * session (with its breathing guide), the small pill it becomes while the
 * person does something else, and the moment it's done. It never locks
 * anything: Escape or "Keep it running" tucks it away, and it keeps counting.
 */
export const RitualHost: React.FC = () => {
  const { me } = usePeople();
  useEffect(() => connectRitual(me.id), [me.id]);
  const { running, view } = useRitual();
  const [, setTick] = useState(0);

  // The clock: twice a second while it runs; the end is checked again when the tab comes back.
  useEffect(() => {
    if (!running || running.finishedAt || running.pausedAt) return;
    const timer = setInterval(() => {
      checkRitual();
      setTick((n) => n + 1);
    }, 500);
    const back = () => checkRitual();
    document.addEventListener('visibilitychange', back);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, [running?.id, running?.finishedAt, running?.pausedAt]);

  if (view === 'closed') return null;
  return createPortal(
    <div className="temple-scope ritual-root">
      {view === 'setup' && <RitualSetup />}
      {view === 'open' && running && (running.finishedAt ? <RitualDone ritual={running} /> : <RitualSession ritual={running} />)}
      {view === 'mini' && running && <RitualPill ritual={running} />}
    </div>,
    document.body,
  );
};

// ---- Setting one up ----------------------------------------------------------------------------

const defaultPattern = (style: RitualStyle): BreathPattern => (style === 'breathwork' ? 'box' : 'none');

function RitualSetup() {
  const items = useTemple((s) => s.items);
  const favourites = useMemo(() => items.filter((i): i is TempleRitual => i.kind === 'ritual'), [items]);
  const [style, setStyle] = useState<RitualStyle>('meditation');
  const [minutes, setMinutes] = useState(10);
  const [pattern, setPattern] = useState<BreathPattern>('none');
  const [link, setLink] = useState('');
  const [title, setTitle] = useState('');
  const [sound, setSound] = useState(true);
  const [bell, setBell] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const goodLink = !link.trim() || /^https?:\/\/\S+$/i.test(link.trim());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRitualSetup();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  useLayoutEffect(() => {
    if (!panelRef.current || prefersReducedMotion()) return;
    gsap.fromTo(panelRef.current, { autoAlpha: 0, y: 14, scale: 0.98 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.3, ease: EASE.emphasized });
  }, []);

  const settings = (): RitualSettings => ({
    title: title.trim(),
    style,
    minutes: Math.min(180, Math.max(1, Math.round(minutes) || 10)),
    pattern,
    ...(link.trim() && goodLink ? { link: link.trim() } : {}),
    sound,
    interval: bell,
  });

  /** Starts from a click (sound and opening the guided session both need one). */
  const begin = (s: RitualSettings) => {
    prepareSound();
    if (s.link) window.open(s.link, '_blank', 'noopener,noreferrer');
    scheduleRitualSounds(startRitual(s));
  };

  const keep = () => {
    const s = settings();
    saveItem({
      kind: 'ritual',
      id: newTempleId('ritual'),
      title: s.title || `${RITUAL_STYLES.find((x) => x.value === s.style)?.label}, ${s.minutes} min`,
      style: s.style,
      minutes: s.minutes,
      pattern: s.pattern,
      ...(s.link ? { link: s.link } : {}),
      ...(s.interval ? { interval: s.interval } : {}),
      createdAt: new Date().toISOString(),
    });
  };

  return (
    <div className="ritual-backdrop" onClick={closeRitualSetup}>
      <div ref={panelRef} className="ritual-setup" role="dialog" aria-modal="true" aria-label="Start a ritual" onClick={(e) => e.stopPropagation()}>
        <header className="ritual-setup__head">
          <div>
            <h2 className="ritual-setup__title">
              <Wind size={18} aria-hidden="true" /> A ritual
            </h2>
            <p className="ritual-setup__sub">A few quiet minutes. Start your own guided session alongside if it helps: the timer keeps going in the background.</p>
          </div>
          <button type="button" className="icon-btn" onClick={closeRitualSetup} aria-label="Close" title="Close (Esc)">
            <X size={16} />
          </button>
        </header>

        {favourites.length > 0 && (
          <div className="ritual-field">
            <span className="ritual-label">Your favourites</span>
            <div className="ritual-favs">
              {favourites.map((f) => (
                <span key={f.id} className="ritual-fav">
                  <button type="button" className="ritual-fav__start" onClick={() => begin({ title: f.title, style: f.style, minutes: f.minutes, pattern: f.pattern, ...(f.link ? { link: f.link } : {}), sound, interval: f.interval ?? 0 })}>
                    <Play size={12} aria-hidden="true" /> {f.title}
                  </button>
                  <button type="button" className="ritual-fav__remove" onClick={() => deleteItem(f.id)} aria-label={`Remove ${f.title} from favourites`} title="Remove">
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="ritual-field">
          <span className="ritual-label">Kind</span>
          <SegmentedControl
            ariaLabel="Kind of ritual"
            value={style}
            onChange={(v) => {
              setStyle(v);
              setPattern(defaultPattern(v));
            }}
            options={RITUAL_STYLES.map((s) => ({ value: s.value, label: s.label, title: s.about }))}
          />
        </div>

        <div className="ritual-field">
          <span className="ritual-label">How long</span>
          <div className="ritual-chips" role="group" aria-label="Minutes">
            {RITUAL_MINUTES.map((m) => (
              <button key={m} type="button" className="ritual-chip" aria-pressed={minutes === m} onClick={() => setMinutes(m)}>
                {m} min
              </button>
            ))}
            <label className="ritual-chip ritual-chip--input">
              <input type="number" min={1} max={180} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="Minutes" />
              min
            </label>
          </div>
        </div>

        <div className="ritual-field">
          <span className="ritual-label">Breathing guide</span>
          <div className="ritual-chips" role="group" aria-label="Breathing guide">
            {(Object.keys(PATTERNS) as BreathPattern[]).map((p) => (
              <button key={p} type="button" className="ritual-chip" aria-pressed={pattern === p} onClick={() => setPattern(p)}>
                {PATTERNS[p].label}
              </button>
            ))}
          </div>
        </div>

        <div className="ritual-field">
          <span className="ritual-label">A gentle bell during it</span>
          <div className="ritual-chips" role="group" aria-label="A gentle bell during it">
            {RITUAL_INTERVALS.map((i) => (
              <button key={i.value} type="button" className="ritual-chip" aria-pressed={bell === i.value} onClick={() => setBell(i.value)}>
                {i.label}
              </button>
            ))}
          </div>
        </div>

        <label className="ritual-field">
          <span className="ritual-label">Your guided session (optional)</span>
          <input className="ritual-input" type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
          <span className="ritual-hint">{goodLink ? 'It opens in a new tab as the timer starts.' : 'That doesn’t look like a web address (it starts with https://).'}</span>
        </label>

        <div className="ritual-row">
          <label className="ritual-field ritual-field--grow">
            <span className="ritual-label">Name (for favourites)</span>
            <input className="ritual-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Morning breathwork" maxLength={60} />
          </label>
          <label className="ritual-check">
            <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> A soft chime at the end
          </label>
        </div>

        <footer className="ritual-setup__foot">
          <span className="ritual-hint">
            {minutes >= MIN_RITUAL_MINUTES
              ? `+${Math.round(minutes) * RITUAL_XP_PER_MINUTE} XP for Spirit · Stillness when it’s done.`
              : `Rituals count from ${MIN_RITUAL_MINUTES} minutes.`}
          </span>
          <button type="button" className="btn-modern-secondary" onClick={keep} disabled={!goodLink}>
            <Star size={13} /> Keep as a favourite
          </button>
          <button type="button" className="temple-btn" onClick={() => begin(settings())} disabled={!goodLink} data-autofocus="">
            <Play size={14} aria-hidden="true" /> Start
          </button>
        </footer>
      </div>
    </div>
  );
}

// ---- The session -------------------------------------------------------------------------------

function RitualSession({ ritual }: { ritual: RunningRitual }) {
  const circleRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<string>('');
  const phases = PATTERNS[ritual.pattern].phases;
  const paused = Boolean(ritual.pausedAt);
  const left = remainingMs(ritual);
  const style = RITUAL_STYLES.find((s) => s.value === ritual.style);

  // Escape tucks it away (it keeps running).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        minimizeRitual();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  useLayoutEffect(() => {
    if (!rootRef.current || prefersReducedMotion()) return;
    gsap.fromTo(rootRef.current, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.45, ease: EASE.out });
  }, []);

  // The breathing guide: the circle grows and shrinks with each phase, from where the ritual is now.
  useEffect(() => {
    const circle = circleRef.current;
    if (!circle) return;
    if (!phases.length) {
      setPhase('');
      return;
    }
    const still = prefersReducedMotion();
    const tl = gsap.timeline({ repeat: -1 });
    phases.forEach((p) => {
      tl.call(() => setPhase(p.say));
      if (still || p.move === 'hold') tl.to({}, { duration: p.seconds });
      else tl.to(circle, { scale: p.move === 'in' ? 1 : 0.62, duration: p.seconds, ease: 'sine.inOut' });
    });
    const cycle = phases.reduce((n, p) => n + p.seconds, 0);
    gsap.set(circle, { scale: 0.62 });
    tl.time(((Date.now() - ritual.startedAt - ritual.pausedMs) / 1000) % cycle);
    if (paused) tl.pause();
    return () => {
      tl.kill();
    };
  }, [ritual.id, ritual.pattern, paused]);

  const pause = () => {
    pauseRitual();
    cancelChime();
  };
  const resume = () => {
    prepareSound();
    resumeRitual();
    const now = ritualState().running;
    if (now) scheduleRitualSounds(now);
  };
  const end = () => {
    cancelChime();
    finishRitual();
  };

  return (
    <div ref={rootRef} className="ritual-session" role="dialog" aria-modal="true" aria-label={`${style?.label ?? 'Ritual'} in progress`}>
      <div className="ritual-session__sky" aria-hidden="true" />
      <div className="ritual-session__top">
        <span className="ritual-session__what">
          {ritual.title || style?.label} · {ritual.minutes} min
        </span>
        <button type="button" className="ritual-ghost" onClick={minimizeRitual} title="Keep it running and go back to LiferOS (Esc)">
          <Minimize2 size={14} /> Keep it running
        </button>
      </div>

      <div className="ritual-session__centre">
        <div className="ritual-breath" aria-hidden="true">
          <div ref={circleRef} className="ritual-breath__circle" />
          <div className="ritual-breath__ring" />
        </div>
        <p className="ritual-session__phase" aria-live="polite">
          {paused ? 'Paused' : phase || style?.about}
        </p>
        <p className="ritual-session__clock tabular" aria-label={`${clock(left)} left`}>
          {clock(left)}
        </p>
      </div>

      <div className="ritual-session__controls">
        {paused ? (
          <button type="button" className="ritual-ghost" onClick={resume}>
            <Play size={15} /> Go on
          </button>
        ) : (
          <button type="button" className="ritual-ghost" onClick={pause}>
            <Pause size={15} /> Pause
          </button>
        )}
        {ritual.link && (
          <a className="ritual-ghost" href={ritual.link} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} /> Your guided session
          </a>
        )}
        <button type="button" className="ritual-ghost" onClick={end}>
          <Square size={13} /> End
        </button>
      </div>
    </div>
  );
}

// ---- Tucked away ---------------------------------------------------------------------------------

function RitualPill({ ritual }: { ritual: RunningRitual }) {
  const done = Boolean(ritual.finishedAt);
  return (
    <button type="button" className="ritual-pill" data-done={done ? '' : undefined} onClick={openRitual} title={done ? 'Your ritual is done' : 'Back to your ritual'}>
      {done ? <Check size={14} aria-hidden="true" /> : <Wind size={14} aria-hidden="true" />}
      <span>{done ? 'Ritual done' : ritual.pausedAt ? 'Ritual paused' : ritual.title || RITUAL_STYLES.find((s) => s.value === ritual.style)?.label}</span>
      {!done && <span className="tabular ritual-pill__clock">{clock(remainingMs(ritual))}</span>}
    </button>
  );
}

// ---- Done ----------------------------------------------------------------------------------------

function RitualDone({ ritual }: { ritual: RunningRitual }) {
  const minutes = ritual.minutesDone ?? 0;
  const counts = minutes >= MIN_RITUAL_MINUTES;
  const rootRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!rootRef.current || prefersReducedMotion()) return;
    gsap.fromTo(rootRef.current.querySelectorAll('.ritual-done > *'), { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.4, stagger: 0.06, ease: EASE.out });
  }, []);
  return (
    <div ref={rootRef} className="ritual-session" role="dialog" aria-modal="true" aria-label="Ritual done">
      <div className="ritual-session__sky" aria-hidden="true" />
      <div className="ritual-done">
        <span className="ritual-done__mark">
          <Check size={28} aria-hidden="true" />
        </span>
        <h2 className="ritual-done__title">{counts ? 'Well done' : 'Ended early'}</h2>
        <p className="ritual-done__line">
          {minutes} {minutes === 1 ? 'minute' : 'minutes'} of {(RITUAL_STYLES.find((s) => s.value === ritual.style)?.label ?? 'ritual').toLowerCase()}
          {counts ? ` · +${minutes * RITUAL_XP_PER_MINUTE} XP, Spirit · Stillness` : `. Rituals count from ${MIN_RITUAL_MINUTES} minutes.`}
        </p>
        <div className="ritual-done__feel" role="group" aria-label="How do you feel now?">
          <span>How do you feel now?</span>
          <div>
            {FEELINGS.map((f) => (
              <button key={f.value} type="button" className="ritual-chip" aria-pressed={ritual.feel === f.value} onClick={() => setFeel(f.value)}>
                {f.label}
              </button>
            ))}
          </div>
          <span className="ritual-done__noted" aria-live="polite">
            {ritual.feel ? (counts ? 'Noted with this ritual.' : 'Noted.') : ''}
          </span>
        </div>
        <button type="button" className="temple-btn" onClick={dismissRitual} autoFocus>
          Done
        </button>
      </div>
    </div>
  );
}
