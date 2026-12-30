import React, { useEffect, useMemo, useState } from 'react';
import { AlarmClock, Archive, BookmarkPlus, Flag, Paperclip, Pin, RefreshCw, Search, SlidersHorizontal, Trash2, X, CalendarClock } from 'lucide-react';
import type { Mailbox } from '../../lib/mail/useMailbox';
import type { MailAccount, MailFilters, MailSummary } from '../../lib/mail/types';
import type { Conversation } from '../../lib/mail/threads';
import { useAssistantState, verdictBy, verdictFor } from '../../lib/mail/assistant';
import { verdictLabel } from './AssistantNote';
import { AUTOMATED_ADDRESS, folderLabel, mailDate, personName } from '../../lib/mail/display';
import { crmState, useCrmValue } from '../../lib/crm/store';
import { crmPeopleFor } from '../../lib/crm/emails';
import { recordTitle } from '../../lib/crm/schema';
import { usePeople } from '../../lib/people';
import { changeMailPrefs, useMailPrefs } from '../../lib/mail/prefs';
import { changeExtras, emailKey, SNOOZE_FOLDER, togglePin, useMailExtras } from '../../lib/mail/extras';
import { placeOf, placeReason } from '../../lib/mail/focused';
import { answeredOf } from '../../lib/mail/relay';
import { contactWithAddress } from '../../lib/mail/contacts';
import { newId } from '../../lib/mail/localStore';
import { confirmAction } from '../../lib/confirm';
import { SegmentedControl } from '../ui/SegmentedControl';
import { CrmDialog, FormField, TextInput } from '../crm/forms';
import { CategoryDots, categoriesOf, dueWords, useFlagging, whenWords } from './EmailMenus';
import { Spot } from '../illustrations/Spot';

/** What an email being dragged out of Mail carries (the calendar, Pages, boards and CRM records take it). */
export const EMAIL_DRAG_TYPE = 'application/x-liferos-email';

export interface DraggedEmail {
  accountId: string;
  folder: string;
  uids: number[];
  uid: number;
  messageId: string | null;
  subject: string;
  from: MailSummary['from'];
  to: MailSummary['to'];
  cc: MailSummary['cc'];
  date: string;
}

/** The email a drop carries, when it's one. */
export function draggedEmail(e: React.DragEvent): DraggedEmail | null {
  const raw = e.dataTransfer.getData(EMAIL_DRAG_TYPE);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DraggedEmail;
  } catch {
    return null;
  }
}

const DAY_MS = 86_400_000;
/** Sent emails asked about ("did anyone answer?") once per Mail session. */
const answeredCache = new Map<string, boolean>();

/**
 * The emails in a folder (or a search), newest first, each conversation as one row (how many emails it has, who's
 * in it). In the Inbox, Focused and Other split what people wrote from mailings and notifications; pinned
 * conversations stay on top. A row says who in it is in the CRM (Lead, Contact), what the Mail assistant made of
 * it, its categories, a flag's date, when a snoozed email comes back, and a nudge when an email has waited for an
 * answer. Rows can be dragged onto the calendar (a meeting), Pages, a board or a CRM record.
 */
