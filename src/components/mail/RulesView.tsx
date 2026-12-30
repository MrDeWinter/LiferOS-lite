import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Ban, Check, History, ListFilter, Pencil, Play, Plus, Trash2, Undo2, Wand2, X } from 'lucide-react';
import type { MailAccount, MailFolder } from '../../lib/mail/types';
import {
  ACTIONS_FOR_STEPS,
  CONDITION_KINDS,
  ACTION_KINDS,
} from './ruleChoices';
import { describeAction, describeCondition, DUE_WORDS, OUTWARD, VERDICT_WORDS, type ActionKind, type ConditionKind, type MailRule, type RuleAction, type RuleCondition, type FlagDue } from '../../lib/mail/rules';
import { changeMailPrefs, deleteRule, moveRule, newRule, saveRule, setSenderPlace, stopIgnoring, unblockSender, useMailPrefs, type QuickStep } from '../../lib/mail/prefs';
import { useMailExtras, type UndoEntry } from '../../lib/mail/extras';
import { applyPreview, previewRules, undoMoves, type RulePreview } from '../../lib/mail/rulesRunner';
import { newId } from '../../lib/mail/localStore';
import { personName } from '../../lib/mail/display';
import { usePeople } from '../../lib/people';
import { confirmAction } from '../../lib/confirm';
import { boardsFor } from '../../lib/kanbanStore';
import { workspaceBridge } from '../../lib/workspaceBridge';
import { useCrmValue, visibleSpaces, crmState, canEditSpace } from '../../lib/crm/store';
import { dateLocale } from '../../lib/region';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';

/**
 * Rules & quick steps (Mail's sidebar): the person's rules in the order they run, each one's conditions, exceptions
 * and actions in words, switched on or off, moved up or down, run now on a folder after a look at what they'd do;
 * the quick steps the reader offers; blocked senders, ignored conversations and senders always put in Focused or
 * Other; and what the rules did lately, with Undo for moves.
 */

type Tab = 'rules' | 'steps' | 'blocked' | 'history';

