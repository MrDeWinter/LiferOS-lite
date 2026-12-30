import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Clock, FileText, Paperclip, PenLine, X } from 'lucide-react';
import { queueEmail } from '../../lib/mail/outbox';
import { useMailPrefs } from '../../lib/mail/prefs';
import { snoozeChoices, whenWords } from './EmailMenus';
import { CrmDialog, FormField, TextInput } from '../crm/forms';
import type { MailAccount, MailAddress, OutgoingFile, OutgoingMail } from '../../lib/mail/types';
import type { EmailTemplate } from '../../types/crm';
import type { ComposeRequest } from '../../lib/mail/compose';
import { addressLine, bytesToBase64, fileSize, htmlToText, parseAddresses, personName, quotedOriginal, replyStart, signatureHtml } from '../../lib/mail/display';
import { fetchMailFile, sendMail } from '../../lib/mail/relay';
import { logSentEmail } from '../../lib/mail/crmMail';
import { answeredEmail } from '../../lib/mail/assistant';
import { crmState, useCrmValue } from '../../lib/crm/store';
import { fillTemplate, templatesFor, templateValuesFor } from '../../lib/crm/emails';
import { usePeople } from '../../lib/people';
import { confirmAction } from '../../lib/confirm';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { MailEditorView, useMailEditor } from './MailEditor';
import { AddressInput } from './AddressInput';
import { noteWritten } from '../../lib/mail/contacts';
import { isWebEdition } from '../../lib/edition';
import '../files/files.css';

export type { ComposeRequest } from '../../lib/mail/compose';

/**
 * Files on one email, in all (the relay holds the same limit). On the website the email goes through a Netlify
 * function, which takes about 6 MB a request, and files travel base64-encoded (a third bigger): 4 MB there.
 */
export const MAX_MAIL_FILES_BYTES = (isWebEdition ? 4 : 10) * 1024 * 1024;

/** Who a reply goes to (and copies), and the subject, from the email being answered. */
function startFrom(request: ComposeRequest, me: string): { to: MailAddress[]; cc: MailAddress[]; subject: string } {
  const original = request.original;
  if (!original || request.kind === 'new') return { to: request.to ?? [], cc: [], subject: request.subject ?? '' };
  return replyStart(original, request.kind, me);
}

const readAsBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** A template's blank still in the text ("[First name]", in any case). */
const stillHas = (text: string, label: string) => text.toLowerCase().includes(`[${label.toLowerCase()}]`);

/** The signature a mailbox puts under a new email or an answer (its own choice for each, or its one signature). */
export function signatureFor(account: MailAccount, answering: boolean): string {
  const pick = answering ? account.signatureForReplies : account.signatureForNew;
  if (pick === undefined) return account.signature;
  if (pick === '') return '';
  return account.signatures?.find((s) => s.id === pick)?.text ?? account.signature;
}

