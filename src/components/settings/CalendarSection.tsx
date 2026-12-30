import React, { useEffect, useState } from 'react';
import { Bell, CalendarDays, CheckCircle2, Clock, ExternalLink, Link2, Lock, Plus, Users } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { changeCalendarPrefs, useCalendarPrefs } from '../../lib/calendar/prefs';
import { saveCalendar, useCalendarState, visibleCalendars } from '../../lib/calendar/store';
import { CALENDAR_COLORS, type CalendarColor } from '../../lib/calendar/types';
import { connectGoogle, forgetGoogle, googleCall, useGoogle } from '../../lib/google/account';
import { allowGoogleDocs } from '../../lib/google/docs';
import { linkGoogleCalendar, unlinkGoogleCalendar, googleSyncProblems } from '../../lib/google/sync';
import { redirectUriHere } from '../../lib/social/oauth';
import { useMailStore } from '../../lib/mail/accounts';
import { weekdayNames } from '../../lib/region';
import { openSettings } from '../../lib/settings';
import { confirmAction } from '../../lib/confirm';
import { SectionHead } from './SectionHead';

/**
 * Settings → Calendar: Google (the person's own Google Cloud app, for Google Meet links, the Google calendars they
 * keep in step, and Google Docs and Sheets in the Workspace), the person's calendars, working hours, whether other LiferOS people see when they're busy, what a
 * new event starts as, the mailbox invitations go from, and reminders.
 */

interface GoogleCalendarRow {
  id: string;
  name: string;
  primary: boolean;
  color: string;
  writable: boolean;
}

