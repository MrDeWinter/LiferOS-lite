import React, { useEffect, useState } from 'react';
import { ChevronDown, Forward, ImageOff, Paperclip, Reply, ReplyAll } from 'lucide-react';
import type { MailAccount, MailMessage, ThreadEmail } from '../../lib/mail/types';
import type { ComposeKind } from '../../lib/mail/compose';
import { conversationOf, openMessage } from '../../lib/mail/relay';
import { addressLine, fileSize, fullMailDate, hasRemotePictures, initialsFor, mailDate, personName } from '../../lib/mail/display';
import { rememberWhere } from '../../lib/mail/whereabouts';
import { EmailFrame } from './EmailFrame';
import { MailFiles } from './MailFiles';

/**
 * A conversation, as Gmail shows one: the email you opened in full, the ones
 * before and after it folded to one line each (who and when; a click unfolds
 * it), your own replies from Sent included. With many earlier emails, the
 * middle ones fold behind "N more". Each unfolded email has its own Reply,
 * Reply all and Forward, its pictures on request and its files.
 */

const bare = (id: string | null | undefined) => (id ?? '').trim().replace(/^<|>$/g, '').toLowerCase();
const keyOf = (e: Pick<ThreadEmail, 'messageId' | 'folder' | 'uid'>) => bare(e.messageId) || `${e.folder}:${e.uid}`;

/** One email, unfolded: who, to whom, when, what it says and its files. */
export const MessageBlock: React.FC<{
  account: MailAccount;
  folder: string;
  message: MailMessage;
  onAnswer: (kind: ComposeKind, message: MailMessage, folder: string) => void;
  /** Under its header (who in it is in the CRM, the Mail assistant's note). */
  extras?: React.ReactNode;
  /** Folds it again (emails other than the one opened). */
  onFold?: () => void;
}> = ({ account, folder, message, onAnswer, extras, onFold }) => {
  const [showPictures, setShowPictures] = useState(false);
  useEffect(() => setShowPictures(false), [message.uid, folder]);
  const remote = message.html ? hasRemotePictures(message.html) : false;
  return (
    <article className="mail-msg" aria-label={`Email from ${personName(message.from)}`}>
      <header className="mail-reader__from">
        <span className="mail-avatar" aria-hidden="true">
          {initialsFor(message.from)}
        </span>
        <div className="mail-reader__people" onClick={onFold} role={onFold ? 'button' : undefined} tabIndex={onFold ? 0 : undefined} title={onFold ? 'Fold' : undefined}>
          <div>
            <strong>{personName(message.from)}</strong>
            {message.from?.name && <span className="mail-reader__address"> {message.from.address}</span>}
          </div>
          {message.to.length > 0 && <div className="mail-reader__line">To: {addressLine(message.to)}</div>}
          {message.cc.length > 0 && <div className="mail-reader__line">Cc: {addressLine(message.cc)}</div>}
        </div>
        <div className="mail-msg__side">
          <time className="mail-reader__date" dateTime={message.date}>
            {fullMailDate(message.date)}
          </time>
          <span className="mail-msg__actions">
            <button type="button" className="icon-btn" title="Reply" aria-label="Reply to this email" onClick={() => onAnswer('reply', message, folder)}>
              <Reply size={14} />
            </button>
            <button type="button" className="icon-btn" title="Reply all" aria-label="Reply to all on this email" onClick={() => onAnswer('replyAll', message, folder)}>
              <ReplyAll size={14} />
            </button>
            <button type="button" className="icon-btn" title="Forward" aria-label="Forward this email" onClick={() => onAnswer('forward', message, folder)}>
              <Forward size={14} />
            </button>
          </span>
        </div>
      </header>
      {extras}
      {message.tooBig ? (
        <p className="crm-banner" role="status">
          This email is {fileSize(message.size)}, more than LiferOS opens. Read it in your email provider’s own app or website.
        </p>
      ) : (
        <>
          {remote && !showPictures && (
            <div className="crm-banner mail-pictures" role="status">
              <ImageOff size={14} />
              <span className="mail-pictures__text">Pictures from the web are hidden in this email, so the sender can’t tell when you opened it.</span>
              <button type="button" className="btn-modern-secondary" onClick={() => setShowPictures(true)}>
                Show pictures
              </button>
            </div>
          )}
          <EmailFrame message={message} showPictures={showPictures} />
        </>
      )}
      <MailFiles account={account} folder={folder} uid={message.uid} files={message.files} />
    </article>
  );
};

