import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowUpCircle, CheckCircle2, Globe, Loader2, Lock, MessageCircle, Smartphone } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { confirmAction } from '../../lib/confirm';
import { mailAccountsOf } from '../../lib/mail/accounts';
import { crmState } from '../../lib/crm/store';
import { formatPhone, numbersToKeep } from '../../lib/crm/phones';
import { formatRelative } from '../../lib/crm/format';
import { phoneCountry } from '../../lib/whatsapp/crmWhatsApp';
import { refreshWhatsApp, setWhatsAppMode, startWhatsApp, unlinkWhatsApp, useWhatsApp, type WaMode } from '../../lib/whatsapp/client';
import {
  buildRelay,
  checkTailscale,
  offerRelayUpdate,
  pairPhone,
  refreshRelay,
  relayUpdateLink,
  sendMailboxesToPhone,
  setPhoneAccess,
  unpairPhone,
  useRelay,
  type CompanionAccess,
  type Pairing,
  type RelayApk,
  type RelayDevice,
  type RelayUpdateLink,
  type TailscaleStatus,
} from '../../lib/relay/client';
import { SegmentedControl } from '../ui/SegmentedControl';
import { SectionHead } from './SectionHead';
import { CompanionGet, useSiteCompanion } from '../download/CompanionGet';
import { isWebEdition } from '../../lib/edition';
import '../phone/phone.css';

const WHATSAPP_GREEN = 'linear-gradient(145deg, #34c759, #128c7e)';
// LiferOS's own mark: LiferCompanion is LiferOS on the phone.
const COMPANION_MARK = 'radial-gradient(120% 90% at 30% 0%, rgba(255, 255, 255, 0.35), transparent 55%), linear-gradient(145deg, #7d7aff 0%, #5856d6 55%, #3634a3 100%)';
const TAILSCALE_GREY = 'linear-gradient(145deg, #636366, #2c2c2e)';
/** The first LiferCompanion build (versions count minutes since 2026): phones below it still say Relay. */
const COMPANION_FROM = 411_000;
const appNameOf = (device: RelayDevice) => (device.app && device.app.versionCode < COMPANION_FROM ? 'Relay' : 'LiferCompanion');

/** Tailscale's address among this computer's addresses, labelled, for the "other address" choice. */
const addressLabel = (address: string, tailscale: TailscaleStatus | null | undefined) => (tailscale?.address === address ? `${address} (Tailscale, from anywhere)` : address);

/** What LiferOS does with WhatsApp, said before it's linked. */
const WhatItKeeps: React.FC = () => (
  <ul className="phone-points">
    <li>Only messages with leads and contacts in your CRM are kept, on their timelines. Friends, family and groups are dropped the moment they arrive.</li>
    <li>WhatsApp stays on your phone as it is: LiferOS shows up under Linked devices, like WhatsApp on a computer.</li>
    <li>LiferOS is connected while it runs on this computer. Messages that arrive meanwhile come in when it starts again; WhatsApp unlinks a device that isn’t used for 30 days.</li>
    <li>WhatsApp doesn’t officially support linking apps like LiferOS. Ordinary conversations are fine; LiferOS never sends messages in bulk, which can get a number banned.</li>
  </ul>
);

const MODE_NOTE: Record<WaMode, string> = {
  personal: 'Only messages with people in your CRM are kept. Everything else is dropped the moment it arrives.',
  work: 'Messages from numbers that aren’t in your CRM yet are kept on this computer for 30 days too, so you can add them as leads or contacts (CRM → Messages).',
};

