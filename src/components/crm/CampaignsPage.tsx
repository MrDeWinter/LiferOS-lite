import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronDown, Plus, RefreshCw, Send, Square, Trash2 } from 'lucide-react';
import type { CampaignStep, CrmCampaign, DeliveryStatus, FollowUpWho } from '../../types/crm';
import { campaignsIn, crmState, deleteCampaign, saveCampaign, useCrmState, viewsFor } from '../../lib/crm/store';
import {
  audienceOf,
  campaignNumbers,
  checkReplies,
  checkResults,
  LEFT_OUT_LABEL,
  newCampaign,
  newFollowUp,
  nextStepIndex,
  renderFor,
  sendStep,
  sendTest,
  stepDueAt,
  type LeftOut,
} from '../../lib/crm/campaigns';
import { TEMPLATE_BLANKS, templatesFor } from '../../lib/crm/emails';
import { RECORD_TYPES, recordTitle, spaceKind } from '../../lib/crm/schema';
import { formatFullDate, formatRelative } from '../../lib/crm/format';
import { checkMailjet, MAILJET_SENDERS_URL, senderValidated, type MailjetSender } from '../../lib/mailjet';
import { useMailStore } from '../../lib/mail/accounts';
import { openSettings, useSettings } from '../../lib/settings';
import { usePeople } from '../../lib/people';
import { confirmAction } from '../../lib/confirm';
import { SegmentedControl } from '../ui/SegmentedControl';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { MailEditorView, useMailEditor } from '../mail/MailEditor';
import { CAMPAIGNS_ICON } from './icons';
import { PageHeader } from './NotesTasksPages';
import { firstName, useCrm } from './CrmContext';
import '../mail/mail.css';
import './campaigns.css';

/**
 * Campaigns (Mailjet): an email, or a sequence with follow-ups, to a group of
 * leads or contacts who may get one (their campaign permission). The list,
 * and a campaign's page: who gets it, who it's from, its emails, sending, and
 * what happened (lib/crm/campaigns.ts does the work).
 */

const STATUS: Record<CrmCampaign['status'], { label: string; color: string }> = {
  draft: { label: 'Draft', color: 'gray' },
  scheduled: { label: 'Scheduled', color: 'blue' },
  running: { label: 'In progress', color: 'indigo' },
  done: { label: 'Sent', color: 'green' },
  stopped: { label: 'Stopped', color: 'amber' },
};

const SHORT: Record<DeliveryStatus, { label: string; color: string }> = {
  sent: { label: 'Sent', color: 'gray' },
  opened: { label: 'Opened', color: 'blue' },
  clicked: { label: 'Clicked', color: 'green' },
  bounced: { label: 'Bounced', color: 'red' },
  spam: { label: 'Spam', color: 'red' },
  unsubscribed: { label: 'Unsubscribed', color: 'amber' },
  blocked: { label: 'Blocked', color: 'red' },
  failed: { label: 'Not sent', color: 'red' },
};

const WHO: { value: FollowUpWho; label: string }[] = [
  { value: 'not-opened', label: 'who didn’t open the emails so far' },
  { value: 'not-clicked', label: 'who didn’t click a link so far' },
  { value: 'everyone', label: 'everyone still in the campaign' },
];

const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '–');

/** When the campaign's next email goes out, in words. */
function nextEmailText(campaign: CrmCampaign): string {
  if (campaign.status !== 'running' && campaign.status !== 'scheduled') return '';
  const index = nextStepIndex(campaign);
  const due = stepDueAt(campaign, index);
  if (index < 0 || due === null) return '';
  return due <= Date.now() ? 'Going out now' : formatFullDate(new Date(due).toISOString());
}

// The account's Mailjet senders, asked for at most every five minutes.
let sendersCache: { key: string; at: number; senders: MailjetSender[] } | null = null;
function useMailjetSenders(): { hasKeys: boolean; senders: MailjetSender[] | null; problem: string | null } {
  const settings = useSettings();
  const hasKeys = Boolean(settings.mailjetApiKey && settings.mailjetSecretKey);
  const key = `${settings.mailjetApiKey}|${settings.mailjetSecretKey}`;
  const [state, setState] = useState<{ senders: MailjetSender[] | null; problem: string | null }>({ senders: null, problem: null });
  useEffect(() => {
    if (!hasKeys) {
      setState({ senders: null, problem: null });
      return;
    }
    if (sendersCache && sendersCache.key === key && Date.now() - sendersCache.at < 5 * 60_000) {
      setState({ senders: sendersCache.senders, problem: null });
      return;
    }
    let alive = true;
    checkMailjet()
      .then((senders) => {
        sendersCache = { key, at: Date.now(), senders };
        if (alive) setState({ senders, problem: null });
      })
      .catch((error: unknown) => alive && setState({ senders: null, problem: error instanceof Error ? error.message : String(error) }));
    return () => {
      alive = false;
    };
  }, [hasKeys, key]);
  return { hasKeys, ...state };
}

