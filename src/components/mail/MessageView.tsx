import React, { useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Ban,
  Briefcase,
  CalendarPlus,
  EyeOff,
  FileText,
  FolderInput,
  Forward,
  Inbox,
  KanbanSquare,
  MailOpen,
  MoreHorizontal,
  OctagonAlert,
  Pin,
  Reply,
  ReplyAll,
  Sparkles,
  Trash2,
  Wand2,
  Brush,
  Star,
} from 'lucide-react';
import type { MailAccount, MailMessage, MailSummary } from '../../lib/mail/types';
import type { Mailbox } from '../../lib/mail/useMailbox';
import { folderLabel, fullMailDate, initialsFor, personName } from '../../lib/mail/display';
import { confirmAction } from '../../lib/confirm';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '../ui/dropdown-menu';
import type { ComposeKind } from '../../lib/mail/compose';
import { CrmMailStrip } from './CrmMailStrip';
import { AssistantNote, useVerdict } from './AssistantNote';
import { ConversationView } from './ConversationView';
import { usePeople } from '../../lib/people';
import { blockSender, ignoreConversation, senderPlace, setSenderPlace, useMailPrefs } from '../../lib/mail/prefs';
import { emailKey, togglePin, useMailExtras } from '../../lib/mail/extras';
import { runMailActions } from '../../lib/mail/mailActions';
import { emailIdOf } from '../../lib/mail/crmMail';
import { CategoryMenu, FlagMenu, SnoozeMenu, whenWords } from './EmailMenus';
import { CopilotStrip } from './CopilotStrip';
import { InviteCard } from '../calendar/InviteCard';
import type { UndoEntry } from '../../lib/mail/extras';
import { Spot } from '../illustrations/Spot';

export type SaveKind = 'page' | 'card' | 'timeline';

/**
 * The email you're reading, with the rest of its conversation (ConversationView). The toolbar answers it (Reply,
 * Reply all, Forward), moves the whole conversation in this folder (Archive, Junk, Delete, Move), flags it with a
 * date, snoozes it, labels it and pins it; ⋯ has the rest: quick steps, a meeting from it, saving it to Pages, a
 * board or a CRM timeline, Sweep, Ignore, Block, and where its sender's emails go. The Copilot (The Company) sits
 * above the conversation, and an invitation shows as one, with Accept, Tentative and Decline.
 */
