import React, { useState } from 'react';
import { Check, FolderInput, Sparkles, Star, Undo2, UserPlus } from 'lucide-react';
import type { MailAccount, MailMessage } from '../../lib/mail/types';
import { assistantReady, undoSort, useAssistantState, type LeadHint, type SortAction } from '../../lib/mail/assistant';
import { locateEmail, openMessage } from '../../lib/mail/relay';
import { crmState } from '../../lib/crm/store';
import { crmPeopleFor } from '../../lib/crm/emails';
import { formatRelative } from '../../lib/crm/format';
import { usePeople } from '../../lib/people';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { AddToCrmDialog } from './AddToCrmDialog';
import { openCrmRecord } from './CrmMailStrip';

const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

/**
 * Mail → Sorted by The Business: the possible leads the Mail assistant
 * spotted (added to the CRM only when the person chooses), and everything
 * LiferOS moved or starred on its word, each with Undo.
 */
export const SortedDialog: React.FC<{ open: boolean; onClose: () => void; account: MailAccount; crmReady: boolean; onChanged: () => void }> = ({ open, onClose, account, crmReady, onChanged }) => {
  const { me } = usePeople();
  const state = useAssistantState(me.id);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // What happened to each Undo, shown on its own row (not only at the top, out of sight).
  const [rowProblems, setRowProblems] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState<{ message: MailMessage; suggestion: LeadHint } | null>(null);

  const actions = state.actions.filter((a) => a.accountId === account.id).slice().reverse().slice(0, 150);
  const prefix = `${account.id}|`;
  const leads = Object.entries(state.verdicts)
    .filter(([key, v]) => key.startsWith(prefix) && v.lead)
    .map(([key, v]) => ({ key, messageId: key.slice(prefix.length), verdict: v }))
    .sort((a, b) => b.verdict.at.localeCompare(a.verdict.at))
    .slice(0, 30);
  const pending = state.pending.find((p) => p.accountId === account.id);
  const undoableToday = actions.filter((a) => !a.undone && !a.answered && isToday(a.at));
  const inCrm = (address?: string) => Boolean(address && crmReady && crmPeopleFor(crmState(), me.id, [address]).length);

  const undo = async (list: SortAction[]) => {
    setProblem(null);
    for (const action of list) {
      setBusy(action.id);
      setRowProblems((current) => {
        const next = { ...current };
        delete next[action.id];
        return next;
      });
      try {
        await undoSort(me.id, account, action);
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        setRowProblems((current) => ({ ...current, [action.id]: text }));
      }
    }
    setBusy(null);
    onChanged();
  };

  const addLead = async (messageId: string, suggestion: LeadHint) => {
    setProblem(null);
    setBusy(messageId);
    try {
      const where = await locateEmail(account, messageId);
      if (!where) throw new Error('That email isn’t in this mailbox any more.');
      setAdding({ message: await openMessage(account, where.folder, where.uid), suggestion });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const label = (a: SortAction) => (a.kind === 'starred' ? 'Starred: needs a reply' : `Moved to ${a.toLabel ?? a.toFolder}`);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="crm-dialog mail-sorted" style={{ maxWidth: 'min(720px, calc(100% - 2rem))' }}>
        <DialogHeader>
          <DialogTitle>Sorted by The Business</DialogTitle>
          <DialogDescription>
            {assistantReady(account)
              ? 'The Mail assistant sorts new emails in this mailbox while LiferOS is open. Anything moved here can be put back.'
              : 'The Mail assistant isn’t sorting this mailbox right now (Settings → Mail). What it did before is below.'}
          </DialogDescription>
        </DialogHeader>
        <div className="mail-sorted__scroll">
          {pending && (
            <p className="crm-banner" role="status">
              Waiting for its answer to {pending.identifier ?? 'the last batch'} ({pending.emails.length} email{pending.emails.length === 1 ? '' : 's'}).
            </p>
          )}
          {state.problems[account.id] && (
            <p className="crm-banner" data-tone="error" role="alert">
              {state.problems[account.id]}
            </p>
          )}
          {problem && (
            <p className="crm-banner" data-tone="error" role="alert">
              {problem}
            </p>
          )}

          <section aria-label="Possible leads">
            <h3 className="mail-sorted__heading">
              <Sparkles size={13} aria-hidden="true" /> Possible leads
            </h3>
            {leads.length === 0 ? (
              <p className="mail-empty mail-sorted__empty">None yet. When someone new seems interested in what you offer, they’re listed here.</p>
            ) : (
              <ul className="mail-sorted__list">
                {leads.map(({ key, messageId, verdict }) => {
                  const added = inCrm(verdict.fromAddress);
                  const name = [verdict.lead!.firstName, verdict.lead!.lastName].filter(Boolean).join(' ') || verdict.from || 'Someone';
                  return (
                    <li key={key} className="mail-sorted__row">
                      <div className="mail-sorted__what">
                        <span>
                          <strong>{name}</strong>
                          {verdict.lead!.company ? ` · ${verdict.lead!.company}` : ''}
                        </span>
                        <span className="mail-sorted__why">{verdict.lead!.why}</span>
                        {verdict.subject && <span className="mail-sorted__subject">“{verdict.subject}”</span>}
                      </div>
                      {added ? (
                        <span className="mail-sorted__done">
                          <Check size={13} /> In the CRM
                        </span>
                      ) : (
                        <button type="button" className="btn-modern-ghost mail-crm__action" disabled={busy !== null} onClick={() => void addLead(messageId, verdict.lead!)}>
                          <UserPlus size={13} /> {busy === messageId ? 'Opening…' : 'Add as a lead'}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-label="What it did">
            <h3 className="mail-sorted__heading">
              <FolderInput size={13} aria-hidden="true" /> What it did
              {undoableToday.length > 1 && (
                <button type="button" className="btn-modern-ghost mail-sorted__all" disabled={busy !== null} onClick={() => void undo(undoableToday)}>
                  <Undo2 size={13} /> Undo all from today
                </button>
              )}
            </h3>
            {actions.length === 0 ? (
              <p className="mail-empty mail-sorted__empty">Nothing moved yet. What it may move is up to you, in Settings → Mail.</p>
            ) : (
              <ul className="mail-sorted__list">
                {actions.map((a) => (
                  <li key={a.id} className="mail-sorted__row" data-undone={a.undone || a.answered ? '' : undefined}>
                    <span className="mail-sorted__icon" aria-hidden="true">
                      {a.kind === 'starred' ? <Star size={13} /> : <FolderInput size={13} />}
                    </span>
                    <div className="mail-sorted__what">
                      <strong>{label(a)}</strong>
                      <span className="mail-sorted__subject">
                        “{a.subject || '(no subject)'}” · {a.from} · {formatRelative(a.at)}
                      </span>
                      {rowProblems[a.id] && (
                        <span className="mail-sorted__problem" role="alert">
                          {rowProblems[a.id]}
                        </span>
                      )}
                    </div>
                    {a.answered ? (
                      <span className="mail-sorted__done">
                        <Check size={13} /> Answered, star removed
                      </span>
                    ) : a.undone ? (
                      <span className="mail-sorted__done">
                        <Check size={13} /> {a.kind === 'starred' ? 'Star removed' : 'Back in the Inbox'}
                      </span>
                    ) : (
                      <button type="button" className="btn-modern-ghost mail-crm__action" disabled={busy !== null} onClick={() => void undo([a])}>
                        <Undo2 size={13} /> {busy === a.id ? 'Undoing…' : 'Undo'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        {adding && (
          <AddToCrmDialog
            party={adding.message.from}
            suggestion={adding.suggestion}
            account={account}
            message={adding.message}
            onClose={() => setAdding(null)}
            onOpen={(record) => {
              onClose();
              openCrmRecord(me.id, record);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
};