export const ComposeDialog: React.FC<{
  account: MailAccount;
  /** More than one: the person picks which mailbox it's sent from. */
  accounts?: MailAccount[];
  onChangeAccount?: (id: string) => void;
  request: ComposeRequest | null;
  folder: string;
  sentFolder: string | null;
  onClose: () => void;
  onSent: (summary: string) => void;
}> = ({ account, accounts, onChangeAccount, request, folder, sentFolder, onClose, onSent }) => {
  const { me } = usePeople();
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [showCopies, setShowCopies] = useState(false);
  const [subject, setSubject] = useState('');
  const [files, setFiles] = useState<OutgoingFile[]>([]);
  const [includeOriginal, setIncludeOriginal] = useState(true);
  const [busy, setBusy] = useState<null | 'files' | 'sending'>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Blanks a template left that nothing in the CRM could fill in.
  const [blanks, setBlanks] = useState<string[]>([]);
  // Schedule send: when it goes (null: now, after the Undo seconds).
  const [sendAt, setSendAt] = useState<Date | null>(null);
  const [picking, setPicking] = useState(false);
  const [pickAt, setPickAt] = useState('');
  const prefs = useMailPrefs(me.id);
  const fileInput = useRef<HTMLInputElement>(null);
  const startHtml = useRef('');
  // Changing the mailbox it's sent from keeps what's written.
  const accountRef = useRef(account);
  accountRef.current = account;

  const editor = useMailEditor();

  // A new request: fill in who it's to, the subject, the signature and (forwarding) the original's files.
  useEffect(() => {
    if (!request) return;
    const from = accountRef.current;
    const start = startFrom(request, from.email);
    setTo(addressLine(start.to));
    setCc(addressLine(start.cc));
    setBcc('');
    setShowCopies(start.cc.length > 0);
    setSubject(start.subject);
    setFiles([]);
    setIncludeOriginal(true);
    setProblem(null);
    setBlanks([]);
    setSendAt(null);
    const answeringNow = request.kind === 'reply' || request.kind === 'replyAll' || Boolean(request.inReplyTo);
    startHtml.current = signatureHtml(signatureFor(from, answeringNow));
    const draft = request.draft;
    // Opened with something already written: Undo send, a scheduled email being changed, The Company's draft.
    if (draft) {
      if (draft.to !== undefined) setTo(draft.to);
      if (draft.cc !== undefined) setCc(draft.cc);
      if (draft.bcc !== undefined) setBcc(draft.bcc);
      if (draft.cc || draft.bcc) setShowCopies(true);
      if (draft.subject !== undefined) setSubject(draft.subject);
      if (draft.files) setFiles(draft.files);
      if (draft.includeOriginal !== undefined) setIncludeOriginal(draft.includeOriginal);
      if (draft.sendAt) setSendAt(new Date(draft.sendAt));
      // A draft from The Company is the words; the signature goes under them as usual.
      editor?.commands.setContent(draft.html !== undefined ? (draft.outboxId || draft.to !== undefined ? draft.html : `${draft.html}${startHtml.current}`) : startHtml.current);
    } else editor?.commands.setContent(startHtml.current);
    editor?.commands.focus('start');
    const original = request.original;
    const inFolder = request.folder ?? folder;
    if (request.kind === 'forward' && original?.files.length && !draft?.files) {
      const total = original.files.reduce((sum, f) => sum + f.size, 0);
      if (total > MAX_MAIL_FILES_BYTES) {
        setProblem(`The original’s files are ${fileSize(total)} together, more than the ${fileSize(MAX_MAIL_FILES_BYTES)} an email can carry from LiferOS, so they aren’t included.`);
        return;
      }
      setBusy('files');
      Promise.all(
        original.files.map(async (f) => {
          const got = await fetchMailFile(from, inFolder, original.uid, f);
          return { name: got.name, type: got.type, size: got.bytes.length, data: bytesToBase64(got.bytes) };
        }),
      )
        .then(setFiles)
        .catch((error: unknown) => setProblem(`The original’s files couldn’t be added: ${error instanceof Error ? error.message : String(error)}`))
        .finally(() => setBusy(null));
    }
    // A new request starts afresh; the mailbox changing mid-way doesn't.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, editor]);

  // Templates come from the CRM spaces this person can see (the record's own space first).
  const spaces = useCrmValue((s) => (s.status === 'ready' ? s.spaces : null));
  const recordSpaceId = request?.recordId ? crmState().records.find((r) => r.id === request.recordId)?.spaceId : undefined;
  const templateGroups = useMemo(() => (spaces ? templatesFor(crmState(), me.id, recordSpaceId) : []), [spaces, me.id, recordSpaceId]);

  const html = editor?.getHTML() ?? '';
  const leftBlanks = blanks.filter((label) => stillHas(`${subject}\n${html}`, label));
  const answering = Boolean(request && (request.kind === 'reply' || request.kind === 'replyAll' || request.inReplyTo));

  const changed = () => Boolean(to.trim() && request?.kind === 'new' && to !== addressLine(request.to ?? [])) || subject !== startFrom(request ?? { kind: 'new' }, account.email).subject || html !== startHtml.current || files.length > 0;

  const close = async () => {
    if (busy === 'sending') return;
    if (changed() && !(await confirmAction({ title: 'Discard this email?', description: 'What you wrote isn’t saved anywhere.', confirmLabel: 'Discard' }))) return;
    onClose();
  };

  const applyTemplate = async (template: Pick<EmailTemplate, 'name' | 'subject' | 'html'>) => {
    if (!editor || !request) return;
    if (html !== startHtml.current && !(await confirmAction({ title: 'Replace what you wrote?', description: `The template “${template.name}” takes the place of the email’s text${template.subject && !answering ? ' and subject' : ''}.`, confirmLabel: 'Use Template' }))) return;
    const s = crmState();
    const record = request.recordId ? s.records.find((r) => r.id === request.recordId) : undefined;
    const filled = fillTemplate(template, templateValuesFor(s, me.id, account.name || me.name, record, parseAddresses(to).valid[0]?.address));
    // Answering keeps "Re: …", so the reply stays in its conversation.
    if (filled.subject.trim() && !answering) setSubject(filled.subject);
    editor.commands.setContent(`${filled.html}${signatureHtml(signatureFor(account, answering))}`);
    editor.commands.focus('end');
    setBlanks(filled.missing);
  };

  /** Another of the mailbox's signatures in place of the one under what's written. */
  const useSignature = (text: string) => {
    if (!editor) return;
    const now = editor.getHTML();
    const marker = now.lastIndexOf('<p>-- <br>');
    const body = marker >= 0 ? now.slice(0, marker) : now;
    editor.commands.setContent(`${body}${signatureHtml(text)}`);
  };

  const addFiles = async (list: FileList | null) => {
    const chosen = list ? Array.from(list) : [];
    if (!chosen.length) return;
    setProblem(null);
    let total = files.reduce((sum, f) => sum + f.size, 0);
    const added: OutgoingFile[] = [];
    for (const file of chosen) {
      if (total + file.size > MAX_MAIL_FILES_BYTES) {
        setProblem(`Files can be ${fileSize(MAX_MAIL_FILES_BYTES)} in all on one email, so “${file.name}” (${fileSize(file.size)}) didn’t fit. For bigger files, share a link instead.`);
        continue;
      }
      added.push({ name: file.name, type: file.type || 'application/octet-stream', size: file.size, data: await readAsBase64(file) });
      total += file.size;
    }
    setFiles((current) => [...current, ...added]);
    if (fileInput.current) fileInput.current.value = '';
  };

  const send = async () => {
    if (!editor || !request) return;
    const recipients = { to: parseAddresses(to), cc: parseAddresses(cc), bcc: parseAddresses(bcc) };
    const invalid = [...recipients.to.invalid, ...recipients.cc.invalid, ...recipients.bcc.invalid];
    if (invalid.length) return setProblem(`These aren’t email addresses: ${invalid.join(', ')}.`);
    if (!recipients.to.valid.length) return setProblem('Who is it to? Add at least one address.');
    if (
      leftBlanks.length &&
      !(await confirmAction({
        title: 'Send it with blanks?',
        description: `The email still says ${leftBlanks.map((l) => `[${l}]`).join(', ')}. Fill in what should go there, or send it as it is.`,
        confirmLabel: 'Send Anyway',
      }))
    )
      return;
    const original = request.original;
    const quoting = original && request.kind !== 'new' && includeOriginal;
    const written = editor.getHTML();
    const fullHtml = `${written}${quoting ? quotedOriginal(original, request.kind === 'forward' ? 'forward' : 'reply') : ''}`;
    setBusy('sending');
    setProblem(null);
    try {
      const replying = original && (request.kind === 'reply' || request.kind === 'replyAll');
      const mail: OutgoingMail = {
        to: recipients.to.valid,
        cc: recipients.cc.valid,
        bcc: recipients.bcc.valid,
        subject: subject.trim(),
        html: fullHtml,
        text: htmlToText(fullHtml),
        inReplyTo: replying ? original.messageId : request.inReplyTo,
        references: replying ? [...original.references, ...(original.messageId ? [original.messageId] : [])] : request.references,
        files,
        answeredUid: replying ? original.uid : undefined,
        answeredFolder: replying ? (request.folder ?? folder) : undefined,
        ...(request.icalEvent ? { icalEvent: request.icalEvent } : {}),
      };
      const answeringId = replying ? original.messageId : request.inReplyTo;
      const undoSeconds = prefs.inbox.undoSeconds;
      // Scheduled, or held a few seconds for Undo: it waits in the outbox, which sends it (once) at its time.
      if (sendAt || undoSeconds > 0) {
        const goesAt = sendAt ?? new Date(Date.now() + undoSeconds * 1000);
        await queueEmail({
          personId: me.id,
          accountId: account.id,
          kind: sendAt ? 'scheduled' : 'undo',
          mail,
          sentFolder,
          text: htmlToText(written),
          recordId: request.recordId,
          answering: answeringId ? { messageId: answeringId, folder: replying ? (request.folder ?? folder) : undefined, uid: replying ? original.uid : undefined } : undefined,
          sendAt: goesAt.toISOString(),
          draft: { to, cc, bcc, subject, html: written, files, includeOriginal, kind: request.kind, original: request.original, folder: request.folder ?? folder, inReplyTo: request.inReplyTo, references: request.references },
        });
        onSent(sendAt ? `Scheduled: it goes ${whenWords(goesAt)}. Change it in Scheduled.` : `Sending to ${recipients.to.valid.map((a) => personName(a)).join(', ')}…`);
        onClose();
        return;
      }
      const result = await sendMail(account, mail, sentFolder ?? undefined);
      noteWritten(me.id, [...mail.to, ...mail.cc, ...mail.bcc].map((a) => a.address));
      // Answered: a "needs a reply" star from the Mail assistant comes off.
      if (replying || request.inReplyTo) {
        await answeredEmail(me.id, account, replying ? original.messageId : request.inReplyTo, replying ? { folder: request.folder ?? folder, uid: original.uid } : undefined);
      }
      // On the CRM timelines of the record it was written from and the CRM people it went to.
      const logged = logSentEmail(me.id, account, { mail, text: htmlToText(written), messageId: result.messageId, date: new Date().toISOString() }, request.recordId);
      const where = logged === 1 ? ' It’s on the CRM timeline.' : logged > 1 ? ` It’s on ${logged} CRM timelines.` : '';
      onSent(`Sent to ${recipients.to.valid.map((a) => personName(a)).join(', ')}.${where}`);
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const title = !request ? '' : request.kind === 'forward' ? 'Forward' : request.kind === 'new' ? (request.inReplyTo ? 'Reply' : 'New email') : request.kind === 'replyAll' ? 'Reply to all' : 'Reply';

  const signatures = [{ id: '__main', name: 'My signature', text: account.signature }, ...(account.signatures ?? [])].filter((s) => (s.text ?? '').trim());
  const templateMenu = (
    <>
    {signatures.length > 1 && (
      <DropdownMenu>
        <DropdownMenuTrigger render={<button type="button" className="mail-editor__button" title="Another signature" />}>
          <PenLine size={14} /> Signature <ChevronDown size={12} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="mail-menu">
          {signatures.map((s) => (
            <DropdownMenuItem key={s.id} onClick={() => useSignature(s.text)}>
              <span className="mail-menu__label">{s.name}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onClick={() => useSignature('')}>
            <span className="mail-menu__label">No signature</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )}
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" className="mail-editor__button mail-editor__templates" title="Start from a template" />}>
        <FileText size={14} /> Templates <ChevronDown size={12} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="mail-menu">
        {prefs.templates.length > 0 && (
          <DropdownMenuGroup>
            <DropdownMenuLabel>My templates</DropdownMenuLabel>
            {prefs.templates.map((t) => (
              <DropdownMenuItem key={t.id} onClick={() => void applyTemplate(t)}>
                <span className="mail-menu__label">{t.name}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        )}
        {templateGroups.length === 0 && prefs.templates.length === 0 && <p className="crm-menu-hint">No templates yet. Make your own in Settings → Mail, or the CRM’s under Email templates.</p>}
        {(spaces ? templateGroups : []).map(({ space, templates }) => (
          <DropdownMenuGroup key={space.id}>
            {templateGroups.length > 1 && (
              <DropdownMenuLabel>
                {space.icon} {space.name}
              </DropdownMenuLabel>
            )}
            {templates.map((t) => (
              <DropdownMenuItem key={t.id} onClick={() => void applyTemplate(t)}>
                <span className="mail-menu__label">{t.name}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
    </>
  );

  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && void close()}>
      <DialogContent className="crm-dialog mail-compose" style={{ maxWidth: 'min(760px, calc(100% - 2rem))' }} showCloseButton={false}>
        {/* Not a form: a stray Enter in a field must never send the email. Only Send sends. */}
        <div style={{ display: 'contents' }}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <div className="mail-compose__fields">
            <div className="mail-compose__row">
              <span className="mail-compose__label">From</span>
              {accounts && accounts.length > 1 && onChangeAccount ? (
                <select className="mail-compose__input mail-compose__from-choice" value={account.id} onChange={(e) => onChangeAccount(e.target.value)} aria-label="Send from">
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name ? `${a.name} <${a.email}>` : a.email}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="mail-compose__from">{account.name ? `${account.name} <${account.email}>` : account.email}</span>
              )}
            </div>
            <label className="mail-compose__row">
              <span className="mail-compose__label">To</span>
              <AddressInput personId={me.id} value={to} onChange={setTo} placeholder="Name or address" />
              {!showCopies && (
                <button type="button" className="mail-compose__toggle" onClick={() => setShowCopies(true)}>
                  Cc/Bcc
                </button>
              )}
            </label>
            {showCopies && (
              <>
                <label className="mail-compose__row">
                  <span className="mail-compose__label">Cc</span>
                  <AddressInput personId={me.id} value={cc} onChange={setCc} />
                </label>
                <label className="mail-compose__row">
                  <span className="mail-compose__label">Bcc</span>
                  <AddressInput personId={me.id} value={bcc} onChange={setBcc} />
                </label>
              </>
            )}
            <label className="mail-compose__row">
              <span className="mail-compose__label">Subject</span>
              <input className="mail-compose__input" value={subject} onChange={(e) => setSubject(e.target.value)} />
            </label>
          </div>

          <MailEditorView editor={editor} extra={templateMenu} />

          {leftBlanks.length > 0 && (
            <p className="crm-banner mail-compose__blanks" role="status">
              Fill in {leftBlanks.map((l) => `[${l}]`).join(', ')}: nothing in the CRM says what goes there for this email.
            </p>
          )}

          {request?.original && request.kind !== 'new' && (
            <label className="mail-compose__original">
              <input type="checkbox" checked={includeOriginal} onChange={(e) => setIncludeOriginal(e.target.checked)} />
              Include {personName(request.original.from)}’s email below yours
            </label>
          )}

          {(files.length > 0 || busy === 'files') && (
            <div className="file-list" aria-label="Attached files">
              {busy === 'files' && <span className="mail-empty">Adding the original’s files…</span>}
              {files.map((f, i) => (
                <span key={`${f.name}-${i}`} className="file-chip">
                  <Paperclip size={13} />
                  <span className="file-chip__name">{f.name}</span>
                  <span className="file-chip__size">{fileSize(f.size)}</span>
                  <button type="button" className="file-chip__remove" aria-label={`Remove “${f.name}”`} onClick={() => setFiles((current) => current.filter((_, j) => j !== i))}>
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}

          {problem && (
            <p className="crm-banner" data-tone="error" role="alert">
              {problem}
            </p>
          )}

          <DialogFooter>
            <input ref={fileInput} type="file" multiple hidden onChange={(e) => void addFiles(e.target.files)} />
            <button type="button" className="btn-modern-ghost mail-compose__attach" onClick={() => fileInput.current?.click()} disabled={busy !== null}>
              <Paperclip size={14} /> Attach files
            </button>
            <button type="button" className="btn-modern-secondary" onClick={() => void close()} disabled={busy === 'sending'}>
              Discard
            </button>
            <span className="mail-send">
              <button type="button" className="btn-modern-primary mail-send__main" onClick={() => void send()} disabled={busy !== null || !editor}>
                {busy === 'sending' ? 'Sending…' : sendAt ? `Send ${whenWords(sendAt)}` : 'Send'}
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger render={<button type="button" className="btn-modern-primary mail-send__more" aria-label="Send later" title="Send later" disabled={busy !== null} />}>
                  <ChevronDown size={14} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="mail-menu">
                  <DropdownMenuGroup><DropdownMenuLabel>Send later</DropdownMenuLabel></DropdownMenuGroup>
                  {snoozeChoices().map((c) => (
                    <DropdownMenuItem key={c.id} onClick={() => setSendAt(c.at)}>
                      <Clock size={14} /> <span className="mail-menu__label">{c.label}</span>
                      <span className="mail-menu__hint">{whenWords(c.at)}</span>
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuItem onClick={() => setPicking(true)}>
                    <Clock size={14} /> Pick a time…
                  </DropdownMenuItem>
                  {sendAt && (
                    <DropdownMenuItem onClick={() => setSendAt(null)}>
                      <X size={14} /> Send it now instead
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </span>
          </DialogFooter>
        </div>
        <CrmDialog
          open={picking}
          onOpenChange={setPicking}
          title="Send it at…"
          description="It waits in Scheduled and goes at this time while LiferOS is open (the desktop app keeps going in the tray)."
          width={400}
          onSubmit={() => {
            const at = new Date(pickAt);
            if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) return;
            setSendAt(at);
            setPicking(false);
          }}
          footer={
            <>
              <button type="button" className="btn-modern-secondary" onClick={() => setPicking(false)}>
                Cancel
              </button>
              <button type="submit" className="btn-modern-primary" disabled={!pickAt}>
                Schedule
              </button>
            </>
          }
        >
          <FormField label="Day and time" wide>
            <TextInput type="datetime-local" value={pickAt} onChange={(e) => setPickAt(e.target.value)} autoFocus />
          </FormField>
        </CrmDialog>
      </DialogContent>
    </Dialog>
  );
};