/** WhatsApp, linked to this computer: the code to scan, the connection, and which messages are kept. */
const WhatsAppCard: React.FC<{ personId: string }> = ({ personId }) => {
  const wa = useWhatsApp(personId);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const status = wa.status;

  // Connecting usually takes a few seconds; after 20 Reconnect is offered (LiferOS also starts it again by itself).
  const [slow, setSlow] = useState(false);
  const connecting = status?.state === 'connecting';
  useEffect(() => {
    setSlow(false);
    if (!connecting) return;
    const timer = window.setTimeout(() => setSlow(true), 20_000);
    return () => window.clearTimeout(timer);
  }, [connecting]);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      await refreshWhatsApp(personId);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  // The CRM people's numbers go along, so the history WhatsApp sends when it's linked can be sorted at once.
  const link = () =>
    run(() => {
      const s = crmState();
      return startWhatsApp(personId, s.status === 'ready' ? numbersToKeep(s, personId, phoneCountry(status?.me?.number)) : undefined);
    });

  const unlink = async () => {
    if (status?.state !== 'qr') {
      const ok = await confirmAction({
        title: 'Unlink WhatsApp from LiferOS?',
        description: 'LiferOS stops picking up your WhatsApp and is removed from Linked devices on your phone. Messages already on CRM timelines stay there.',
        confirmLabel: 'Unlink',
      });
      if (!ok) return;
    }
    await run(() => unlinkWhatsApp(personId));
  };

  const changeMode = async (mode: WaMode) => {
    if (mode === status?.mode) return;
    if (mode === 'personal' && status && status.strangers > 0) {
      const ok = await confirmAction({
        title: `Forget ${status.strangers === 1 ? 'the message' : `${status.strangers} messages`} from people who aren’t in your CRM?`,
        description: 'With a personal number, LiferOS keeps nothing from anyone outside your CRM.',
        confirmLabel: 'Forget Them',
      });
      if (!ok) return;
    }
    await run(() => setWhatsAppMode(personId, mode));
  };

  let subtitle: React.ReactNode = 'Checking…';
  let badge: React.ReactNode = null;
  let body: React.ReactNode = null;

  if (wa.available === false) {
    subtitle = 'Works in LiferOS on your computer';
    body = (
      <span className="settings-note">
        WhatsApp is linked to the computer LiferOS runs on (the desktop app), the way WhatsApp Desktop is. Open LiferOS there to link it; the messages it puts on CRM timelines show here too.
      </span>
    );
  } else if (status) {
    const me = status.me ? `${formatPhone(status.me.number)}${status.me.name ? ` · ${status.me.name}` : ''}` : null;
    const reconnect = (
      <button type="button" className="btn-modern-primary" onClick={() => void link()} disabled={busy}>
        Reconnect
      </button>
    );
    const unlinkButton = (
      <button type="button" className="btn-modern-secondary settings-danger" onClick={() => void unlink()} disabled={busy}>
        Unlink…
      </button>
    );
    switch (status.state) {
      case 'unlinked':
        subtitle = 'Not linked';
        body = (
          <>
            <WhatItKeeps />
            {status.problem && (
              <span className="settings-note" data-tone="error">
                {status.problem}
              </span>
            )}
            <div>
              <button type="button" className="btn-modern-primary" onClick={() => void link()} disabled={busy}>
                {busy ? 'Starting…' : 'Link WhatsApp'}
              </button>
            </div>
          </>
        );
        break;
      case 'connecting':
        subtitle = me ?? 'Getting a code to scan…';
        badge = (
          <span className="settings-status">
            <Loader2 size={12} className="spin" /> Connecting
          </span>
        );
        if (slow)
          body = (
            <>
              <span className="settings-note">This is taking longer than usual. Check that this computer is online, or reconnect.</span>
              <div className="phone-actions">
                {reconnect}
                {status.me && unlinkButton}
              </div>
            </>
          );
        break;
      case 'qr':
        subtitle = 'Scan the code with your phone';
        body = (
          <div className="phone-qr">
            <div className="phone-qr__code">{status.qr && <img src={status.qr} alt="The code to scan with WhatsApp on your phone" />}</div>
            <div className="phone-qr__steps">
              <ol>
                <li>Open WhatsApp on your phone.</li>
                <li>
                  Tap <strong>Linked devices</strong> (under ⋮ on Android, in Settings on iPhone), then <strong>Link a device</strong>.
                </li>
                <li>Point your phone at this code.</li>
              </ol>
              <span className="settings-note">The code changes every 20 seconds or so, by itself.</span>
              <div>
                <button type="button" className="btn-modern-secondary" onClick={() => void unlink()} disabled={busy}>
                  Cancel
                </button>
              </div>
            </div>
          </div>
        );
        break;
      case 'open':
        subtitle = me ?? 'Linked';
        badge = (
          <span className="settings-status" data-ok>
            <CheckCircle2 size={13} /> Connected
          </span>
        );
        body = (
          <>
            <div className="settings-row">
              <div>
                <div className="t-headline">This number is</div>
                <div className="t-footnote">{MODE_NOTE[status.mode]}</div>
              </div>
              <SegmentedControl
                ariaLabel="This number is"
                value={status.mode}
                onChange={(mode) => void changeMode(mode as WaMode)}
                options={[
                  { value: 'personal', label: 'Personal' },
                  { value: 'work', label: 'Work' },
                ]}
              />
            </div>
            {status.mode === 'work' && status.strangers > 0 && (
              <span className="settings-note">
                {status.strangers === 1 ? 'One message' : `${status.strangers} messages`} from people who aren’t in your CRM {status.strangers === 1 ? 'is' : 'are'} waiting in CRM → Messages.
              </span>
            )}
            <span className="settings-note">
              {status.since ? `Connected ${formatRelative(status.since)}. ` : ''}New messages with people in your CRM go on their timelines while LiferOS is open.
            </span>
            <div>{unlinkButton}</div>
          </>
        );
        break;
      case 'reconnecting':
        subtitle = me ?? 'Linked';
        badge = (
          <span className="settings-status">
            <Loader2 size={12} className="spin" /> Reconnecting
          </span>
        );
        body = (
          <>
            {status.problem && <span className="settings-note">{status.problem}</span>}
            <div>{unlinkButton}</div>
          </>
        );
        break;
      case 'elsewhere':
        subtitle = me ?? 'Linked';
        body = (
          <>
            <span className="settings-note" data-tone="error">
              WhatsApp is connected in another LiferOS on this computer{status.elsewhere ? ` (the one at port ${status.elsewhere})` : ''}. Close it there, then reconnect here.
            </span>
            <div className="phone-actions">
              {reconnect}
              {unlinkButton}
            </div>
          </>
        );
        break;
      case 'replaced':
      case 'closed':
        subtitle = me ?? 'Linked';
        body = (
          <>
            {status.problem && (
              <span className="settings-note" data-tone="error">
                {status.problem}
              </span>
            )}
            <div className="phone-actions">
              {reconnect}
              {unlinkButton}
            </div>
          </>
        );
        break;
    }
  }

  return (
    <section className="settings-card" aria-label="WhatsApp">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: WHATSAPP_GREEN }}>
          <MessageCircle size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">WhatsApp</div>
          <div className="t-footnote">{subtitle}</div>
        </div>
        {badge}
      </div>
      {body}
      {problem && (
        <span className="settings-note" data-tone="error">
          {problem}
        </span>
      )}
    </section>
  );
};

