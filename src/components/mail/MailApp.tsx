import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Undo2 } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { openSettings } from '../../lib/settings';
import { addMailAccount, onMailSetupRequest, rememberMailPlace, takeMailSetupRequest, useMailStore } from '../../lib/mail/accounts';
import type { MailAccount, MailMessage, MailSummary } from '../../lib/mail/types';
import { useMailbox, type Mailbox } from '../../lib/mail/useMailbox';
import type { ComposeRequest } from '../../lib/mail/compose';
import { logListedEmails } from '../../lib/mail/crmMail';
import { assistantReady, useAssistantState } from '../../lib/mail/assistant';
import { crmState } from '../../lib/crm/store';
import { crmPeopleFor } from '../../lib/crm/emails';
import { changeMailPrefs, useMailPrefs } from '../../lib/mail/prefs';
import { openFollowUps, useMailExtras, type FollowUp, type UndoEntry } from '../../lib/mail/extras';
import { useOutbox } from '../../lib/mail/outbox';
import { undoMoves } from '../../lib/mail/rulesRunner';
import { locateEmail, moveMessages, openMessage } from '../../lib/mail/relay';
import { whereIs } from '../../lib/mail/whereabouts';
import { SortedDialog } from './SortedDialog';
import { useMyCrm } from '../../lib/crm/useMyCrm';
import { MailSetup } from './MailSetup';
import { MailSidebar, type DropKind, type MailView } from './MailSidebar';
import { MessageList, saveSearch, type DraggedEmail } from './MessageList';
import { MessageView, type SaveKind } from './MessageView';
import { ComposeDialog } from './ComposeDialog';
import { ContactsView } from './ContactsView';
import { RulesView } from './RulesView';
import { FlaggedView, ScheduledView, UnifiedInbox } from './MailLists';
import { SaveEmailDialog, SweepDialog } from './MailDialogs';
import { DayRail } from '../calendar/DayRail';
import { meetingFromDraggedEmail, meetingFromEmail } from '../calendar/dropEmail';
import '../crm/crm.css';
import './mail.css';
import './mail-more.css';

/**
 * Workspace → Mail: your own mailboxes, in the same kind of frame as the CRM —
 * Mail's sidebar beside the list and the email you're reading, and (if you like) your day
 * beside them, to drag emails onto. Mail stays on your mail server; the mailboxes and their
 * passwords are kept on this device (lib/mail/accounts.ts) and reach the server through
 * LiferOS's mail relay, which keeps nothing. Emails with people in the CRM
 * show who they are, and go on their timelines (lib/mail/crmMail.ts).
 */
export const MailApp: React.FC = () => {
  const { me } = usePeople();
  const store = useMailStore(me.id);
  const crmSource = useMyCrm();
  const [adding, setAdding] = useState(takeMailSetupRequest);
  // The unified inbox (or Flagged) opening an email in its own mailbox: which, once it's listed.
  const [opening, setOpening] = useState<{ accountId: string; folder: string; messageId: string | null } | null>(null);
  useEffect(
    () =>
      onMailSetupRequest(() => {
        takeMailSetupRequest();
        setAdding(true);
      }),
    [],
  );
  const account = store.accounts.find((a) => a.id === store.lastAccountId) ?? store.accounts[0] ?? null;

  if (!account || adding) {
    return (
      <div className="crm-shell">
        <div className="crm-app hud-panel mail-app">
          <main className="crm-main">
            <MailSetup
              defaultName={me.name}
              onCancel={account ? () => setAdding(false) : undefined}
              onDone={(added) => {
                addMailAccount(me.id, added);
                setAdding(false);
              }}
            />
          </main>
        </div>
      </div>
    );
  }

  return (
    <MailboxScreen
      key={`${account.id}|${opening?.accountId === account.id ? `${opening.folder}|${opening.messageId}` : ''}`}
      account={account}
      accounts={store.accounts}
      startFolder={opening?.accountId === account.id ? opening.folder : (store.lastFolder?.[account.id] ?? 'INBOX')}
      openWhenListed={opening?.accountId === account.id ? opening.messageId : null}
      personId={me.id}
      crmSource={crmSource}
      onAdd={() => setAdding(true)}
      onOpenElsewhere={(accountId, folder, messageId) => {
        setOpening({ accountId, folder, messageId });
        rememberMailPlace(me.id, accountId, folder);
      }}
    />
  );
};

const DAY_KEY = 'liferos.mail.day';

