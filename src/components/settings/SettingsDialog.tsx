import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Bot,
  CheckCircle2,
  Cloud,
  Earth,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Film,
  Flame,
  Globe,
  Globe2,
  Grid,
  KeyRound,
  Loader2,
  Mail,
  Monitor,
  Moon,
  Palette,
  PanelLeft,
  Plug,
  Radio,
  ShieldCheck,
  Smartphone,
  Sun,
  Users,
  Workflow,
  Zap,
  CalendarDays,
} from 'lucide-react';
import { Sheet } from '../ui/Sheet';
import { MoveDeviceSection } from './MoveDeviceSection';
import { SegmentedControl } from '../ui/SegmentedControl';
import { updateSettings, useSettings, type GiphyRating, type SettingsSection } from '../../lib/settings';
import { GIPHY_KEY_URL, GiphyError, testGiphyKey } from '../../lib/giphy';
import { JevProblem, OPENROUTER_KEYS_URL, testOpenRouterKey } from '../../lib/jev';
import { checkMailjet, MAILJET_KEYS_URL, MAILJET_SENDERS_URL, MailjetProblem, type MailjetSender } from '../../lib/mailjet';
import { liveblocksEnabled } from '../../lib/liveblocks';
import type { ThemePreference } from '../../lib/theme';
import { usePeople } from '../../lib/people';
import { FONT_GROUPS, FONTSHARE_FONTS } from '../../data/fontshareFonts';
import { fontStack, loadFont } from '../../lib/fonts';
import type { WingTab } from '../../types';
import { ProfileSection } from './ProfileSection';
import { RegionSection } from './RegionSection';
import { AccountSection } from './AccountSection';
import { PeopleSection } from './PeopleSection';
import { OnlineSetupSection } from './OnlineSetupSection';
import { MailSection } from './MailSection';
import { CalendarSection } from './CalendarSection';
import { PhoneSection } from './PhoneSection';
import { ConnectionsSection } from './ConnectionsSection';
import { OdinSection } from './OdinSection';
import { TempleSection } from './TempleSection';
import { SkillsSection } from './SkillsSection';
import { SectionHead } from './SectionHead';
import { KeysInAccountCard } from './KeysInAccountCard';

interface SettingsDialogProps {
  open: boolean;
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  onClose: () => void;
  themePreference: ThemePreference;
  onSetTheme: (preference: ThemePreference) => void;
  sidebarOpen: boolean;
  onSetSidebar: (open: boolean) => void;
  /** Opens a wing (for tools that keep their own settings). */
  onGoToWing: (wing: WingTab) => void;
}

const RATINGS: { value: GiphyRating; label: string }[] = [
  { value: 'g', label: 'Everyone (G)' },
  { value: 'pg', label: 'Mild (PG)' },
  { value: 'pg-13', label: 'Teens and up (PG-13)' },
  { value: 'r', label: 'Adults (R)' },
];

type TestState = { status: 'idle' } | { status: 'testing' } | { status: 'ok' } | { status: 'error'; message: string };