export const MessageView: React.FC<{
  box: Mailbox;
  account: MailAccount;
  onCompose: (kind: ComposeKind, message: MailMessage, folder: string, draft?: { html: string }) => void;
  /** The person's CRM is loaded: show who on the email is in it. */
  crmReady: boolean;
  onNotice: (text: string, undo?: UndoEntry) => void;
  onMeeting: (message: MailMessage) => void;
  onSave: (kind: SaveKind, message: MailMessage) => void;
  onSweep: (message: MailMessage) => void;
}> = ({ box, account, onCompose, crmReady, onNotice, onMeeting, onSave, onSweep }) => {
  const { me } = usePeople();
  const prefs = useMailPrefs(me.id);
  const extras = useMailExtras(me.id);
  const message = box.opened;
  const verdict = useVerdict(account, message);
  const [busy, setBusy] = useState(false);

  if (!message) {
    // On its way: what the list already knows shows straight away.
    const coming = box.opening ? box.selectedSummary : null;
    if (coming) {
      return (
        <section className="mail-reader" aria-label="Reading" aria-busy="true">
          <div className="mail-toolbar" />
          <div className="mail-reader__scroll">
            <header className="mail-reader__head">
              <h1 className="t-title3 mail-reader__subject">{coming.subject || '(no subject)'}</h1>
              <div className="mail-reader__from">
                <span className="mail-avatar" aria-hidden="true">
                  {initialsFor(coming.from)}
                </span>
                <div className="mail-reader__people">
                  <div>
                    <strong>{personName(coming.from)}</strong>
                    {coming.from?.name && <span className="mail-reader__address"> {coming.from.address}</span>}
                  </div>
                </div>
                <time className="mail-reader__date" dateTime={coming.date}>
                  {fullMailDate(coming.date)}
                </time>
              </div>
            </header>
            <p className="mail-empty mail-reader__coming">Opening the email…</p>
          </div>
        </section>
      );
    }
    return (
      <section className="mail-reader mail-reader--empty" aria-label="Reading">
        <p className="mail-empty">
          <Spot kind="inbox" />
          Pick an email to read it.
        </p>
      </section>
    );
  }

  const role = box.currentFolder?.role ?? null;
  const archive = box.roleFolder('archive');
  const trash = box.roleFolder('trash');
  const junk = box.roleFolder('junk');
  const inbox = box.roleFolder('inbox');
  const uid = message.uid;
  // The whole conversation in this folder moves together.
  const uids = box.conversationUids(uid);
  const conversation: MailSummary[] = uids.map((u) => box.messages.find((m) => m.uid === u)).filter((m): m is MailSummary => Boolean(m));
  if (!conversation.length) conversation.push(message);
  const many = uids.length > 1;
  const sender = message.from;
  const senderIsMe = sender?.address.toLowerCase() === account.email.toLowerCase();
  const pinned = conversation.some((e) => extras.pins[emailKey(account.id, e)]);
  const place = senderPlace(prefs, sender?.address);

  const remove = async () => {
    if (role === 'trash' || !trash) {
      const ok = await confirmAction({
        title: many ? `Delete these ${uids.length} emails for good?` : 'Delete this email for good?',
        description: role === 'trash' ? 'They’re removed from your mailbox and can’t be brought back.' : 'This mailbox has no Trash folder, so they’re removed for good and can’t be brought back.',
        confirmLabel: 'Delete Forever',
      });
      if (ok) void box.deleteForever(uids);
      return;
    }
    void box.moveTo(uids, trash);
  };

  const quickStep = async (id: string) => {
    const step = prefs.quickSteps.find((s) => s.id === id);
    if (!step || busy) return;
    setBusy(true);
    try {
      const moves = step.actions.some((a) => ['move', 'archive', 'delete', 'junk'].includes(a.kind));
      let outcome: Awaited<ReturnType<typeof runMailActions>> | null = null;
      const run = async () => {
        outcome = await runMailActions(me.id, { account, folder: box.folder, emails: conversation, message }, step.actions, { label: `Quick step “${step.name}”` });
      };
      if (moves) await box.takeOut(uids, run);
      else await run();
      const done = outcome as Awaited<ReturnType<typeof runMailActions>> | null;
      if (done) {
        onNotice([done.done.join(' · '), ...done.problems].filter(Boolean).join('. ') || `${step.name}: nothing to do`, done.undo);
        if (!moves) void box.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const ignore = async () => {
    const ok = await confirmAction({
      title: 'Ignore this conversation?',
      description: 'Its emails go to the Trash, and so does every email that comes in it from now on. Undo it from Rules & quick steps → Blocked and ignored.',
      confirmLabel: 'Ignore',
    });
    if (!ok) return;
    ignoreConversation(me.id, [...conversation.map((e) => emailIdOf(e)), ...message.references]);
    if (trash) void box.moveTo(uids, trash);
    onNotice('Ignored: this conversation goes to the Trash from now on.');
  };

  const block = async () => {
    if (!sender) return;
    const ok = await confirmAction({
      title: `Block ${personName(sender)}?`,
      description: `Emails from ${sender.address} go to Junk from now on. Undo it from Rules & quick steps → Blocked and ignored.`,
      confirmLabel: 'Block',
    });
    if (!ok) return;
    blockSender(me.id, sender.address);
    if (junk) void box.moveTo(uids, junk);
    onNotice(`Blocked ${sender.address}.`);
  };

  const moveTargets = (box.folders ?? []).filter((f) => f.path !== box.folder && f.role !== 'all' && f.role !== 'flagged');
  const what = many ? 'the conversation' : 'this email';

  return (
    <section className="mail-reader" aria-label="Reading">
      <div className="mail-toolbar" role="toolbar" aria-label="Email actions">
        {/* Narrow screens show the list or the email; this goes back to the list. */}
        <button type="button" className="btn-modern-ghost mail-reader__back" onClick={box.close}>
          <ArrowLeft size={14} /> Back
        </button>
        <button type="button" className="btn-modern-ghost" onClick={() => onCompose('reply', message, box.folder)} title="Reply (R)">
          <Reply size={14} /> Reply
        </button>
        <button type="button" className="btn-modern-ghost" onClick={() => onCompose('replyAll', message, box.folder)} title="Reply all (A)">
          <ReplyAll size={14} /> <span className="mail-toolbar__wide">Reply all</span>
        </button>
        <button type="button" className="btn-modern-ghost" onClick={() => onCompose('forward', message, box.folder)} title="Forward (F)">
          <Forward size={14} /> <span className="mail-toolbar__wide">Forward</span>
        </button>
        <span className="mail-toolbar__gap" />
        {archive && role !== 'archive' && (
          <button type="button" className="icon-btn" title={`Archive ${what} (E)`} aria-label="Archive" onClick={() => void box.moveTo(uids, archive)}>
            <Archive size={15} />
          </button>
        )}
        {role === 'junk' && inbox ? (
          <button type="button" className="icon-btn" title="Not junk: back to the Inbox" aria-label="Not junk" onClick={() => void box.moveTo(uids, inbox)}>
            <Inbox size={15} />
          </button>
        ) : (
          junk && (
            <button type="button" className="icon-btn" title={`Move ${what} to Junk`} aria-label="Move to Junk" onClick={() => void box.moveTo(uids, junk)}>
              <OctagonAlert size={15} />
            </button>
          )
        )}
        <button type="button" className="icon-btn" title={role === 'trash' || !trash ? 'Delete for good' : `Delete ${what} (#)`} aria-label={role === 'trash' || !trash ? 'Delete for good' : 'Delete'} onClick={() => void remove()}>
          <Trash2 size={15} />
        </button>
        <FlagMenu box={box} account={account} personId={me.id} email={message} conversation={conversation} />
        <SnoozeMenu box={box} account={account} personId={me.id} conversation={conversation} onSnoozed={(until) => onNotice(`Snoozed until ${whenWords(until)}.`)} />
        <CategoryMenu box={box} account={account} personId={me.id} conversation={conversation} />
        <button type="button" className="icon-btn" title={pinned ? 'Unpin' : 'Pin it to the top'} aria-label={pinned ? 'Unpin' : 'Pin'} aria-pressed={pinned} onClick={() => togglePin(me.id, emailKey(account.id, conversation[0]!))}>
          <Pin size={15} className={pinned ? 'mail-flag-on' : undefined} />
        </button>
        {moveTargets.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <button type="button" className="icon-btn" title={`Move ${what} to…`} aria-label="Move to another folder">
                  <FolderInput size={15} />
                </button>
              }
            />
            <DropdownMenuContent align="end" className="mail-menu">
              {moveTargets.map((f) => (
                <DropdownMenuItem key={f.path} onClick={() => void box.moveTo(uids, f.path)}>
                  {folderLabel(f)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button type="button" className="icon-btn" title="More" aria-label="More actions" disabled={busy}>
                <MoreHorizontal size={15} />
              </button>
            }
          />
          <DropdownMenuContent align="end" className="mail-menu">
            <DropdownMenuItem onClick={() => box.markUnread(uid)}>
              <MailOpen size={14} /> Mark as unread
            </DropdownMenuItem>
            {prefs.quickSteps.length > 0 && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Wand2 size={14} /> Quick steps
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="mail-menu">
                  {prefs.quickSteps.map((s) => (
                    <DropdownMenuItem key={s.id} onClick={() => void quickStep(s.id)}>
                      <span className="mail-menu__label">{s.name}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuGroup><DropdownMenuLabel>Make something of it</DropdownMenuLabel></DropdownMenuGroup>
            <DropdownMenuItem onClick={() => onMeeting(message)}>
              <CalendarPlus size={14} /> A meeting…
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onSave('page', message)}>
              <FileText size={14} /> A page in Pages…
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onSave('card', message)}>
              <KanbanSquare size={14} /> A card on a board…
            </DropdownMenuItem>
            {crmReady && (
              <DropdownMenuItem onClick={() => onSave('timeline', message)}>
                <Briefcase size={14} /> On a CRM timeline…
              </DropdownMenuItem>
            )}
            {sender && !senderIsMe && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup><DropdownMenuLabel>{personName(sender)}</DropdownMenuLabel></DropdownMenuGroup>
                <DropdownMenuItem onClick={() => onSweep(message)}>
                  <Brush size={14} /> Sweep their emails…
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    setSenderPlace(me.id, sender.address, place === 'focused' ? null : 'focused');
                    onNotice(place === 'focused' ? 'Their emails are sorted as usual again.' : 'Their emails always go to Focused.');
                  }}
                >
                  <Star size={14} /> {place === 'focused' ? 'Stop always putting them in Focused' : 'Always in Focused'}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    setSenderPlace(me.id, sender.address, place === 'other' ? null : 'other');
                    onNotice(place === 'other' ? 'Their emails are sorted as usual again.' : 'Their emails always go to Other.');
                  }}
                >
                  <Sparkles size={14} /> {place === 'other' ? 'Stop always putting them in Other' : 'Always in Other'}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void block()}>
                  <Ban size={14} /> Block them…
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => void ignore()}>
              <EyeOff size={14} /> Ignore this conversation…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="mail-reader__scroll">
        <h1 className="t-title3 mail-reader__subject">{message.subject || '(no subject)'}</h1>
        <CopilotStrip account={account} message={message} onDraft={(html) => onCompose('reply', message, box.folder, { html })} onMeeting={() => onMeeting(message)} />
        {message.calendar && <InviteCard account={account} message={message} folder={box.folder} onNotice={onNotice} />}
        <ConversationView
          account={account}
          folder={box.folder}
          message={message}
          onAnswer={onCompose}
          extras={
            <>
              {crmReady && <CrmMailStrip account={account} message={message} skip={verdict?.lead ? message.from?.address : undefined} />}
              {verdict && <AssistantNote account={account} message={message} verdict={verdict} crmReady={crmReady} />}
            </>
          }
        />
      </div>
    </section>
  );
};
