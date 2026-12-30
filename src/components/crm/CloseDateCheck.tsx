import React, { useState } from 'react';
import { AlertTriangle, CalendarClock, Trophy } from 'lucide-react';
import type { CrmRecord, Deal, PersonId } from '../../types/crm';
import { closeDatePassed, dealsToCheck, localToday } from '../../lib/crm/closeDates';
import { recordsInSpace, updateRecord, useCrmState } from '../../lib/crm/store';
import { recordTitle } from '../../lib/crm/schema';
import { formatDay, formatMoney, formatRelative } from '../../lib/crm/format';
import { CrmDialog } from './forms';
import { LostReasonDialog } from './dialogs';
import { useCrm } from './CrmContext';

/**
 * "Did this deal close?" When an open deal's expected close date has passed,
 * LiferOS asks rather than guessing: mark it won, mark it lost (with a
 * reason), or give it a new date. Shown on the deal itself and, for every
 * such deal at once, from the Deals list and the dashboard.
 */

function useCloseActions() {
  const { personId, people, space } = useCrm();
  const won = space.statuses.deal.find((s) => s.outcome === 'won');
  const lost = space.statuses.deal.find((s) => s.outcome === 'lost');
  return {
    canWin: Boolean(won),
    canLose: Boolean(lost),
    markWon: (deal: Deal) => won && updateRecord(personId, deal.id, { status: won.id } as Partial<CrmRecord>, people),
    markLost: (deal: Deal, reason: string, note: string) =>
      lost && updateRecord(personId, deal.id, { status: lost.id, lostReason: reason, lostNote: note || undefined } as Partial<CrmRecord>, people),
    moveDate: (deal: Deal, date: string) => updateRecord(personId, deal.id, { expectedCloseDate: date } as Partial<CrmRecord>, people),
  };
}

/** The three answers. No <form> here: this also sits inside a dialog's form. */
function CloseDateActions({ deal, onLost }: { deal: Deal; onLost: (deal: Deal) => void }) {
  const actions = useCloseActions();
  const [moving, setMoving] = useState(false);
  const [date, setDate] = useState('');
  const today = localToday();
  const saveDate = () => {
    if (date && date >= today) {
      actions.moveDate(deal, date);
      setMoving(false);
    }
  };

  if (moving) {
    return (
      <div className="crm-closecheck__actions">
        <input
          type="date"
          className="crm-input crm-closecheck__date"
          min={today}
          value={date}
          autoFocus
          onChange={(e) => setDate(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              saveDate();
            }
            if (e.key === 'Escape') setMoving(false);
          }}
          aria-label={`New expected close date for ${recordTitle(deal)}`}
        />
        <button type="button" className="btn-modern-primary" onClick={saveDate} disabled={!date || date < today}>
          Save date
        </button>
        <button type="button" className="btn-modern-ghost" onClick={() => setMoving(false)}>
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div className="crm-closecheck__actions">
      {actions.canWin && (
        <button type="button" className="btn-modern-secondary" onClick={() => actions.markWon(deal)}>
          <Trophy size={13} /> Won
        </button>
      )}
      {actions.canLose && (
        <button type="button" className="btn-modern-secondary" onClick={() => onLost(deal)}>
          Lost…
        </button>
      )}
      <button
        type="button"
        className="btn-modern-ghost"
        onClick={() => {
          setDate('');
          setMoving(true);
        }}
      >
        <CalendarClock size={13} /> Still open, new date
      </button>
    </div>
  );
}

const expectedText = (deal: Deal) => {
  const day = deal.expectedCloseDate?.slice(0, 10);
  return day ? `${formatDay(day)} (${formatRelative(`${day}T12:00:00`)})` : '';
};

/** On a deal's own page, above its tabs. */
export const CloseDateBanner: React.FC<{ deal: Deal }> = ({ deal }) => {
  const { space, canEdit } = useCrm();
  const actions = useCloseActions();
  const [losing, setLosing] = useState(false);
  if (!closeDatePassed(deal, space)) return null;
  return (
    <div className="crm-closecheck" role="status">
      <AlertTriangle size={15} className="crm-closecheck__icon" aria-hidden="true" />
      <div className="crm-closecheck__text">
        <strong>Did this deal close?</strong>
        <span>
          It was expected to close {expectedText(deal)}.{' '}
          {canEdit ? 'Mark it won or lost, or give it a new date.' : 'Someone who can edit this space can mark it won or lost, or move the date.'}
        </span>
      </div>
      {canEdit && <CloseDateActions deal={deal} onLost={() => setLosing(true)} />}
      <LostReasonDialog
        open={losing}
        record={deal}
        onCancel={() => setLosing(false)}
        onConfirm={(reason, note) => {
          actions.markLost(deal, reason, note);
          setLosing(false);
        }}
      />
    </div>
  );
};

/** The deals in this space waiting for an answer (optionally only one person's: owned or assigned). */
export function useDealsToCheck(onlyFor?: PersonId): Deal[] {
  const { personId, space } = useCrm();
  const crm = useCrmState();
  const deals = dealsToCheck(recordsInSpace(crm, personId, space.id, 'deal'), space);
  return onlyFor ? deals.filter((d) => d.ownerId === onlyFor || d.assignedTo.includes(onlyFor)) : deals;
}

/** Every deal past its expected close date, answered one by one. */
export const CloseDateReview: React.FC<{ open: boolean; onOpenChange: (open: boolean) => void; onlyFor?: PersonId }> = ({ open, onOpenChange, onlyFor }) => {
  const { navigate, ctx, canEdit } = useCrm();
  const actions = useCloseActions();
  const deals = useDealsToCheck(onlyFor);
  const [losing, setLosing] = useState<Deal | null>(null);

  return (
    <>
      <CrmDialog
        open={open}
        onOpenChange={onOpenChange}
        title="Deals past their expected close date"
        description={
          canEdit
            ? 'Did these close? Mark each one won or lost, or give it a new date. Until then they’re left out of “Expected to close”.'
            : 'These open deals have passed their expected close date. Someone who can edit this space can update them.'
        }
        width={760}
        footer={
          <button type="button" className="btn-modern-primary" onClick={() => onOpenChange(false)}>
            Done
          </button>
        }
      >
        <div className="crm-closecheck__review">
          {deals.length === 0 ? (
            <p className="crm-empty-inline">All caught up: every open deal’s expected close date is still ahead.</p>
          ) : (
            <ul className="crm-closecheck__list">
              {deals.map((deal) => {
                const org = deal.organizationId ? ctx.lookup.get(deal.organizationId) : undefined;
                return (
                  <li key={deal.id} className="crm-closecheck__row">
                    <button
                      type="button"
                      className="crm-closecheck__deal"
                      onClick={() => {
                        onOpenChange(false);
                        navigate({ page: 'record', type: 'deal', id: deal.id });
                      }}
                    >
                      <span className="crm-closecheck__name">{recordTitle(deal)}</span>
                      <span className="crm-closecheck__meta">
                        {[org ? recordTitle(org) : undefined, deal.value ? formatMoney(deal.value) : undefined, `expected ${expectedText(deal)}`].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                    {canEdit && <CloseDateActions deal={deal} onLost={setLosing} />}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </CrmDialog>
      <LostReasonDialog
        open={losing !== null}
        record={losing}
        onCancel={() => setLosing(null)}
        onConfirm={(reason, note) => {
          if (losing) actions.markLost(losing, reason, note);
          setLosing(null);
        }}
      />
    </>
  );
};