/** What LiferCompanion does, said before a phone is set up. */
const WhatCompanionDoes: React.FC = () => (
  <ul className="phone-points">
    <li>Your day at a glance on the phone: your level, today’s XP, your habits to tick off, and a focus session running here.</li>
    <li>Your Temple, pages, boards, CRM, Mail and chat on the phone, changed as you: they ask LiferOS on this computer, so it has to be open here.</li>
    <li>Only texts and calls with people in your CRM go to LiferOS, on their timelines. Everything else stays on the phone, unread.</li>
    <li>Calls are never recorded. After a call with someone in your CRM, LiferCompanion asks if there’s anything to note. Texts you write in LiferOS are sent from your phone, as your own.</li>
    <li>The phone talks only to this computer, sealed with its own key: over your Wi‑Fi at home, and through Tailscale from anywhere else.</li>
    <li>For Android phones (Pixel, Samsung and others, Android 10 or later). Chats that use chat features (RCS) aren’t texts, so LiferCompanion doesn’t see them.</li>
  </ul>
);

/** What a phone's companion may open: each part on or off (the phone hears it the next time it's in touch). */
const COMPANION_PARTS: { key: keyof CompanionAccess; label: string; detail: string }[] = [
  { key: 'temple', label: 'The Temple', detail: 'Your level and XP, habits, quests, goals, your journal and rituals.' },
  { key: 'workspace', label: 'Pages and boards', detail: 'Read and add to pages, move them between notebooks, work on cards, and put pictures and files in.' },
  { key: 'crm', label: 'The CRM', detail: 'Your leads, deals, contacts and companies: their details, timelines, notes, tasks and files.' },
  { key: 'mail', label: 'Mail', detail: 'Read, answer and write from your mailboxes here. Their passwords stay on this computer.' },
  { key: 'chat', label: 'Chat', detail: 'Chat with the people in this LiferOS and the agents in The Business, and hear when they answer.' },
  { key: 'notifications', label: 'Notifications and approvals', detail: 'Your notifications, and saying yes or no when an agent asks to send, share or run something, from the phone or its notification.' },
  { key: 'games', label: 'The games', detail: 'The Academy’s games, alone and together, and hearing of invitations and games that ended.' },
];

