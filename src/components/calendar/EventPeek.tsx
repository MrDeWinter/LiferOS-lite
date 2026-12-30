import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Copy, FileText, HelpCircle, MapPin, Pencil, Repeat, Sparkles, Trash2, Users, Video, X } from 'lucide-react';
import type { Occurrence, ResponseStatus } from '../../lib/calendar/types';
import type { MailAccount } from '../../lib/mail/types';
import { answerInvitation, eventWhenText } from '../../lib/calendar/invites';
import { calendarState, deleteEvent, saveEvent } from '../../lib/calendar/store';
import { repeatWords } from '../../lib/calendar/recur';
import { meetingNotesPage } from '../../lib/calendar/meetings';
import { usePeople } from '../../lib/people';
import { dateLocale, weekdayNames } from '../../lib/region';
import { workspaceBridge } from '../../lib/workspaceBridge';
import { useCopilotChoice, useCopilotRun } from '../../lib/mail/copilot';
import { crmState } from '../../lib/crm/store';
import { recordTitle } from '../../lib/crm/schema';
import { htmlToText, textToHtml, escapeHtmlText } from '../../lib/mail/display';
import { openCompose } from '../../lib/mail/compose';
import { confirmAction } from '../../lib/confirm';
import { isWebEdition } from '../../lib/edition';

/**
 * An event's card, where it was clicked: when, where (Join for an online meeting), who's coming, the answer for an
 * invitation, its notes page, and the Copilot: Prepare (what to know before it: the CRM people, their latest emails,
 * the notes) and Recap (from its notes page: what was decided, the actions, a follow-up email to send).
 */

interface Prepared {
  brief: string;
  points: string[];
  questions: string[];
}
interface Recap {
  summary: string;
  actions: string[];
  followUp: { subject: string; text: string } | null;
}
const strings = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean).slice(0, 12) : []);

const STATUS: Record<ResponseStatus, string> = { 'needs-action': 'not answered', accepted: 'coming', declined: 'not coming', tentative: 'maybe' };