export const RulesView: React.FC<{ account: MailAccount; accounts: MailAccount[]; folders: MailFolder[] | null; folder: string; onChanged: () => void; onNotice: (text: string) => void }> = ({ account, accounts, folders, folder, onChanged, onNotice }) => {
  const { me } = usePeople();
  const prefs = useMailPrefs(me.id);
  const extras = useMailExtras(me.id);
  const [tab, setTab] = useState<Tab>('rules');
  const [editing, setEditing] = useState<MailRule | null>(null);
  const [step, setStep] = useState<QuickStep | null>(null);
  const [preview, setPreview] = useState<{ rules: MailRule[]; folder: string; items: RulePreview[] | null; problem?: string; applying?: number } | null>(null);

  const mailboxName = (id: string) => accounts.find((a) => a.id === id)?.email ?? 'a mailbox';
  const spaceName = (id: string) => crmState().spaces.find((s) => s.id === id)?.name ?? 'a space';
  const names = {
    category: (id: string) => prefs.categories.find((c) => c.id === id)?.name ?? 'a category',
    board: (id: string) => boardsFor(me.id).find((b) => b.id === id)?.title ?? 'a board',
    notebook: (id: string) => workspaceBridge()?.notebooks().find((n) => n.id === id)?.name ?? 'a notebook',
    template: (id: string) => prefs.templates.find((t) => t.id === id)?.name ?? 'a template',
  };

  const runNow = async (rules: MailRule[], inFolder: string) => {
    setPreview({ rules, folder: inFolder, items: null });
    try {
      const items = await previewRules(me.id, account, accounts, inFolder, rules);
      setPreview({ rules, folder: inFolder, items });
    } catch (error) {
      setPreview({ rules, folder: inFolder, items: [], problem: error instanceof Error ? error.message : String(error) });
    }
  };

  const undo = async (entry: UndoEntry) => {
    const box = accounts.find((a) => a.id === entry.accountId);
    if (!box) return;
    const outcome = await undoMoves(me.id, box, entry);
    onNotice(outcome);
    onChanged();
  };

  return (
    <section className="mail-page mail-rules" aria-label="Rules and quick steps">
      <header className="mail-page__head">
        <h2 className="t-title3">
          <ListFilter size={18} /> Rules & quick steps
        </h2>
        <p className="mail-page__says">Rules run in this order on each new email in your Inboxes while LiferOS is open (the desktop app keeps going in the tray). Your rules and quick steps follow you to every device; what they did is kept on this one.</p>
        <SegmentedControl
          ariaLabel="Part"
          size="small"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'rules', label: 'Rules', badge: prefs.rules.length || undefined },
            { value: 'steps', label: 'Quick steps' },
            { value: 'blocked', label: 'Blocked and ignored' },
            { value: 'history', label: 'What rules did' },
          ]}
        />
      </header>

      {tab === 'rules' && (
        <>
          <div className="mail-rules__bar">
            <button type="button" className="btn-modern-primary" onClick={() => setEditing(newRule())}>
              <Plus size={14} /> New rule
            </button>
            {prefs.rules.some((r) => r.enabled) && (
              <button type="button" className="btn-modern-secondary" onClick={() => void runNow(prefs.rules.filter((r) => r.enabled), folder)}>
                <Play size={14} /> Run them on this folder now…
              </button>
            )}
          </div>
          {prefs.rules.length === 0 && <p className="mail-empty">No rules yet. A rule does something by itself with the emails that match it: file receipts, flag what your clients send, answer while you’re away, put a lead’s email on the CRM, hand an email to The Company.</p>}
          <ol className="mail-rules__list">
            {prefs.rules.map((rule, i) => (
              <li key={rule.id} className="mail-rule" data-off={rule.enabled ? undefined : ''}>
                <label className="mail-rule__switch" title={rule.enabled ? 'On' : 'Off'}>
                  <input type="checkbox" checked={rule.enabled} onChange={(e) => saveRule(me.id, { ...rule, enabled: e.target.checked })} aria-label={`${rule.name}: on`} />
                </label>
                <div className="mail-rule__body">
                  <strong>{rule.name}</strong>
                  <span>
                    <em>When</em> {rule.conditions.length ? rule.conditions.map((c) => describeCondition(c, { mailbox: mailboxName, space: spaceName })).join(rule.match === 'any' ? ' or ' : ' and ') : 'any email comes in'}
                    {rule.exceptions.length > 0 && (
                      <>
                        , <em>except</em> {rule.exceptions.map((c) => describeCondition(c, { mailbox: mailboxName, space: spaceName })).join(' or ')}
                      </>
                    )}
                  </span>
                  <span>
                    <em>Then</em> {rule.actions.length ? rule.actions.map((a) => describeAction(a, names)).join(', ') : 'nothing yet'}
                    {rule.stop ? ', and no more rules' : ''}
                  </span>
                  {rule.accountIds.length > 0 && <span className="mail-rule__where">In {rule.accountIds.map(mailboxName).join(', ')}</span>}
                </div>
                <div className="mail-rule__actions">
                  <button type="button" className="icon-btn" aria-label="Run it now" title="Run it on this folder now" onClick={() => void runNow([rule], folder)}>
                    <Play size={14} />
                  </button>
                  <button type="button" className="icon-btn" aria-label="Earlier" disabled={i === 0} onClick={() => moveRule(me.id, rule.id, -1)}>
                    <ArrowUp size={14} />
                  </button>
                  <button type="button" className="icon-btn" aria-label="Later" disabled={i === prefs.rules.length - 1} onClick={() => moveRule(me.id, rule.id, 1)}>
                    <ArrowDown size={14} />
                  </button>
                  <button type="button" className="icon-btn" aria-label="Change it" onClick={() => setEditing(rule)}>
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Delete it"
                    onClick={async () => {
                      if (await confirmAction({ title: `Delete the rule “${rule.name}”?`, description: 'What it already did stays done.', confirmLabel: 'Delete' })) deleteRule(me.id, rule.id);
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}

      {tab === 'steps' && (
        <>
          <div className="mail-rules__bar">
            <button type="button" className="btn-modern-primary" onClick={() => setStep({ id: newId('qs'), name: '', actions: [] })}>
              <Plus size={14} /> New quick step
            </button>
          </div>
          <p className="mail-page__says">A quick step does several things to the email you’re reading at once, from its ⋯ menu.</p>
          <ul className="mail-rules__list">
            {prefs.quickSteps.map((s) => (
              <li key={s.id} className="mail-rule">
                <Wand2 size={15} className="mail-rule__icon" />
                <div className="mail-rule__body">
                  <strong>{s.name}</strong>
                  <span>{s.actions.map((a) => describeAction(a, names)).join(', ') || 'Nothing yet'}</span>
                </div>
                <div className="mail-rule__actions">
                  <button type="button" className="icon-btn" aria-label="Change it" onClick={() => setStep(s)}>
                    <Pencil size={14} />
                  </button>
                  <button type="button" className="icon-btn" aria-label="Delete it" onClick={() => changeMailPrefs(me.id, (p) => ({ quickSteps: p.quickSteps.filter((q) => q.id !== s.id) }))}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {tab === 'blocked' && (
        <div className="mail-blocked">
          <h3 className="t-headline">Blocked senders</h3>
          {prefs.blocked.length === 0 && <p className="mail-empty">Nobody is blocked. Block a sender from an email’s ⋯ menu.</p>}
          <ul>
            {prefs.blocked.map((b) => (
              <li key={b}>
                <Ban size={13} /> {b}
                <button type="button" className="btn-modern-ghost" onClick={() => unblockSender(me.id, b)}>
                  Unblock
                </button>
              </li>
            ))}
          </ul>
          <h3 className="t-headline">Ignored conversations</h3>
          {prefs.ignored.length === 0 ? (
            <p className="mail-empty">No conversation is ignored.</p>
          ) : (
            <p>
              {prefs.ignored.length} email{prefs.ignored.length === 1 ? '' : 's'} mark ignored conversations.{' '}
              <button type="button" className="btn-modern-ghost" onClick={() => stopIgnoring(me.id, prefs.ignored)}>
                Stop ignoring them all
              </button>
            </p>
          )}
          <h3 className="t-headline">Senders you placed</h3>
          {Object.keys(prefs.senders).length === 0 && <p className="mail-empty">None. “Always in Focused” and “Always in Other” are in an email’s ⋯ menu.</p>}
          <ul>
            {Object.entries(prefs.senders).map(([address, place]) => (
              <li key={address}>
                {address} → {place === 'focused' ? 'Focused' : 'Other'}
                <button type="button" className="btn-modern-ghost" onClick={() => setSenderPlace(me.id, address, null)}>
                  <X size={12} /> Forget
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'history' && (
        <ul className="mail-history">
          {extras.ruleRuns.length === 0 && <p className="mail-empty">The rules haven’t done anything yet.</p>}
          {[...extras.ruleRuns].reverse().map((run, i) => {
            const entry = run.undoId ? extras.log.find((e) => e.id === run.undoId) : undefined;
            return (
              <li key={`${run.at}-${i}`} className="mail-history__item">
                <History size={13} />
                <div>
                  <strong>{run.subject || '(no subject)'}</strong> <span>from {run.from}</span>
                  <span className="mail-history__what">
                    {run.rules.join(', ')}: {run.done.join(', ') || 'nothing done'}
                    {run.problems.length > 0 && <span className="mail-history__problem"> · {run.problems.join(' ')}</span>}
                  </span>
                  <span className="mail-history__when">{new Date(run.at).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                </div>
                {entry && !entry.undone && (
                  <button type="button" className="btn-modern-ghost" onClick={() => void undo(entry)}>
                    <Undo2 size={13} /> Undo
                  </button>
                )}
                {entry?.undone && <span className="mail-history__undone">{entry.outcome}</span>}
              </li>
            );
          })}
        </ul>
      )}

      {editing && <RuleEditor rule={editing} accounts={accounts} folders={folders} onClose={() => setEditing(null)} />}
      {step && <StepEditor step={step} folders={folders} onClose={() => setStep(null)} />}
      {preview && (
        <Dialog open onOpenChange={(o) => !o && setPreview(null)}>
          <DialogContent className="crm-dialog" style={{ maxWidth: 'min(640px, calc(100% - 2rem))' }}>
            <DialogHeader>
              <DialogTitle>{preview.rules.length === 1 ? `Run “${preview.rules[0]!.name}” now` : 'Run the rules now'}</DialogTitle>
            </DialogHeader>
            <p className="mail-page__says">
              In {folders?.find((f) => f.path === preview.folder)?.name ?? preview.folder}, the newest 200 emails. Forwards and answers aren’t sent to emails that are already here.
            </p>
            {preview.items === null && <p className="mail-empty">Looking at what they’d do…</p>}
            {preview.problem && (
              <p className="crm-banner" data-tone="error">
                {preview.problem}
              </p>
            )}
            {preview.items && preview.items.length === 0 && !preview.problem && <p className="mail-empty">No email here matches.</p>}
            {preview.items && preview.items.length > 0 && (
              <ul className="mail-preview">
                {preview.items.slice(0, 100).map((item) => (
                  <li key={item.email.uid}>
                    <strong>{item.email.subject || '(no subject)'}</strong> <span>{personName(item.email.from)}</span>
                    <span className="mail-preview__what">{item.actions.map((a) => describeAction(a, names)).join(', ')}</span>
                  </li>
                ))}
              </ul>
            )}
            <DialogFooter>
              <button type="button" className="btn-modern-secondary" onClick={() => setPreview(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-modern-primary"
                disabled={!preview.items?.length || preview.applying !== undefined}
                onClick={async () => {
                  if (!preview.items) return;
                  setPreview({ ...preview, applying: 0 });
                  const result = await applyPreview(me.id, account, preview.folder, preview.items, (done) => setPreview((p) => (p ? { ...p, applying: done } : p)));
                  setPreview(null);
                  onNotice(`Done for ${result.done} email${result.done === 1 ? '' : 's'}${result.problems.length ? `. ${result.problems[0]}` : '.'}`);
                  onChanged();
                }}
              >
                <Check size={14} /> {preview.applying !== undefined ? `Doing it… ${preview.applying}` : `Do It for ${preview.items?.length ?? 0}`}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
};

// ---- Editing a rule ---------------------------------------------------------------------------------------------

const RuleEditor: React.FC<{ rule: MailRule; accounts: MailAccount[]; folders: MailFolder[] | null; onClose: () => void }> = ({ rule, accounts, folders, onClose }) => {
  const { me } = usePeople();
  const [draft, setDraft] = useState<MailRule>(rule);
  const set = (patch: Partial<MailRule>) => setDraft((d) => ({ ...d, ...patch }));
  const save = async () => {
    const outward = draft.actions.filter((a) => OUTWARD.includes(a.kind));
    const wasOutward = rule.actions.some((a) => OUTWARD.includes(a.kind));
    if (outward.length && !wasOutward) {
      const ok = await confirmAction({
        title: 'This rule writes to people by itself',
        description: 'It forwards or answers emails without asking you each time (at most 20 an hour, never to mailings or automatic senders). Save it?',
        confirmLabel: 'Save the Rule',
      });
      if (!ok) return;
    }
    saveRule(me.id, { ...draft, name: draft.name.trim() || 'Rule' });
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="crm-dialog mail-rule-editor" style={{ maxWidth: 'min(760px, calc(100% - 2rem))' }}>
        <DialogHeader>
          <DialogTitle>{rule.name === 'New rule' && !rule.conditions.length ? 'New rule' : 'Change the rule'}</DialogTitle>
        </DialogHeader>
        <div className="mail-rule-editor__form">
          <input className="crm-input mail-rule-editor__name" value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Name it (“Receipts”, “Away in August”)" autoFocus aria-label="Name" />
          {accounts.length > 1 && (
            <div className="mail-rule-editor__boxes">
              <span className="crm-form__label">In</span>
              {accounts.map((a) => (
                <label key={a.id} className="mail-check">
                  <input type="checkbox" checked={!draft.accountIds.length || draft.accountIds.includes(a.id)} onChange={(e) => set({ accountIds: e.target.checked ? [...new Set([...draft.accountIds, a.id])] : (draft.accountIds.length ? draft.accountIds : accounts.map((x) => x.id)).filter((id) => id !== a.id) })} /> {a.email}
                </label>
              ))}
            </div>
          )}
          <h4 className="mail-rule-editor__h">
            When an email{' '}
            <select className="crm-input crm-select mail-rule-editor__match" value={draft.match} onChange={(e) => set({ match: e.target.value as 'all' | 'any' })} aria-label="All or any">
              <option value="all">matches all of these</option>
              <option value="any">matches any of these</option>
            </select>
          </h4>
          <ConditionList list={draft.conditions} accounts={accounts} onChange={(conditions) => set({ conditions })} empty="Every email (add a condition to narrow it)" />
          <h4 className="mail-rule-editor__h">Except when</h4>
          <ConditionList list={draft.exceptions} accounts={accounts} onChange={(exceptions) => set({ exceptions })} empty="No exceptions" />
          <h4 className="mail-rule-editor__h">Then</h4>
          <ActionList list={draft.actions} folders={folders} kinds={ACTION_KINDS} onChange={(actions) => set({ actions })} />
          <label className="mail-check">
            <input type="checkbox" checked={draft.stop} onChange={(e) => set({ stop: e.target.checked })} /> And don’t run the rules after this one on that email
          </label>
        </div>
        <DialogFooter>
          <button type="button" className="btn-modern-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-modern-primary" onClick={() => void save()} disabled={!draft.actions.length}>
            Save the Rule
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const StepEditor: React.FC<{ step: QuickStep; folders: MailFolder[] | null; onClose: () => void }> = ({ step, folders, onClose }) => {
  const { me } = usePeople();
  const [draft, setDraft] = useState(step);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="crm-dialog mail-rule-editor" style={{ maxWidth: 'min(640px, calc(100% - 2rem))' }}>
        <DialogHeader>
          <DialogTitle>{step.name ? 'Change the quick step' : 'New quick step'}</DialogTitle>
        </DialogHeader>
        <div className="mail-rule-editor__form">
          <input className="crm-input mail-rule-editor__name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Name it (“Done”, “To accounting”)" autoFocus aria-label="Name" />
          <h4 className="mail-rule-editor__h">It does</h4>
          <ActionList list={draft.actions} folders={folders} kinds={ACTIONS_FOR_STEPS} onChange={(actions) => setDraft({ ...draft, actions })} />
        </div>
        <DialogFooter>
          <button type="button" className="btn-modern-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-modern-primary"
            disabled={!draft.name.trim() || !draft.actions.length}
            onClick={() => {
              changeMailPrefs(me.id, (p) => ({ quickSteps: p.quickSteps.some((q) => q.id === draft.id) ? p.quickSteps.map((q) => (q.id === draft.id ? draft : q)) : [...p.quickSteps, draft] }));
              onClose();
            }}
          >
            Save It
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const ConditionList: React.FC<{ list: RuleCondition[]; accounts: MailAccount[]; onChange: (list: RuleCondition[]) => void; empty: string }> = ({ list, accounts, onChange, empty }) => {
  const { me } = usePeople();
  // The store's own list (a new list on every read would make React draw this forever), filtered once it changes.
  const allSpaces = useCrmValue((s) => (s.status === 'ready' ? s.spaces : null));
  const spaces = useMemo(() => (allSpaces ? visibleSpaces(crmState(), me.id) : []), [allSpaces, me.id]);
  const change = (i: number, patch: Partial<RuleCondition>) => onChange(list.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  return (
    <div className="mail-rule-editor__list">
      {list.length === 0 && <p className="mail-rule-editor__empty">{empty}</p>}
      {list.map((c, i) => (
        <div key={i} className="mail-rule-editor__row">
          <select className="crm-input crm-select" value={c.kind} onChange={(e) => change(i, { kind: e.target.value as ConditionKind })} aria-label="Condition">
            {CONDITION_KINDS.map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.label}
              </option>
            ))}
          </select>
          {['from', 'to', 'subject', 'body', 'subjectOrBody'].includes(c.kind) && (
            <input className="crm-input" value={c.value ?? ''} onChange={(e) => change(i, { value: e.target.value })} placeholder={c.kind === 'from' || c.kind === 'to' ? 'ann@example.com, @example.com, or a name' : 'Words (several: comma between them)'} aria-label="Words" />
          )}
          {c.kind === 'larger' && <input type="number" min={1} className="crm-input" value={c.size ?? 1024} onChange={(e) => change(i, { size: Number(e.target.value) })} aria-label="Kilobytes" />}
          {c.kind === 'importance' && (
            <select className="crm-input crm-select" value={c.level ?? 'high'} onChange={(e) => change(i, { level: e.target.value as 'high' | 'low' })}>
              <option value="high">High</option>
              <option value="low">Low</option>
            </select>
          )}
          {c.kind === 'mailbox' && (
            <select className="crm-input crm-select" value={c.accountId ?? ''} onChange={(e) => change(i, { accountId: e.target.value })}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.email}
                </option>
              ))}
            </select>
          )}
          {c.kind === 'inCrm' && (
            <>
              <select className="crm-input crm-select" value={c.recordType ?? 'any'} onChange={(e) => change(i, { recordType: e.target.value as 'any' })}>
                <option value="any">Lead or contact</option>
                <option value="lead">A lead</option>
                <option value="contact">A contact</option>
              </select>
              <input className="crm-input" value={c.stage ?? ''} onChange={(e) => change(i, { stage: e.target.value || undefined })} placeholder="At a stage (optional)" aria-label="Stage" />
              <select className="crm-input crm-select" value={c.spaceId ?? ''} onChange={(e) => change(i, { spaceId: e.target.value || undefined })} aria-label="Space">
                <option value="">Any space</option>
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </>
          )}
          {c.kind === 'verdict' && (
            <select className="crm-input crm-select" value={c.category ?? 'needs-reply'} onChange={(e) => change(i, { category: e.target.value as RuleCondition['category'] })}>
              {Object.entries(VERDICT_WORDS).map(([k, w]) => (
                <option key={k} value={k}>
                  {w}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="icon-btn" aria-label="Take it out" onClick={() => onChange(list.filter((_, j) => j !== i))}>
            <X size={13} />
          </button>
        </div>
      ))}
      <button type="button" className="btn-modern-ghost" onClick={() => onChange([...list, { kind: 'from', value: '' }])}>
        <Plus size={13} /> Add a condition
      </button>
    </div>
  );
};

const ActionList: React.FC<{ list: RuleAction[]; folders: MailFolder[] | null; kinds: { kind: ActionKind; label: string }[]; onChange: (list: RuleAction[]) => void }> = ({ list, folders, kinds, onChange }) => {
  const { me } = usePeople();
  const prefs = useMailPrefs(me.id);
  const boards = useMemo(() => boardsFor(me.id), [me.id]);
  const notebooks = workspaceBridge()?.notebooks() ?? [];
  const allSpaces = useCrmValue((s) => (s.status === 'ready' ? s.spaces : null));
  const spaces = useMemo(() => (allSpaces ? visibleSpaces(crmState(), me.id).filter((sp) => canEditSpace(sp, me.id)) : []), [allSpaces, me.id]);
  const change = (i: number, patch: Partial<RuleAction>) => onChange(list.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const own = (folders ?? []).filter((f) => !f.role || f.role === 'archive');
  return (
    <div className="mail-rule-editor__list">
      {list.length === 0 && <p className="mail-rule-editor__empty">Add what it does.</p>}
      {list.map((a, i) => {
        const board = boards.find((b) => b.id === a.boardId);
        return (
          <div key={i} className="mail-rule-editor__row" data-outward={OUTWARD.includes(a.kind) ? '' : undefined}>
            <select className="crm-input crm-select" value={a.kind} onChange={(e) => change(i, { kind: e.target.value as ActionKind })} aria-label="Action">
              {kinds.map((k) => (
                <option key={k.kind} value={k.kind}>
                  {k.label}
                </option>
              ))}
            </select>
            {a.kind === 'move' && (
              <>
                <input className="crm-input" list="mail-rule-folders" value={a.folder ?? ''} onChange={(e) => change(i, { folder: e.target.value })} placeholder="A folder (made if it isn’t there)" aria-label="Folder" />
                <datalist id="mail-rule-folders">
                  {own.map((f) => (
                    <option key={f.path} value={f.path} />
                  ))}
                </datalist>
              </>
            )}
            {a.kind === 'flag' && (
              <select className="crm-input crm-select" value={a.due ?? 'none'} onChange={(e) => change(i, { due: e.target.value as FlagDue })}>
                {(Object.keys(DUE_WORDS) as FlagDue[]).map((d) => (
                  <option key={d} value={d}>
                    Due {DUE_WORDS[d]}
                  </option>
                ))}
              </select>
            )}
            {a.kind === 'category' && (
              <select className="crm-input crm-select" value={a.categoryId ?? ''} onChange={(e) => change(i, { categoryId: e.target.value })}>
                <option value="">Which category?</option>
                {prefs.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            {a.kind === 'forward' && <input className="crm-input" value={a.to ?? ''} onChange={(e) => change(i, { to: e.target.value })} placeholder="To whom (addresses)" aria-label="Forward to" />}
            {a.kind === 'reply' && (
              <select className="crm-input crm-select" value={a.templateId ?? ''} onChange={(e) => change(i, { templateId: e.target.value })}>
                <option value="">Which of your templates?</option>
                {prefs.templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
            {a.kind === 'autoReply' && (
              <div className="mail-rule-editor__away">
                <input className="crm-input" value={a.subject ?? ''} onChange={(e) => change(i, { subject: e.target.value })} placeholder="Subject starts with (“Away”)" aria-label="Subject" />
                <textarea className="crm-input crm-textarea" rows={3} value={a.text ?? ''} onChange={(e) => change(i, { text: e.target.value })} placeholder="What it says (“I’m away until the 20th…”)" aria-label="What it says" />
                <span>
                  From <input type="date" className="crm-input" value={a.fromDay ?? ''} onChange={(e) => change(i, { fromDay: e.target.value || undefined })} aria-label="From" /> until <input type="date" className="crm-input" value={a.untilDay ?? ''} onChange={(e) => change(i, { untilDay: e.target.value || undefined })} aria-label="Until" />
                </span>
              </div>
            )}
            {a.kind === 'addLead' && (
              <select className="crm-input crm-select" value={a.spaceId ?? ''} onChange={(e) => change(i, { spaceId: e.target.value || undefined })}>
                <option value="">My own space</option>
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
            {a.kind === 'card' && (
              <>
                <select className="crm-input crm-select" value={a.boardId ?? ''} onChange={(e) => change(i, { boardId: e.target.value, columnId: boards.find((b) => b.id === e.target.value)?.columns[0]?.id })}>
                  <option value="">Which board?</option>
                  {boards.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>
                {board && (
                  <select className="crm-input crm-select" value={a.columnId ?? board.columns[0]?.id} onChange={(e) => change(i, { columnId: e.target.value })}>
                    {board.columns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                )}
              </>
            )}
            {a.kind === 'page' && (
              <select className="crm-input crm-select" value={a.notebookId ?? ''} onChange={(e) => change(i, { notebookId: e.target.value })}>
                <option value="">Unfiled</option>
                {notebooks.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            )}
            {a.kind === 'askCompany' && <input className="crm-input" value={a.instruction ?? ''} onChange={(e) => change(i, { instruction: e.target.value })} placeholder="What should it do? (“Draft an answer and add the sender to the CRM”)" aria-label="What to ask" />}
            <button type="button" className="icon-btn" aria-label="Take it out" onClick={() => onChange(list.filter((_, j) => j !== i))}>
              <X size={13} />
            </button>
          </div>
        );
      })}
      <button type="button" className="btn-modern-ghost" onClick={() => onChange([...list, { kind: kinds[0]!.kind }])}>
        <Plus size={13} /> Add an action
      </button>
    </div>
  );
};
