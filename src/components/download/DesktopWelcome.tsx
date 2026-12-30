import React, { useState } from 'react';
import { ArrowRightLeft, Building2, Check, Smartphone, Zap } from 'lucide-react';
import { Sheet } from '../ui/Sheet';
import { openSettings } from '../../lib/settings';
import { partUsable, usePart, type PartName } from '../../lib/parts';
import { inDesktopApp } from '../../lib/odin/voice';
import './download.css';

const WELCOMED = 'liferos.desktop.welcomed';
const read = () => {
  try {
    return localStorage.getItem(WELCOMED) === 'yes';
  } catch {
    return true;
  }
};

const PartStep: React.FC<{ name: PartName; icon: React.ReactNode; onOpen: () => void }> = ({ name, icon, onOpen }) => {
  const { part, install } = usePart(name);
  const ready = partUsable(part);
  const busy = part?.state === 'downloading' || part?.state === 'installing';
  const megabytes = part?.size ? `${Math.round(part.size / 1024 / 1024)} MB` : '';
  return (
    <li className="welcome-step">
      <span className="welcome-step__icon" aria-hidden="true">
        {ready ? <Check size={16} /> : icon}
      </span>
      <div className="welcome-step__text">
        <strong>{ready ? `${part?.label ?? 'It'} is set up` : `Set up ${part?.label ?? '…'}`}</strong>
        <span>{part?.about}</span>
        {busy && <span>{part?.state === 'installing' ? 'Setting it up… LiferOS starts again by itself.' : `Downloading… ${Math.round((part?.received ?? 0) / 1024 / 1024)} of ${megabytes}`}</span>}
        {part?.state === 'failed' && <span className="part-problem">{part.message}</span>}
      </div>
      {!ready && !busy && part?.state !== 'unavailable' && (
        <button type="button" className="btn-modern-secondary" onClick={() => void install()}>
          Set it up{megabytes ? ` (${megabytes})` : ''}
        </button>
      )}
      {ready && (
        <button type="button" className="btn-modern-ghost" onClick={onOpen}>
          Open
        </button>
      )}
    </li>
  );
};

/**
 * The desktop app's first opening on a computer: bring this person's settings from the browser they used, set up
 * The Business and Automation (downloaded parts), link the phone. Once per computer; everything here is also in
 * Settings and the wings.
 */
export const DesktopWelcome: React.FC<{ onGoToWing: (wing: 'company' | 'automation') => void }> = ({ onGoToWing }) => {
  const [open, setOpen] = useState(() => inDesktopApp() && !read());
  const done = () => {
    try {
      localStorage.setItem(WELCOMED, 'yes');
    } catch {
      // shown again next time
    }
    setOpen(false);
  };
  const go = (then: () => void) => {
    done();
    then();
  };
  return (
    <Sheet open={open} onClose={done} title="Welcome to the LiferOS desktop app" subtitle="A few things to set up on this computer. You can do any of them later." width={640}>
      <ol className="welcome-steps">
        <li className="welcome-step">
          <span className="welcome-step__icon" aria-hidden="true">
            <ArrowRightLeft size={16} />
          </span>
          <div className="welcome-step__text">
            <strong>Bring your settings</strong>
            <span>Your keys, mailboxes and preferences from the browser you used LiferOS in: save them there in Settings → This device → Move settings, then open the file here.</span>
          </div>
          <button type="button" className="btn-modern-secondary" onClick={() => go(() => openSettings('move'))}>
            Open the file
          </button>
        </li>
        <PartStep name="business" icon={<Building2 size={16} />} onOpen={() => go(() => onGoToWing('company'))} />
        <PartStep name="automation" icon={<Zap size={16} />} onOpen={() => go(() => onGoToWing('automation'))} />
        <li className="welcome-step">
          <span className="welcome-step__icon" aria-hidden="true">
            <Smartphone size={16} />
          </span>
          <div className="welcome-step__text">
            <strong>Link your phone</strong>
            <span>LiferCompanion for Android, and WhatsApp, are linked to this computer.</span>
          </div>
          <button type="button" className="btn-modern-secondary" onClick={() => go(() => openSettings('phone'))}>
            Link it
          </button>
        </li>
      </ol>
      <p className="welcome-note t-footnote">LiferOS keeps running in the tray when you close its window, so your phone and agents keep working. Its tray icon also has Start with Windows.</p>
      <div className="welcome-actions">
        <button type="button" className="btn-modern-primary" onClick={done}>
          Done
        </button>
      </div>
    </Sheet>
  );
};