export const EventPeek: React.FC<{ occurrence: Occurrence; at: { x: number; y: number }; accounts: MailAccount[]; onClose: () => void; onEdit: () => void; onNotice: (text: string) => void }> = ({ occurrence, at, accounts, onClose, onEdit, onNotice }) => {
  const { me } = usePeople();
  const choice = useCopilotChoice(me.id);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const prepare = useCopilotRun<Prepared>(me.id, 'prepare', (r) => ({ brief: String(r.brief ?? ''), points: strings(r.points), questions: strings(r.questions) }));
  const recap = useCopilotRun<Recap>(me.id, 'recap', (r) => {
    const f = r.followUp as { subject?: unknown; text?: unknown } | null | undefined;
    return { summary: String(r.summary ?? ''), actions: strings(r.actions), followUp: f && f.text ? { subject: String(f.subject ?? ''), text: String(f.text) } : null };
  });
  const e = occurrence.event;
  const feed = occurrence.feed;

  // Placed beside where it was clicked, inside the window.
  useLayoutEffect(() => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.min(Math.max(12, at.x + 12), window.innerWidth - r.width - 12);
    const top = Math.min(Math.max(12, at.y - 20), window.innerHeight - r.height - 12);
    setPos({ left, top });
  }, [at.x, at.y, prepare.state, recap.state]);

  useEffect(() => {
    const away = (ev: PointerEvent) => {
      if (box.current && !box.current.contains(ev.target as Node)) onClose();
    };
    const esc = (ev: KeyboardEvent) => ev.key === 'Escape' && onClose();
    const timer = window.setTimeout(() => window.addEventListener('pointerdown', away), 0);
    window.addEventListener('keydown', esc);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc);
    };
  }, [onClose]);

  const locale = dateLocale();
  const whenText = feed
    ? e.allDay
      ? occurrence.start.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })
      : `${occurrence.start.toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}–${occurrence.end.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}`
    : eventWhenText({ ...e, start: e.allDay ? e.start : occurrence.start.toISOString(), end: e.allDay ? e.end : occurrence.end.toISOString() });

  const account = accounts.find((a) => a.id === e.mailboxId) ?? accounts[0];
  const invited = !feed && !e.isOrganizer && e.organizer;
  const notesPage = e.links?.pageId ? workspaceBridge()?.documents().find((d) => d.id === e.links!.pageId) : undefined;
  const records = (e.links?.recordIds ?? []).map((id) => crmState().records.find((r) => r.id === id)).filter((r): r is NonNullable<typeof r> => Boolean(r));

  const answer = async (status: ResponseStatus) => {
    if (!account) return setProblem('Add a mailbox in Mail to answer invitations.');
    setBusy(true);
    setProblem(null);
    try {
      await answerInvitation(me.id, account, e, status);
      onNotice(status === 'accepted' ? 'Accepted.' : status === 'declined' ? 'Declined.' : 'Tentative.');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (e.isOrganizer && e.attendees.length && e.invitedAt) {
      onEdit();
      return;
    }
    if (!(await confirmAction({ title: `Delete “${e.title || 'this event'}”?`, description: e.rrule ? 'Every time it repeats goes.' : 'It’s taken out of your calendar.', confirmLabel: 'Delete' }))) return;
    deleteEvent(e.id);
    onNotice('Deleted.');
    onClose();
  };

  const openNotes = () => {
    try {
      const id = meetingNotesPage(me.id, calendarState().events.find((x) => x.id === e.id) ?? e);
      workspaceBridge()?.openPage(id);
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  /** What the Copilot may read about the meeting: its details, the CRM people on it, their latest emails, its notes. */
  const meetingData = () => {
    const s = crmState();
    const people = records.map((r) => ({
      name: recordTitle(r),
      kind: r.type,
      stage: (r as { status?: string }).status,
      latestEmails: s.activities
        .filter((a) => a.recordId === r.id && a.kind === 'email' && a.email && !a.email.removed)
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, 4)
        .map((a) => ({ at: a.at, from: a.email!.from.name || a.email!.from.address, subject: a.email!.subject, text: (a.email!.text ?? '').slice(0, 1200) })),
    }));
    return {
      title: e.title,
      when: whenText,
      timeZone: e.timeZone,
      where: e.location,
      online: Boolean(e.online),
      organizer: e.organizer,
      attendees: e.attendees.map((a) => ({ name: a.name, email: a.email, answer: a.status })),
      agenda: e.notes?.slice(0, 4000),
      notesPage: notesPage ? htmlToText(notesPage.content).slice(0, 12_000) : undefined,
      crm: people,
    };
  };

  const askPrepare = () =>
    prepare.start({
      title: `Prepare: ${e.title}`.slice(0, 120),
      brief: 'Prepare the person for this meeting: who they’re meeting (from the CRM and the latest emails with them), what was said before, what is still open, and good questions to ask. Short and concrete.',
      data: meetingData(),
      shape: '{ "brief": "3 to 5 sentences", "points": ["what to know"], "questions": ["questions worth asking"] }',
    });

  const askRecap = () =>
    recap.start({
      title: `Recap: ${e.title}`.slice(0, 120),
      brief: 'Recap this meeting from its notes page (and agenda): what was decided, the actions with who does them and by when when the notes say, and a short follow-up email to the people on it, written as the person. Never add a decision or an action the notes don’t have.',
      data: meetingData(),
      shape: '{ "summary": "2 to 4 sentences", "actions": ["who does what, by when"], "followUp": { "subject": "…", "text": "the email, plain text with line breaks" } }',
    });

  const actionsToNotes = () => {
    if (!recap.result?.actions.length) return;
    const ws = workspaceBridge();
    const page = e.links?.pageId ? ws?.documents().find((d) => d.id === e.links!.pageId) : undefined;
    if (!ws || !page) return setProblem('Make the notes page first.');
    const list = `<h2>Actions (from the recap)</h2><ul data-type="taskList">${recap.result.actions.map((a) => `<li data-type="taskItem" data-checked="false"><p>${escapeHtmlText(a)}</p></li>`).join('')}</ul>`;
    ws.updateDoc(page.id, { content: `${page.content}${list}`, updatedAt: new Date().toISOString() });
    onNotice('The actions are on the notes page.');
  };

  const followUp = () => {
    const f = recap.result?.followUp;
    if (!f) return;
    openCompose({ kind: 'new', accountId: e.mailboxId, to: e.attendees.map((a) => ({ name: a.name, address: a.email })), subject: f.subject || `Follow-up: ${e.title}`, draft: { html: textToHtml(f.text) }, recordId: records[0]?.id });
    onClose();
  };

  const ended = occurrence.end.getTime() < Date.now();
  const names = weekdayNames('long');

  return (
    <div ref={box} className="cal-peek" role="dialog" aria-label={feed?.title ?? e.title} style={{ left: pos.left, top: pos.top }}>
      <div className="cal-peek__head">
        <h3 className="cal-peek__title">{feed?.title ?? (e.title || '(no title)')}</h3>
        {!feed && (
          <button type="button" className="icon-btn" data-size="small" aria-label="Change it" onClick={onEdit}>
            <Pencil size={13} />
          </button>
        )}
        {!feed && (e.isOrganizer || !e.attendees.length) && (
          <button type="button" className="icon-btn" data-size="small" aria-label="Delete" onClick={() => void remove()}>
            <Trash2 size={13} />
          </button>
        )}
        <button type="button" className="icon-btn" data-size="small" aria-label="Close" onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      <p className="cal-peek__when">{whenText}</p>
      {e.rrule && (
        <p className="cal-peek__line">
          <Repeat size={12} /> {repeatWords(e.rrule, (i) => names[i] ?? '')}
        </p>
      )}
      {feed && <p className="cal-peek__line">From your calendar “{feed.calendar}” (read-only)</p>}
      {(feed?.location ?? e.location) && (
        <p className="cal-peek__line">
          <MapPin size={12} /> {e.place ? (
            <a href={`https://www.openstreetmap.org/?mlat=${e.place.lat}&mlon=${e.place.lon}#map=17/${e.place.lat}/${e.place.lon}`} target="_blank" rel="noreferrer">
              {feed?.location ?? e.location}
            </a>
          ) : (
            (feed?.location ?? e.location)
          )}
        </p>
      )}
      {e.online?.url && (
        <div className="cal-peek__join">
          <a className="btn-modern-primary" href={e.online.url} target="_blank" rel="noreferrer">
            <Video size={14} /> Join{e.online.kind === 'meet' ? ' Google Meet' : ''}
          </a>
          <button
            type="button"
            className="icon-btn"
            aria-label="Copy the link"
            onClick={() => {
              void navigator.clipboard.writeText(e.online!.url);
              setCopied(true);
            }}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
          </button>
        </div>
      )}
      {e.attendees.length > 0 && (
        <div className="cal-peek__people">
          <Users size={12} />
          <span>
            {e.attendees.length} invited: {(['accepted', 'tentative', 'declined', 'needs-action'] as ResponseStatus[])
              .map((s) => [s, e.attendees.filter((a) => a.status === s).length] as const)
              .filter(([, n]) => n)
              .map(([s, n]) => `${n} ${STATUS[s]}`)
              .join(', ')}
          </span>
        </div>
      )}
      {records.length > 0 && <p className="cal-peek__line">With {records.map((r) => recordTitle(r)).join(', ')} (CRM)</p>}
      {invited && (
        <div className="cal-peek__answer">
          <span className="cal-note">Your answer to {e.organizer!.name || e.organizer!.email}:</span>
          <div className="cal-invite__buttons">
            <button type="button" className={e.myStatus === 'accepted' ? 'btn-modern-primary' : 'btn-modern-secondary'} onClick={() => void answer('accepted')} disabled={busy}>
              <Check size={12} /> Accept
            </button>
            <button type="button" className={e.myStatus === 'tentative' ? 'btn-modern-primary' : 'btn-modern-secondary'} onClick={() => void answer('tentative')} disabled={busy}>
              <HelpCircle size={12} /> Maybe
            </button>
            <button type="button" className={e.myStatus === 'declined' ? 'btn-modern-primary' : 'btn-modern-secondary'} onClick={() => void answer('declined')} disabled={busy}>
              <X size={12} /> Decline
            </button>
          </div>
        </div>
      )}
      {!feed && !isWebEdition && (
        <div className="cal-peek__actions">
          <button type="button" className="btn-modern-ghost" onClick={openNotes}>
            <FileText size={13} /> {notesPage ? 'Open the notes' : 'Notes page'}
          </button>
          {choice && !ended && (
            <button type="button" className="btn-modern-ghost" onClick={askPrepare} disabled={prepare.state === 'asking'}>
              <Sparkles size={13} /> {prepare.state === 'asking' ? 'Preparing…' : 'Prepare me'}
            </button>
          )}
          {choice && (ended || notesPage) && (
            <button type="button" className="btn-modern-ghost" onClick={askRecap} disabled={recap.state === 'asking' || !notesPage}>
              <Sparkles size={13} /> {recap.state === 'asking' ? 'Recapping…' : 'Recap it'}
            </button>
          )}
        </div>
      )}
      {prepare.state === 'failed' && <p className="cal-invite__problem">{prepare.problem}</p>}
      {prepare.result && (
        <div className="cal-peek__copilot">
          <p>{prepare.result.brief}</p>
          {prepare.result.points.length > 0 && (
            <ul>
              {prepare.result.points.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          )}
          {prepare.result.questions.length > 0 && (
            <>
              <p className="cal-note">Worth asking:</p>
              <ul>
                {prepare.result.questions.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {recap.state === 'failed' && <p className="cal-invite__problem">{recap.problem}</p>}
      {recap.result && (
        <div className="cal-peek__copilot">
          <p>{recap.result.summary}</p>
          {recap.result.actions.length > 0 && (
            <ul>
              {recap.result.actions.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          )}
          <div className="cal-peek__actions">
            {recap.result.actions.length > 0 && (
              <button type="button" className="btn-modern-ghost" onClick={actionsToNotes}>
                Add the actions to the notes
              </button>
            )}
            {recap.result.followUp && (
              <button type="button" className="btn-modern-ghost" onClick={followUp}>
                Write the follow-up email
              </button>
            )}
          </div>
        </div>
      )}
      {problem && <p className="cal-invite__problem">{problem}</p>}
      {!feed && e.isOrganizer && !e.attendees.length && e.showAs !== 'free' && (
        <button type="button" className="cal-inline" onClick={() => saveEvent({ ...e, showAs: 'free' })}>
          Show me as free then
        </button>
      )}
    </div>
  );
};
