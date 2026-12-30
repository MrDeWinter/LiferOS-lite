import React, { useEffect, useRef, useState } from 'react';
import { Music, Pause, Play, Shuffle, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { TRACKS, musicSettings, nextTrack, saveMusicSettings, type MusicSettings } from '../../lib/games/music';
import { saveSoundSettings } from '../../lib/games/sounds';
import { useSoundSettings } from '../games/SoundToggle';
import './music.css';

/**
 * The music player in the top bar, beside the focus clock: its 25 loops, anywhere in LiferOS.
 * Off until pressed, one track after another (shuffled unless the person turns it off), nothing fetched until a track
 * plays; it keeps playing from wing to wing. The games' sounds are switched here too (and beside the games' tabs).
 */
export const MusicPlayer: React.FC = () => {
  const [settings, setSettings] = useState<MusicSettings>(() => musicSettings());
  const [on, setOn] = useState(false);
  const [open, setOpen] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const sounds = useSoundSettings();
  const track = TRACKS.find((t) => t.n === settings.track) ?? TRACKS[0];

  const change = (patch: Partial<MusicSettings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      saveMusicSettings(next);
      return next;
    });
  };

  useEffect(
    () => () => {
      audio.current?.pause();
      audio.current = null;
    },
    [],
  );

  useEffect(() => {
    if (audio.current) audio.current.volume = settings.volume;
  }, [settings.volume]);

  useEffect(() => {
    if (!on) {
      audio.current?.pause();
      return;
    }
    const a = audio.current ?? new Audio();
    audio.current = a;
    a.volume = settings.volume;
    if (!a.src.endsWith(track.src)) a.src = track.src;
    a.onended = () => change({ track: nextTrack(track.n, settings.shuffle) });
    void a.play().catch(() => setOn(false));
  }, [on, track.n]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <div className="music-player" ref={box}>
      <button
        type="button"
        className="icon-btn music-player__button"
        data-on={on ? '' : undefined}
        aria-label={on ? `Music: ${track.title}` : 'Music'}
        title={on ? `Playing ${track.title}` : 'Music'}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <Music size={17} />
      </button>
      {open && (
        <div className="music-player__panel menu-surface" role="dialog" aria-label="Music">
          <div className="music-player__now">
            <span className="t-headline">{track.title}</span>
            <span className="t-footnote">{track.style}</span>
          </div>
          <div className="music-player__row">
            <button type="button" className="btn-modern-secondary" onClick={() => setOn((v) => !v)}>
              {on ? <Pause size={14} /> : <Play size={14} />} {on ? 'Pause' : 'Play'}
            </button>
            <button type="button" className="btn-modern-ghost" onClick={() => change({ track: nextTrack(track.n, settings.shuffle) })}>
              <SkipForward size={14} /> Next
            </button>
            <button type="button" className="btn-modern-ghost" aria-pressed={settings.shuffle} onClick={() => change({ shuffle: !settings.shuffle })}>
              <Shuffle size={14} /> {settings.shuffle ? 'Shuffle on' : 'In order'}
            </button>
          </div>
          <label className="music-player__volume">
            {settings.volume === 0 ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
            <span className="sr-only">Volume</span>
            <input type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(e) => change({ volume: Number(e.target.value) })} />
          </label>
          <label className="music-player__check">
            <input type="checkbox" checked={sounds.on} onChange={(e) => saveSoundSettings({ on: e.target.checked })} /> Game sounds (hits, strikes, the shop…)
          </label>
          <ol className="music-player__list">
            {TRACKS.map((t) => (
              <li key={t.n}>
                <button
                  type="button"
                  aria-current={t.n === track.n ? 'true' : undefined}
                  onClick={() => {
                    change({ track: t.n });
                    setOn(true);
                  }}
                >
                  <span className="tabular">{t.n}.</span> {t.title} <span className="t-footnote">{t.style}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
};
