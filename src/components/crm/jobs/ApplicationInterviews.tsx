import React, { useEffect, useState } from 'react';
import { CalendarClock, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Application, InterviewKind, InterviewOutcome, InterviewRound } from '../../../types/crm';
import { deleteInterview, newId, saveInterview } from '../../../lib/crm/store';
import { recordTitle } from '../../../lib/crm/schema';
import { confirmAction } from '../../../lib/confirm';
import { CrmDialog, DialogButtons, FormField, SelectInput, TextArea, TextInput } from '../forms';
import { useCrm } from '../CrmContext';
import { ChatMarkdown } from '../../chat/ChatMarkdown';
import './jobs.css';
import { dateLocale } from '../../../lib/region';

/**
 * An application's interview rounds: when, with whom, what to prepare, and
 * how it went. Rounds with a date become reminder tasks. (The Career coach
 * adds interview practice and prep plans on top of this.)
 */

export const INTERVIEW_KINDS: { value: InterviewKind; label: string }[] = [
  { value: 'call', label: 'Phone call' },
  { value: 'video', label: 'Video call' },
  { value: 'onsite', label: 'On site' },
  { value: 'assignment', label: 'Assignment' },
  { value: 'final', label: 'Final round' },
  { value: 'other', label: 'Other' },
];

export const INTERVIEW_OUTCOMES: { value: InterviewOutcome; label: string }[] = [
  { value: 'upcoming', label: 'Still to come' },
  { value: 'waiting', label: 'Done, waiting to hear' },
  { value: 'passed', label: 'Went through' },
  { value: 'not-passed', label: 'Didn’t go through' },
];

const PREP_TEMPLATE = `What they do, and why it matters to me:

Stories to tell (a result, what I did, what came of it):
-
-

Questions to ask them:
- What does a great first three months look like?
- How is success in this role measured?
- What would I be working on in the first weeks?
`;

const whenText = (at?: string) =>
  at ? new Date(at).toLocaleString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'No date yet';