type Unfolded = { state: 'loading' } | { state: 'open'; message: MailMessage } | { state: 'problem'; text: string };

/** An email of the conversation, folded to one line (a click unfolds it). */
const FoldedRow: React.FC<{ email: ThreadEmail; onOpen: () => void; loading: boolean; problem?: string }> = ({ email, onOpen, loading, problem }) => (
  <button type="button" className="mail-folded" onClick={onOpen} aria-expanded={false}>
    <span className="mail-avatar mail-avatar--small" aria-hidden="true">
      {initialsFor(email.from)}
    </span>
    <span className="mail-folded__who">{personName(email.from)}</span>
    <span className="mail-folded__to">to {email.to.map((a) => personName(a)).join(', ') || 'nobody'}</span>
    {email.attachments && <Paperclip size={12} aria-label="Has attached files" />}
    <span className="mail-folded__date">{loading ? 'Opening…' : problem ? 'Couldn’t open it' : mailDate(email.date)}</span>
  </button>
);

export const ConversationView: React.FC<{
  account: MailAccount;
  /** The email opened, and its folder. */
  folder: string;
  message: MailMessage;
  onAnswer: (kind: ComposeKind, message: MailMessage, folder: string) => void;
  /** Under the opened email's header. */
  extras?: React.ReactNode;
}> = ({ account, folder, message, onAnswer, extras }) => {
  const [thread, setThread] = useState<ThreadEmail[] | null>(null);
  const [unfolded, setUnfolded] = useState<Record<string, Unfolded>>({});
  const [allEarlier, setAllEarlier] = useState(false);
  const openedKey = bare(message.messageId) || `${folder}:${message.uid}`;

  // The rest of the conversation comes after the email itself is on screen.
  useEffect(() => {
    let alive = true;
    setThread(null);
    setUnfolded({});
    setAllEarlier(false);
    const people = [message.from, ...message.to, ...message.cc].filter((a): a is NonNullable<typeof a> => Boolean(a)).map((a) => a.address.toLowerCase());
    conversationOf(account, message, people)
      .then(({ messages }) => {
        if (!alive) return;
        messages.forEach((m) => m.messageId && rememberWhere(account.id, m.messageId, m.folder, m.uid));
        setThread(messages);
      })
      .catch(() => alive && setThread([]));
    return () => {
      alive = false;
    };
    // Once per email opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account.id, openedKey]);

  const others = (thread ?? []).filter((e) => keyOf(e) !== openedKey);
  const earlier = others.filter((e) => e.date < message.date);
  const later = others.filter((e) => e.date >= message.date);

  const unfold = (email: ThreadEmail) => {
    const key = keyOf(email);
    setUnfolded((current) => ({ ...current, [key]: { state: 'loading' } }));
    openMessage(account, email.folder, email.uid)
      .then((full) => setUnfolded((current) => ({ ...current, [key]: { state: 'open', message: full } })))
      .catch((error: unknown) => setUnfolded((current) => ({ ...current, [key]: { state: 'problem', text: error instanceof Error ? error.message : String(error) } })));
  };
  const fold = (email: ThreadEmail) =>
    setUnfolded((current) => {
      const next = { ...current };
      delete next[keyOf(email)];
      return next;
    });

  const row = (email: ThreadEmail) => {
    const state = unfolded[keyOf(email)];
    if (state?.state === 'open') return <MessageBlock key={keyOf(email)} account={account} folder={email.folder} message={state.message} onAnswer={onAnswer} onFold={() => fold(email)} />;
    return <FoldedRow key={keyOf(email)} email={email} loading={state?.state === 'loading'} problem={state?.state === 'problem' ? state.text : undefined} onOpen={() => unfold(email)} />;
  };

  // Many earlier emails: the first and the last show, the middle ones fold behind "N more".
  const hidden = !allEarlier && earlier.length > 3 ? earlier.length - 2 : 0;

  return (
    <div className="mail-thread">
      {thread === null && <p className="mail-thread__looking">Looking for the rest of the conversation…</p>}
      {hidden > 0 ? (
        <>
          {row(earlier[0]!)}
          <button type="button" className="mail-thread__more" onClick={() => setAllEarlier(true)}>
            <ChevronDown size={13} /> {hidden} more email{hidden === 1 ? '' : 's'}
          </button>
          {row(earlier[earlier.length - 1]!)}
        </>
      ) : (
        earlier.map(row)
      )}
      <MessageBlock account={account} folder={folder} message={message} onAnswer={onAnswer} extras={extras} />
      {later.map(row)}
    </div>
  );
};