export const MessageList: React.FC<{ box: Mailbox; account: MailAccount; crmReady: boolean; onSaveSearch?: (name: string) => void; onDragging?: (email: DraggedEmail | null) => void; onFollowUp?: (email: MailSummary) => void }> = ({
  box,
  account,
  crmReady,
  onSaveSearch,
  onDragging,
  onFollowUp,
}) => {
  const { me } = usePeople();
  const assistant = useAssistantState(me.id);
  const prefs = useMailPrefs(me.id);
  const extras = useMailExtras(me.id);
  const { flag, unflag } = useFlagging(box, account, me.id);
  const [typed, setTyped] = useState(box.query ?? '');
  const [place, setPlace] = useState<'focused' | 'other'>('focused');
  const [filtering, setFiltering] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [answered, setAnswered] = useState<Record<string, boolean>>({});
  const role = box.currentFolder?.role ?? null;
  const sentFolder = role === 'sent' || role === 'drafts';
  const snoozedFolder = box.currentFolder?.name.toLowerCase() === SNOOZE_FOLDER.toLowerCase();
  const searching = Boolean(box.query || box.filters);
  const splitting = prefs.inbox.focused && role === 'inbox' && !searching;
  // Follow the CRM (a person added there gets their tag here), without loading it from here.
  const records = useCrmValue((s) => (s.status === 'ready' ? s.records : null));
  const spaces = useCrmValue((s) => (s.status === 'ready' ? s.spaces : null));
  const inCrm = (m: MailSummary) => {
    const counterpart = sentFolder ? m.to[0] : m.from;
    return crmReady && records && spaces && counterpart ? crmPeopleFor(crmState(), me.id, [counterpart.address])[0] : undefined;
  };
  const title = box.query ? `Results for “${box.query}”` : box.filters ? 'Search results' : box.currentFolder ? folderLabel(box.currentFolder) : 'Mail';
  const mine = account.email.toLowerCase();
  const fromMe = (e: MailSummary) => e.from?.address.toLowerCase() === mine;

  useEffect(() => setTyped(box.query ?? ''), [box.query]);

  // Each conversation's place (Focused or Other), its pin, and its nudge.
  const rows = useMemo(() => {
    return box.conversations.map((c) => {
      const theirs = c.emails.find((e) => !fromMe(e)) ?? c.newest;
      const verdict = verdictFor(assistant, account.id, theirs);
      const where = placeOf(theirs, prefs, verdict, extras.placed[emailKey(account.id, theirs)]);
      const pinned = c.emails.some((e) => extras.pins[emailKey(account.id, e)]);
      return { c, theirs, verdict, where, pinned };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [box.conversations, assistant, prefs, extras.placed, extras.pins, account.id]);

  const shown = rows.filter((r) => !splitting || r.where === place || r.pinned);
  const otherCount = splitting ? rows.filter((r) => r.where === 'other' && r.c.emails.some((e) => !e.seen)).length : 0;
  const focusedCount = splitting ? rows.filter((r) => r.where === 'focused' && r.c.emails.some((e) => !e.seen)).length : 0;
  const pinnedRows = shown.filter((r) => r.pinned);
  const restRows = shown.filter((r) => !r.pinned);

  // Sent emails nobody answered: asked about once per Mail session, only those old enough for a nudge.
  useEffect(() => {
    if (!prefs.inbox.nudges || role !== 'sent' || searching) return;
    const oldEnough = Date.now() - prefs.inbox.nudgeDays * DAY_MS;
    const recent = Date.now() - 14 * DAY_MS;
    const ask = box.conversations
      .map((c) => c.newest)
      .filter((m) => m.messageId && Date.parse(m.date) < oldEnough && Date.parse(m.date) > recent && !answeredCache.has(m.messageId))
      .map((m) => m.messageId!)
      .slice(0, 30);
    if (!ask.length) {
      setAnswered(Object.fromEntries(answeredCache));
      return;
    }
    let alive = true;
    void answeredOf(account, ask)
      .then(({ answered: yes }) => {
        const set = new Set(yes.map((id) => id.replace(/^<|>$/g, '').toLowerCase()));
        for (const id of ask) answeredCache.set(id, set.has(id.replace(/^<|>$/g, '').toLowerCase()));
        if (alive) setAnswered(Object.fromEntries(answeredCache));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [box.conversations, role, searching, prefs.inbox.nudges, prefs.inbox.nudgeDays, account]);

  /** A nudge for a conversation: waiting for the person's answer, or for an answer to theirs. */
  const nudgeOf = (c: Conversation, verdict: ReturnType<typeof verdictFor>): string | null => {
    if (!prefs.inbox.nudges || searching) return null;
    const m = c.newest;
    const key = emailKey(account.id, m);
    if (extras.nudged[key]) return null;
    const days = Math.floor((Date.now() - Date.parse(m.date)) / DAY_MS);
    if (days < prefs.inbox.nudgeDays || days > 14) return null;
    if (role === 'inbox' && !fromMe(m) && !m.answered && !m.mailing && m.from && !AUTOMATED_ADDRESS.test(m.from.address)) {
      const known = verdict?.category === 'needs-reply' || Boolean(inCrm(m)) || Boolean(contactWithAddress(me.id, m.from.address));
      return known ? `Received ${days} days ago. Answer it?` : null;
    }
    if (role === 'sent' && m.messageId && answered[m.messageId] === false) return `Sent ${days} days ago and nobody has answered. Follow up?`;
    return null;
  };

  const archive = box.roleFolder('archive');
  const trash = box.roleFolder('trash');

  const remove = async (uids: number[]) => {
    if (role === 'trash' || !trash) {
      if (await confirmAction({ title: uids.length > 1 ? `Delete these ${uids.length} emails for good?` : 'Delete this email for good?', description: 'They can’t be brought back.', confirmLabel: 'Delete Forever' })) void box.deleteForever(uids);
      return;
    }
    void box.moveTo(uids, trash);
  };

  const renderRow = ({ c, theirs, verdict, where }: (typeof rows)[number]) => {
    const m = c.newest;
    const count = c.emails.length;
    const unread = c.emails.some((e) => !e.seen);
    const flagged = c.emails.some((e) => e.flagged);
    const attachments = c.emails.some((e) => e.attachments);
    const invite = c.emails.some((e) => e.invite);
    const names = [...new Set(c.emails.map((e) => (fromMe(e) ? 'me' : personName(e.from))))].slice(0, 3);
    const who = sentFolder ? `To: ${m.to.map((a) => personName(a)).join(', ') || '(nobody yet)'}` : names.join(', ');
    const known = inCrm(sentFolder ? m : theirs);
    const judged = c.emails.find((e) => verdictFor(assistant, account.id, e));
    const judgedVerdict = judged && verdictFor(assistant, account.id, judged);
    const answeredIt = Boolean(judged && (judged.answered || c.emails.some((e) => fromMe(e) && e.date > judged.date)));
    const sorted =
      judgedVerdict && (judgedVerdict.lead || (judgedVerdict.category === 'needs-reply' && !answeredIt) || judgedVerdict.category === 'spam' || judgedVerdict.category === 'newsletter') ? judgedVerdict : undefined;
    const active = box.selectedUid !== null && c.emails.some((e) => e.uid === box.selectedUid);
    const uids = c.emails.map((e) => e.uid);
    const categories = categoriesOf(prefs, extras.labels[emailKey(account.id, m)], m);
    const follow = flagged ? extras.flags[emailKey(account.id, c.emails.find((e) => e.flagged)!)] : undefined;
    const due = dueWords(follow?.due);
    const snooze = snoozedFolder ? extras.snoozes[emailKey(account.id, m)] : undefined;
    const pinned = c.emails.some((e) => extras.pins[emailKey(account.id, e)]);
    const nudge = nudgeOf(c, verdict);
    const drag: DraggedEmail = { accountId: account.id, folder: box.folder, uids, uid: m.uid, messageId: m.messageId, subject: m.subject, from: m.from, to: m.to, cc: m.cc, date: m.date };
    return (
      <div
        key={c.key}
        role="listitem"
        className="mail-row"
        data-unread={unread ? '' : undefined}
        data-active={active ? '' : undefined}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(EMAIL_DRAG_TYPE, JSON.stringify(drag));
          e.dataTransfer.setData('text/plain', `${m.subject || '(no subject)'} — ${personName(m.from)}`);
          e.dataTransfer.effectAllowed = 'copyMove';
          onDragging?.(drag);
        }}
        onDragEnd={() => onDragging?.(null)}
      >
        <button
          type="button"
          className="mail-row__main"
          onClick={() => void box.open(m.uid)}
          onMouseEnter={() => box.hover(m.uid)}
          onMouseLeave={() => box.hover(null)}
          onFocus={() => box.hover(m.uid)}
          title={splitting && where === 'other' ? placeReason(theirs, prefs, verdict, extras.placed[emailKey(account.id, theirs)]) : undefined}
        >
          <span className="mail-row__dot" aria-hidden="true" />
          <span className="mail-row__body">
            <span className="mail-row__line">
              {pinned && <Pin size={11} className="mail-row__pin" aria-label="Pinned" />}
              <span className="mail-row__who">{who}</span>
              {count > 1 && (
                <span className="mail-row__count" aria-label={`${count} emails in this conversation`}>
                  {count}
                </span>
              )}
              {known && (
                <span className="mail-row__crm" title={`${recordTitle(known.record)} is a ${known.record.type === 'lead' ? 'lead' : 'contact'} in your CRM (${known.space.name})`}>
                  {known.record.type === 'lead' ? 'Lead' : 'Contact'}
                </span>
              )}
              {m.importance === 'high' && (
                <span className="mail-row__important" title="Marked important by the sender">
                  !
                </span>
              )}
              <span className="mail-row__date">{mailDate(m.date)}</span>
            </span>
            <span className="mail-row__line">
              <span className="mail-row__subject">{m.subject || '(no subject)'}</span>
              {sorted && (
                <span className="mail-row__ai" data-kind={sorted.lead ? 'lead' : sorted.category} title={`${verdictBy(sorted)}: ${sorted.lead?.why ?? sorted.reason}`}>
                  {verdictLabel(sorted, answeredIt)}
                </span>
              )}
              <span className="mail-row__marks">
                {invite && <CalendarClock size={12} aria-label="A calendar invitation" />}
                {attachments && <Paperclip size={12} aria-label="Has attached files" />}
                {flagged && <Flag size={12} className="mail-flag-on" aria-label="Flagged" />}
              </span>
            </span>
            {(categories.length > 0 || due || snooze) && (
              <span className="mail-row__line mail-row__extras">
                <CategoryDots categories={categories} />
                {due && (
                  <span className="mail-due" data-tone={due.tone}>
                    {due.text}
                  </span>
                )}
                {snooze && (
                  <span className="mail-due" data-tone="later">
                    <AlarmClock size={11} /> Back {whenWords(new Date(snooze.until))}
                  </span>
                )}
              </span>
            )}
          </span>
          {unread && <span className="sr-only">Unread</span>}
        </button>
        {nudge && (
          <div className="mail-nudge">
            <span>{nudge}</span>
            <button type="button" className="mail-nudge__act" onClick={() => onFollowUp?.(m)}>
              {role === 'sent' ? 'Follow up' : 'Answer'}
            </button>
            <button
              type="button"
              className="mail-nudge__dismiss"
              aria-label="Dismiss this nudge"
              onClick={() => changeExtras(me.id, (x) => ({ nudged: { ...x.nudged, [emailKey(account.id, m)]: new Date().toISOString() } }))}
            >
              <X size={12} />
            </button>
          </div>
        )}
        <span className="mail-row__hover" role="group" aria-label="Quick actions">
          <button type="button" className="icon-btn" data-size="small" title={flagged ? 'Take the flag off' : 'Flag it'} aria-label={flagged ? 'Take the flag off' : 'Flag'} onClick={() => (flagged ? unflag(c.emails.filter((e) => e.flagged)) : flag(m, null))}>
            <Flag size={13} className={flagged ? 'mail-flag-on' : undefined} />
          </button>
          <button type="button" className="icon-btn" data-size="small" title={pinned ? 'Unpin' : 'Pin to the top'} aria-label={pinned ? 'Unpin' : 'Pin'} aria-pressed={pinned} onClick={() => togglePin(me.id, emailKey(account.id, m))}>
            <Pin size={13} />
          </button>
          {archive && role !== 'archive' && (
            <button type="button" className="icon-btn" data-size="small" title="Archive" aria-label="Archive" onClick={() => void box.moveTo(uids, archive)}>
              <Archive size={13} />
            </button>
          )}
          <button type="button" className="icon-btn" data-size="small" title="Delete" aria-label="Delete" onClick={() => void remove(uids)}>
            <Trash2 size={13} />
          </button>
        </span>
      </div>
    );
  };

  const filterCount = box.filters ? Object.values(box.filters).filter(Boolean).length : 0;

  return (
    <section className="mail-list" aria-label="Emails">
      <header className="mail-list__head">
        <div className="mail-list__title">
          <h2 className="t-headline">{title}</h2>
          {!searching && box.total > 0 && <span className="mail-list__count">{box.total.toLocaleString()}</span>}
        </div>
        {searching && onSaveSearch && (
          <button type="button" className="icon-btn" title="Keep this search in the sidebar" aria-label="Save this search" onClick={() => setSaving(true)}>
            <BookmarkPlus size={15} />
          </button>
        )}
        <button type="button" className="icon-btn" onClick={() => void box.refresh()} title="Check for new mail" aria-label="Check for new mail" disabled={box.refreshing}>
          <RefreshCw size={15} className={box.refreshing ? 'mail-spin' : undefined} />
        </button>
      </header>
      <form
        className="mail-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          box.search(typed);
        }}
      >
        <Search size={14} aria-hidden="true" />
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={`Search ${box.currentFolder ? folderLabel(box.currentFolder) : 'this folder'}`} aria-label="Search emails" />
        {(typed || searching) && (
          <button
            type="button"
            className="mail-search__clear"
            aria-label="Clear the search"
            onClick={() => {
              setTyped('');
              box.search('');
              box.setFilters(null);
            }}
          >
            <X size={13} />
          </button>
        )}
        <button type="button" className="mail-search__filters" data-on={filterCount ? '' : undefined} aria-label={filterCount ? `Filters: ${filterCount} on` : 'Filters'} title="Filters: from, to, dates, files…" onClick={() => setFiltering(true)}>
          <SlidersHorizontal size={13} />
          {filterCount > 0 && <span>{filterCount}</span>}
        </button>
      </form>
      {splitting && (
        <div className="mail-list__split">
          <SegmentedControl
            ariaLabel="Focused or Other"
            size="small"
            value={place}
            onChange={setPlace}
            options={[
              { value: 'focused', label: 'Focused', badge: focusedCount ? focusedCount : undefined },
              { value: 'other', label: 'Other', badge: otherCount ? otherCount : undefined },
            ]}
          />
        </div>
      )}

      <div className="mail-list__rows" role="list">
        {box.loading && box.messages.length === 0 && <p className="mail-empty">Opening {box.currentFolder ? folderLabel(box.currentFolder) : 'mail'}…</p>}
        {!box.loading && box.messages.length === 0 && <p className="mail-empty">{searching && <Spot kind="search" size="small" />}{searching ? 'Nothing found.' : 'No email here.'}</p>}
        {!box.loading && box.messages.length > 0 && shown.length === 0 && <p className="mail-empty">{place === 'other' ? 'Nothing in Other.' : 'Nothing in Focused: everything new is in Other.'}</p>}
        {pinnedRows.length > 0 && <p className="mail-list__group">Pinned</p>}
        {pinnedRows.map(renderRow)}
        {pinnedRows.length > 0 && restRows.length > 0 && <p className="mail-list__group">Everything else</p>}
        {restRows.map(renderRow)}
        {box.more && !searching && (
          <button type="button" className="btn-modern-ghost mail-list__more" onClick={() => void box.loadMore()}>
            Load more
          </button>
        )}
      </div>

      <FilterDialog open={filtering} onClose={() => setFiltering(false)} filters={box.filters} onApply={(f) => box.setFilters(f)} />
      <CrmDialog
        open={saving}
        onOpenChange={setSaving}
        title="Keep this search"
        description="It goes in Mail’s sidebar, and runs again whenever you open it."
        width={420}
        onSubmit={() => {
          const name = saveName.trim();
          if (!name) return;
          onSaveSearch?.(name);
          setSaving(false);
          setSaveName('');
        }}
        footer={
          <>
            <button type="button" className="btn-modern-secondary" onClick={() => setSaving(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-modern-primary" disabled={!saveName.trim()}>
              Keep It
            </button>
          </>
        }
      >
        <FormField label="Name" wide>
          <TextInput value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="Invoices from this year" autoFocus />
        </FormField>
      </CrmDialog>
    </section>
  );
};

/** Search filters: who it's from or to, words, files, unread, flagged, a range of days. */
const FilterDialog: React.FC<{ open: boolean; onClose: () => void; filters: MailFilters | null; onApply: (f: MailFilters | null) => void }> = ({ open, onClose, filters, onApply }) => {
  const [f, setF] = useState<MailFilters>(filters ?? {});
  useEffect(() => {
    if (open) setF(filters ?? {});
  }, [open, filters]);
  const set = (patch: Partial<MailFilters>) => setF((now) => ({ ...now, ...patch }));
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Filters"
      description="Emails that match all of these, in this folder."
      width={520}
      onSubmit={() => {
        onApply(f);
        onClose();
      }}
      footer={
        <>
          <button
            type="button"
            className="btn-modern-secondary"
            onClick={() => {
              onApply(null);
              onClose();
            }}
          >
            Clear
          </button>
          <button type="submit" className="btn-modern-primary">
            Search
          </button>
        </>
      }
    >
      <FormField label="From">
        <TextInput value={f.from ?? ''} onChange={(e) => set({ from: e.target.value })} placeholder="Name or address" autoFocus />
      </FormField>
      <FormField label="To">
        <TextInput value={f.to ?? ''} onChange={(e) => set({ to: e.target.value })} placeholder="Name or address" />
      </FormField>
      <FormField label="Subject has">
        <TextInput value={f.subject ?? ''} onChange={(e) => set({ subject: e.target.value })} />
      </FormField>
      <FormField label="Words anywhere">
        <TextInput value={f.text ?? ''} onChange={(e) => set({ text: e.target.value })} />
      </FormField>
      <FormField label="From this day">
        <TextInput type="date" value={f.since ?? ''} onChange={(e) => set({ since: e.target.value || undefined })} />
      </FormField>
      <FormField label="Before this day">
        <TextInput type="date" value={f.before ?? ''} onChange={(e) => set({ before: e.target.value || undefined })} />
      </FormField>
      <div className="crm-form__field" data-wide="">
        <span className="crm-form__label">Only</span>
        <div className="mail-filter-checks">
          <label>
            <input type="checkbox" checked={Boolean(f.unread)} onChange={(e) => set({ unread: e.target.checked || undefined })} /> Unread
          </label>
          <label>
            <input type="checkbox" checked={Boolean(f.flagged)} onChange={(e) => set({ flagged: e.target.checked || undefined })} /> Flagged
          </label>
          <label>
            <input type="checkbox" checked={Boolean(f.hasFiles)} onChange={(e) => set({ hasFiles: e.target.checked || undefined })} /> With files
          </label>
        </div>
      </div>
    </CrmDialog>
  );
};

/** Keeps a search in the sidebar. */
export function saveSearch(personId: string, accountId: string, folder: string, name: string, query: string | null, filters: MailFilters | null) {
  changeMailPrefs(personId, (p) => ({ savedSearches: [...p.savedSearches, { id: newId('search'), name, accountId, folder, query: query ?? '', filters: filters ?? undefined }] }));
}