const KeysBanner: React.FC = () => (
  <div className="crm-banner" data-tone="info" role="status">
    <Send size={14} />
    Campaigns are sent through Mailjet. Add your Mailjet API key and secret key to send them.
    <button type="button" className="btn-modern-secondary" style={{ marginLeft: 'auto' }} onClick={() => openSettings('api')}>
      Add Mailjet keys
    </button>
  </div>
);

// ---- The list ----------------------------------------------------------------------

export const CampaignsPage: React.FC = () => {
  const { space, personId, navigate } = useCrm();
  const crm = useCrmState();
  const { me } = usePeople();
  const mail = useMailStore(personId);
  const { hasKeys } = useMailjetSenders();
  const campaigns = campaignsIn(crm, space.id);

  const create = () => {
    const account = mail.accounts.find((a) => a.id === mail.lastAccountId) ?? mail.accounts[0];
    const made = saveCampaign(personId, newCampaign(space.id, personId, { name: account?.name || me.name, address: account?.email ?? '' }));
    if (made) navigate({ page: 'campaign', id: made.id });
  };

  return (
    <div className="crm-view">
      <PageHeader icon={CAMPAIGNS_ICON} title="Campaigns" count={`${campaigns.length}`} onCreate={create} createLabel="New campaign" />
      <div className="crm-view__body crm-view__body--padded">
        {!hasKeys && <KeysBanner />}
        {campaigns.length === 0 ? (
          <p className="crm-empty-inline">
            No campaigns yet. Send one email, or a short sequence with follow-ups, to a group of leads or contacts. Only people who may get campaign emails get one (set it on each
            person, or for many at once in a list).
          </p>
        ) : (
          <div className="crm-table-wrap">
            <table className="crm-table campaign-table">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Status</th>
                  <th data-numeric="">People</th>
                  <th data-numeric="">Opened</th>
                  <th data-numeric="">Clicked</th>
                  <th data-numeric="">Replied</th>
                  <th>Next email</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((c) => {
                  const n = campaignNumbers(c);
                  return (
                    <tr key={c.id} onClick={() => navigate({ page: 'campaign', id: c.id })} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && navigate({ page: 'campaign', id: c.id })}>
                      <td data-name="">
                        <span className="campaign-table__name">{c.name}</span>
                        <span className="campaign-table__sub">
                          {c.steps.length === 1 ? 'One email' : `${c.steps.length} emails`} · {RECORD_TYPES[c.recordType].pluralLabel.toLowerCase()}
                        </span>
                      </td>
                      <td>
                        <span className="crm-pill" data-color={STATUS[c.status].color}>
                          <span className="crm-pill__dot" />
                          {STATUS[c.status].label}
                        </span>
                      </td>
                      <td data-numeric="">{c.recipients.length || '–'}</td>
                      <td data-numeric="">{pct(n.opened, n.delivered)}</td>
                      <td data-numeric="">{pct(n.clicked, n.delivered)}</td>
                      <td data-numeric="">{n.replied || '–'}</td>
                      <td>{nextEmailText(c) || (c.status === 'draft' ? `Changed ${formatRelative(c.updatedAt)}` : '')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

// ---- One campaign ------------------------------------------------------------------------

const Section: React.FC<{ title: string; hint?: React.ReactNode; children: React.ReactNode; label?: string }> = ({ title, hint, children, label }) => (
  <section className="campaign__section" aria-label={label ?? title}>
    <div>
      <h3 className="campaign__title">{title}</h3>
      {hint && <p className="campaign__hint">{hint}</p>}
    </div>
    <div className="campaign__body">{children}</div>
  </section>
);

/** One email of the campaign: its subject and text, and for a follow-up, when and to whom. */
const StepCard: React.FC<{
  campaign: CrmCampaign;
  index: number;
  editable: boolean;
  onChange: (step: CampaignStep) => void;
  onRemove?: () => void;
}> = ({ campaign, index, editable, onChange, onRemove }) => {
  const { space, personId } = useCrm();
  const crm = useCrmState();
  const step = campaign.steps[index]!;
  const editor = useMailEditor('Write the email… Insert blanks such as [First name] from the toolbar.', index === 0 ? 'The first email' : `Follow-up ${index}`);
  const [subject, setSubject] = useState(step.subject);
  const subjectRef = useRef<HTMLInputElement>(null);
  const inSubject = useRef(false);
  const latest = useRef(step);
  latest.current = step;
  const timer = useRef<number | null>(null);
  const blanks = TEMPLATE_BLANKS.filter((b) => !('only' in b) || b.only === spaceKind(space));
  const templates = templatesFor(crm, personId, space.id).find((t) => t.space.id === space.id)?.templates ?? [];

  const pending = useRef<CampaignStep | null>(null);
  const later = (next: CampaignStep) => {
    pending.current = next;
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 600);
  };
  // Saved now: on leaving the subject or the text, so a click on Send never sends what was there before.
  const flush = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    if (pending.current) onChange(pending.current);
    pending.current = null;
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;

  useEffect(() => {
    if (!editor) return;
    editor.commands.setContent(step.html || '<p></p>');
    editor.setEditable(editable);
    const onUpdate = () => later({ ...latest.current, subject: subjectRef.current?.value ?? latest.current.subject, html: editor.getHTML() });
    const inText = () => (inSubject.current = false);
    const onBlur = () => flushRef.current();
    editor.on('update', onUpdate);
    editor.on('focus', inText);
    editor.on('blur', onBlur);
    return () => {
      editor.off('update', onUpdate);
      editor.off('focus', inText);
      editor.off('blur', onBlur);
    };
    // Loaded once per email; typing changes it from here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, step.id, editable]);
  useEffect(() => setSubject(step.subject), [step.id, step.subject]);
  // Whatever was typed last is saved, also when the page is left.
  useEffect(() => () => flushRef.current(), []);

  const insertBlank = (label: string) => {
    const text = `[${label}]`;
    const input = subjectRef.current;
    if (inSubject.current && input) {
      const start = input.selectionStart ?? subject.length;
      const end = input.selectionEnd ?? start;
      const next = subject.slice(0, start) + text + subject.slice(end);
      setSubject(next);
      later({ ...latest.current, subject: next });
      return;
    }
    editor?.chain().focus().insertContent(text).run();
  };

  const tools = editable && (
    <>
      {templates.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<button type="button" className="mail-editor__button mail-editor__templates" onMouseDown={(e) => e.preventDefault()} />}>
            Templates <ChevronDown size={12} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="mail-menu">
            <DropdownMenuLabel>Start from a template</DropdownMenuLabel>
            {templates.map((t) => (
              <DropdownMenuItem
                key={t.id}
                onClick={() => {
                  editor?.commands.setContent(t.html);
                  const nextSubject = subject.trim() ? subject : t.subject;
                  setSubject(nextSubject);
                  onChange({ ...latest.current, subject: nextSubject, html: t.html });
                }}
              >
                <span className="mail-menu__label">{t.name}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger render={<button type="button" className="mail-editor__button mail-editor__templates" title="Put a blank where the cursor is (in the subject or the text)" onMouseDown={(e) => e.preventDefault()} />}>
          Insert a blank <ChevronDown size={12} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="mail-menu">
          {blanks.map((b) => (
            <DropdownMenuItem key={b.key} onClick={() => insertBlank(b.label)}>
              <span className="mail-menu__label">[{b.label}]</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );

  const numbers = step.sentAt ? campaignNumbers(campaign, step.id) : null;
  return (
    <article className="campaign-step" aria-label={index === 0 ? 'The first email' : `Follow-up ${index}`}>
      <header className="campaign-step__head">
        <strong>{index === 0 ? 'The first email' : `Follow-up ${index}`}</strong>
        {index > 0 &&
          (editable ? (
            <span className="campaign-step__when">
              <input
                className="crm-input campaign-step__days"
                type="number"
                min={1}
                max={90}
                value={step.afterDays}
                aria-label="Days after the email before"
                onChange={(e) => onChange({ ...step, afterDays: Math.min(90, Math.max(1, Number(e.target.value) || 1)) })}
              />
              days later, to the people
              <label className="crm-control crm-control--select">
                <select value={step.who} aria-label="Who it goes to" onChange={(e) => onChange({ ...step, who: e.target.value as FollowUpWho })}>
                  {WHO.map((w) => (
                    <option key={w.value} value={w.value}>
                      {w.label}
                    </option>
                  ))}
                </select>
              </label>
            </span>
          ) : (
            <span className="campaign-step__when">
              {step.afterDays} day{step.afterDays === 1 ? '' : 's'} later, to the people {WHO.find((w) => w.value === step.who)?.label}
            </span>
          ))}
        {onRemove && editable && (
          <button type="button" className="crm-icon-btn" onClick={onRemove} aria-label={`Remove follow-up ${index}`} title="Remove this follow-up">
            <Trash2 size={13} />
          </button>
        )}
      </header>
      {numbers && (
        <p className="campaign-step__numbers">
          Sent {formatFullDate(step.sentAt)} to {numbers.sent} {numbers.sent === 1 ? 'person' : 'people'} · opened {pct(numbers.opened, numbers.delivered)} · clicked {pct(numbers.clicked, numbers.delivered)}
          {numbers.bounced ? ` · ${numbers.bounced} bounced` : ''}
          {numbers.failed ? ` · ${numbers.failed} not sent` : ''}
        </p>
      )}
      <label className="campaign-step__subject">
        <span className="crm-form__label">Subject</span>
        <input
          ref={subjectRef}
          className="crm-input"
          value={subject}
          disabled={!editable}
          placeholder={index === 0 ? 'e.g. Route planning for [Organization]' : 'e.g. Did you see this, [First name]?'}
          onFocus={() => (inSubject.current = true)}
          onBlur={flush}
          onChange={(e) => {
            setSubject(e.target.value);
            later({ ...latest.current, subject: e.target.value, html: editor?.getHTML() ?? latest.current.html });
          }}
        />
      </label>
      <MailEditorView editor={editor} extra={tools} className="campaign-step__editor" />
    </article>
  );
};

const toLocalInput = (iso: string | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const CampaignPage: React.FC<{ id: string }> = ({ id }) => {
  const { space, personId, people, canEdit, navigate } = useCrm();
  const crm = useCrmState();
  const { me } = usePeople();
  const mail = useMailStore(personId);
  const { hasKeys, senders, problem: sendersProblem } = useMailjetSenders();
  const campaign = crm.campaigns.find((c) => c.id === id && c.spaceId === space.id);
  const [name, setName] = useState(campaign?.name ?? '');
  const [when, setWhen] = useState<'now' | 'later'>(campaign?.sendAt ? 'later' : 'now');
  const [sendAt, setSendAt] = useState(toLocalInput(campaign?.sendAt) || toLocalInput(new Date(Date.now() + 60 * 60_000).toISOString()));
  const [testTo, setTestTo] = useState(mail.accounts.find((a) => a.id === mail.lastAccountId)?.email ?? mail.accounts[0]?.email ?? '');
  const [testStep, setTestStep] = useState(0);
  const [busy, setBusy] = useState<null | 'test' | 'start' | 'results'>(null);
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [showLeftOut, setShowLeftOut] = useState(false);
  useEffect(() => setName(campaign?.name ?? ''), [campaign?.id, campaign?.name]);

  const audience = useMemo(() => (campaign ? audienceOf(crm, campaign) : { included: [], leftOut: [] }), [crm, campaign]);
  const views = useMemo(() => (campaign ? viewsFor(crm, personId, space.id, campaign.recordType) : []), [crm, personId, space.id, campaign]);

  // Blanks nobody filled in, per person: said before it goes out.
  const missing = useMemo(() => {
    if (!campaign || campaign.status !== 'draft') return [] as { label: string; people: number }[];
    const counts = new Map<string, Set<string>>();
    for (const person of audience.included) {
      for (const step of campaign.steps) {
        for (const label of renderFor(crm, personId, me.name, campaign, step, person).missing) {
          if (!counts.has(label)) counts.set(label, new Set());
          counts.get(label)!.add(person.id);
        }
      }
    }
    return [...counts.entries()].map(([label, ids]) => ({ label, people: ids.size }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audience.included, campaign?.steps, campaign?.status]);

  if (!campaign) {
    return (
      <div className="crm-view">
        <PageHeader icon={CAMPAIGNS_ICON} title="Campaigns" count="" onCreate={() => navigate({ page: 'campaigns' })} createLabel="All campaigns" />
        <div className="crm-view__body crm-view__body--padded">
          <p className="crm-empty-inline">This campaign isn’t here: it was deleted, or it belongs to another space.</p>
        </div>
      </div>
    );
  }

  const started = campaign.status !== 'draft';
  const editable = canEdit && !started;
  // Changes merge into the campaign as it is now in the store (an email's text is saved a moment after typing).
  const current = () => crmState().campaigns.find((c) => c.id === campaign.id) ?? campaign;
  const change = (patch: Partial<CrmCampaign>) => saveCampaign(personId, { ...current(), ...patch });
  const changeStep = (stepId: string, step: CampaignStep) => {
    const latest = current();
    saveCampaign(personId, { ...latest, steps: latest.steps.map((s) => (s.id === stepId ? step : s)) });
  };
  const sender = senders ? senderValidated(senders, campaign.from.address) : null;
  const inMail = mail.accounts.some((a) => a.email.toLowerCase() === campaign.from.address.toLowerCase());
  const owner = people[campaign.ownerId];
  const numbers = campaignNumbers(campaign);

  const problems: string[] = [];
  if (!campaign.from.address) problems.push('Choose who it’s from.');
  if (sender === false) problems.push(`${campaign.from.address} isn’t validated in Mailjet yet.`);
  if (audience.included.length === 0) problems.push('Nobody in the chosen group may get campaign emails yet.');
  campaign.steps.forEach((s, i) => {
    const what = i === 0 ? 'The first email' : `Follow-up ${i}`;
    if (!s.subject.trim()) problems.push(`${what} has no subject.`);
    if (!s.html.replace(/<[^>]+>/g, '').trim()) problems.push(`${what} has no text.`);
  });

  const test = async () => {
    setBusy('test');
    setNote(null);
    try {
      await sendTest(personId, me.name, crm.campaigns.find((c) => c.id === campaign.id) ?? campaign, testStep, testTo.trim());
      setNote({ tone: 'ok', text: `Sent a test to ${testTo.trim()}.` });
    } catch (error) {
      setNote({ tone: 'error', text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(null);
    }
  };

  const start = async () => {
    const later = when === 'later';
    const at = later ? new Date(sendAt) : null;
    if (later && (!at || !Number.isFinite(at.getTime()) || at.getTime() < Date.now() - 60_000)) {
      setNote({ tone: 'error', text: 'Choose a time in the future, or send it now.' });
      return;
    }
    const followUps = campaign.steps.length - 1;
    const ok = await confirmAction({
      title: later ? `Schedule “${campaign.name}”?` : `Send “${campaign.name}” now?`,
      description:
        `It goes to ${audience.included.length} ${audience.included.length === 1 ? 'person' : 'people'}${later ? ` on ${formatFullDate(at!.toISOString())}` : ''}, through your Mailjet account` +
        (followUps ? `, with ${followUps} follow-up${followUps === 1 ? '' : 's'}.` : '.') +
        (missing.length ? ` Some have nothing for ${missing.map((m) => `[${m.label}]`).join(', ')}: it’s left out of their emails.` : '') +
        ' Follow-ups go out while LiferOS is open.',
      confirmLabel: later ? 'Schedule' : 'Send Now',
    });
    if (!ok) return;
    setNote(null);
    // The person who starts it sends it, with their Mailjet account.
    const saved = change({ ownerId: personId, status: later ? 'scheduled' : 'running', sendAt: later ? at!.toISOString() : undefined, problem: undefined });
    if (!saved || later) return;
    setBusy('start');
    try {
      const done = await sendStep(personId, me.name, saved.id, 0);
      const n = done ? campaignNumbers(done) : null;
      setNote({ tone: 'ok', text: n ? `Sent to ${n.sent} ${n.sent === 1 ? 'person' : 'people'}${n.failed ? `; ${n.failed} couldn’t be sent (see below)` : ''}.` : 'Sending…' });
    } catch (error) {
      setNote({ tone: 'error', text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(null);
    }
  };

  const refresh = async () => {
    setBusy('results');
    setNote(null);
    try {
      checkReplies(personId, campaign.id);
      await checkResults(personId, campaign.id);
      setNote({ tone: 'ok', text: 'Up to date with Mailjet.' });
    } catch (error) {
      setNote({ tone: 'error', text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(null);
    }
  };

  const stop = async () => {
    if (await confirmAction({ title: `Stop “${campaign.name}”?`, description: 'No more follow-ups go out. What was sent stays sent, and its results keep coming in.', confirmLabel: 'Stop Campaign' })) {
      change({ status: 'stopped' });
    }
  };

  const remove = async () => {
    if (
      await confirmAction({
        title: `Delete “${campaign.name}”?`,
        description: started ? 'Its results go too, and it’s taken off people’s timelines. Emails already sent stay sent.' : 'The draft is deleted.',
        confirmLabel: 'Delete Campaign',
      })
    ) {
      deleteCampaign(personId, campaign.id);
      navigate({ page: 'campaigns' });
    }
  };

  const leftOutGroups = (Object.keys(LEFT_OUT_LABEL) as LeftOut[])
    .map((why) => ({ why, records: audience.leftOut.filter((l) => l.why === why).map((l) => l.record) }))
    .filter((g) => g.records.length);
  const mine = campaign.ownerId === personId;
  const fromChoices = mail.accounts.map((a) => ({ address: a.email, name: a.name || me.name }));

  return (
    <div className="crm-view campaign-page">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <button type="button" className="crm-breadcrumbs__root" onClick={() => navigate({ page: 'campaigns' })}>
            <span aria-hidden="true">{CAMPAIGNS_ICON}</span>
            Campaigns
          </button>
          <span className="crm-breadcrumbs__sep" aria-hidden="true">
            /
          </span>
          <span className="crm-breadcrumbs__current">{campaign.name}</span>
          <span className="crm-pill" data-color={STATUS[campaign.status].color}>
            <span className="crm-pill__dot" />
            {STATUS[campaign.status].label}
          </span>
        </nav>
        <div className="crm-page-header__actions">
          {started && mine && (
            <button type="button" className="btn-modern-ghost" onClick={() => void refresh()} disabled={busy !== null || !hasKeys}>
              <RefreshCw size={13} className={busy === 'results' ? 'mail-spin' : undefined} /> Check results now
            </button>
          )}
          {(campaign.status === 'running' || campaign.status === 'scheduled') && canEdit && (
            <button type="button" className="btn-modern-ghost" onClick={() => void stop()}>
              <Square size={13} /> Stop
            </button>
          )}
          {canEdit && (
            <button type="button" className="crm-icon-btn" onClick={() => void remove()} aria-label="Delete campaign" title="Delete campaign">
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </header>

      <div className="crm-view__body crm-view__body--padded">
        <div className="campaign">
          {!hasKeys && <KeysBanner />}
          {campaign.problem && (
            <p className="crm-banner" data-tone="error" role="alert">
              <AlertTriangle size={14} /> {campaign.problem}
            </p>
          )}
          {note && (
            <p className="crm-banner" data-tone={note.tone === 'error' ? 'error' : 'info'} role="status">
              {note.tone === 'ok' ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />} {note.text}
            </p>
          )}

          {started && (
            <section className="campaign__numbers" aria-label="How it’s going">
              {[
                ['People', `${numbers.people}`],
                ['Delivered', `${numbers.delivered}`],
                ['Opened', pct(numbers.opened, numbers.delivered)],
                ['Clicked', pct(numbers.clicked, numbers.delivered)],
                ['Replied', `${numbers.replied}`],
                ['Unsubscribed', `${numbers.unsubscribed}`],
              ].map(([label, value]) => (
                <div key={label} className="campaign__number">
                  <span className="campaign__number-label">{label}</span>
                  <span className="campaign__number-value">{value}</span>
                </div>
              ))}
              <p className="campaign__numbers-note">
                {owner ? `Sent through ${mine ? 'your' : `${firstName(owner.name)}’s`} Mailjet account. ` : ''}
                {nextEmailText(campaign) ? `Next email: ${nextEmailText(campaign)}. ` : ''}
                {campaign.checkedAt ? `Results checked ${formatRelative(campaign.checkedAt)}.` : 'Results come in while LiferOS is open.'}
              </p>
            </section>
          )}

          <Section title="Name" hint="Only you and others in this space see it.">
            <input
              className="crm-input"
              value={name}
              disabled={!canEdit}
              aria-label="Campaign name"
              onChange={(e) => setName(e.target.value)}
              onBlur={() => name.trim() && name.trim() !== campaign.name && change({ name: name.trim() })}
            />
          </Section>

          <Section
            title="Who gets it"
            hint={
              campaign.audience === 'business'
                ? 'A business campaign goes to people who agreed and to business contacts. Nobody who unsubscribed gets it.'
                : 'A consumer campaign goes only to people who agreed. Nobody who unsubscribed gets it.'
            }
          >
            {started ? (
              <p className="campaign__line">
                {campaign.recipients.length} {campaign.recipients.length === 1 ? 'person' : 'people'} ({RECORD_TYPES[campaign.recordType].pluralLabel.toLowerCase()}), fixed when the first email went
                out.
              </p>
            ) : (
              <>
                <div className="campaign__controls">
                  <SegmentedControl
                    ariaLabel="Leads or contacts"
                    size="small"
                    value={campaign.recordType}
                    options={[
                      { value: 'lead', label: 'Leads' },
                      { value: 'contact', label: 'Contacts' },
                    ]}
                    onChange={(recordType) => editable && change({ recordType, viewId: undefined, filters: [] })}
                  />
                  <label className="crm-control crm-control--select">
                    <select
                      aria-label="Which of them"
                      value={campaign.viewId ?? ''}
                      disabled={!editable}
                      onChange={(e) => {
                        const view = views.find((v) => v.id === e.target.value);
                        change({ viewId: view?.id, filters: view?.filters ?? [] });
                      }}
                    >
                      <option value="">All {RECORD_TYPES[campaign.recordType].pluralLabel.toLowerCase()}</option>
                      {views.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <SegmentedControl
                    ariaLabel="Business or consumer campaign"
                    size="small"
                    value={campaign.audience}
                    options={[
                      { value: 'business', label: 'Business' },
                      { value: 'consumer', label: 'Consumers' },
                    ]}
                    onChange={(audienceKind) => editable && change({ audience: audienceKind })}
                  />
                </div>
                <p className="campaign__line" aria-live="polite">
                  <strong>
                    {audience.included.length} {audience.included.length === 1 ? 'person gets' : 'people get'} it.
                  </strong>{' '}
                  {audience.leftOut.length > 0 && (
                    <button type="button" className="crm-timeline__link" onClick={() => setShowLeftOut((v) => !v)}>
                      {audience.leftOut.length} left out {showLeftOut ? '(hide)' : '(see who and why)'}
                    </button>
                  )}
                </p>
                {showLeftOut && (
                  <div className="campaign__left-out">
                    {leftOutGroups.map((g) => (
                      <div key={g.why}>
                        <span className="crm-form__label">
                          {LEFT_OUT_LABEL[g.why]} ({g.records.length})
                        </span>
                        <p className="campaign__names">
                          {g.records.slice(0, 40).map((r, i) => (
                            <React.Fragment key={r.id}>
                              {i > 0 && ', '}
                              <button type="button" className="crm-timeline__link" onClick={() => navigate({ page: 'record', type: r.type, id: r.id })}>
                                {recordTitle(r)}
                              </button>
                            </React.Fragment>
                          ))}
                          {g.records.length > 40 ? ` and ${g.records.length - 40} more` : ''}
                        </p>
                      </div>
                    ))}
                    <p className="campaign__hint">Set who may get campaign emails on each person (Campaign emails), or for many at once: select them in the list, then Campaign emails.</p>
                  </div>
                )}
              </>
            )}
          </Section>

          <Section title="From" hint="Replies and unsubscribe requests come to this address. LiferOS reads them in Mail when it’s one of your mailboxes there.">
            {editable ? (
              fromChoices.length ? (
                <label className="crm-control crm-control--select campaign__from">
                  <select
                    aria-label="From"
                    value={campaign.from.address}
                    onChange={(e) => {
                      const choice = fromChoices.find((f) => f.address === e.target.value);
                      if (choice) change({ from: choice });
                    }}
                  >
                    {!fromChoices.some((f) => f.address === campaign.from.address) && <option value={campaign.from.address}>{campaign.from.address || 'Choose an address'}</option>}
                    {fromChoices.map((f) => (
                      <option key={f.address} value={f.address}>
                        {f.name} &lt;{f.address}&gt;
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <div className="campaign__controls">
                  <input className="crm-input" aria-label="Sender name" value={campaign.from.name} placeholder="Your name" onChange={(e) => change({ from: { ...campaign.from, name: e.target.value } })} />
                  <input className="crm-input" aria-label="Sender address" value={campaign.from.address} placeholder="you@yourcompany.com" onChange={(e) => change({ from: { ...campaign.from, address: e.target.value.trim() } })} />
                </div>
              )
            ) : (
              <p className="campaign__line">
                {campaign.from.name} &lt;{campaign.from.address}&gt;
              </p>
            )}
            {campaign.from.address && sender === true && (
              <p className="settings-note" data-tone="ok">
                <CheckCircle2 size={12} /> Validated in Mailjet.
              </p>
            )}
            {campaign.from.address && sender === false && (
              <p className="settings-note" data-tone="error">
                <AlertTriangle size={12} /> Not validated in Mailjet yet. Add it under{' '}
                <a href={MAILJET_SENDERS_URL} target="_blank" rel="noreferrer" className="settings-link">
                  Senders &amp; domains
                </a>{' '}
                and confirm the email Mailjet sends.
              </p>
            )}
            {sendersProblem && <p className="settings-note" data-tone="error">{sendersProblem}</p>}
            {campaign.from.address && !inMail && (
              <p className="settings-note">This address isn’t one of your mailboxes in Mail, so LiferOS can’t see replies or unsubscribe requests sent to it. Add it in Mail.</p>
            )}
          </Section>

          <Section
            title="Emails"
            hint="Each person gets their own copy with the blanks filled in. Anyone who replies, unsubscribes or bounces gets no more follow-ups. Every email ends with an Unsubscribe link."
          >
            {campaign.steps.map((step, index) => (
              <StepCard
                key={step.id}
                campaign={campaign}
                index={index}
                editable={canEdit && !step.sentAt && (campaign.status === 'draft' || (campaign.status === 'running' && index > 0) || (campaign.status === 'scheduled' && index > 0))}
                onChange={(next) => changeStep(step.id, next)}
                onRemove={index > 0 && !step.sentAt ? () => change({ steps: current().steps.filter((s) => s.id !== step.id) }) : undefined}
              />
            ))}
            {canEdit && (campaign.status === 'draft' || campaign.status === 'running' || campaign.status === 'scheduled') && campaign.steps.length < 6 && (
              <button type="button" className="btn-modern-ghost campaign__add" onClick={() => change({ steps: [...current().steps, newFollowUp()] })}>
                <Plus size={13} /> Add a follow-up
              </button>
            )}
            <label className="mail-check">
              <input type="checkbox" checked={campaign.track} disabled={!editable} onChange={(e) => change({ track: e.target.checked })} />
              See who opens the emails and clicks their links (Mailjet tracks it)
            </label>
          </Section>

          {!started && canEdit && (
            <Section title="Send" hint="Follow-ups go out while LiferOS is open; one that comes due while it’s closed goes out when you open it next.">
              <div className="campaign__controls">
                <span className="crm-form__label">Test</span>
                <label className="crm-control crm-control--select">
                  <select aria-label="Which email to test" value={testStep} onChange={(e) => setTestStep(Number(e.target.value))}>
                    {campaign.steps.map((s, i) => (
                      <option key={s.id} value={i}>
                        {i === 0 ? 'The first email' : `Follow-up ${i}`}
                      </option>
                    ))}
                  </select>
                </label>
                <input className="crm-input campaign__test-to" aria-label="Send the test to" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@yourcompany.com" />
                <button type="button" className="btn-modern-secondary" onClick={() => void test()} disabled={busy !== null || !hasKeys || !testTo.includes('@') || !campaign.from.address}>
                  {busy === 'test' ? 'Sending…' : 'Send a test'}
                </button>
              </div>
              <div className="campaign__controls">
                <SegmentedControl
                  ariaLabel="When it goes out"
                  size="small"
                  value={when}
                  options={[
                    { value: 'now', label: 'Now' },
                    { value: 'later', label: 'At a set time' },
                  ]}
                  onChange={setWhen}
                />
                {when === 'later' && <input className="crm-input campaign__at" type="datetime-local" aria-label="When" value={sendAt} onChange={(e) => setSendAt(e.target.value)} />}
              </div>
              {missing.length > 0 && (
                <p className="settings-note">
                  {missing.map((m) => `${m.people} ${m.people === 1 ? 'person has' : 'people have'} nothing for [${m.label}]`).join('; ')}: it’s left out of their emails.
                </p>
              )}
              {problems.length > 0 && (
                <ul className="campaign__problems">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
              <div>
                <button type="button" className="btn-modern-primary" onClick={() => void start()} disabled={busy !== null || !hasKeys || problems.length > 0}>
                  <Send size={13} /> {busy === 'start' ? 'Sending…' : when === 'later' ? 'Schedule' : `Send to ${audience.included.length} ${audience.included.length === 1 ? 'person' : 'people'}`}
                </button>
              </div>
            </Section>
          )}

          {campaign.status === 'scheduled' && canEdit && (
            <Section title="Send" hint="It goes out at the set time while LiferOS is open (or as soon as it’s opened after that).">
              <p className="campaign__line">Goes out {campaign.sendAt ? formatFullDate(campaign.sendAt) : 'soon'}.</p>
              <div>
                <button type="button" className="btn-modern-secondary" onClick={() => change({ status: 'draft', sendAt: undefined })}>
                  Back to draft
                </button>
              </div>
            </Section>
          )}

          {started && campaign.recipients.length > 0 && (
            <Section title="People" hint="What happened to each email, from Mailjet.">
              <div className="crm-table-wrap">
                <table className="crm-table campaign-people">
                  <thead>
                    <tr>
                      <th>Name</th>
                      {campaign.steps.map((s, i) => (
                        <th key={s.id}>{i === 0 ? 'First email' : `Follow-up ${i}`}</th>
                      ))}
                      <th>Replied</th>
                    </tr>
                  </thead>
                  <tbody>
                    {campaign.recipients.map((r) => {
                      const record = crm.records.find((x) => x.id === r.recordId);
                      return (
                        <tr key={r.recordId}>
                          <td data-name="">
                            {record ? (
                              <button type="button" className="crm-timeline__link" onClick={() => navigate({ page: 'record', type: record.type, id: record.id })}>
                                {recordTitle(record)}
                              </button>
                            ) : (
                              r.email
                            )}
                            {r.stopped && <span className="campaign-people__out"> · out ({r.stopped})</span>}
                          </td>
                          {campaign.steps.map((s) => {
                            const d = r.deliveries[s.id];
                            return (
                              <td key={s.id} title={d?.why}>
                                {d ? (
                                  <span className="crm-pill" data-color={SHORT[d.status].color}>
                                    <span className="crm-pill__dot" />
                                    {SHORT[d.status].label}
                                  </span>
                                ) : (
                                  '–'
                                )}
                              </td>
                            );
                          })}
                          <td>{r.repliedAt ? formatRelative(r.repliedAt) : '–'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
};
