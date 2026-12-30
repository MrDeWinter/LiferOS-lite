import React, { useEffect, useMemo, useState } from 'react';
import type { MailAccount, MailMessage, MailSummary } from '../../lib/mail/types';
import type { UndoEntry } from '../../lib/mail/extras';
import { searchMessages, openMessage } from '../../lib/mail/relay';
import { sweepSender } from '../../lib/mail/rulesRunner';
import { runMailActions } from '../../lib/mail/mailActions';
import { changeMailPrefs, newRule } from '../../lib/mail/prefs';
import { personName } from '../../lib/mail/display';
import { putOnTimelines } from '../../lib/mail/crmMail';
import { usePeople } from '../../lib/people';
import { boardsFor } from '../../lib/kanbanStore';
import { workspaceBridge } from '../../lib/workspaceBridge';
import { crmState, useCrmState, visibleSpaces, canEditSpace } from '../../lib/crm/store';
import { recordTitle } from '../../lib/crm/schema';
import { crmPeopleFor } from '../../lib/crm/emails';
import { CrmDialog, FormField, SelectInput, TextInput } from '../crm/forms';
import type { SaveKind } from './MessageView';

/**
 * Sweep: everything from one sender in this folder to the Archive or the Trash, all of it, all but the newest, or
 * what's older than ten days, and (if the person wants) every one that comes from now on, as a rule.
 */
export const SweepDialog: React.FC<{ account: MailAccount; folder: string; message: MailMessage | null; onClose: () => void; onDone: (text: string, undo?: UndoEntry) => void }> = ({ account, folder, message, onClose, onDone }) => {
  const { me } = usePeople();
  const [how, setHow] = useState<'all' | 'keep-newest' | 'older-than-10'>('all');
  const [to, setTo] = useState<'archive' | 'trash'>('archive');
  const [always, setAlways] = useState(false);
  const [found, setFound] = useState<MailSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const from = message?.from?.address ?? '';

  useEffect(() => {
    if (!message || !from) return;
    setFound(null);
    setProblem(null);
    void searchMessages(account, folder, '', { from })
      .then((r) => setFound(r.messages.filter((m) => m.from?.address.toLowerCase() === from.toLowerCase())))
      .catch((error: unknown) => setProblem(error instanceof Error ? error.message : String(error)));
  }, [message, from, account, folder]);

  const count = found ? (how === 'keep-newest' ? Math.max(0, found.length - 1) : how === 'older-than-10' ? found.filter((m) => m.date < new Date(Date.now() - 10 * 86_400_000).toISOString()).length : found.length) : 0;

  return (
    <CrmDialog
      open={Boolean(message)}
      onOpenChange={(o) => !o && onClose()}
      title={`Sweep emails from ${personName(message?.from)}`}
      description={found ? `${found.length} in this folder${found.length >= 40 ? ' (the newest 40)' : ''}.` : 'Looking for their emails…'}
      width={480}
      onSubmit={async () => {
        if (!found) return;
        setBusy(true);
        try {
          const done = await sweepSender(me.id, account, folder, from, found, how, to);
          if (always) {
            const rule = { ...newRule(`Sweep: ${from}`), conditions: [{ kind: 'from' as const, value: from }], actions: [{ kind: to === 'archive' ? ('archive' as const) : ('delete' as const) }], accountIds: [account.id] };
            changeMailPrefs(me.id, (p) => ({ rules: [...p.rules, rule] }));
          }
          onDone(`${done.moved} ${done.moved === 1 ? 'email' : 'emails'} moved to the ${to === 'archive' ? 'Archive' : 'Trash'}${always ? ', and theirs will from now on' : ''}.`, done.undo);
          onClose();
        } catch (error) {
          setProblem(error instanceof Error ? error.message : String(error));
        } finally {
          setBusy(false);
        }
      }}
      footer={
        <>
          <button type="button" className="btn-modern-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-modern-primary" disabled={!found || busy || (!count && !always)}>
            {busy ? 'Sweeping…' : `Move ${count}`}
          </button>
        </>
      }
    >
      <FormField label="Which" wide>
        <SelectInput
          value={how}
          onChange={(v) => setHow(v as typeof how)}
          choices={[
            { value: 'all', label: 'All of them' },
            { value: 'keep-newest', label: 'All but the newest' },
            { value: 'older-than-10', label: 'Those older than 10 days' },
          ]}
        />
      </FormField>
      <FormField label="To" wide>
        <SelectInput
          value={to}
          onChange={(v) => setTo(v as typeof to)}
          choices={[
            { value: 'archive', label: 'The Archive' },
            { value: 'trash', label: 'The Trash' },
          ]}
        />
      </FormField>
      <label className="crm-form__field mail-check" data-wide="">
        <input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} /> And every email from {from} from now on (a rule)
      </label>
      {problem && (
        <p className="crm-banner" data-tone="error">
          {problem}
        </p>
      )}
    </CrmDialog>
  );
};