const GiphyCard: React.FC = () => {
  const settings = useSettings();
  const [draft, setDraft] = useState(settings.giphyApiKey);
  const [reveal, setReveal] = useState(false);
  const [test, setTest] = useState<TestState>({ status: 'idle' });
  useEffect(() => setDraft(settings.giphyApiKey), [settings.giphyApiKey]);

  const dirty = draft.trim() !== settings.giphyApiKey;
  const connected = Boolean(settings.giphyApiKey) && !dirty;

  const saveAndTest = async () => {
    const key = draft.trim();
    if (!key) {
      updateSettings({ giphyApiKey: '' });
      setTest({ status: 'idle' });
      return;
    }
    setTest({ status: 'testing' });
    try {
      await testGiphyKey(key);
      updateSettings({ giphyApiKey: key });
      setTest({ status: 'ok' });
    } catch (e) {
      setTest({ status: 'error', message: e instanceof GiphyError ? e.message : 'Something went wrong while checking the key.' });
    }
  };

  return (
    <section className="settings-card">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #a15cff, #00ccff)' }}>
          <Film size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">GIPHY</div>
          <div className="t-footnote">Search millions of GIFs for documents and covers (Workspace → GIF Library).</div>
        </div>
        {connected ? (
          <span className="settings-status" data-ok>
            <CheckCircle2 size={13} /> Connected
          </span>
        ) : (
          <span className="settings-status">Not connected</span>
        )}
      </div>

      <label className="settings-field">
        <span className="settings-field__label">API key</span>
        <span className="settings-input-row">
          <input
            className="settings-input"
            type={reveal ? 'text' : 'password'}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setTest({ status: 'idle' });
            }}
            onKeyDown={(e) => e.key === 'Enter' && saveAndTest()}
            placeholder="Paste your GIPHY API key"
            spellCheck={false}
            autoComplete="off"
            data-autofocus
          />
          <button type="button" className="icon-btn" onClick={() => setReveal((v) => !v)} aria-label={reveal ? 'Hide key' : 'Show key'} title={reveal ? 'Hide key' : 'Show key'}>
            {reveal ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
          <button type="button" className="btn-modern-primary" onClick={saveAndTest} disabled={test.status === 'testing' || (!dirty && connected)}>
            {test.status === 'testing' ? <Loader2 size={14} className="spin" /> : null}
            {draft.trim() ? 'Save & test' : 'Remove key'}
          </button>
        </span>
      </label>
      {test.status === 'ok' && (
        <p className="settings-note" data-tone="ok">
          <CheckCircle2 size={13} /> GIPHY accepted the key. The GIF Library is ready.
        </p>
      )}
      {test.status === 'error' && (
        <p className="settings-note" data-tone="error">
          <AlertCircle size={13} /> {test.message}
        </p>
      )}

      <p className="settings-note">
        No key yet? Create a free one at{' '}
        <a href={GIPHY_KEY_URL} target="_blank" rel="noreferrer" className="settings-link">
          developers.giphy.com <ExternalLink size={11} />
        </a>{' '}
        (choose “API”, not “SDK”). The key is kept in this browser on this computer and is only ever sent to GIPHY.
      </p>
    </section>
  );
};

