import React, { useMemo, useState } from 'react';
import { Bell, Bot, CalendarClock, Clock, Footprints, Mail, MessageCircle, PhoneMissed, Sparkles } from 'lucide-react';
import type { CrmNotification } from '../../types/crm';
import { COACH_ACTOR, EMAIL_ACTOR, MESSAGE_ACTOR, REPLY_ACTOR, TEMPLE_ACTOR, getActiveSpaceId, markNotificationsRead, setActiveSpaceId, useCrmState, visibleSpaces } from '../../lib/crm/store';
import { useMyCrm } from '../../lib/crm/useMyCrm';
import { approvalAnswers, approvalOutcome, approvalTo, dueTasksOf, noticeWho, noticesOf } from '../../lib/crm/notices';
import { showInCrm, type CrmRoute } from '../../lib/crm/route';
import { approveRequest, declineRequest } from '../../lib/connector/executor';
import { workspaceBridge } from '../../lib/workspaceBridge';
import { usePeople } from '../../lib/people';
import { openSettings, openWing, openWorkspacePage } from '../../lib/settings';
import { openGamesTab } from '../../lib/games/tab';
import { openTemple } from '../../lib/temple/open';
import { spaceKind } from '../../lib/crm/schema';
import { localToday } from '../../lib/crm/closeDates';
import { formatDay, formatRelative } from '../../lib/crm/format';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Spot } from '../illustrations/Spot';
import './crm.css';

/**
 * Notifications, from the top bar wherever you are (Frappe's notification panel): when someone mentions you,
 * assigns you a record or a task, or shares a space with you, when someone in your CRM emails, texts or calls you, or
 * sends you a WhatsApp message, when the Career coach answers, and when one of your connected AI apps did something
 * for you or wants to send something (Send it / Don't send). Your tasks due today or overdue are listed on top.
 * Opening one takes you there: the CRM page, Mail, a page, Automation, or Settings. LiferCompanion shows the same
 * (src/lib/companion/notices.ts), with the same words (src/lib/crm/notices.ts).
 */