const MailboxScreen: React.FC<{
  account: MailAccount;
  accounts: MailAccount[];
  startFolder: string;
  openWhenListed: string | null;
  personId: string;
  crmSource: 'local' | 'online' | null;
  onAdd: () => void;
  onOpenElsewhere: (accountId: string, folder: string, messageId: string | null) => void;
}> = ({ account, accounts, startFolder, openWhenListed, personId, crmSource, onAdd, onOpenElsewhere }) => {
  const remember = useCallback((path: string) => rememberMailPlace(personId, account.id, path), [personId, account.id]);
  const box = useMailbox(account, startFolder, remember, openWhenListed);
  const prefs = useMailPrefs(personId);
  const extras = useMailExtras(personId);
  const outbox = useOutbox(personId);
  const [compose, setCompose] = useState<ComposeRequest | null>(null);
  const [notice, setNotice] = useState<{ text: string; undo?: UndoEntry } | null>(null);
  const [sortedOpen, setSortedOpen] = useState(false);
  const [view, setView] = useState<MailView>('folder');
  const [dragging, setDragging] = useState<DraggedEmail | null>(null);
  const [dayOpen, setDayOpen] = useState(() => localStorage.getItem(DAY_KEY) === '1');
  const [sweeping, setSweeping] = useState<MailMessage | null>(null);
  const [saving, setSaving] = useState<{ kind: SaveKind; account: MailAccount; folder: string; uid: number; message?: MailMessage } | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // The Mail assistant: shown when it sorts this mailbox (or has before), with its possible leads not in the CRM yet.
  const assistant = useAssistantState(personId);
  const sortedBefore = assistant.actions.some((a) => a.accountId === account.id) || Object.keys(assistant.verdicts).some((k) => k.startsWith(`${account.id}|`));
  const leadCount = Object.entries(assistant.verdicts).filter(
    ([k, v]) => k.startsWith(`${account.id}|`) && v.lead && !(crmSource && v.fromAddress && crmPeopleFor(crmState(), personId, [v.fromAddress]).length),
  ).length;
  const followUps = openFollowUps(extras);
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  // The Inbox or Sent on screen: its emails with CRM people go on their timelines now, not at the next check.
  const role = box.currentFolder?.role;
  useEffect(() => {
    if (!crmSource || box.query || (role !== 'inbox' && role !== 'sent') || box.messages.length === 0) return;
    void logListedEmails(personId, account, box.folder, box.messages, crmSource).catch(() => 0);
  }, [crmSource, box.query, role, box.messages, box.folder, personId, account]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), notice.undo ? 9000 : 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const say = (text: string, undo?: UndoEntry) => setNotice({ text, undo });

  // Mail's own keys (as Outlook's simpler keys and Gmail's do): only when not typing somewhere.
  useEffect(() => {
    if (!prefs.inbox.shortcuts) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || t?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], .ProseMirror')) return;
      const message = box.opened;
      const uids = message ? box.conversationUids(message.uid) : [];
      const list = box.conversations.map((c) => c.newest.uid);
      const at = box.selectedUid !== null ? box.conversations.findIndex((c) => c.emails.some((x) => x.uid === box.selectedUid)) : -1;
      switch (e.key) {
        case 'n':
          setCompose({ kind: 'new' });
          break;
        case 'r':
          if (message) setCompose({ kind: 'reply', original: message, folder: box.folder });
          break;
        case 'a':
          if (message) setCompose({ kind: 'replyAll', original: message, folder: box.folder });
          break;
        case 'f':
          if (message) setCompose({ kind: 'forward', original: message, folder: box.folder });
          break;
        case 'e': {
          const archive = box.roleFolder('archive');
          if (message && archive && role !== 'archive') void box.moveTo(uids, archive);
          break;
        }
        case '#':
        case 'Delete': {
          const trash = box.roleFolder('trash');
          if (message && trash && role !== 'trash') void box.moveTo(uids, trash);
          break;
        }
        case 'u':
          if (message) box.markUnread(message.uid);
          break;
        case 'j':
        case 'ArrowDown':
          if (list[at + 1] !== undefined) void box.open(list[at + 1]!);
          else return;
          break;
        case 'k':
        case 'ArrowUp':
          if (at > 0) void box.open(list[at - 1]!);
          else return;
          break;
        case '/':
          (document.querySelector('.mail-search input') as HTMLInputElement | null)?.focus();
          break;
        case '?':
          setShortcutsOpen(true);
          break;
        case 'Escape':
          if (message) box.close();
          else return;
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [box, prefs.inbox.shortcuts, role]);

  /** An email dropped on the sidebar: a meeting, a page, a card, a timeline entry, or another folder. */
  const dropped = async (kind: DropKind, email: DraggedEmail) => {
    setDragging(null);
    if (kind === 'meeting') return void meetingFromDraggedEmail(personId, email, roundedNow(), accounts);
    if (kind.startsWith('folder:')) {
      const to = kind.slice('folder:'.length);
      void box.takeOut(email.uids, () => moveMessages(account, email.folder, email.uids, to));
      return;
    }
    setSaving({ kind: kind as SaveKind, account, folder: email.folder, uid: email.uid });
  };

  const openFollowUp = async (f: FollowUp) => {
    const known = whereIs(f.accountId, f.messageId);
    const target = accounts.find((a) => a.id === f.accountId);
    if (!target) return;
    const found = known ?? (await locateEmail(target, f.messageId).catch(() => null)) ?? { folder: f.folder, uid: f.uid };
    setView('folder');
    if (f.accountId === account.id) {
      box.openFolder(found.folder);
      onOpenElsewhere(f.accountId, found.folder, f.messageId);
    } else onOpenElsewhere(f.accountId, found.folder, f.messageId);
  };

  const scheduled = outbox.filter((o) => o.kind === 'scheduled' && o.status !== 'sent').length + outbox.filter((o) => o.status === 'failed' || o.status === 'missed').length;

  return (
    <div className="crm-shell">
      <div className="crm-app hud-panel mail-app" data-day={dayOpen ? '' : undefined}>
        <MailSidebar
          account={account}
          accounts={accounts}
          folders={box.folders}
          folder={box.folder}
          view={view}
          onOpenFolder={(path) => {
            setView('folder');
            box.openFolder(path);
          }}
          onView={setView}
          onSwitch={(id) => rememberMailPlace(personId, id)}
          onAdd={onAdd}
          onSettings={() => openSettings('mail')}
          onWrite={() => setCompose({ kind: 'new' })}
          onSorted={assistantReady(account) || sortedBefore ? () => setSortedOpen(true) : undefined}
          leadCount={leadCount}
          scheduledCount={scheduled}
          flaggedCount={followUps.length}
          dueCount={followUps.filter((f) => f.due && f.due <= todayKey).length}
          savedSearches={prefs.savedSearches}
          onSavedSearch={(s) => {
            setView('folder');
            box.openSearch(s.folder ?? box.roleFolder('inbox') ?? 'INBOX', s.query, s.filters);
          }}
          onForgetSearch={(id) => changeMailPrefs(personId, (p) => ({ savedSearches: p.savedSearches.filter((s) => s.id !== id) }))}
          dayOpen={dayOpen}
          onDay={() =>
            setDayOpen((open) => {
              localStorage.setItem(DAY_KEY, open ? '0' : '1');
              return !open;
            })
          }
          dragging={dragging}
          onDrop={(kind, email) => void dropped(kind, email)}
          crmReady={crmSource !== null}
        />
        <main className="crm-main mail-main">
          {box.problem && (
            <div className="crm-banner" data-tone="error" role="alert">
              <AlertTriangle size={14} />
              {box.problem}
              <button type="button" className="btn-modern-ghost" style={{ marginLeft: 'auto', padding: '0.15rem 0.4rem' }} onClick={box.dismissProblem}>
                Dismiss
              </button>
            </div>
          )}
          {notice && (
            <div className="crm-banner" role="status">
              <CheckCircle2 size={14} />
              {notice.text}
              {notice.undo && !notice.undo.undone && (
                <button
                  type="button"
                  className="btn-modern-ghost mail-undo"
                  onClick={async () => {
                    const entry = notice.undo!;
                    setNotice(null);
                    say(await undoMoves(personId, account, entry));
                    void box.refresh();
                  }}
                >
                  <Undo2 size={13} /> Undo
                </button>
              )}
            </div>
          )}
          {view === 'contacts' ? (
            <ContactsView personId={personId} onWrite={(c) => setCompose({ kind: 'new', to: [{ name: c.name, address: c.email }] })} />
          ) : view === 'rules' ? (
            <RulesView account={account} accounts={accounts} folders={box.folders} folder={box.folder} onChanged={() => void box.refresh()} onNotice={(t) => say(t)} />
          ) : view === 'scheduled' ? (
            <ScheduledView accounts={accounts} />
          ) : view === 'flagged' ? (
            <FlaggedView accounts={accounts} onOpen={(f) => void openFollowUp(f)} />
          ) : view === 'unified' ? (
            <UnifiedInbox
              accounts={accounts}
              onOpen={(accountId, email) => {
                setView('folder');
                onOpenElsewhere(accountId, 'INBOX', email.messageId);
              }}
            />
          ) : (
            <MailPanes
              box={box}
              account={account}
              crmReady={crmSource !== null}
              onCompose={setCompose}
              onNotice={say}
              onMeeting={(message) => meetingFromEmail(account, message, accounts)}
              onSave={(kind, message) => setSaving({ kind, account, folder: box.folder, uid: message.uid, message })}
              onSweep={setSweeping}
              onDragging={setDragging}
              onSaveSearch={(name) => saveSearch(personId, account.id, box.folder, name, box.query, box.filters)}
            />
          )}
        </main>
        {dayOpen && <DayRail accounts={accounts} onClose={() => setDayOpen(false)} dragging={Boolean(dragging)} />}
        <ComposeDialog
          account={account}
          accounts={accounts}
          request={compose}
          folder={box.folder}
          sentFolder={box.roleFolder('sent')}
          onClose={() => setCompose(null)}
          onSent={(summary) => {
            say(summary);
            void box.refresh();
          }}
        />
        <SortedDialog open={sortedOpen} onClose={() => setSortedOpen(false)} account={account} crmReady={crmSource !== null} onChanged={() => void box.refresh()} />
        <SweepDialog
          account={account}
          folder={box.folder}
          message={sweeping}
          onClose={() => setSweeping(null)}
          onDone={(text, undo) => {
            say(text, undo);
            void box.refresh();
          }}
        />
        <SaveEmailDialog request={saving} onClose={() => setSaving(null)} onDone={(text) => say(text)} />
        {shortcutsOpen && <ShortcutsSheet onClose={() => setShortcutsOpen(false)} />}
      </div>
    </div>
  );
};

const roundedNow = () => {
  const d = new Date(Date.now() + 30 * 60_000);
  d.setMinutes(Math.ceil(d.getMinutes() / 30) * 30, 0, 0);
  return d;
};

/** The list and the reader. */
const MailPanes: React.FC<{
  box: Mailbox;
  account: MailAccount;
  crmReady: boolean;
  onCompose: (r: ComposeRequest) => void;
  onNotice: (text: string, undo?: UndoEntry) => void;
  onMeeting: (m: MailMessage) => void;
  onSave: (kind: SaveKind, m: MailMessage) => void;
  onSweep: (m: MailMessage) => void;
  onDragging: (e: DraggedEmail | null) => void;
  onSaveSearch: (name: string) => void;
}> = ({ box, account, crmReady, onCompose, onNotice, onMeeting, onSave, onSweep, onDragging, onSaveSearch }) => {
  /** A nudge's Answer or Follow up: the email is opened, and the reply (all, for one the person sent) starts. */
  const followUp = async (email: MailSummary) => {
    const sent = email.from?.address.toLowerCase() === account.email.toLowerCase();
    const full = box.opened?.uid === email.uid ? box.opened : await openMessage(account, box.folder, email.uid).catch(() => null);
    if (full) onCompose({ kind: sent ? 'replyAll' : 'reply', original: full, folder: box.folder });
  };
  return (
    <div className="mail-panes" data-reading={box.selectedUid !== null ? '' : undefined}>
      <MessageList box={box} account={account} crmReady={crmReady} onSaveSearch={onSaveSearch} onDragging={onDragging} onFollowUp={(e) => void followUp(e)} />
      <MessageView
        box={box}
        account={account}
        crmReady={crmReady}
        onCompose={(kind, message, folder, draft) => onCompose({ kind, original: message, folder, draft })}
        onNotice={onNotice}
        onMeeting={onMeeting}
        onSave={onSave}
        onSweep={onSweep}
      />
    </div>
  );
};

const SHORTCUTS: [string, string][] = [
  ['N', 'Write a new email'],
  ['R', 'Reply'],
  ['A', 'Reply to all'],
  ['F', 'Forward'],
  ['E', 'Archive'],
  ['# or Delete', 'Delete'],
  ['U', 'Mark as unread'],
  ['J or ↓', 'The next conversation'],
  ['K or ↑', 'The one before'],
  ['/', 'Search'],
  ['Esc', 'Close the email'],
  ['?', 'These keys'],
];

const ShortcutsSheet: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <div className="mail-keys" role="dialog" aria-label="Mail’s keys" onClick={onClose}>
    <div className="mail-keys__sheet" onClick={(e) => e.stopPropagation()}>
      <h3 className="t-headline">Mail’s keys</h3>
      <dl>
        {SHORTCUTS.map(([k, what]) => (
          <React.Fragment key={k}>
            <dt>
              <kbd>{k}</kbd>
            </dt>
            <dd>{what}</dd>
          </React.Fragment>
        ))}
      </dl>
      <p className="mail-page__says">They work when you’re not typing. Switch them off in Settings → Mail.</p>
      <button type="button" className="btn-modern-secondary" onClick={onClose}>
        Close
      </button>
    </div>
  </div>
);