export const ApplicationInterviews: React.FC<{ application: Application }> = ({ application }) => {
  const { personId, people, ctx, canEdit } = useCrm();
  const [editing, setEditing] = useState<InterviewRound | null>(null);
  const rounds = [...(application.interviews ?? [])].sort((a, b) => (a.at ?? '9').localeCompare(b.at ?? '9'));
  const nameOf = (id: string) => {
    const r = ctx.lookup.get(id);
    return r ? recordTitle(r) : undefined;
  };

  const remove = async (round: InterviewRound) => {
    const kind = INTERVIEW_KINDS.find((k) => k.value === round.kind)?.label ?? 'interview';
    if (await confirmAction({ title: `Delete this ${kind.toLowerCase()}?`, description: 'Its notes and its reminder task are deleted too.', confirmLabel: 'Delete Interview' })) {
      deleteInterview(personId, application.id, round.id);
    }
  };

  return (
    <div className="job-rounds">
      {rounds.length === 0 ? (
        <p className="crm-empty-inline">No interviews yet. Add one when it’s planned; it moves the application to Interviewing and reminds you on the day.</p>
      ) : (
        <ol className="job-rounds__list">
          {rounds.map((round) => {
            const people_ = [...round.withContactIds.map(nameOf).filter(Boolean), round.withNames].filter(Boolean).join(', ');
            const outcome = INTERVIEW_OUTCOMES.find((o) => o.value === round.outcome);
            return (
              <li key={round.id} className="job-round" data-outcome={round.outcome}>
                <CalendarClock size={16} className="job-round__icon" aria-hidden="true" />
                <div className="job-round__main">
                  <span className="job-round__title">
                    {INTERVIEW_KINDS.find((k) => k.value === round.kind)?.label} · {whenText(round.at)}
                  </span>
                  <span className="job-round__meta">
                    {people_ ? `With ${people_} · ` : ''}
                    {outcome?.label}
                  </span>
                  {round.debrief && <ChatMarkdown text={round.debrief} className="crm-md job-round__debrief" />}
                </div>
                <button type="button" className="crm-icon-btn" onClick={() => setEditing(round)} aria-label={canEdit ? 'Edit this interview' : 'Open this interview'} title={canEdit ? 'Edit' : 'Open'}>
                  <Pencil size={13} />
                </button>
                {canEdit && (
                  <button type="button" className="crm-icon-btn" onClick={() => remove(round)} aria-label="Delete this interview" title="Delete">
                    <Trash2 size={13} />
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {canEdit && (
        <button
          type="button"
          className="btn-modern-secondary job-profile__add"
          onClick={() => setEditing({ id: newId('round'), kind: rounds.length ? 'video' : 'call', withContactIds: [], prep: PREP_TEMPLATE, debrief: '', outcome: 'upcoming' })}
        >
          <Plus size={13} /> Add an interview
        </button>
      )}
      <InterviewDialog
        application={application}
        round={editing}
        readOnly={!canEdit}
        onClose={() => setEditing(null)}
        onSave={(round) => {
          saveInterview(personId, application.id, round, people);
          setEditing(null);
        }}
      />
    </div>
  );
};

function InterviewDialog({ application, round, readOnly, onClose, onSave }: { application: Application; round: InterviewRound | null; readOnly: boolean; onClose: () => void; onSave: (round: InterviewRound) => void }) {
  const { ctx } = useCrm();
  const [draft, setDraft] = useState<InterviewRound | null>(round);
  useEffect(() => setDraft(round), [round]);
  const isNew = round ? !(application.interviews ?? []).some((r) => r.id === round.id) : false;
  const contacts = application.contactIds.map((id) => ctx.lookup.get(id)).filter((r): r is NonNullable<typeof r> => Boolean(r));
  const set = (patch: Partial<InterviewRound>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  return (
    <CrmDialog
      open={round !== null}
      onOpenChange={(o) => !o && onClose()}
      title={readOnly ? 'Interview' : isNew ? 'Add an interview' : 'Interview'}
      description={`${application.title}`}
      width={640}
      readOnly={readOnly}
      onSubmit={() => draft && onSave(draft)}
      footer={
        readOnly ? (
          <button type="button" className="btn-modern-secondary" onClick={onClose}>
            Close
          </button>
        ) : (
          <DialogButtons onCancel={onClose} submitLabel={isNew ? 'Add Interview' : 'Save'} />
        )
      }
    >
      {draft && (
        <>
          <FormField label="Kind">
            <SelectInput value={draft.kind} onChange={(v) => set({ kind: v as InterviewKind })} choices={INTERVIEW_KINDS} />
          </FormField>
          <FormField label="When">
            <TextInput type="datetime-local" value={draft.at ?? ''} onChange={(e) => set({ at: e.target.value || undefined })} />
          </FormField>
          <FormField label="With" hint={contacts.length ? 'People on this application' : 'Add recruiters and hiring managers under People to pick them here'}>
            <span className="job-chips">
              {contacts.map((c) => {
                const on = draft.withContactIds.includes(c.id);
                return (
                  <button key={c.id} type="button" className="job-chip" aria-pressed={on} onClick={() => set({ withContactIds: on ? draft.withContactIds.filter((x) => x !== c.id) : [...draft.withContactIds, c.id] })}>
                    {recordTitle(c)}
                  </button>
                );
              })}
            </span>
          </FormField>
          <FormField label="Others">
            <TextInput value={draft.withNames ?? ''} onChange={(e) => set({ withNames: e.target.value })} placeholder="Names, if not in your contacts" />
          </FormField>
          <FormField label="How it went" wide>
            <SelectInput value={draft.outcome} onChange={(v) => set({ outcome: v as InterviewOutcome })} choices={INTERVIEW_OUTCOMES} />
          </FormField>
          <FormField label="Preparation" wide>
            <TextArea value={draft.prep} onChange={(e) => set({ prep: e.target.value })} rows={9} />
          </FormField>
          <FormField label="Afterwards" wide hint="What they asked, what went well, what to do differently">
            <TextArea value={draft.debrief} onChange={(e) => set({ debrief: e.target.value })} rows={4} />
          </FormField>
        </>
      )}
    </CrmDialog>
  );
}
