import React, { useEffect, useState } from 'react';
import { BookUser, Check, ChevronDown, History, UserPlus } from 'lucide-react';
import type { CrmRecord } from '../../types/crm';
import type { MailAccount, MailAddress, MailMessage } from '../../lib/mail/types';
import { emailEntryOn, normalizeEmail, setActiveSpaceId, useCrmState, visibleSpaces } from '../../lib/crm/store';
import { crmPeopleFor } from '../../lib/crm/emails';
import { recordTitle } from '../../lib/crm/schema';
import { showInCrm } from '../../lib/crm/route';
import { directionOf, emailIdOf, othersOn, putOnTimelines } from '../../lib/mail/crmMail';
import { AUTOMATED_ADDRESS, personName } from '../../lib/mail/display';
import { openWorkspacePage } from '../../lib/settings';
import { usePeople } from '../../lib/people';
import { saveContact, useContacts } from '../../lib/mail/contacts';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { AddToCrmDialog } from './AddToCrmDialog';

/** Opens a record in the CRM (its space becomes the one you're in). */
export function openCrmRecord(personId: string, record: CrmRecord): void {
  setActiveSpaceId(personId, record.spaceId);
  showInCrm({ page: 'record', type: record.type, id: record.id, tab: 'emails' });
  openWorkspacePage('crm');
}

/**
 * Under an email's header: the people on it who are in the CRM (each opens
 * their record), whether this email is on their timeline, and "Add … to the
 * CRM" for the others on it: who it's from or to first, then anyone copied in.
 * Those not in Mail's contacts either can be added there in one click.
 */
export const CrmMailStrip: React.FC<{
  account: MailAccount;
  message: MailMessage;
  onOpenRecord?: (record: CrmRecord) => void;
  /** An address not to offer here (the Mail assistant's note offers them as a lead). */
  skip?: string;
}> = ({ account, message, onOpenRecord, skip }) => {
  const { me } = usePeople();
  const crm = useCrmState();
  const [adding, setAdding] = useState<MailAddress | null>(null);
  const contacts = useContacts(me.id);
  // Added to contacts from this email (said here until another email is opened).
  const [added, setAdded] = useState<MailAddress[]>([]);
  const id = emailIdOf(message);
  useEffect(() => setAdded([]), [id]);
  const others = othersOn(account, message);
  const matches = crmPeopleFor(crm, me.id, others.map((a) => a.address));
  const known = new Set(matches.map((m) => m.record.email));
  // The person the email is with (who sent it, or who it went to) comes first.
  const main = normalizeEmail((directionOf(account, message) === 'in' ? message.from : message.to[0])?.address);
  const strangers = message.listUnsubscribe
    ? []
    : others
        .filter((a) => !known.has(normalizeEmail(a.address)) && !AUTOMATED_ADDRESS.test(a.address) && normalizeEmail(a.address) !== normalizeEmail(skip))
        .sort((a, b) => Number(normalizeEmail(b.address) === main) - Number(normalizeEmail(a.address) === main));
  const inBook = new Set(contacts.map((c) => normalizeEmail(c.email)));
  const notInBook = strangers.filter((a) => !inBook.has(normalizeEmail(a.address)));
  const addToContacts = (a: MailAddress) => {
    try {
      saveContact(me.id, { name: a.name, email: a.address });
      setAdded((current) => [...current, a]);
    } catch {
      // Only a full or blocked browser storage; the button stays for another try.
    }
  };
  const onTimeline = (record: CrmRecord) => {
    const entry = emailEntryOn(crm, record.id, id);
    return entry !== undefined && !entry.email?.removed;
  };
  // Not on a timeline yet (and not taken off one on purpose).
  const notYet = matches.filter((m) => m.canEdit && !emailEntryOn(crm, m.record.id, id));
  const showSpaces = visibleSpaces(crm, me.id).length > 1;
  const open = (record: CrmRecord) => {
    onOpenRecord?.(record);
    openCrmRecord(me.id, record);
  };

  if (matches.length === 0 && strangers.length === 0) return null;

  return (
    <div className="mail-crm" role="group" aria-label="In the CRM">
      {matches.map((m) => {
        const logged = onTimeline(m.record);
        return (
          <button key={m.record.id} type="button" className="mail-crm__person" onClick={() => open(m.record)} title={`Open ${recordTitle(m.record)} in the CRM${logged ? '. This email is on their timeline.' : ''}`}>
            <span className="mail-crm__kind">{m.record.type === 'lead' ? 'Lead' : 'Contact'}</span>
            <span className="mail-crm__name">{recordTitle(m.record)}</span>
            {showSpaces && (
              <span className="mail-crm__space">
                {m.space.icon} {m.space.name}
              </span>
            )}
            {logged && <Check size={12} className="mail-crm__logged" aria-label="On their timeline" />}
          </button>
        );
      })}
      {notYet.length > 0 && (
        <button type="button" className="btn-modern-ghost mail-crm__action" onClick={() => putOnTimelines(me.id, account, message, notYet.map((m) => m.record))}>
          <History size={13} /> Put on {notYet.length === 1 ? `${recordTitle(notYet[0]!.record)}’s timeline` : 'their timelines'}
        </button>
      )}
      {strangers.length === 1 && (
        <button type="button" className="btn-modern-ghost mail-crm__action" onClick={() => setAdding(strangers[0]!)}>
          <UserPlus size={13} /> Add {personName(strangers[0])} to the CRM
        </button>
      )}
      {strangers.length > 1 && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<button type="button" className="btn-modern-ghost mail-crm__action" />}>
            <UserPlus size={13} /> Add to the CRM <ChevronDown size={12} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="mail-menu">
            {strangers.map((a) => (
              <DropdownMenuItem key={a.address} onClick={() => setAdding(a)}>
                <span className="mail-menu__label">{a.name ? `${a.name} · ${a.address}` : a.address}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {notInBook.length === 1 && (
        <button type="button" className="btn-modern-ghost mail-crm__action" onClick={() => addToContacts(notInBook[0]!)} title="Keep them in Mail’s contacts, to write to them without the CRM">
          <BookUser size={13} /> Add to contacts
        </button>
      )}
      {notInBook.length > 1 && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<button type="button" className="btn-modern-ghost mail-crm__action" />}>
            <BookUser size={13} /> Add to contacts <ChevronDown size={12} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="mail-menu">
            {notInBook.map((a) => (
              <DropdownMenuItem key={a.address} onClick={() => addToContacts(a)}>
                <span className="mail-menu__label">{a.name ? `${a.name} · ${a.address}` : a.address}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {added.length > 0 && (
        <span className="mail-crm__added" role="status">
          <Check size={12} /> {added.map((a) => personName(a)).join(', ')} {added.length === 1 ? 'is' : 'are'} in your contacts
        </span>
      )}
      <AddToCrmDialog party={adding} account={account} message={message} onClose={() => setAdding(null)} onOpen={open} />
    </div>
  );
};