/** OpenRouter, for Jev's quick decisions (sorting new emails). */
const JevCard: React.FC = () => {
  const settings = useSettings();
  const [draft, setDraft] = useState(settings.openRouterKey);
  const [reveal, setReveal] = useState(false);
  const [test, setTest] = useState<TestState>({ status: 'idle' });
  const [credit, setCredit] = useState<number | null>(null);
  useEffect(() => setDraft(settings.openRouterKey), [settings.openRouterKey]);

  const dirty = draft.trim() !== settings.openRouterKey;
  const connected = Boolean(settings.openRouterKey) && !dirty;

  const saveAndTest = async () => {
    const key = draft.trim();
    if (!key) {
      updateSettings({ openRouterKey: '' });
      setTest({ status: 'idle' });
      return;
    }
    setTest({ status: 'testing' });
    try {
      const { creditLeft } = await testOpenRouterKey(key);
      updateSettings({ openRouterKey: key });
      setCredit(creditLeft);
      setTest({ status: 'ok' });
    } catch (e) {
      setTest({ status: 'error', message: e instanceof JevProblem ? e.message : 'Something went wrong while checking the key.' });
    }
  };

  return (
    <section className="settings-card" aria-label="Jev">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #6ee7b7, #0f766e)' }}>
          <Zap size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">Jev (through OpenRouter)</div>
          <div className="t-footnote">Quick decisions in under a second, like sorting new emails for the Mail assistant.</div>
        </div>
        {connected ? (
          <span className="settings-status" data-ok>
            <CheckCircle2 size={13} /> Connected
          </span>
        ) : (
          <span className="settings-status">Not connected</span>
        )}
      </div>

      <label className="settings-field">
        <span className="settings-field__label">OpenRouter key</span>
        <span className="settings-input-row">
          <input
            className="settings-input"
            type={reveal ? 'text' : 'password'}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setTest({ status: 'idle' });
            }}
            onKeyDown={(e) => e.key === 'Enter' && saveAndTest()}
            placeholder="Paste your OpenRouter key (sk-or-…)"
            spellCheck={false}
            autoComplete="off"
          />
          <button type="button" className="icon-btn" onClick={() => setReveal((v) => !v)} aria-label={reveal ? 'Hide key' : 'Show key'} title={reveal ? 'Hide key' : 'Show key'}>
            {reveal ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
          <button type="button" className="btn-modern-primary" onClick={saveAndTest} disabled={test.status === 'testing' || (!dirty && connected)}>
            {test.status === 'testing' ? <Loader2 size={14} className="spin" /> : null}
            {draft.trim() ? 'Save & test' : 'Remove key'}
          </button>
        </span>
      </label>
      {test.status === 'ok' && (
        <p className="settings-note" data-tone="ok">
          <CheckCircle2 size={13} /> OpenRouter accepted the key{credit !== null ? ` (${credit.toFixed(2)} credit left)` : ''}. The Mail assistant can sort with Jev now.
        </p>
      )}
      {test.status === 'error' && (
        <p className="settings-note" data-tone="error">
          <AlertCircle size={13} /> {test.message}
        </p>
      )}

      <p className="settings-note">
        No key yet? Create one at{' '}
        <a href={OPENROUTER_KEYS_URL} target="_blank" rel="noreferrer" className="settings-link">
          openrouter.ai <ExternalLink size={11} />
        </a>{' '}
        and add a little credit: Jev costs a small fraction of a cent per email. The key is kept in this browser on this computer and is only ever sent to OpenRouter.
      </p>
    </section>
  );
};

