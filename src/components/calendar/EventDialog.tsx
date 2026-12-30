import React, { useEffect, useMemo, useState } from 'react';
import { Briefcase, CalendarSearch, Check, ExternalLink, FileText, Lock, MapPin, Search, Trash2, Users, Video, X } from 'lucide-react';
import type { CalEvent, ResponseStatus, ShowAs } from '../../lib/calendar/types';
import type { MailAccount } from '../../lib/mail/types';
import { useCalendarState, saveEvent, deleteEvent, visibleCalendars, calendarState } from '../../lib/calendar/store';
import { choiceOf, dayDate, dayString, repeatWords, ruleFor, timesOf, withEnd, type RepeatChoice } from '../../lib/calendar/recur';
import { useCalendarPrefs } from '../../lib/calendar/prefs';
import { busyOf, freeTimes } from '../../lib/calendar/busy';
import { eventWhenText, sendInvitation } from '../../lib/calendar/invites';
import { crmLinksFor, meetingNotesPage } from '../../lib/calendar/meetings';
import { logMeetingOnTimelines } from '../../lib/calendar/crmMeetings';
import { googleReady, newMeetLink, useGoogle } from '../../lib/google/account';
import { parseAddresses, addressLine } from '../../lib/mail/display';
import { usePeople } from '../../lib/people';
import { weekdayNames, dateLocale } from '../../lib/region';
import { confirmAction } from '../../lib/confirm';
import { openSettings } from '../../lib/settings';
import { workspaceBridge } from '../../lib/workspaceBridge';
import { crmState, setActiveSpaceId } from '../../lib/crm/store';
import { recordTitle } from '../../lib/crm/schema';
import { showInCrm } from '../../lib/crm/route';
import { isWebEdition } from '../../lib/edition';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { SegmentedControl } from '../ui/SegmentedControl';
import { AddressInput } from '../mail/AddressInput';

/**
 * A meeting or event, new or changed: what, when (and how it repeats), where (in person, with the place found on
 * the map; or online, with a Google Meet link LiferOS makes), who (with "Find a time" from LiferOS people's busy
 * times), reminders, how it shows, notes, and what it's linked to (the email it came from, CRM records, a page of
 * notes). Saving a meeting with people offers to send them the invitation from the person's mailbox; changing one
 * sends the change, and deleting one sends the cancellation, after asking.
 */

const pad = (n: number) => String(n).padStart(2, '0');
const localInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

interface Place {
  name: string;
  lat: number;
  lon: number;
}

/** Places for words: Odin's place search on the computer, OpenStreetMap's on the website. */
async function findPlaces(query: string): Promise<Place[]> {
  try {
    const res = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const got = (await res.json()) as { results?: { formatted_address?: string; name?: string; geometry?: { location?: { lat: number; lng: number } } }[] };
      const out = (got.results ?? [])
        .filter((r) => r.geometry?.location)
        .slice(0, 6)
        .map((r) => ({ name: r.formatted_address ?? r.name ?? query, lat: r.geometry!.location!.lat, lon: r.geometry!.location!.lng }));
      if (out.length) return out;
    }
  } catch {
    // the other way below
  }
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=6&q=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(8000) });
    const got = (await res.json()) as { display_name: string; lat: string; lon: string }[];
    return got.map((r) => ({ name: r.display_name, lat: Number(r.lat), lon: Number(r.lon) }));
  } catch {
    return [];
  }
}

const STATUS_WORDS: Record<ResponseStatus, string> = { 'needs-action': 'Not answered', accepted: 'Coming', declined: 'Not coming', tentative: 'Maybe' };

