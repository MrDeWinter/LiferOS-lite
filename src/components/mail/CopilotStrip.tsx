import React, { useEffect, useState } from 'react';
import { CalendarPlus, ChevronDown, Languages, Loader2, PenLine, Sparkles, X } from 'lucide-react';
import type { MailAccount, MailMessage } from '../../lib/mail/types';
import { htmlToText, personName } from '../../lib/mail/display';
import { newPartOf } from '../../lib/crm/emails';
import { useCopilotChoice, useCopilotRun } from '../../lib/mail/copilot';
import { usePeople } from '../../lib/people';
import { openSettings } from '../../lib/settings';
import { isWebEdition } from '../../lib/edition';
import { activeRegion } from '../../lib/region';
import { textToHtml } from '../../lib/mail/display';

/**
 * The Copilot above an email: The Company (the agent the person picked) summarises the conversation, drafts a reply
 * from a short instruction (in a tone and a length), or translates it. A draft goes into the reply for the person to
 * change and send; nothing is sent by the Copilot. It stays folded to one line until it's used.
 */

interface Summary {
  summary: string;
  points: string[];
  asks: string[];
  dates: string[];
}

const strings = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean).slice(0, 8) : []);

/** What the Copilot may read of an email: who, when, the subject, what it says (the earlier emails it quotes too, trimmed). */
export function emailForCopilot(account: MailAccount, message: MailMessage) {
  const text = message.text ?? htmlToText(message.html ?? '');
  return {
    mailbox: account.email,
    myName: account.name,
    from: message.from,
    to: message.to,
    cc: message.cc,
    date: message.date,
    subject: message.subject,
    newPart: newPartOf(text).slice(0, 8000),
    wholeText: text.slice(0, 14_000),
    files: message.files.map((f) => f.name),
  };
}

const languageName = () => {
  try {
    const code = (navigator.language || 'en').split('-')[0]!;
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? 'English';
  } catch {
    return 'English';
  }
};