export const NotificationsButton: React.FC = () => {
  const { me, people: everyone } = usePeople();
  const personId = me.id;
  useMyCrm();
  const crm = useCrmState();
  const [open, setOpen] = useState(false);
  const people = useMemo(() => Object.fromEntries(everyone.map((p) => [p.id, { name: p.name, avatar: p.avatar }])), [everyone]);
  const { list: mine, unread } = noticesOf(crm, personId);
  const spaces = visibleSpaces(crm, personId);
  const spaceIds = new Set(spaces.map((s) => s.id));
  const here = getActiveSpaceId(crm, personId);
  const today = localToday();
  const due = dueTasksOf(crm, personId);
  const spaceName = (spaceId: string) => (spaces.length > 1 ? crm.spaces.find((s) => s.id === spaceId)?.name : undefined);

  const avatar = (n: CrmNotification) =>
    n.agent ? <Bot size={13} /> : n.actorId === COACH_ACTOR ? <Sparkles size={13} /> : n.actorId === EMAIL_ACTOR ? <Mail size={13} /> : n.actorId === REPLY_ACTOR ? <Clock size={13} /> : n.actorId === TEMPLE_ACTOR ? <Footprints size={13} /> : n.actorId === MESSAGE_ACTOR ? n.kind === 'call' ? <PhoneMissed size={13} /> : <MessageCircle size={13} /> : people[n.actorId]?.avatar ?? '•';

  /** A CRM page in a space, from anywhere: the space chosen, the page in the address bar, then the CRM. */
  const go = (spaceId: string, route: CrmRoute) => {
    if (spaceId !== here) setActiveSpaceId(personId, spaceId);
    setOpen(false);
    showInCrm(route);
    openWorkspacePage('crm');
  };

  const openNotification = (n: CrmNotification) => {
    markNotificationsRead(personId, [n.id]);
    // An invitation to a game together: that's in the Academy's Games.
    if (n.kind === 'game') {
      setOpen(false);
      openGamesTab(n.text.includes('Foot Race') ? 'race' : 'raid');
      return;
    }
    // Shoes or a bike to replace: that's in the Temple's activities, with the gear.
    if (n.kind === 'gear' || n.kind === 'crossed') {
      setOpen(false);
      openTemple({ tab: 'training', section: 'activities', view: 'recent' });
      return;
    }
    // An agent's access to LiferOS: that's in Settings → AI connections, with Undo.
    if (n.kind === 'access') {
      setOpen(false);
      openSettings('connections');
      return;
    }
    // A flow: that's in Automation.
    if (n.approval?.action === 'run_flow') {
      setOpen(false);
      openWing('automation');
      return;
    }
    // An email from Mail: that's in Mail.
    if (n.approval?.action === 'send_mail') {
      setOpen(false);
      openWorkspacePage('mail');
      return;
    }
    // A post to schedule or post: that's in Social.
    if (n.approval?.action === 'publish_post') {
      setOpen(false);
      openWorkspacePage('social');
      return;
    }
    // An agent asking to share a page or a board: that's in the Workspace.
    if (n.approval?.action === 'share_page' || n.approval?.action === 'share_board') {
      setOpen(false);
      const pageId = n.approval.details?.pageId;
      if (pageId) workspaceBridge()?.openPage(pageId);
      else openWorkspacePage('pages');
      return;
    }
    const target = crm.spaces.find((s) => s.id === n.spaceId);
    if (!target || !spaceIds.has(n.spaceId)) return;
    if (n.recordId && n.recordType) go(n.spaceId, { page: 'record', type: n.recordType, id: n.recordId, tab: n.kind === 'coach' ? 'coach' : n.kind === 'email' ? 'emails' : n.kind === 'message' || n.kind === 'call' ? 'messages' : undefined });
    else if (n.kind === 'coach') go(n.spaceId, { page: 'coach' });
    else go(n.spaceId, spaceKind(target) === 'jobs' ? { page: 'discover' } : { page: 'dashboard' });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<button type="button" className="icon-btn chat-button" title="Notifications" aria-label={unread ? `Notifications (${unread} new)` : 'Notifications'} />}
      >
        <Bell size={17} />
        {unread > 0 && <span className="chat-button__badge">{unread > 9 ? '9+' : unread}</span>}
      </PopoverTrigger>
      <PopoverContent align="end" side="bottom" sideOffset={8} className="crm-popover crm-notify" style={{ width: 380 }}>
        <header className="crm-notify__head">
          <strong>Notifications</strong>
          {unread > 0 && (
            <button type="button" className="job-link" onClick={() => markNotificationsRead(personId)}>
              Mark all as read
            </button>
          )}
        </header>

        {due.length > 0 && (
          <section className="crm-notify__due" aria-label="Your tasks due">
            <span className="crm-notify__heading">Due</span>
            {due.map((task) => (
              <button
                key={task.id}
                type="button"
                className="crm-notify__item"
                onClick={() => go(task.spaceId, task.recordId && task.recordType ? { page: 'record', type: task.recordType, id: task.recordId, tab: 'tasks' } : { page: 'tasks' })}
              >
                <span className="crm-notify__avatar" aria-hidden="true">
                  <CalendarClock size={13} />
                </span>
                <span className="crm-notify__text">
                  <span>{task.title}</span>
                  <span className="crm-notify__meta">
                    {task.dueDate === today ? 'Due today' : `Overdue since ${formatDay(task.dueDate)}`}
                    {spaceName(task.spaceId) ? ` · ${spaceName(task.spaceId)}` : ''}
                  </span>
                </span>
              </button>
            ))}
          </section>
        )}

        {mine.length === 0 ? (
          <p className="crm-notify__empty"><Spot kind="notifications" size="small" />Nothing new. Mentions, things assigned to you, spaces shared with you, new emails, messages and missed calls from people in your CRM, the Career coach’s answers, and what your agents ask you to approve show up here.</p>
        ) : (
          <ul className="crm-notify__list">
            {mine.slice(0, 50).map((n) =>
              n.approval ? (
                // An agent wants to send something: what it wrote, and the person's yes or no.
                <li key={n.id}>
                  <div className="crm-notify__item crm-notify__approval" data-unread={n.readAt ? undefined : ''}>
                    <span className="crm-notify__avatar person-avatar" data-person={n.actorId} aria-hidden="true">
                      {avatar(n)}
                    </span>
                    <span className="crm-notify__text">
                      <span>
                        <strong>{noticeWho(crm, n, people)}</strong>
                        {n.agent?.via ? ` (${n.agent.via})` : ''} {n.text}
                      </span>
                      <span className="crm-notify__draft" aria-label="What it would send">
                        <span className="crm-notify__meta">{approvalTo(n.approval)}</span>
                        {n.approval.subject && <strong>{n.approval.subject}</strong>}
                        <span>{n.approval.text}</span>
                      </span>
                      <span className="crm-notify__meta">
                        {formatRelative(n.at)}
                        {spaceName(n.spaceId) ? ` · ${spaceName(n.spaceId)}` : ''}
                      </span>
                      {n.approval.state === 'waiting' ? (
                        <span className="crm-notify__actions">
                          <button type="button" className="btn-modern-primary" onClick={() => void approveRequest(personId, n.id)}>
                            {approvalAnswers(n.approval).yes}
                          </button>
                          <button type="button" className="btn-modern-secondary" onClick={() => declineRequest(personId, n.id)}>
                            {approvalAnswers(n.approval).no}
                          </button>
                          <button type="button" className="job-link" onClick={() => openNotification(n)}>
                            Open
                          </button>
                        </span>
                      ) : (
                        <span className="crm-notify__state" data-state={n.approval.state}>
                          {approvalOutcome(n.approval)}
                        </span>
                      )}
                    </span>
                  </div>
                </li>
              ) : (
                <li key={n.id}>
                  <button type="button" className="crm-notify__item" data-unread={n.readAt ? undefined : ''} onClick={() => openNotification(n)}>
                    <span className="crm-notify__avatar person-avatar" data-person={n.actorId} aria-hidden="true">
                      {avatar(n)}
                    </span>
                    <span className="crm-notify__text">
                      <span>
                        <strong>{noticeWho(crm, n, people)}</strong> {n.text}
                      </span>
                      {n.excerpt && <span className="crm-notify__excerpt">{n.excerpt}</span>}
                      <span className="crm-notify__meta">
                        {formatRelative(n.at)}
                        {spaceName(n.spaceId) ? ` · ${spaceName(n.spaceId)}` : ''}
                      </span>
                    </span>
                  </button>
                </li>
              ),
            )}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
};