const PhoneAccess: React.FC<{ device: RelayDevice; personId: string }> = ({ device, personId }) => {
  const [problem, setProblem] = useState<string | null>(null);
  const flip = async (key: keyof CompanionAccess, on: boolean) => {
    setProblem(null);
    try {
      await setPhoneAccess(personId, device.id, { [key]: on });
      await refreshRelay(personId);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };
  return (
    <div className="phone-access">
      <span className="settings-field__label">What it may open</span>
      {COMPANION_PARTS.map((part) => (
        <label key={part.key} className="phone-access__row">
          <input type="checkbox" checked={device.access?.[part.key] !== false} onChange={(e) => void flip(part.key, e.target.checked)} />
          <span>
            <span className="phone-access__name">{part.label}</span>
            <span className="t-footnote">{part.detail}</span>
          </span>
        </label>
      ))}
      {problem && (
        <span className="settings-note" data-tone="error">
          {problem}
        </span>
      )}
    </div>
  );
};

/** What the phone may do (Health Connect is the Temple's choice, said apart: PhoneDevice). */
const PERMISSION_NAMES: [keyof RelayDevice['permissions'], string][] = [
  ['texts', 'Texts'],
  ['longTexts', 'Long texts and texts with emoji'],
  ['calls', 'Calls'],
  ['notifications', 'Notes after calls'],
  ['battery', 'Stays connected'],
];

/** A phone with an older LiferCompanion (or Relay) than this computer hands out: how its update is going, Offer again, and installing by hand. */
const PhoneUpdate: React.FC<{ device: RelayDevice; apk: RelayApk; personId: string; busy: boolean; onOffer: () => void; tailscale: TailscaleStatus | null | undefined }> = ({
  device,
  apk,
  personId,
  busy,
  onOffer,
  tailscale,
}) => {
  const [code, setCode] = useState<RelayUpdateLink | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const update = device.update;

  const showCode = async (address?: string) => {
    setProblem(null);
    try {
      setCode(await relayUpdateLink(personId, address));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  // A Relay from before it could update itself says nothing about updating: it's installed by hand, once.
  let status: React.ReactNode;
  let tone: 'error' | undefined;
  const app = appNameOf(device);
  if (!update) status = 'This phone’s Relay can’t update itself yet. Install LiferCompanion by hand once; from then on it updates itself.';
  else if (update.step === 'downloading' || update.step === 'installing')
    status = (
      <>
        <Loader2 size={12} className="spin" /> Updating on the phone…
      </>
    );
  else if (update.step === 'confirming') status = 'Android is asking on the phone: tap Update there.';
  else if (update.step === 'failed') {
    status = `The update didn’t finish on the phone. ${update.problem ?? ''}`;
    tone = 'error';
  } else if (update.offered === apk.versionCode && update.offeredAt)
    status = `Offered on the phone ${formatRelative(update.offeredAt)}${update.notices ? '' : ', but its notifications for new versions are turned off'}. Tap Update in ${app} on the phone.`;
  else status = `${app} on the phone offers it as soon as it’s in touch with this computer.`;

  return (
    <div className="phone-update">
      <div className="phone-update__title">
        <ArrowUpCircle size={14} /> LiferCompanion {apk.versionName} is ready. This phone has {app} {device.app?.versionName}.
      </div>
      <span className="settings-note" data-tone={tone}>
        {status}
      </span>
      <div className="phone-actions">
        {update && (
          <button type="button" className="btn-modern-secondary" onClick={onOffer} disabled={busy}>
            Offer again
          </button>
        )}
        <button type="button" className={update ? 'btn-modern-secondary' : 'btn-modern-primary'} onClick={() => (code ? setCode(null) : void showCode())}>
          {code ? 'Hide the code' : 'Install by hand…'}
        </button>
      </div>
      {code && (
        <div className="phone-qr">
          <div className="phone-qr__code">
            <img src={code.qr} alt="The code to scan with the phone’s camera" />
          </div>
          <div className="phone-qr__steps">
            <ol>
              <li>Scan this code with the phone’s camera and open the link. The phone has to be on the same Wi‑Fi as this computer, or on Tailscale.</li>
              <li>
                Tap <strong>Download LiferCompanion</strong>, open the download and tap <strong>Update</strong> when Android asks.
              </li>
              <li>Open LiferCompanion. It stays connected, and from then on it updates itself.</li>
            </ol>
            {code.addresses.length > 1 && (
              <label className="settings-field">
                <span className="settings-field__label">Doesn’t open on the phone? Try this computer’s other address</span>
                <select className="settings-input" value={code.address} onChange={(e) => void showCode(e.target.value)}>
                  {code.addresses.map((a) => (
                    <option key={a} value={a}>
                      {addressLabel(a, tailscale)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>
      )}
      {problem && (
        <span className="settings-note" data-tone="error">
          {problem}
        </span>
      )}
    </div>
  );
};

/**
 * Mail with the computer off: this person's mailboxes (with their passwords) sent to the phone over its sealed link,
 * where the phone's own LiferOS keeps them (the person's choice; typing them on the phone works too).
 */
const SendMailboxes: React.FC<{ device: RelayDevice; personId: string }> = ({ device, personId }) => {
  const mailboxes = mailAccountsOf(personId);
  const [said, setSaid] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  if (!mailboxes.length || device.access?.mail === false) return null;
  const send = async () => {
    const ok = await confirmAction({
      title: `Send your mailboxes to ${device.name}?`,
      description: `${mailboxes.length === 1 ? 'Your mailbox goes' : `Your ${mailboxes.length} mailboxes go`}, with ${mailboxes.length === 1 ? 'its password' : 'their passwords'}, to this phone only, sealed with its own key; never online. On the phone, Mail then works with your computer off. Remove the phone here to take them away again.`,
      confirmLabel: 'Send them',
    });
    if (!ok) return;
    try {
      const { count } = await sendMailboxesToPhone(personId, device.id, mailboxes);
      setSaid({ tone: 'ok', text: `${count === 1 ? 'Your mailbox goes' : `${count} mailboxes go`} to the phone the next time it’s in touch (within 10 minutes).` });
    } catch (error) {
      setSaid({ tone: 'error', text: error instanceof Error ? error.message : String(error) });
    }
  };
  return (
    <div className="settings-row">
      <span className="settings-note">Mail on the phone with your computer off needs your mailbox there too.</span>
      <button type="button" className="btn-modern-secondary" onClick={() => void send()}>
        Send my mailboxes…
      </button>
      {said && (
        <span className="settings-note" data-tone={said.tone}>
          {said.text}
        </span>
      )}
    </div>
  );
};

/** One phone set up with LiferCompanion: its version next to the newest, what it may do and open, when it was last in touch, and taking it off. */
const RelayPhone: React.FC<{ device: RelayDevice; apk: RelayApk | null; personId: string; onRemove: () => void; onOffer: () => void; busy: boolean; tailscale: TailscaleStatus | null | undefined }> = ({
  device,
  apk,
  personId,
  onRemove,
  onOffer,
  busy,
  tailscale,
}) => {
  const missing = PERMISSION_NAMES.filter(([key]) => device.permissions[key] === false);
  const behind = Boolean(apk && device.app && device.app.versionCode < apk.versionCode);
  const version = device.app?.versionName ? `${appNameOf(device)} ${device.app.versionName}${apk && !behind ? ', the newest' : ''}` : '';
  return (
    <div className="phone-device">
      <div className="settings-row">
        <div style={{ minWidth: 0 }}>
          <div className="t-headline">{device.name}</div>
          <div className="t-footnote">{[device.model, device.android ? `Android ${device.android}` : '', version].filter(Boolean).join(' · ')}</div>
        </div>
        <button type="button" className="btn-modern-secondary settings-danger" onClick={onRemove} disabled={busy}>
          Remove…
        </button>
      </div>
      <span className="settings-note">
        Last in touch {formatRelative(device.lastSeen)}
        {device.via === 'tailscale' ? ', through Tailscale' : device.via === 'home' ? ', on your home network' : ''}.
      </span>
      {device.permissions.health !== undefined && (
        <span className="settings-note">
          {device.permissions.health
            ? `Health Connect: brings your health to the Temple${device.permissions.healthBackground ? ', also in the background' : ' when it’s open'}.`
            : `Health Connect isn’t connected. The Temple’s Body tab in ${appNameOf(device)} connects it.`}
        </span>
      )}
      {behind && apk && <PhoneUpdate device={device} apk={apk} personId={personId} busy={busy} onOffer={onOffer} tailscale={tailscale} />}
      {missing.length > 0 ? (
        <span className="settings-note" data-tone="error">
          <AlertTriangle size={12} /> Not allowed on the phone yet: {missing.map(([, name]) => name).join(', ')}. Open {appNameOf(device)} on the phone to allow {missing.length === 1 ? 'it' : 'them'}.
        </span>
      ) : Object.keys(device.permissions).length > 0 ? (
        <span className="settings-note" data-tone="ok">
          <CheckCircle2 size={12} /> Texts, calls, notes after calls and staying connected are all allowed.
        </span>
      ) : null}
      {device.problem && <span className="settings-note">{device.problem}</span>}
      <PhoneAccess device={device} personId={personId} />
      <SendMailboxes device={device} personId={personId} />
    </div>
  );
};

/**
 * Away from home: Tailscale (a free app that connects a person's own devices privately, nothing opened to the
 * internet) on this computer and the phone, signed in to the same account. LiferOS reads whether it's on and
 * this computer's address there; phones learn it the next time they're in touch.
 */
const TailscaleCard: React.FC<{ personId: string; status: TailscaleStatus | null | undefined }> = ({ personId, status }) => {
  const [checking, setChecking] = useState(false);
  const [fresh, setFresh] = useState<TailscaleStatus | null>(null);
  const ts = fresh ?? status ?? null;
  const check = async () => {
    setChecking(true);
    try {
      setFresh((await checkTailscale(personId)).tailscale);
      await refreshRelay(personId);
    } catch {
      // Says what it said before.
    } finally {
      setChecking(false);
    }
  };
  const running = ts?.state === 'running' && ts.address;
  const androids = ts?.phones.filter((p) => p.os === 'android') ?? [];
  let subtitle = 'Checking…';
  let body: React.ReactNode = null;
  if (ts && running) {
    subtitle = 'On: your phone reaches LiferOS from anywhere';
    body = (
      <>
        <span className="settings-note" data-tone="ok">
          <CheckCircle2 size={12} /> This computer is{' '}
          {ts.name ? (
            <>
              <strong>{ts.name.split('.')[0]}</strong> on
            </>
          ) : (
            'on'
          )}{' '}
          your tailnet, at {ts.address}. Phones set up here learn this address the next time they’re in touch.
        </span>
        {androids.length > 0 ? (
          <span className="settings-note">
            On your tailnet too: {androids.map((p) => `${p.name}${p.online ? '' : ' (not connected now)'}`).join(', ')}.
          </span>
        ) : (
          <span className="settings-note">No phone is on your tailnet yet: install Tailscale on your phone from Google Play and sign in with the same account.</span>
        )}
      </>
    );
  } else if (ts) {
    subtitle = ts.state === 'missing' ? 'Reach LiferOS from your phone anywhere' : ts.state === 'signed-out' ? 'Installed, but signed out' : 'Installed, but turned off';
    body = (
      <>
        <span className="settings-note">
          At home your phone reaches this computer over your Wi‑Fi. Everywhere else it goes through Tailscale: a free app that connects your own devices privately, with nothing on this computer opened to the internet. Only LiferCompanion gets through to LiferOS that way.
        </span>
        <ol className="phone-steps">
          {ts.state === 'missing' ? (
            <li>
              Install Tailscale on this computer from{' '}
              <a href="https://tailscale.com/download" target="_blank" rel="noreferrer">
                tailscale.com/download
              </a>{' '}
              and sign in (a Google or Microsoft account works).
            </li>
          ) : (
            <li>{ts.state === 'signed-out' ? 'Open Tailscale on this computer (in the taskbar’s corner) and sign in.' : 'Open Tailscale on this computer (in the taskbar’s corner) and turn it on.'}</li>
          )}
          <li>Install Tailscale on your phone from Google Play and sign in with the same account.</li>
          <li>Come back here and check again. LiferCompanion finds the way by itself.</li>
        </ol>
      </>
    );
  }
  return (
    <section className="settings-card" aria-label="Away from home">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: TAILSCALE_GREY }}>
          <Globe size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">Away from home</div>
          <div className="t-footnote">{subtitle}</div>
        </div>
        {running ? (
          <span className="settings-status" data-ok>
            <CheckCircle2 size={13} /> Tailscale
          </span>
        ) : null}
      </div>
      {body}
      <div>
        <button type="button" className="btn-modern-secondary" onClick={() => void check()} disabled={checking}>
          {checking ? (
            <>
              <Loader2 size={14} className="spin" /> Checking…
            </>
          ) : (
            'Check again'
          )}
        </button>
      </div>
    </section>
  );
};

/** LiferCompanion, LiferOS's Android app: building it on this computer, setting phones up with a code, and the phones. */
const RelayCard: React.FC<{ personId: string; personName: string }> = ({ personId, personName }) => {
  const relay = useRelay(personId);
  const snapshot = relay.snapshot;
  const devices = snapshot?.devices ?? [];
  const [pairing, setPairing] = useState<{ code: Pairing; phones: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      await refreshRelay(personId);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const setUp = (address?: string) => run(async () => setPairing({ code: await pairPhone(personId, personName, address), phones: devices.length }));

  // The phone connected: the code has done its work.
  useEffect(() => {
    if (pairing && devices.length > pairing.phones) setPairing(null);
  }, [pairing, devices.length]);

  const remove = async (device: RelayDevice) => {
    const ok = await confirmAction({
      title: `Remove ${device.name} from LiferOS?`,
      description: 'LiferCompanion on that phone can’t reach LiferOS any more, and stops passing texts and calls. What’s already on CRM timelines stays there. You can set it up again with a new code.',
      confirmLabel: 'Remove Phone',
    });
    if (ok) await run(() => unpairPhone(personId, device.id));
  };

  let subtitle: React.ReactNode = 'Checking…';
  let badge: React.ReactNode = null;
  let body: React.ReactNode = null;

  if (relay.available === false) {
    subtitle = 'Works with LiferOS on your computer';
    body = (
      <span className="settings-note">
        LiferCompanion works from your LiferOS account, so it needs no computer. With the desktop app it can also pass your phone’s texts and calls with CRM people to the CRM: set that up from LiferOS on your computer, and they show here too.
      </span>
    );
  } else if (snapshot) {
    const building = snapshot.build?.running ?? false;
    const apk = snapshot.apk;
    subtitle = devices.length ? `${devices.length === 1 ? 'One phone' : `${devices.length} phones`} set up` : 'LiferOS on your Android phone';
    if (devices.length)
      badge = (
        <span className="settings-status" data-ok>
          <CheckCircle2 size={13} /> Set up
        </span>
      );
    const code = pairing && (
      <div className="phone-qr">
        <div className="phone-qr__code">
          <img src={pairing.code.qr} alt="The code to scan with your phone’s camera" />
        </div>
        <div className="phone-qr__steps">
          <ol>
            <li>
              Scan this code with your phone’s camera and open the link. The phone has to be on the same Wi‑Fi as this computer{snapshot.tailscale?.address === pairing.code.address ? ', or on Tailscale' : ''}.
            </li>
            <li>
              <strong>Download LiferCompanion</strong> on the page that opens and install it (Android asks once to allow installing from your browser).
            </li>
            <li>
              Tap <strong>Open LiferCompanion</strong> and allow what it asks for. On Android 15 and later, texts need App info → ⋮ → <strong>Allow restricted settings</strong> as well.
            </li>
          </ol>
          <span className="settings-note">The code works for 15 minutes, for one phone.</span>
          {pairing.code.addresses.length > 1 && (
            <label className="settings-field">
              <span className="settings-field__label">Doesn’t open on the phone? Try this computer’s other address</span>
              <select className="settings-input" value={pairing.code.address} onChange={(e) => void setUp(e.target.value)}>
                {pairing.code.addresses.map((a) => (
                  <option key={a} value={a}>
                    {addressLabel(a, snapshot.tailscale)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div>
            <button type="button" className="btn-modern-secondary" onClick={() => setPairing(null)}>
              Done
            </button>
          </div>
        </div>
      </div>
    );
    body = (
      <>
        {snapshot.damaged && !pairing && (
          <span className="settings-note" data-tone="error">
            <AlertTriangle size={12} /> The list of phones set up on this computer was damaged ({formatRelative(snapshot.damaged)}; the computer probably stopped while saving it), so LiferOS forgot your phone. Set it up again with a new code: the texts and calls it brings come in again.
          </span>
        )}
        {devices.length === 0 && !pairing && <WhatCompanionDoes />}
        {devices.length > 0 && !snapshot.window && (
          <span className="settings-note">
            <AlertTriangle size={12} /> Your phone reaches your things only while LiferOS is open on this computer, in any window.
          </span>
        )}
        {devices.map((device) => (
          <RelayPhone
            key={device.id}
            device={device}
            apk={apk}
            personId={personId}
            busy={busy}
            tailscale={snapshot.tailscale}
            onRemove={() => void remove(device)}
            onOffer={() => void run(() => offerRelayUpdate(personId, device.id))}
          />
        ))}
        {code}
        {!pairing &&
          (apk ? (
            <div className="phone-actions">
              <button type="button" className="btn-modern-primary" onClick={() => void setUp()} disabled={busy || building}>
                <Smartphone size={14} /> {devices.length ? 'Set up another phone' : 'Set up a phone'}
              </button>
              <button type="button" className="btn-modern-secondary" onClick={() => void run(() => buildRelay(personId))} disabled={busy || building}>
                {building ? 'Building…' : 'Build again'}
              </button>
            </div>
          ) : (
            <>
              <span className="settings-note">
                LiferCompanion is built on this computer first: a few minutes, and the first time it downloads Android’s build tools (about 1 GB, kept in your user folder).
              </span>
              <div>
                <button type="button" className="btn-modern-primary" onClick={() => void run(() => buildRelay(personId))} disabled={busy || building}>
                  {building ? (
                    <>
                      <Loader2 size={14} className="spin" /> Building LiferCompanion…
                    </>
                  ) : (
                    'Build LiferCompanion'
                  )}
                </button>
              </div>
            </>
          ))}
        {apk && !pairing && (
          <span className="settings-note">
            LiferCompanion {apk.versionName} is ready for phones ({(apk.size / 1024 / 1024).toFixed(1)} MB). Phones set up earlier are offered each new build, and install it themselves.
          </span>
        )}
        {building && apk && (
          <span className="settings-note">
            <Loader2 size={12} className="spin" /> Building a new LiferCompanion…
          </span>
        )}
        {snapshot.build?.problem && !building && (
          <span className="settings-note" data-tone="error">
            The last build stopped: {snapshot.build.problem}
          </span>
        )}
      </>
    );
  }

  return (
    <>
      <section className="settings-card" aria-label="LiferCompanion">
        <div className="settings-card__head">
          <span className="settings-card__icon" style={{ background: COMPANION_MARK }}>
            <Smartphone size={16} />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="t-headline">LiferCompanion</div>
            <div className="t-footnote">{subtitle}</div>
          </div>
          {badge}
        </div>
        {body}
        {problem && (
          <span className="settings-note" data-tone="error">
            {problem}
          </span>
        )}
      </section>
      {relay.available && snapshot && <TailscaleCard personId={personId} status={snapshot.tailscale} />}
    </>
  );
};

/** Settings → Phone: WhatsApp linked to this computer, and LiferCompanion, LiferOS on the phone (with its texts and calls). */
export const PhoneSection: React.FC = () => {
  const { me } = usePeople();
  return (
    <>
      <SectionHead
        title="Phone"
        scope="On this computer"
        intro={
          <>
            <Lock size={12} style={{ display: 'inline', verticalAlign: '-1px' }} /> LiferOS on your phone, and your WhatsApp, texts and calls with the people in your CRM. Everything stays between your phone and this computer; conversations with anyone else are never picked up.
          </>
        }
      />
      {isWebEdition && <CompanionFromWebsiteCard />}
      <RelayCard personId={me.id} personName={me.name} />
      <WhatsAppCard personId={me.id} />
    </>
  );
};

/** On the website: LiferCompanion downloaded from here and signed in with the LiferOS account, no computer needed. */
const CompanionFromWebsiteCard: React.FC = () => {
  const companion = useSiteCompanion();
  return (
    <section className="settings-card" aria-label="LiferCompanion on your phone">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: COMPANION_MARK }}>
          <Smartphone size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">LiferCompanion on your phone</div>
          <div className="t-footnote">Android 10 or later · signs in with your LiferOS account</div>
        </div>
      </div>
      {companion ? (
        <CompanionGet companion={companion} />
      ) : (
        <span className="settings-note">{companion === undefined ? 'Looking for LiferCompanion…' : 'This website doesn’t carry LiferCompanion yet. Get it from the Download page in your profile menu.'}</span>
      )}
    </section>
  );
};
