import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { CalEvent } from '../../lib/calendar/types';
import { calendarState, catchUp, connectCalendar, liveEvents, useCalendarState } from '../../lib/calendar/store';
import { useCalendarPrefsOnline, useCalendarPrefs } from '../../lib/calendar/prefs';
import { draftEvent, onMeetingRequest, type MeetingRequest } from '../../lib/calendar/meetings';
import { useInviteWatch } from '../../lib/calendar/invites';
import { remindersBetween } from '../../lib/calendar/reminders';
import { useGoogleSync } from '../../lib/google/sync';
import { useMailStore } from '../../lib/mail/accounts';
import { usePeople } from '../../lib/people';
import { useLeader } from '../../lib/leader';
import { EventDialog } from './EventDialog';
import './calendar.css';

/**
 * The calendar's parts that work anywhere in LiferOS: the person's calendar opened from where it's kept, the meeting
 * form (from Mail, the CRM or the calendar), invitations and answers read from the Inbox, Google kept in step, and
 * reminders before events start (a system notification while LiferOS is open, when the person allowed them).
 */
export const CalendarEverywhere: React.FC = () => {
  const { me, client, mode } = usePeople();
  const cal = useCalendarState();
  const prefs = useCalendarPrefs(me.id);
  const mail = useMailStore(me.id);
  const online = mode === 'online' ? client : null;
  useCalendarPrefsOnline(me.id, online);

  useEffect(() => {
    void connectCalendar(me.id, online);
  }, [me.id, online]);

  // Other devices' changes: when LiferOS is seen again, and every half minute on screen.
  useEffect(() => {
    if (!online) return;
    const again = () => document.visibilityState === 'visible' && void catchUp().catch(() => undefined);
    const timer = window.setInterval(again, 30_000);
    document.addEventListener('visibilitychange', again);
    window.addEventListener('focus', again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('focus', again);
    };
  }, [online]);

  useInviteWatch(me.id, mail.accounts, cal.status === 'ready');
  useGoogleSync(me.id, cal.status === 'ready', prefs.defaultReminder);
  useReminders(me.id, cal.status === 'ready');

  return <MeetingHost />;
};

/** The meeting form, opened from anywhere (openMeeting). */
const MeetingHost: React.FC = () => {
  const { me } = usePeople();
  const mail = useMailStore(me.id);
  const [open, setOpen] = useState<{ event: CalEvent; isNew: boolean; findTime?: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(
    () =>
      onMeetingRequest((r: MeetingRequest) => {
        if (r.event) setOpen({ event: r.event, isNew: false, findTime: r.findTime });
        else setOpen({ event: draftEvent(me.id, r, mail.accounts), isNew: true, findTime: r.findTime });
      }),
    [me.id, mail.accounts],
  );
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  return (
    <>
      {open && <EventDialog event={open.event} isNew={open.isNew} accounts={mail.accounts} onClose={() => setOpen(null)} onNotice={setNotice} startOnFindTime={open.findTime} />}
      {notice && (
        <div className="mail-sent-note" role="status">
          <CheckCircle2 size={15} />
          {notice}
        </div>
      )}
    </>
  );
};

const REMINDER_EVERY_MS = 30_000;

/** Reminders before events (one window per person), each once. */
function useReminders(personId: string, ready: boolean) {
  const leader = useLeader(`liferos-calendar-reminders-${personId}`);
  const shown = useRef(new Set<string>());
  useEffect(() => {
    if (!leader || !ready) return;
    const tick = () => {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      const now = Date.now();
      for (const r of remindersBetween(liveEvents(calendarState()), new Date(now - 10 * 60_000), new Date(now))) {
        if (shown.current.has(r.key)) continue;
        shown.current.add(r.key);
        new Notification(r.title, { body: r.text, tag: `cal-${r.key}` });
      }
    };
    tick();
    const timer = window.setInterval(tick, REMINDER_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [leader, ready, personId]);
}