const GoogleCard: React.FC<{ personId: string }> = ({ personId }) => {
  const google = useGoogle(personId);
  const cal = useCalendarState();
  const [clientId, setClientId] = useState(google.app?.clientId ?? '');
  const [secret, setSecret] = useState(google.app?.clientSecret ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [calendars, setCalendars] = useState<GoogleCalendarRow[] | null>(null);
  const account = google.account;
  const linked = new Set(cal.calendars.filter((c) => c.kind === 'google' && !c.deleted).map((c) => c.google?.calendarId));

  useEffect(() => {
    if (!account || account.needsSignIn) return;
    void googleCall<{ calendars: GoogleCalendarRow[] }>(personId, 'calendars')
      .then((r) => setCalendars(r.calendars))
      .catch((e: unknown) => setProblem(e instanceof Error ? e.message : String(e)));
  }, [account?.email, account?.needsSignIn, personId]); // eslint-disable-line react-hooks/exhaustive-deps

  const allowDocs = async () => {
    setBusy('docs');
    setProblem(null);
    try {
      await allowGoogleDocs(personId, new AbortController().signal);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const connect = async () => {
    setBusy('connect');
    setProblem(null);
    try {
      // Connecting again keeps Google Docs if it was allowed before.
      await connectGoogle(personId, { clientId, clientSecret: secret }, new AbortController().signal, { drive: google.account?.drive === true });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="settings-card">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #34c759, #0a84ff)' }}>
          <Link2 size={16} />
        </span>
        <div style={{ flex: 1 }}>
          <div className="t-headline">Google: Meet links, Google Calendar and Google Docs</div>
          <div className="t-footnote">{account ? `Connected as ${account.email}` : 'Not connected'} · On this device</div>
        </div>
        {account && (
          <button
            type="button"
            className="btn-modern-secondary settings-danger"
            onClick={async () => {
              if (await confirmAction({ title: 'Disconnect Google?', description: 'Meet links can’t be made, your Google calendars stop being kept in step (their events stay in Google), and the Workspace can’t open or save Google Docs. Remove LiferOS at myaccount.google.com/permissions too, to take its access away there.', confirmLabel: 'Disconnect' })) forgetGoogle(personId);
            }}
          >
            Disconnect…
          </button>
        )}
      </div>
      {(!account || account.needsSignIn) && (
        <>
          <ol className="settings-steps">
            <li>
              At <a href="https://console.cloud.google.com/" target="_blank" rel="noreferrer">console.cloud.google.com <ExternalLink size={11} /></a> make a project, and turn on the <strong>Google Calendar API</strong> and the <strong>Google Meet REST API</strong> (APIs &amp; Services → Library). For Google Docs and Sheets in the Workspace, turn on the <strong>Google Drive API</strong> too.
            </li>
            <li>
              OAuth consent screen: External, add yourself as a test user, and add the scopes for calendar events, the calendar list and Meet spaces (and, for Google Docs, Google Drive’s <code>drive.readonly</code> and <code>drive.file</code>). Then <strong>Publish the app</strong> (In production): Google says it isn’t verified, which is fine for your own use, and the sign-in then lasts (in Testing it runs out after a week).
            </li>
            <li>
              Credentials → Create credentials → OAuth client ID → <strong>Web application</strong>, with this redirect address: <code>{redirectUriHere()}</code>
              {window.location.origin.startsWith('http://localhost') ? '' : ' (and http://localhost:5175/ for the desktop app)'}.
            </li>
            <li>Paste its Client ID and Client secret here.</li>
          </ol>
          <label className="settings-field">
            <span className="settings-field__label">Client ID</span>
            <input className="settings-input settings-input--text" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="…apps.googleusercontent.com" autoComplete="off" />
          </label>
          <label className="settings-field">
            <span className="settings-field__label">Client secret</span>
            <input className="settings-input settings-input--text" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" />
          </label>
          <div>
            <button type="button" className="btn-modern-primary" onClick={() => void connect()} disabled={!clientId.trim() || !secret.trim() || busy !== null}>
              {busy ? 'Waiting for Google…' : account?.needsSignIn ? 'Connect Again' : 'Connect Google'}
            </button>
          </div>
          {account?.needsSignIn && <p className="settings-note" data-tone="error">{account.problem ?? 'Google needs you to connect again.'}</p>}
        </>
      )}
      {account && !account.needsSignIn && (
        <>
          <p className="settings-note">
            <CheckCircle2 size={12} /> {account.meet ? 'Meetings online get a Google Meet link of yours.' : 'Google didn’t allow Meet links: connect again and allow it.'} LiferOS sends invitations from your own mailbox; Google is never asked to send any.
          </p>
          {account.drive ? (
            <p className="settings-note">
              <CheckCircle2 size={12} /> Google Docs and Sheets: the Workspace opens and saves them (File → Import, and Export to Google). LiferOS reads only the files you pick and changes only the copies it makes.
            </p>
          ) : (
            <div className="settings-field">
              <span className="settings-field__label">Google Docs and Sheets</span>
              <span className="settings-note">Open Google Docs and Sheets as pages, and send pages to Google, from the Workspace’s File menu. Google asks you once; turn on the Google Drive API in your Google Cloud project first.</span>
              <div>
                <button type="button" className="btn-modern-secondary" onClick={() => void allowDocs()} disabled={busy !== null}>
                  {busy === 'docs' ? 'Waiting for Google…' : 'Allow Google Docs and Sheets'}
                </button>
              </div>
            </div>
          )}
          <div className="settings-field">
            <span className="settings-field__label">Google calendars kept in step with LiferOS (both ways)</span>
            {calendars === null && !problem && <span className="settings-note">Asking Google for your calendars…</span>}
            {calendars?.map((c) => (
              <label key={c.id} className="mail-check">
                <input
                  type="checkbox"
                  checked={linked.has(c.id)}
                  disabled={busy === c.id}
                  onChange={async (e) => {
                    setBusy(c.id);
                    setProblem(null);
                    try {
                      if (e.target.checked) await linkGoogleCalendar(personId, c);
                      else {
                        const here = cal.calendars.find((x) => x.kind === 'google' && x.google?.calendarId === c.id && !x.deleted);
                        if (here && (await confirmAction({ title: `Stop keeping “${c.name}” here?`, description: 'Its events leave LiferOS; they stay in Google.', confirmLabel: 'Stop' }))) unlinkGoogleCalendar(here.id);
                      }
                    } catch (error) {
                      setProblem(error instanceof Error ? error.message : String(error));
                    } finally {
                      setBusy(null);
                    }
                  }}
                />
                {c.name}
                {c.primary ? ' (your main one)' : ''}
                {!c.writable ? ' · read-only' : ''}
              </label>
            ))}
            <span className="settings-note">Events from the last 180 days on are brought in, and kept in step every two minutes while LiferOS is open.</span>
          </div>
          {googleSyncProblems().length > 0 && (
            <p className="settings-note" data-tone="error">
              {googleSyncProblems()[0]}
            </p>
          )}
        </>
      )}
      {problem && (
        <p className="settings-note" data-tone="error">
          {problem}
        </p>
      )}
    </section>
  );
};

export const CalendarSection: React.FC = () => {
  const { me, mode } = usePeople();
  const prefs = useCalendarPrefs(me.id);
  const cal = useCalendarState();
  const mail = useMailStore(me.id);
  const [newName, setNewName] = useState('');
  const days = weekdayNames('short');
  const [notifications, setNotifications] = useState(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

  return (
    <>
      <SectionHead
        title="Calendar"
        scope={mode === 'online' ? 'With your account' : 'On this device'}
        intro={
          <>
            <Lock size={12} style={{ display: 'inline', verticalAlign: '-1px' }} /> Your events are yours alone. Other LiferOS people see only when you’re busy (if you let them), never what it is. Google’s sign-in stays on this device.
          </>
        }
      />
      <GoogleCard personId={me.id} />

      <section className="settings-card">
        <div className="settings-card__head">
          <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #0a84ff, #5e5ce6)' }}>
            <CalendarDays size={16} />
          </span>
          <div style={{ flex: 1 }}>
            <div className="t-headline">Your calendars</div>
            <div className="t-footnote">Calendars you subscribed to by address are in Settings → The Temple → Calendar.</div>
          </div>
          <button type="button" className="btn-modern-secondary" onClick={() => openSettings('temple')}>
            Addresses…
          </button>
        </div>
        {visibleCalendars(cal).map((c) => (
          <div key={c.id} className="settings-category">
            <span className="cal-swatch" data-color={c.color} aria-hidden="true" style={{ width: 12, height: 12, borderRadius: 3, background: 'var(--tint)' }} />
            <input className="settings-input settings-input--text" value={c.name} onChange={(e) => saveCalendar({ ...c, name: e.target.value })} aria-label="Name" />
            <select className="settings-input" value={c.color} onChange={(e) => saveCalendar({ ...c, color: e.target.value as CalendarColor })} style={{ width: 'auto' }} aria-label="Colour">
              {CALENDAR_COLORS.map((col) => (
                <option key={col} value={col}>
                  {col}
                </option>
              ))}
            </select>
            <label className="mail-check">
              <input type="radio" name="default-calendar" checked={Boolean(c.isDefault)} onChange={() => saveCalendar({ ...c, isDefault: true })} /> New events
            </label>
            {c.kind === 'google' && <span className="t-footnote">Google</span>}
          </div>
        ))}
        <form
          className="settings-category"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            const now = new Date().toISOString();
            saveCalendar({ id: `cal-${Date.now().toString(36)}`, ownerId: me.id, name: newName.trim(), color: CALENDAR_COLORS[visibleCalendars(cal).length % CALENDAR_COLORS.length]!, kind: 'own', createdAt: now, updatedAt: now });
            setNewName('');
          }}
        >
          <input className="settings-input settings-input--text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Another calendar (“Family”, “Training”)" aria-label="A new calendar" />
          <button type="submit" className="btn-modern-secondary" disabled={!newName.trim()}>
            <Plus size={13} /> Add
          </button>
        </form>
      </section>

      <section className="settings-card">
        <div className="settings-card__head">
          <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #30d158, #1f7534)' }}>
            <Clock size={16} />
          </span>
          <div style={{ flex: 1 }}>
            <div className="t-headline">Working hours and new events</div>
            <div className="t-footnote">Find a time looks inside your working hours</div>
          </div>
        </div>
        <div className="settings-field">
          <span className="settings-field__label">Working days</span>
          <div className="settings-days">
            {days.map((name, i) => (
              <label key={name} className="mail-check">
                <input
                  type="checkbox"
                  checked={prefs.workingHours.days.includes(i)}
                  onChange={(e) => changeCalendarPrefs(me.id, { workingHours: { ...prefs.workingHours, days: e.target.checked ? [...prefs.workingHours.days, i].sort() : prefs.workingHours.days.filter((d) => d !== i) } })}
                />
                {name}
              </label>
            ))}
          </div>
        </div>
        <div className="settings-field settings-inline">
          <label>
            From <input type="time" className="settings-input" value={prefs.workingHours.start} onChange={(e) => changeCalendarPrefs(me.id, { workingHours: { ...prefs.workingHours, start: e.target.value } })} />
          </label>
          <label>
            to <input type="time" className="settings-input" value={prefs.workingHours.end} onChange={(e) => changeCalendarPrefs(me.id, { workingHours: { ...prefs.workingHours, end: e.target.value } })} />
          </label>
        </div>
        <div className="settings-field settings-inline">
          <label>
            A new event lasts{' '}
            <select className="settings-input" value={prefs.defaultDuration} onChange={(e) => changeCalendarPrefs(me.id, { defaultDuration: Number(e.target.value) })}>
              {[15, 30, 45, 60, 90].map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </select>
          </label>
          <label>
            and reminds me{' '}
            <select className="settings-input" value={prefs.defaultReminder} onChange={(e) => changeCalendarPrefs(me.id, { defaultReminder: Number(e.target.value) })}>
              {[0, 5, 10, 15, 30, 60].map((m) => (
                <option key={m} value={m}>
                  {m === 0 ? 'when it starts' : `${m} minutes before`}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="settings-field mail-check">
          <input type="checkbox" checked={prefs.meetByDefault} onChange={(e) => changeCalendarPrefs(me.id, { meetByDefault: e.target.checked })} /> A new meeting with people is online (a Google Meet link) unless I choose in person
        </label>
        {mail.accounts.length > 1 && (
          <label className="settings-field">
            <span className="settings-field__label">Invitations go from</span>
            <select className="settings-input" value={prefs.mailboxId ?? mail.accounts[0]?.id} onChange={(e) => changeCalendarPrefs(me.id, { mailboxId: e.target.value })}>
              {mail.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.email}
                </option>
              ))}
            </select>
          </label>
        )}
        {mail.accounts.length === 0 && <p className="settings-note">Invitations go from your own mailbox: add one in Mail to invite people.</p>}
      </section>

      <section className="settings-card">
        <div className="settings-card__head">
          <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #ff9f0a, #ff453a)' }}>
            <Users size={16} />
          </span>
          <div style={{ flex: 1 }}>
            <div className="t-headline">Busy times and reminders</div>
          </div>
        </div>
        <label className="settings-field mail-check">
          <input type="checkbox" checked={prefs.shareBusy} onChange={(e) => changeCalendarPrefs(me.id, { shareBusy: e.target.checked })} /> Other LiferOS people may see when I’m busy, to find a time with me (only that it’s busy: never what, where or with whom)
        </label>
        <div className="settings-row">
          <div>
            <div className="t-headline">
              <Bell size={13} /> Reminders
            </div>
            <div className="t-footnote">
              {notifications === 'granted' ? 'Shown while LiferOS is open (the desktop app keeps going in the tray).' : notifications === 'denied' ? 'This browser blocks LiferOS’s notifications; allow them in its site settings.' : notifications === 'unsupported' ? 'This browser can’t show notifications.' : 'Allow notifications to be reminded before events.'}
            </div>
          </div>
          {notifications === 'default' && (
            <button type="button" className="btn-modern-secondary" onClick={() => void Notification.requestPermission().then(setNotifications)}>
              Allow
            </button>
          )}
        </div>
      </section>
    </>
  );
};
