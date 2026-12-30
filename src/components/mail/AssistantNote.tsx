import React, { useState } from 'react';
import { Sparkles, UserPlus } from 'lucide-react';
import type { MailAccount, MailMessage, MailSummary } from '../../lib/mail/types';
import { useAssistantState, verdictBy, verdictFor, type Verdict } from '../../lib/mail/assistant';
import { crmState } from '../../lib/crm/store';
import { crmPeopleFor } from '../../lib/crm/emails';
import { usePeople } from '../../lib/people';
import { AddToCrmDialog } from './AddToCrmDialog';
import { openCrmRecord } from './CrmMailStrip';

/** How a sorted email is labelled, in Mail's list and on the email. Once answered, it doesn't need a reply any more. */
export function verdictLabel(verdict: Verdict, answered = false): string {
  if (verdict.lead) return 'Possible lead';
  switch (verdict.category) {
    case 'needs-reply':
      return answered ? 'Answered' : 'Needs a reply';
    case 'newsletter':
      return 'Newsletter';
    case 'notification':
      return 'Notification';
    case 'spam':
      return 'Looks like spam';
    default:
      return 'Sorted';
  }
}

/** What the Mail assistant said about this email, if it sorted it. */
export function useVerdict(account: MailAccount, email: Pick<MailSummary, 'messageId' | 'date' | 'from' | 'subject'> | null): Verdict | undefined {
  const { me } = usePeople();
  const state = useAssistantState(me.id);
  return email ? verdictFor(state, account.id, email) : undefined;
}

/**
 * On an email the Mail assistant sorted: what it made of it and why, and for a
 * possible lead, "Add as a lead" (prefilled with the names and company it
 * read). Nothing goes into the CRM unless the person adds it.
 */
export const AssistantNote: React.FC<{ account: MailAccount; message: MailMessage; verdict: Verdict; crmReady: boolean }> = ({ account, message, verdict, crmReady }) => {
  const { me } = usePeople();
  const [adding, setAdding] = useState(false);
  const known = crmReady && message.from ? crmPeopleFor(crmState(), me.id, [message.from.address]).length > 0 : true;
  return (
    <div className="mail-assistant-note" data-kind={verdict.lead ? 'lead' : verdict.category} role="note" aria-label="The Mail assistant">
      <Sparkles size={13} className="mail-assistant-note__icon" aria-hidden="true" />
      <span className="mail-assistant-note__text">
        <strong>{verdictLabel(verdict, message.answered)}</strong> · {verdict.lead?.why ?? verdict.reason}
        <span className="mail-assistant-note__who"> ({verdictBy(verdict)})</span>
      </span>
      {verdict.lead && !known && message.from && (
        <button type="button" className="btn-modern-ghost mail-crm__action" onClick={() => setAdding(true)}>
          <UserPlus size={13} /> Add as a lead
        </button>
      )}
      <AddToCrmDialog party={adding ? message.from : null} suggestion={verdict.lead} account={account} message={message} onClose={() => setAdding(false)} onOpen={(record) => openCrmRecord(me.id, record)} />
    </div>
  );
};
