import React, { useEffect, useSyncExternalStore } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { onSoundSettings, saveSoundSettings, soundSettings, warmSounds, type SoundSettings } from '../../lib/games/sounds';

/** The games' sound settings (this device), following changes from the music player and other windows. */
export function useSoundSettings(): SoundSettings {
  return useSyncExternalStore(onSoundSettings, soundSettings);
}

/** The games' sounds on or off, beside the games' tabs; fetches the sounds ahead while they're on. */
export const SoundToggle: React.FC = () => {
  const s = useSoundSettings();
  useEffect(() => {
    if (s.on) warmSounds();
  }, [s.on]);
  return (
    <button
      type="button"
      className="icon-btn"
      aria-pressed={s.on}
      aria-label={s.on ? 'Game sounds on' : 'Game sounds off'}
      title={s.on ? 'Game sounds on: press to turn them off' : 'Game sounds off: press to turn them on'}
      onClick={() => saveSoundSettings({ on: !s.on })}
    >
      {s.on ? <Volume2 size={17} /> : <VolumeX size={17} />}
    </button>
  );
};