export const CopilotStrip: React.FC<{ account: MailAccount; message: MailMessage; onDraft: (html: string) => void; onMeeting: () => void }> = ({ account, message, onDraft, onMeeting }) => {
  const { me } = usePeople();
  const choice = useCopilotChoice(me.id);
  const [open, setOpen] = useState<null | 'summary' | 'draft' | 'translate'>(null);
  const [instruction, setInstruction] = useState('');
  const [tone, setTone] = useState('friendly');
  const [length, setLength] = useState('short');
  const summary = useCopilotRun<Summary>(me.id, 'summary', (r) => ({ summary: String(r.summary ?? ''), points: strings(r.points), asks: strings(r.asks), dates: strings(r.dates) }));
  const draft = useCopilotRun<string>(me.id, 'draft', (r) => String(r.html ?? (r.text ? textToHtml(String(r.text)) : '')));
  const translation = useCopilotRun<{ language: string; text: string }>(me.id, 'translate', (r) => ({ language: String(r.language ?? ''), text: String(r.text ?? '') }));

  // Another email: start over.
  useEffect(() => {
    setOpen(null);
    summary.reset();
    draft.reset();
    translation.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message.uid, message.messageId]);

  // A draft that arrives goes into the reply.
  useEffect(() => {
    if (draft.state === 'done' && draft.result) {
      onDraft(draft.result);
      setOpen(null);
      draft.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.state]);

  if (isWebEdition) return null;

  const data = emailForCopilot(account, message);
  const asking = summary.state === 'asking' || draft.state === 'asking' || translation.state === 'asking';

  const summarise = () => {
    setOpen('summary');
    if (summary.state === 'idle' || summary.state === 'failed')
      summary.start({
        title: `Summarise: ${message.subject || 'an email'}`.slice(0, 120),
        brief: 'Summarise this email conversation for the person in a few sentences: what it’s about, what was agreed, what is asked of them, and any dates or deadlines. Plain words; leave out greetings and signatures.',
        data,
        shape: '{ "summary": "2 to 4 sentences", "points": ["what matters"], "asks": ["what they ask of the person"], "dates": ["dates or deadlines it mentions"] }',
      });
  };

  const askDraft = () =>
    draft.start({
      title: `Draft a reply to ${personName(message.from)}`.slice(0, 120),
      brief: `Draft the person’s reply to the newest email in this conversation, written as them (${account.name || 'the person'}). What they want to say: ${instruction.trim() || 'answer what was asked, helpfully'}. Tone: ${tone}. Length: ${length}. Write only the reply itself (a greeting and the words), without a signature and without quoting the email. Never promise anything the person didn’t say.`,
      data,
      shape: '{ "html": "the reply as simple HTML paragraphs (<p>…</p>)" }',
    });

  const translate = () => {
    setOpen('translate');
    if (translation.state === 'idle' || translation.state === 'failed')
      translation.start({
        title: `Translate: ${message.subject || 'an email'}`.slice(0, 120),
        brief: `Translate the newest email (newPart) into ${languageName()} for the person (their region is ${activeRegion().country || 'not set'}). Keep names, numbers and dates exactly. If it’s already in that language, say which language it is and give it back unchanged.`,
        data,
        shape: '{ "language": "the language it was written in", "text": "the translation, plain text with line breaks" }',
      });
  };

  return (
    <div className="mail-copilot" data-open={open ? '' : undefined}>
      <div className="mail-copilot__bar">
        <span className="mail-copilot__name">
          <Sparkles size={13} /> {choice ? `Copilot · ${choice.agentName ?? 'The Company'}` : 'Copilot'}
        </span>
        {!choice ? (
          <button type="button" className="mail-copilot__btn" onClick={() => openSettings('mail')}>
            Pick your Copilot in The Company…
          </button>
        ) : (
          <>
            <button type="button" className="mail-copilot__btn" onClick={summarise} disabled={asking && summary.state !== 'asking'}>
              {summary.state === 'asking' ? <Loader2 size={12} className="mail-spin" /> : null} Summarise
            </button>
            <button type="button" className="mail-copilot__btn" onClick={() => setOpen(open === 'draft' ? null : 'draft')}>
              <PenLine size={12} /> Draft a reply <ChevronDown size={11} />
            </button>
            <button type="button" className="mail-copilot__btn" onClick={translate} disabled={asking && translation.state !== 'asking'}>
              {translation.state === 'asking' ? <Loader2 size={12} className="mail-spin" /> : <Languages size={12} />} Translate
            </button>
            <button type="button" className="mail-copilot__btn" onClick={onMeeting}>
              <CalendarPlus size={12} /> Find a time
            </button>
          </>
        )}
        {open && (
          <button type="button" className="mail-copilot__close" aria-label="Close" onClick={() => setOpen(null)}>
            <X size={13} />
          </button>
        )}
      </div>

      {open === 'summary' && (
        <div className="mail-copilot__body" aria-live="polite">
          {summary.state === 'asking' && <p className="mail-copilot__wait">Asking {choice?.agentName ?? 'your Copilot'}… (a task in The Company{summary.identifier ? `, ${summary.identifier}` : ''})</p>}
          {summary.state === 'failed' && <p className="mail-copilot__problem">{summary.problem}</p>}
          {summary.result && (
            <>
              <p>{summary.result.summary}</p>
              {summary.result.points.length > 0 && (
                <ul>
                  {summary.result.points.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              )}
              {summary.result.asks.length > 0 && (
                <p>
                  <strong>Asks of you:</strong> {summary.result.asks.join(' · ')}
                </p>
              )}
              {summary.result.dates.length > 0 && (
                <p>
                  <strong>Dates:</strong> {summary.result.dates.join(' · ')}
                </p>
              )}
              <p className="mail-copilot__note">Written by {choice?.agentName ?? 'your Copilot'} from this email. Check what matters.</p>
            </>
          )}
        </div>
      )}

      {open === 'draft' && (
        <form
          className="mail-copilot__body mail-copilot__draft"
          onSubmit={(e) => {
            e.preventDefault();
            askDraft();
          }}
        >
          <input className="crm-input" value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="What should it say? (“Yes to Thursday, ask for the agenda”)" aria-label="What the reply should say" autoFocus />
          <select className="crm-input crm-select" value={tone} onChange={(e) => setTone(e.target.value)} aria-label="Tone">
            <option value="friendly">Friendly</option>
            <option value="formal">Formal</option>
            <option value="direct">Direct</option>
            <option value="warm">Warm</option>
          </select>
          <select className="crm-input crm-select" value={length} onChange={(e) => setLength(e.target.value)} aria-label="Length">
            <option value="short">Short</option>
            <option value="medium">Medium</option>
            <option value="long">Long</option>
          </select>
          <button type="submit" className="btn-modern-primary" disabled={draft.state === 'asking'}>
            {draft.state === 'asking' ? 'Writing…' : 'Draft It'}
          </button>
          {draft.state === 'failed' && <p className="mail-copilot__problem">{draft.problem}</p>}
          {draft.state === 'asking' && <p className="mail-copilot__wait">It goes into your reply when it’s ready; you change it and send it.</p>}
        </form>
      )}

      {open === 'translate' && (
        <div className="mail-copilot__body" aria-live="polite">
          {translation.state === 'asking' && <p className="mail-copilot__wait">Translating…</p>}
          {translation.state === 'failed' && <p className="mail-copilot__problem">{translation.problem}</p>}
          {translation.result && (
            <>
              <p className="mail-copilot__note">From {translation.result.language || 'its language'}:</p>
              <p className="mail-copilot__translation">{translation.result.text}</p>
            </>
          )}
        </div>
      )}
    </div>
  );
};