/** Mailjet, for CRM campaigns: the API key and secret key, and which senders it may send from. */
const MailjetCard: React.FC = () => {
  const settings = useSettings();
  const [apiKey, setApiKey] = useState(settings.mailjetApiKey);
  const [secretKey, setSecretKey] = useState(settings.mailjetSecretKey);
  const [reveal, setReveal] = useState(false);
  const [test, setTest] = useState<TestState>({ status: 'idle' });
  const [senders, setSenders] = useState<MailjetSender[] | null>(null);
  useEffect(() => setApiKey(settings.mailjetApiKey), [settings.mailjetApiKey]);
  useEffect(() => setSecretKey(settings.mailjetSecretKey), [settings.mailjetSecretKey]);

  const dirty = apiKey.trim() !== settings.mailjetApiKey || secretKey.trim() !== settings.mailjetSecretKey;
  const connected = Boolean(settings.mailjetApiKey && settings.mailjetSecretKey) && !dirty;
  const empty = !apiKey.trim() && !secretKey.trim();

  const saveAndTest = async () => {
    if (empty) {
      updateSettings({ mailjetApiKey: '', mailjetSecretKey: '' });
      setTest({ status: 'idle' });
      setSenders(null);
      return;
    }
    if (!apiKey.trim() || !secretKey.trim()) {
      setTest({ status: 'error', message: 'Mailjet needs both: the API key and the secret key.' });
      return;
    }
    setTest({ status: 'testing' });
    try {
      const found = await checkMailjet({ apiKey: apiKey.trim(), secretKey: secretKey.trim() });
      updateSettings({ mailjetApiKey: apiKey.trim(), mailjetSecretKey: secretKey.trim() });
      setSenders(found);
      setTest({ status: 'ok' });
    } catch (e) {
      setTest({ status: 'error', message: e instanceof MailjetProblem ? e.message : 'Something went wrong while checking the keys.' });
    }
  };
  const validated = (senders ?? []).filter((s) => s.active);

  return (
    <section className="settings-card" aria-label="Mailjet">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #fecb3e, #e8890c)' }}>
          <Mail size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">Mailjet</div>
          <div className="t-footnote">Sends CRM campaigns and their follow-ups, and tells LiferOS who opened, clicked or unsubscribed.</div>
        </div>
        {connected ? (
          <span className="settings-status" data-ok>
            <CheckCircle2 size={13} /> Connected
          </span>
        ) : (
          <span className="settings-status">Not connected</span>
        )}
      </div>

      <label className="settings-field">
        <span className="settings-field__label">API key</span>
        <input
          className="settings-input"
          type={reveal ? 'text' : 'password'}
          value={apiKey}
          onChange={(e) => {
            setApiKey(e.target.value);
            setTest({ status: 'idle' });
          }}
          placeholder="Paste your Mailjet API key"
          spellCheck={false}
          autoComplete="off"
        />
      </label>
      <label className="settings-field">
        <span className="settings-field__label">Secret key</span>
        <span className="settings-input-row">
          <input
            className="settings-input"
            type={reveal ? 'text' : 'password'}
            value={secretKey}
            onChange={(e) => {
              setSecretKey(e.target.value);
              setTest({ status: 'idle' });
            }}
            onKeyDown={(e) => e.key === 'Enter' && saveAndTest()}
            placeholder="Paste your Mailjet secret key"
            spellCheck={false}
            autoComplete="off"
          />
          <button type="button" className="icon-btn" onClick={() => setReveal((v) => !v)} aria-label={reveal ? 'Hide keys' : 'Show keys'} title={reveal ? 'Hide keys' : 'Show keys'}>
            {reveal ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
          <button type="button" className="btn-modern-primary" onClick={saveAndTest} disabled={test.status === 'testing' || (!dirty && connected)}>
            {test.status === 'testing' ? <Loader2 size={14} className="spin" /> : null}
            {empty ? 'Remove keys' : 'Save & test'}
          </button>
        </span>
      </label>
      {test.status === 'ok' && (
        <p className="settings-note" data-tone="ok">
          <CheckCircle2 size={13} /> Mailjet accepted the keys.{' '}
          {validated.length
            ? `It may send from ${validated.map((s) => s.email).join(', ')}.`
            : 'No sender address is validated yet: add and validate yours in Mailjet before sending a campaign.'}
        </p>
      )}
      {test.status === 'error' && (
        <p className="settings-note" data-tone="error">
          <AlertCircle size={13} /> {test.message}
        </p>
      )}

      <p className="settings-note">
        Your keys are on{' '}
        <a href={MAILJET_KEYS_URL} target="_blank" rel="noreferrer" className="settings-link">
          Mailjet’s API keys page <ExternalLink size={11} />
        </a>
        ; validate the address campaigns come from under{' '}
        <a href={MAILJET_SENDERS_URL} target="_blank" rel="noreferrer" className="settings-link">
          Senders &amp; domains <ExternalLink size={11} />
        </a>
        . The keys are kept in this browser on this computer and only ever sent to Mailjet, through LiferOS’s own relay.
      </p>
    </section>
  );
};

const ReadOnlyCard: React.FC<{ icon: React.ReactNode; color: string; name: string; what: string; status: React.ReactNode; how: React.ReactNode }> = ({ icon, color, name, what, status, how }) => (
  <section className="settings-card">
    <div className="settings-card__head">
      <span className="settings-card__icon" style={{ background: color }}>
        {icon}
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="t-headline">{name}</div>
        <div className="t-footnote">{what}</div>
      </div>
      {status}
    </div>
    <p className="settings-note">{how}</p>
  </section>
);

/** The desktop tools keep their own keys and connections, each in its own wing. */
const DesktopToolsCard: React.FC<{ onGoToWing: (wing: WingTab) => void }> = ({ onGoToWing }) => {
  const tools: { wing: WingTab; name: string; icon: React.ReactNode; color: string; what: string }[] = [
    { wing: 'company', name: 'The Business', icon: <Bot size={16} />, color: 'linear-gradient(145deg, #8b7bff, #4b3fd1)', what: 'AI providers and agents: set up inside The Business.' },
    { wing: 'automation', name: 'Automation', icon: <Workflow size={16} />, color: 'linear-gradient(145deg, #ffb340, #e0601b)', what: 'Connections to other apps: added inside each automation.' },
    { wing: 'intelligence', name: 'Odin', icon: <Globe size={16} />, color: 'linear-gradient(145deg, #ff4d6d, #3a0ca3)', what: 'Map and data services: the “Power up” button in the map’s corner.' },
  ];
  return (
    <section className="settings-card">
      <div className="settings-row">
        <div>
          <div className="t-headline">Desktop tools</div>
          <div className="t-footnote">They run on this computer and keep their own keys there, never in the online database.</div>
        </div>
      </div>
      <ul className="settings-tools">
        {tools.map((t) => (
          <li key={t.wing}>
            <span className="settings-card__icon" style={{ background: t.color }}>
              {t.icon}
            </span>
            <span className="settings-tools__text">
              <span className="t-headline">{t.name}</span>
              <span className="t-footnote">{t.what}</span>
            </span>
            <button type="button" className="btn-modern-secondary" onClick={() => onGoToWing(t.wing)}>
              Open
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};

/** Default fonts for pages that don't choose their own (Fontshare selection). */
const DefaultFontsCard: React.FC = () => {
  const settings = useSettings();
  useEffect(() => {
    loadFont(settings.docHeadingFont);
    loadFont(settings.docBodyFont);
  }, [settings.docHeadingFont, settings.docBodyFont]);

  const select = (value: string, onChange: (v: string) => void, label: string) => (
    <select className="settings-input" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} style={{ maxWidth: 230 }}>
      <option value="">LiferOS default</option>
      {FONT_GROUPS.map((g) => (
        <optgroup key={g} label={g === 'Script' ? 'Handwritten' : g}>
          {FONTSHARE_FONTS.filter((f) => f.group === g).map((f) => (
            <option key={f.slug} value={f.slug}>
              {f.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );

  return (
    <section className="settings-card">
      <div className="settings-row">
        <div>
          <div className="t-headline">Page fonts</div>
          <div className="t-footnote">Used by every page that hasn't picked its own (a page can choose in its Fonts panel).</div>
        </div>
      </div>
      <div className="settings-row">
        <span className="settings-field__label">Headings</span>
        {select(settings.docHeadingFont, (v) => updateSettings({ docHeadingFont: v }), 'Default heading font')}
      </div>
      <div className="settings-row">
        <span className="settings-field__label">Text</span>
        {select(settings.docBodyFont, (v) => updateSettings({ docBodyFont: v }), 'Default text font')}
      </div>
      <div className="settings-font-preview">
        <div style={{ fontFamily: fontStack(settings.docHeadingFont), fontSize: '1.3rem', fontWeight: 700 }}>A page title</div>
        <div style={{ fontFamily: fontStack(settings.docBodyFont), fontSize: '0.875rem', color: 'var(--text-secondary)' }}>And the text you write underneath it.</div>
      </div>
      <p className="settings-note">Fonts come free from Fontshare and load from its servers the first time a page uses them.</p>
    </section>
  );
};

const GifsCard: React.FC = () => {
  const settings = useSettings();
  return (
    <section className="settings-card">
      <div className="settings-row">
        <div>
          <div className="t-headline">GIFs</div>
          <div className="t-footnote">Which GIFs search shows for covers, Insert → GIF and /gif. The GIPHY key is under Keys & connections.</div>
        </div>
        <select className="settings-input" value={settings.giphyRating} onChange={(e) => updateSettings({ giphyRating: e.target.value as GiphyRating })} aria-label="Which GIFs to show">
          {RATINGS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </div>
    </section>
  );
};

interface NavItem {
  value: SettingsSection;
  label: string;
  icon: React.ReactNode;
}

/**
 * LiferOS Settings, grouped by where things are kept: You (your profile and
 * region follow your account to every device), This device, the wings, and
 * the people in this LiferOS.
 */
export const SettingsDialog: React.FC<SettingsDialogProps> = ({ open, section, onSectionChange, onClose, themePreference, onSetTheme, sidebarOpen, onSetSidebar, onGoToWing }) => {
  const { me, mode, isOwner } = usePeople();
  const settings = useSettings();
  const online = mode === 'online';
  // The project's setup is the owner's job once it's running; on this computer anyone may set it up.
  const showOnlineSetup = !online || isOwner;

  const groups: { label: string; items: NavItem[] }[] = [
    {
      label: 'You',
      items: [
        { value: 'region', label: 'Language & region', icon: <Globe2 size={15} /> },
        { value: 'account', label: 'Account', icon: <ShieldCheck size={15} /> },
      ],
    },
    {
      label: 'This device',
      items: [
        { value: 'appearance', label: 'Appearance', icon: <Palette size={15} /> },
        { value: 'api', label: 'Keys & connections', icon: <KeyRound size={15} /> },
        { value: 'connections', label: 'AI connections', icon: <Plug size={15} /> },
        { value: 'move', label: 'Move settings', icon: <ArrowRightLeft size={15} /> },
      ],
    },
    {
      label: 'Wings',
      items: [
        { value: 'workspace', label: 'Workspace', icon: <FileText size={15} /> },
        { value: 'mail', label: 'Mail', icon: <Mail size={15} /> },
        { value: 'calendar', label: 'Calendar', icon: <CalendarDays size={15} /> },
        { value: 'phone', label: 'Phone', icon: <Smartphone size={15} /> },
        { value: 'odin', label: 'Odin', icon: <Earth size={15} /> },
        { value: 'temple', label: 'The Temple', icon: <Flame size={15} /> },
      ],
    },
    {
      label: 'People',
      items: [
        { value: 'people', label: 'People', icon: <Users size={15} /> },
        ...(showOnlineSetup ? [{ value: 'online' as const, label: 'Online setup', icon: <Cloud size={15} /> }] : []),
      ],
    },
    {
      label: 'About',
      items: [{ value: 'skills', label: 'Skills & tools', icon: <Grid size={15} /> }],
    },
  ];
  const current = section === 'online' && !showOnlineSetup ? 'people' : section;

  return (
    <Sheet open={open} onClose={onClose} title="Settings" subtitle={online ? `Signed in as ${me.email}` : 'LiferOS on this computer'} width={860} height="min(680px, calc(100dvh - 64px))">
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          <button type="button" className="settings-me" aria-current={current === 'profile' ? 'page' : undefined} onClick={() => onSectionChange('profile')}>
            <span className="person-avatar" data-person={me.id}>
              {me.avatar}
            </span>
            <span className="settings-me__text">
              <span className="settings-me__name">{me.name}</span>
              <span className="settings-me__sub">Profile</span>
            </span>
          </button>
          {groups.map((g) => (
            <div key={g.label} className="settings-nav__group" role="group" aria-label={g.label}>
              <div className="settings-nav__label">{g.label}</div>
              {g.items.map((s) => (
                <button key={s.value} type="button" className="settings-nav__item" aria-current={current === s.value ? 'page' : undefined} onClick={() => onSectionChange(s.value)}>
                  {s.icon} {s.label}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="settings-content">
          {current === 'profile' && <ProfileSection />}
          {current === 'region' && <RegionSection />}
          {current === 'account' && <AccountSection onOpenOnlineSetup={() => onSectionChange('online')} />}
          {current === 'appearance' && (
            <>
              <SectionHead title="Appearance" scope="On this computer" />
              <section className="settings-card">
                <div className="settings-row">
                  <div>
                    <div className="t-headline">Look</div>
                    <div className="t-footnote">Light, dark, or automatic to follow this computer.</div>
                  </div>
                  <SegmentedControl
                    ariaLabel="Look"
                    value={themePreference}
                    onChange={onSetTheme}
                    options={[
                      { value: 'light', label: 'Light', icon: <Sun size={13} /> },
                      { value: 'dark', label: 'Dark', icon: <Moon size={13} /> },
                      { value: 'system', label: 'Automatic', icon: <Monitor size={13} /> },
                    ]}
                  />
                </div>
                <div className="settings-row">
                  <div>
                    <div className="t-headline">Sidebar</div>
                    <div className="t-footnote">Hide it to give the page the full width. The toolbar button does the same.</div>
                  </div>
                  <SegmentedControl
                    ariaLabel="Sidebar"
                    value={sidebarOpen ? 'shown' : 'hidden'}
                    onChange={(v) => onSetSidebar(v === 'shown')}
                    options={[
                      { value: 'shown', label: 'Shown', icon: <PanelLeft size={13} /> },
                      { value: 'hidden', label: 'Hidden' },
                    ]}
                  />
                </div>
                <div className="settings-row">
                  <div>
                    <div className="t-headline">Reduce motion</div>
                    <div className="t-footnote">Keep animations to a minimum. LiferOS also follows this computer’s own “reduce motion” setting.</div>
                  </div>
                  <SegmentedControl
                    ariaLabel="Reduce motion"
                    value={settings.reduceMotion ? 'on' : 'off'}
                    onChange={(v) => updateSettings({ reduceMotion: v === 'on' })}
                    options={[
                      { value: 'off', label: 'Off' },
                      { value: 'on', label: 'On' },
                    ]}
                  />
                </div>
              </section>
            </>
          )}
          {current === 'api' && (
            <>
              <SectionHead title="Keys & connections" scope="On this computer" intro="Some features use outside services. Their keys stay on your devices (and, if you choose below, locked in your account) and are only sent to the service they belong to." />
              <KeysInAccountCard onOpenOnlineSetup={showOnlineSetup ? () => onSectionChange('online') : undefined} />
              <GiphyCard />
              <JevCard />
              <MailjetCard />
              <ReadOnlyCard
                icon={<Radio size={16} />}
                color="linear-gradient(145deg, #ff6b6b, #c2185b)"
                name="Liveblocks"
                what="Lets people on other computers see each other in documents (live cursors)."
                status={
                  liveblocksEnabled ? (
                    <span className="settings-status" data-ok>
                      <CheckCircle2 size={13} /> Connected
                    </span>
                  ) : (
                    <span className="settings-status">Not set</span>
                  )
                }
                how={
                  <>
                    Set in the project's <code>.env</code> file as <code>VITE_LIVEBLOCKS_PUBLIC_KEY</code>, then restart LiferOS. Without it, live cursors still work between windows on this computer.
                  </>
                }
              />
              <DesktopToolsCard onGoToWing={onGoToWing} />
            </>
          )}
          {current === 'workspace' && (
            <>
              <SectionHead title="Workspace" scope="On this computer" intro="Pages and the CRM." />
              <DefaultFontsCard />
              <GifsCard />
            </>
          )}
          {current === 'connections' && <ConnectionsSection />}
          {current === 'move' && <MoveDeviceSection />}
          {current === 'odin' && <OdinSection />}
          {current === 'temple' && <TempleSection />}
          {current === 'skills' && <SkillsSection onGoToWing={onGoToWing} />}
          {current === 'mail' && <MailSection />}
          {current === 'calendar' && <CalendarSection />}
          {current === 'phone' && <PhoneSection />}
          {current === 'people' && <PeopleSection onOpenOnlineSetup={showOnlineSetup ? () => onSectionChange('online') : undefined} />}
          {current === 'online' && <OnlineSetupSection />}
        </div>
      </div>
    </Sheet>
  );
};