export const EventDialog: React.FC<{
  event: CalEvent | null;
  isNew: boolean;
  accounts: MailAccount[];
  onClose: () => void;
  onNotice?: (text: string) => void;
  startOnFindTime?: boolean;
}> = ({ event, isNew, accounts, onClose, onNotice, startOnFindTime }) => {
  const { me, people, client } = usePeople();
  const cal = useCalendarState();
  const prefs = useCalendarPrefs(me.id);
  const google = useGoogle(me.id);
  const [draft, setDraft] = useState<CalEvent | null>(event);
  const [people_, setPeople] = useState('');
  const [where, setWhere] = useState<'none' | 'person' | 'online'>('none');
  const [placeQuery, setPlaceQuery] = useState('');
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [repeat, setRepeat] = useState<RepeatChoice>('none');
  const [repeatEnd, setRepeatEnd] = useState<{ kind: 'never' | 'until' | 'count'; until: string; count: number }>({ kind: 'never', until: '', count: 10 });
  const [busy, setBusy] = useState<null | 'saving' | 'meet' | 'places' | 'times'>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [times, setTimes] = useState<{ start: Date; end: Date }[] | null>(null);
  const [timesNote, setTimesNote] = useState<string | null>(null);

  // A new event or another one: start from it.
  useEffect(() => {
    setDraft(event);
    setProblem(null);
    setTimes(null);
    setTimesNote(null);
    setPlaces(null);
    if (!event) return;
    setPeople(addressLine(event.attendees.map((a) => ({ name: a.name, address: a.email }))));
    setWhere(event.online ? 'online' : event.location || event.place ? 'person' : event.attendees.length && prefs.meetByDefault && googleReady(me.id) && isNew ? 'online' : 'none');
    setPlaceQuery(event.location ?? '');
    const { start } = timesOf(event);
    setRepeat(choiceOf(event.rrule?.split(';').filter((p) => !/^(UNTIL|COUNT)=/.test(p)).join(';'), start));
    const until = /UNTIL=(\d{8})/.exec(event.rrule ?? '')?.[1];
    const count = /COUNT=(\d+)/.exec(event.rrule ?? '')?.[1];
    setRepeatEnd(count ? { kind: 'count', until: '', count: Number(count) } : until ? { kind: 'until', until: `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}`, count: 10 } : { kind: 'never', until: '', count: 10 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event]);

  useEffect(() => {
    if (startOnFindTime && draft) void findTime();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startOnFindTime, event?.id]);

  const calendars = visibleCalendars(cal).filter((c) => c.kind === 'own' || c.google?.writable);
  const parsed = useMemo(() => parseAddresses(people_), [people_]);
  const organizer = !draft || draft.isOrganizer;
  const records = useMemo(() => {
    const s = crmState();
    return (draft?.links?.recordIds ?? []).map((id) => s.records.find((r) => r.id === id)).filter((r): r is NonNullable<typeof r> => Boolean(r));
  }, [draft?.links?.recordIds]);

  if (!draft) return null;
  const { start, end } = timesOf(draft);
  const set = (patch: Partial<CalEvent>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const setStart = (value: string) => {
    if (!value) return;
    if (draft.allDay) {
      const days = Math.max(1, Math.round((dayDate(draft.end).getTime() - dayDate(draft.start).getTime()) / 86_400_000));
      const s = dayDate(value);
      set({ start: value, end: dayString(new Date(s.getFullYear(), s.getMonth(), s.getDate() + days)) });
    } else {
      const length = end.getTime() - start.getTime();
      const s = new Date(value);
      set({ start: s.toISOString(), end: new Date(s.getTime() + length).toISOString() });
    }
  };
  const setEnd = (value: string) => {
    if (!value) return;
    if (draft.allDay) {
      const e = dayDate(value);
      set({ end: dayString(new Date(e.getFullYear(), e.getMonth(), e.getDate() + 1)) });
    } else set({ end: new Date(value).toISOString() });
  };
  const toggleAllDay = (on: boolean) => {
    if (on) set({ allDay: true, start: dayString(start), end: dayString(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)) });
    else {
      const s = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 9, 0);
      set({ allDay: false, start: s.toISOString(), end: new Date(s.getTime() + prefs.defaultDuration * 60_000).toISOString() });
    }
  };

  const lookUpPlace = async () => {
    if (!placeQuery.trim()) return;
    setBusy('places');
    setPlaces(await findPlaces(placeQuery.trim()));
    setBusy(null);
  };

  const makeMeet = async () => {
    setBusy('meet');
    setProblem(null);
    try {
      const link = await newMeetLink(me.id);
      set({ online: { kind: 'meet', url: link.url, code: link.code } });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  /** Free times for everyone on it: the person's own calendar, and LiferOS people's busy times. */
  async function findTime() {
    if (!draft) return;
    setBusy('times');
    setTimesNote(null);
    const from = new Date(Math.max(Date.now(), start.getTime() - 86_400_000));
    const to = new Date(from.getTime() + 14 * 86_400_000);
    const emails = parseAddresses(people_).valid.map((a) => a.address.toLowerCase());
    const others = people.filter((p) => p.id !== me.id && p.email && emails.includes(p.email.toLowerCase())).map((p) => p.id);
    const mine = (await import('../../lib/calendar/recur')).occurrencesBetween(calendarState().events.filter((e) => !e.deleted && e.id !== draft.id && e.showAs !== 'free'), from, to).map((o) => ({ start: o.start, end: o.end }));
    const theirs = await busyOf(others, from, to, client);
    const minutes = Math.max(15, Math.round((end.getTime() - start.getTime()) / 60_000));
    const found = freeTimes([...mine, ...theirs.blocks], minutes, new Date(), prefs.workingHours, 10, 6);
    setTimes(found);
    const outside = emails.length - others.length;
    setTimesNote(
      [
        theirs.problem,
        others.length ? `Counting your calendar and ${others.length === 1 ? 'one more LiferOS person’s' : `${others.length} LiferOS people’s`} busy times.` : 'Counting your calendar.',
        outside > 0 ? `${outside === 1 ? 'One person isn’t' : `${outside} people aren’t`} in LiferOS, so their times aren’t known.` : '',
      ]
        .filter(Boolean)
        .join(' '),
    );
    setBusy(null);
  }

  const save = async (send: boolean) => {
    if (!parsed.valid.length && parsed.invalid.length) return setProblem(`These aren’t email addresses: ${parsed.invalid.join(', ')}.`);
    if (!draft.allDay && end <= start) return setProblem('It has to end after it starts.');
    setBusy('saving');
    setProblem(null);
    try {
      const before = isNew ? null : calendarState().events.find((e) => e.id === draft.id) ?? null;
      const rule = ruleFor(repeat, start, repeat === 'custom' ? draft.rrule : undefined);
      const rrule = rule ? withEnd(rule, repeatEnd.kind === 'count' ? { count: repeatEnd.count } : repeatEnd.kind === 'until' && repeatEnd.until ? { until: repeatEnd.until } : null) : undefined;
      const attendees = parsed.valid.map((a) => draft.attendees.find((x) => x.email === a.address) ?? { name: a.name, email: a.address, status: 'needs-action' as const });
      const mailbox = accounts.find((a) => a.id === draft.mailboxId) ?? accounts[0];
      // Details that change the meeting for the people on it raise its sequence, so their calendars take this version.
      const changed = before && (before.start !== draft.start || before.end !== draft.end || before.title !== draft.title || before.location !== draft.location || before.online?.url !== draft.online?.url || (before.rrule ?? '') !== (rrule ?? ''));
      const next: CalEvent = {
        ...draft,
        title: draft.title.trim() || (attendees.length ? 'Meeting' : 'Event'),
        rrule,
        attendees,
        location: where === 'person' ? draft.location || placeQuery.trim() || undefined : undefined,
        place: where === 'person' ? draft.place : undefined,
        online: where === 'online' ? draft.online : undefined,
        organizer: draft.organizer ?? (mailbox ? { name: mailbox.name, email: mailbox.email } : undefined),
        mailboxId: draft.mailboxId ?? mailbox?.id,
        sequence: changed ? draft.sequence + 1 : draft.sequence,
        links: { ...(draft.links ?? {}), recordIds: [...new Set([...(draft.links?.recordIds ?? []), ...crmLinksFor(me.id, attendees.map((a) => a.email))])] },
      };
      if (where === 'online' && !next.online && googleReady(me.id) && attendees.length) {
        const link = await newMeetLink(me.id);
        next.online = { kind: 'meet', url: link.url, code: link.code };
      }
      let saved = saveEvent(next);
      let sentTo: string[] = [];
      if (send && organizer && attendees.length) {
        // New people get the invitation; with a change, everyone gets the new version.
        const newcomers = before ? attendees.filter((a) => !before.attendees.some((b) => b.email === a.email)).map((a) => a.email) : undefined;
        sentTo = await sendInvitation(me.id, saved, 'REQUEST', changed ? undefined : newcomers);
        const removed = before ? before.attendees.filter((b) => !attendees.some((a) => a.email === b.email)) : [];
        if (removed.length) await sendInvitation(me.id, { ...before!, attendees: removed, sequence: saved.sequence }, 'CANCEL');
        saved = saveEvent({ ...saved, invitedAt: new Date().toISOString() });
      }
      logMeetingOnTimelines(me.id, saved);
      onNotice?.(sentTo.length ? `Saved, and the invitation went to ${sentTo.length === 1 ? sentTo[0] : `${sentTo.length} people`}.` : 'Saved.');
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    const invited = organizer && draft.attendees.length > 0 && Boolean(draft.invitedAt);
    const ok = await confirmAction({
      title: `Delete “${draft.title || 'this event'}”?`,
      description: draft.rrule ? 'Every time it repeats goes.' + (invited ? ' The people on it are sent the cancellation.' : '') : invited ? 'The people on it are sent the cancellation from your mailbox.' : 'It’s taken out of your calendar.',
      confirmLabel: invited ? 'Delete and Tell Them' : 'Delete',
    });
    if (!ok) return;
    try {
      if (invited) await sendInvitation(me.id, { ...draft, sequence: draft.sequence + 1 }, 'CANCEL');
    } catch (error) {
      setProblem(`The cancellation couldn’t be sent: ${error instanceof Error ? error.message : String(error)}. The event wasn’t deleted.`);
      return;
    }
    deleteEvent(draft.id);
    onNotice?.('Deleted.');
    onClose();
  };

  const notes = () => {
    try {
      const saved = saveEvent({ ...draft });
      const pageId = meetingNotesPage(me.id, saved);
      workspaceBridge()?.openPage(pageId);
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  const names = weekdayNames('long');
  const hasPeople = parsed.valid.length > 0;
  const notesPage = draft.links?.pageId ? workspaceBridge()?.documents().find((d) => d.id === draft.links!.pageId) : undefined;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="crm-dialog cal-dialog" style={{ maxWidth: 'min(720px, calc(100% - 2rem))' }} showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{isNew ? (hasPeople ? 'New meeting' : 'New event') : organizer ? 'Change it' : 'Invitation'}</DialogTitle>
        </DialogHeader>
        <div className="cal-form">
          <input className="cal-form__title" value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder={hasPeople ? 'What’s the meeting about?' : 'Title'} aria-label="Title" autoFocus={isNew} readOnly={!organizer} />

          <div className="cal-form__row">
            <span className="cal-form__label">When</span>
            <div className="cal-form__when">
              {draft.allDay ? (
                <>
                  <input type="date" className="crm-input" value={draft.start} onChange={(e) => setStart(e.target.value)} disabled={!organizer} aria-label="First day" />
                  <span>to</span>
                  <input type="date" className="crm-input" value={dayString(new Date(dayDate(draft.end).getTime() - 86_400_000))} onChange={(e) => setEnd(e.target.value)} disabled={!organizer} aria-label="Last day" />
                </>
              ) : (
                <>
                  <input type="datetime-local" className="crm-input" value={localInput(start)} onChange={(e) => setStart(e.target.value)} disabled={!organizer} aria-label="Starts" />
                  <span>to</span>
                  <input type="datetime-local" className="crm-input" value={localInput(end)} onChange={(e) => setEnd(e.target.value)} disabled={!organizer} aria-label="Ends" />
                </>
              )}
              <label className="cal-check">
                <input type="checkbox" checked={draft.allDay} onChange={(e) => toggleAllDay(e.target.checked)} disabled={!organizer} /> All day
              </label>
            </div>
          </div>

          {organizer && (
            <div className="cal-form__row">
              <span className="cal-form__label">Repeats</span>
              <div className="cal-form__when">
                <select className="crm-input crm-select" value={repeat} onChange={(e) => setRepeat(e.target.value as RepeatChoice)} aria-label="Repeats">
                  <option value="none">Doesn’t repeat</option>
                  <option value="daily">Every day</option>
                  <option value="weekdays">Every weekday</option>
                  <option value="weekly">Every week on {names[start.getDay()]}</option>
                  <option value="monthly">Every month on day {start.getDate()}</option>
                  <option value="yearly">Every year</option>
                  {repeat === 'custom' && <option value="custom">{repeatWords(draft.rrule, (i) => names[i] ?? '')}</option>}
                </select>
                {repeat !== 'none' && (
                  <>
                    <select className="crm-input crm-select" value={repeatEnd.kind} onChange={(e) => setRepeatEnd((r) => ({ ...r, kind: e.target.value as 'never' }))} aria-label="Until">
                      <option value="never">for good</option>
                      <option value="until">until…</option>
                      <option value="count">a number of times</option>
                    </select>
                    {repeatEnd.kind === 'until' && <input type="date" className="crm-input" value={repeatEnd.until} onChange={(e) => setRepeatEnd((r) => ({ ...r, until: e.target.value }))} aria-label="Last time" />}
                    {repeatEnd.kind === 'count' && <input type="number" min={2} max={500} className="crm-input cal-form__count" value={repeatEnd.count} onChange={(e) => setRepeatEnd((r) => ({ ...r, count: Math.max(2, Number(e.target.value) || 2) }))} aria-label="How many times" />}
                  </>
                )}
              </div>
            </div>
          )}

          <div className="cal-form__row">
            <span className="cal-form__label">
              <Users size={13} /> People
            </span>
            <div className="cal-form__people">
              {organizer ? <AddressInput personId={me.id} value={people_} onChange={setPeople} placeholder="Names or addresses (leave empty for an event of your own)" /> : null}
              {draft.attendees.length > 0 && (
                <ul className="cal-attendees">
                  {draft.organizer && !organizer && (
                    <li>
                      <span className="cal-attendees__name">{draft.organizer.name || draft.organizer.email}</span>
                      <span className="cal-status" data-status="accepted">
                        Organiser
                      </span>
                    </li>
                  )}
                  {draft.attendees.map((a) => (
                    <li key={a.email}>
                      <span className="cal-attendees__name">{a.name || a.email}</span>
                      <span className="cal-status" data-status={a.status}>
                        {STATUS_WORDS[a.status]}
                      </span>
                      {a.proposedStart && <span className="cal-attendees__note">proposed {new Date(a.proposedStart).toLocaleString(dateLocale(), { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {organizer && (
                <button type="button" className="btn-modern-ghost cal-find" onClick={() => void findTime()} disabled={busy === 'times'}>
                  <CalendarSearch size={14} /> {busy === 'times' ? 'Looking…' : 'Find a time'}
                </button>
              )}
              {times && (
                <div className="cal-times" aria-live="polite">
                  {times.length === 0 && <p className="cal-note">No free time in working hours in the next ten days.</p>}
                  {times.map((t) => (
                    <button
                      key={t.start.toISOString()}
                      type="button"
                      className="cal-time"
                      onClick={() => {
                        set({ allDay: false, start: t.start.toISOString(), end: t.end.toISOString() });
                        setTimes(null);
                      }}
                    >
                      {t.start.toLocaleString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </button>
                  ))}
                  {timesNote && <p className="cal-note">{timesNote}</p>}
                </div>
              )}
            </div>
          </div>

          <div className="cal-form__row">
            <span className="cal-form__label">Where</span>
            <div className="cal-form__where">
              {organizer && (
                <SegmentedControl
                  ariaLabel="Where it is"
                  size="small"
                  value={where}
                  onChange={setWhere}
                  options={[
                    { value: 'none', label: 'Nowhere' },
                    { value: 'person', label: 'In person', icon: <MapPin size={12} /> },
                    { value: 'online', label: 'Online', icon: <Video size={12} /> },
                  ]}
                />
              )}
              {where === 'person' && (
                <div className="cal-place">
                  <div className="cal-place__search">
                    <input
                      className="crm-input"
                      value={placeQuery}
                      onChange={(e) => {
                        setPlaceQuery(e.target.value);
                        set({ location: e.target.value, place: undefined });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void lookUpPlace();
                        }
                      }}
                      placeholder="An address or a place’s name"
                      aria-label="Where"
                      readOnly={!organizer}
                    />
                    {organizer && (
                      <button type="button" className="btn-modern-ghost" onClick={() => void lookUpPlace()} disabled={busy === 'places' || !placeQuery.trim()}>
                        <Search size={13} /> {busy === 'places' ? 'Finding…' : 'Find on the map'}
                      </button>
                    )}
                  </div>
                  {places && (
                    <ul className="cal-places">
                      {places.length === 0 && <li className="cal-note">Nothing found by that name.</li>}
                      {places.map((p) => (
                        <li key={`${p.lat},${p.lon}`}>
                          <button
                            type="button"
                            onClick={() => {
                              set({ location: p.name, place: p });
                              setPlaceQuery(p.name);
                              setPlaces(null);
                            }}
                          >
                            <MapPin size={12} /> {p.name}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {draft.place && (
                    <a className="cal-link" href={`https://www.openstreetmap.org/?mlat=${draft.place.lat}&mlon=${draft.place.lon}#map=17/${draft.place.lat}/${draft.place.lon}`} target="_blank" rel="noreferrer">
                      <MapPin size={12} /> On the map <ExternalLink size={11} />
                    </a>
                  )}
                </div>
              )}
              {where === 'online' && (
                <div className="cal-online">
                  {draft.online?.url ? (
                    <div className="cal-online__link">
                      <Video size={13} />
                      <a href={draft.online.url} target="_blank" rel="noreferrer">
                        {draft.online.url}
                      </a>
                      {organizer && (
                        <button type="button" className="icon-btn" data-size="small" aria-label="Take the link off" onClick={() => set({ online: undefined })}>
                          <X size={12} />
                        </button>
                      )}
                    </div>
                  ) : google.account ? (
                    <button type="button" className="btn-modern-secondary" onClick={() => void makeMeet()} disabled={busy === 'meet' || Boolean(google.account.needsSignIn)}>
                      <Video size={14} /> {busy === 'meet' ? 'Making a Google Meet link…' : 'Add a Google Meet link'}
                    </button>
                  ) : (
                    <p className="cal-note">
                      Google Meet links need your Google account.{' '}
                      <button type="button" className="cal-inline" onClick={() => openSettings('calendar')}>
                        Connect Google…
                      </button>
                    </p>
                  )}
                  {!draft.online?.url && organizer && (
                    <input className="crm-input" placeholder="…or paste another meeting link" onBlur={(e) => e.target.value.trim() && set({ online: { kind: /meet\.google\.com/.test(e.target.value) ? 'meet' : 'link', url: e.target.value.trim() } })} aria-label="Meeting link" />
                  )}
                  {google.account?.needsSignIn && <p className="cal-note">Google needs you to connect it again (Settings → Calendar).</p>}
                </div>
              )}
            </div>
          </div>

          <div className="cal-form__grid">
            <label className="cal-form__mini">
              <span className="cal-form__label">Calendar</span>
              <select className="crm-input crm-select" value={draft.calendarId} onChange={(e) => set({ calendarId: e.target.value })} disabled={!organizer && !isNew}>
                {calendars.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.kind === 'google' ? ' (Google)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="cal-form__mini">
              <span className="cal-form__label">Show me as</span>
              <select className="crm-input crm-select" value={draft.showAs} onChange={(e) => set({ showAs: e.target.value as ShowAs })}>
                <option value="busy">Busy</option>
                <option value="tentative">Tentative</option>
                <option value="away">Away</option>
                <option value="free">Free</option>
              </select>
            </label>
            <label className="cal-form__mini">
              <span className="cal-form__label">Remind me</span>
              <select className="crm-input crm-select" value={String(draft.reminders[0] ?? -1)} onChange={(e) => set({ reminders: Number(e.target.value) >= 0 ? [Number(e.target.value)] : [] })}>
                <option value="-1">Never</option>
                <option value="0">When it starts</option>
                <option value="5">5 minutes before</option>
                <option value="10">10 minutes before</option>
                <option value="15">15 minutes before</option>
                <option value="30">30 minutes before</option>
                <option value="60">1 hour before</option>
                <option value="1440">1 day before</option>
              </select>
            </label>
            {organizer && accounts.length > 1 && hasPeople && (
              <label className="cal-form__mini">
                <span className="cal-form__label">Invite from</span>
                <select className="crm-input crm-select" value={draft.mailboxId ?? accounts[0]?.id} onChange={(e) => set({ mailboxId: e.target.value, organizer: (() => { const a = accounts.find((x) => x.id === e.target.value); return a ? { name: a.name, email: a.email } : draft.organizer; })() })}>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.email}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="cal-check cal-form__private">
              <input type="checkbox" checked={Boolean(draft.private)} onChange={(e) => set({ private: e.target.checked || undefined })} /> <Lock size={12} /> Private
            </label>
          </div>

          <textarea className="crm-input crm-textarea cal-form__notes" rows={4} value={draft.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} placeholder="Agenda, notes, what to bring…" readOnly={!organizer} aria-label="Notes" />

          <div className="cal-links">
            {draft.links?.email && (
              <span className="cal-chip" title="Made from this email">
                ✉ {draft.links.email.subject || '(no subject)'}
              </span>
            )}
            {records.map((r) => (
              <button key={r.id} type="button" className="cal-chip" onClick={() => { setActiveSpaceId(me.id, r.spaceId); showInCrm({ page: 'record', type: r.type, id: r.id }); onClose(); }} title="Open in the CRM">
                <Briefcase size={11} /> {recordTitle(r)}
              </button>
            ))}
            {!isWebEdition && (
              <button type="button" className="cal-chip" onClick={notes}>
                <FileText size={11} /> {notesPage ? `Notes: ${notesPage.title}` : 'Make a page for its notes'}
              </button>
            )}
          </div>

          {!draft.allDay && <p className="cal-note">{eventWhenText(draft)} · {draft.timeZone}</p>}
          {problem && (
            <p className="crm-banner" data-tone="error" role="alert">
              {problem}
            </p>
          )}
        </div>
        <DialogFooter>
          {!isNew && organizer && (
            <button type="button" className="btn-modern-ghost cal-delete" onClick={() => void remove()} disabled={busy !== null}>
              <Trash2 size={14} /> Delete
            </button>
          )}
          <button type="button" className="btn-modern-secondary" onClick={onClose} disabled={busy === 'saving'}>
            Cancel
          </button>
          {organizer && hasPeople ? (
            <>
              <button type="button" className="btn-modern-secondary" onClick={() => void save(false)} disabled={busy !== null}>
                Save Only
              </button>
              <button type="button" className="btn-modern-primary" onClick={() => void save(true)} disabled={busy !== null || !accounts.length} title={accounts.length ? undefined : 'Add a mailbox in Mail to send invitations'}>
                <Check size={14} /> {busy === 'saving' ? 'Sending…' : isNew || !draft.invitedAt ? 'Save and Invite' : 'Save and Send the Change'}
              </button>
            </>
          ) : (
            <button type="button" className="btn-modern-primary" onClick={() => void save(false)} disabled={busy !== null}>
              {busy === 'saving' ? 'Saving…' : 'Save'}
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