/** An email made into a page in Pages, a card on a board, or an entry on a CRM timeline. */
export const SaveEmailDialog: React.FC<{ request: { kind: SaveKind; account: MailAccount; folder: string; uid: number; message?: MailMessage } | null; onClose: () => void; onDone: (text: string) => void }> = ({ request, onClose, onDone }) => {
  const { me } = usePeople();
  const crm = useCrmState();
  const [notebookId, setNotebookId] = useState('');
  const [boardId, setBoardId] = useState('');
  const [columnId, setColumnId] = useState('');
  const [recordId, setRecordId] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [message, setMessage] = useState<MailMessage | null>(null);
  const boards = useMemo(() => (request?.kind === 'card' ? boardsFor(me.id) : []), [request?.kind, me.id]);
  const notebooks = request?.kind === 'page' ? (workspaceBridge()?.notebooks() ?? []) : [];

  useEffect(() => {
    if (!request) return;
    setProblem(null);
    setMessage(request.message ?? null);
    if (!request.message) void openMessage(request.account, request.folder, request.uid, true).then(setMessage).catch((e: unknown) => setProblem(e instanceof Error ? e.message : String(e)));
    setBoardId(boards[0]?.id ?? '');
    setColumnId(boards[0]?.columns[0]?.id ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  // The CRM people on the email first, then any record found by name.
  const suggested = useMemo(() => {
    if (request?.kind !== 'timeline' || !message || crm.status !== 'ready') return [];
    const addresses = [message.from, ...message.to, ...message.cc].filter(Boolean).map((a) => a!.address);
    return crmPeopleFor(crmState(), me.id, addresses).filter((m) => m.canEdit).map((m) => m.record);
  }, [request?.kind, message, crm, me.id]);
  const searched = useMemo(() => {
    if (request?.kind !== 'timeline' || query.trim().length < 2) return [];
    const spaces = new Set(visibleSpaces(crm, me.id).filter((s) => canEditSpace(s, me.id)).map((s) => s.id));
    const q = query.trim().toLowerCase();
    return crm.records.filter((r) => spaces.has(r.spaceId) && recordTitle(r).toLowerCase().includes(q)).slice(0, 8);
  }, [request?.kind, query, crm, me.id]);
  const choices = [...suggested, ...searched.filter((r) => !suggested.some((s) => s.id === r.id))];

  if (!request) return null;
  const board = boards.find((b) => b.id === boardId);
  const title = request.kind === 'page' ? 'Make a page of it' : request.kind === 'card' ? 'Make a card of it' : 'Put it on a CRM timeline';

  const submit = async () => {
    if (!message) return;
    setBusy(true);
    setProblem(null);
    try {
      if (request.kind === 'timeline') {
        const record = crmState().records.find((r) => r.id === recordId);
        if (!record) return setProblem('Pick who it goes with.');
        const added = putOnTimelines(me.id, request.account, message, [record]);
        onDone(added ? `It’s on ${recordTitle(record)}’s timeline.` : `It was already on ${recordTitle(record)}’s timeline.`);
      } else {
        const outcome = await runMailActions(me.id, { account: request.account, folder: request.folder, emails: [message], message }, [request.kind === 'page' ? { kind: 'page', notebookId } : { kind: 'card', boardId, columnId }], { label: 'You' });
        if (outcome.problems.length) return setProblem(outcome.problems.join(' '));
        onDone(outcome.done.join('. '));
      }
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <CrmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={message ? `“${message.subject || '(no subject)'}” from ${personName(message.from)}` : 'Opening the email…'}
      width={480}
      onSubmit={() => void submit()}
      footer={
        <>
          <button type="button" className="btn-modern-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-modern-primary" disabled={!message || busy || (request.kind === 'card' && !board) || (request.kind === 'timeline' && !recordId)}>
            {busy ? 'Making it…' : request.kind === 'timeline' ? 'Put It There' : 'Make It'}
          </button>
        </>
      }
    >
      {request.kind === 'page' && (
        <FormField label="Notebook" wide>
          <SelectInput value={notebookId} onChange={setNotebookId} choices={[{ value: '', label: 'Unfiled' }, ...notebooks.map((n) => ({ value: n.id, label: `${n.icon} ${n.name}` }))]} />
        </FormField>
      )}
      {request.kind === 'card' &&
        (boards.length === 0 ? (
          <p className="crm-form__hint">You have no boards yet. Make one in Pages first.</p>
        ) : (
          <>
            <FormField label="Board">
              <SelectInput
                value={boardId}
                onChange={(v) => {
                  setBoardId(v);
                  setColumnId(boards.find((b) => b.id === v)?.columns[0]?.id ?? '');
                }}
                choices={boards.map((b) => ({ value: b.id, label: b.title }))}
              />
            </FormField>
            <FormField label="Column">
              <SelectInput value={columnId} onChange={setColumnId} choices={(board?.columns ?? []).map((c) => ({ value: c.id, label: `${c.emoji} ${c.title}` }))} />
            </FormField>
          </>
        ))}
      {request.kind === 'timeline' && (
        <>
          <FormField label="Find someone in the CRM" wide>
            <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="A name, a company, a deal" autoFocus />
          </FormField>
          <div className="mail-pick" role="radiogroup" aria-label="Who it goes with">
            {choices.length === 0 && <p className="crm-form__hint">{suggested.length ? '' : 'Nobody on this email is in the CRM. Search by name above.'}</p>}
            {choices.map((r) => (
              <label key={r.id} className="mail-pick__item">
                <input type="radio" name="record" checked={recordId === r.id} onChange={() => setRecordId(r.id)} />
                <span>{recordTitle(r)}</span>
                <span className="mail-pick__kind">{r.type}</span>
              </label>
            ))}
          </div>
        </>
      )}
      {problem && (
        <p className="crm-banner" data-tone="error">
          {problem}
        </p>
      )}
    </CrmDialog>
  );
};
