import React, { useRef, useState } from 'react';
import { ArrowRightLeft, Download, FileUp, Loader2, Lock } from 'lucide-react';
import { SectionHead } from './SectionHead';
import { apply, collect, describe, fileName, seal, unseal, type DeviceSettings } from '../../lib/deviceMove';
import { isWebEdition } from '../../lib/edition';
import { confirmAction } from '../../lib/confirm';
import { MIN_PASSWORD_LENGTH } from '../../lib/supabase';

/**
 * Settings → This device → Move to another device: this device's own settings (keys, mailboxes, contacts,
 * preferences) into a file sealed with a password, and from such a file onto this device (src/lib/deviceMove.ts).
 */
export const MoveDeviceSection: React.FC = () => {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [filePassword, setFilePassword] = useState('');
  const [opened, setOpened] = useState<DeviceSettings | null>(null);
  const [openProblem, setOpenProblem] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const here = isWebEdition ? 'the website' : 'the desktop app';
  const strongEnough = password.length >= MIN_PASSWORD_LENGTH && password === again;

  const make = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const text = await seal(collect(here), password);
      const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
      const link = Object.assign(document.createElement('a'), { href: url, download: fileName() });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setMade(true);
      setPassword('');
      setAgain('');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const open = async () => {
    if (!file) return;
    setBusy(true);
    setOpenProblem(null);
    try {
      setOpened(await unseal(file.text, filePassword));
    } catch (error) {
      setOpenProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const putIn = async () => {
    if (!opened) return;
    const ok = await confirmAction({
      title: 'Put these settings on this device?',
      description: 'They replace the same settings here. LiferOS opens again afterwards.',
      confirmLabel: 'Put them in',
    });
    if (!ok) return;
    apply(opened);
    window.location.reload();
  };

  return (
    <>
      <SectionHead
        title="Move to another device"
        scope="On this device"
        intro="What you keep in your online account is already everywhere you sign in. This moves what this device keeps for itself: your keys, mailboxes and their passwords, Mail’s contacts, GIFs and preferences."
      />

      <section className="settings-card">
        <div className="settings-card__head">
          <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #34c759, #1e8e4c)' }}>
            <Download size={16} />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="t-headline">Save this device’s settings</div>
            <div className="t-footnote">Into a file locked with a password you choose. Without the password, the file is useless.</div>
          </div>
        </div>
        <label className="settings-field">
          <span className="settings-field__label">Password for the file (at least {MIN_PASSWORD_LENGTH} characters)</span>
          <input className="settings-input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="settings-field">
          <span className="settings-field__label">The same password again</span>
          <span className="settings-input-row">
            <input className="settings-input" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
            <button type="button" className="btn-modern-primary" disabled={!strongEnough || busy} onClick={() => void make()}>
              {busy && !file ? <Loader2 size={13} className="spin" /> : <Lock size={13} />} Save the file
            </button>
          </span>
        </label>
        {password && again && password !== again && <p className="settings-note">The two passwords aren’t the same.</p>}
        {made && (
          <p className="settings-note" data-tone="ok">
            Saved as “{fileName()}” in your downloads. It holds your keys and mailbox passwords: once it’s on the other device, delete it here and empty the Recycle Bin.
          </p>
        )}
        {problem && (
          <p className="settings-note" data-tone="error">
            {problem}
          </p>
        )}
      </section>

      <section className="settings-card">
        <div className="settings-card__head">
          <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #7d7aff, #5856d6)' }}>
            <ArrowRightLeft size={16} />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="t-headline">Bring settings from another device</div>
            <div className="t-footnote">A file saved above, on the website or another desktop app.</div>
          </div>
        </div>
        <input
          ref={picker}
          type="file"
          accept=".liferos,application/json"
          hidden
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            e.target.value = '';
            if (!chosen) return;
            setOpened(null);
            setOpenProblem(null);
            void chosen.text().then((text) => setFile({ name: chosen.name, text }));
          }}
        />
        <div className="settings-input-row">
          <button type="button" className="btn-modern-secondary" onClick={() => picker.current?.click()}>
            <FileUp size={13} /> {file ? 'Choose another file…' : 'Choose the file…'}
          </button>
          {file && <span className="t-footnote">{file.name}</span>}
        </div>
        {file && !opened && (
          <label className="settings-field">
            <span className="settings-field__label">The file’s password</span>
            <span className="settings-input-row">
              <input className="settings-input" type="password" autoComplete="off" value={filePassword} onChange={(e) => setFilePassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && filePassword && void open()} />
              <button type="button" className="btn-modern-primary" disabled={!filePassword || busy} onClick={() => void open()}>
                {busy ? <Loader2 size={13} className="spin" /> : null} Open it
              </button>
            </span>
          </label>
        )}
        {openProblem && (
          <p className="settings-note" data-tone="error">
            {openProblem}
          </p>
        )}
        {opened && (
          <>
            <p className="settings-note">
              Saved {new Date(opened.madeAt).toLocaleString()} in {opened.madeIn}. It has:
            </p>
            <ul className="settings-steps">
              {describe(opened).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <div className="settings-input-row">
              <button type="button" className="btn-modern-primary" onClick={() => void putIn()}>
                Put them on this device
              </button>
            </div>
          </>
        )}
      </section>
    </>
  );
};
