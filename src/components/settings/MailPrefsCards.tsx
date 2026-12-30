import React, { useEffect, useState } from 'react';
import { Plus, Sparkles, Tag, Trash2, Wand2, FileText, PenLine } from 'lucide-react';
import type { MailAccount, MailSignature } from '../../lib/mail/types';
import { updateMailAccount } from '../../lib/mail/accounts';
import { CATEGORY_COLORS, categoryIdFor, changeMailPrefs, mailPrefsOnline, useMailPrefs, type MyTemplate } from '../../lib/mail/prefs';
import { setCopilot, useCopilotChoice } from '../../lib/mail/copilot';
import { newId } from '../../lib/mail/localStore';
import { businessStatus, connectionName, type BusinessStatus } from '../../lib/business';
import { htmlToText, textToHtml } from '../../lib/mail/display';
import { isWebEdition } from '../../lib/edition';
import { confirmAction } from '../../lib/confirm';

/**
 * Settings → Mail's own parts beside the mailboxes: more signatures for a mailbox (one for new emails, one for
 * answers), how the inbox behaves (Focused and Other, Undo send, Nudges, keys), categories, the person's own
 * templates, and their Copilot (an agent in The Business). All but the signatures follow the person's account.
 */

/** A mailbox's extra signatures, and which goes where. */
export const SignaturesField: React.FC<{ personId: string; account: MailAccount }> = ({ personId, account }) => {
  const list = account.signatures ?? [];
  const save = (next: MailSignature[]) => updateMailAccount(personId, account.id, { signatures: next });
  const choice = (value: string | undefined) => (value === undefined ? '__main' : value === '' ? '__none' : value);
  const fromChoice = (v: string) => (v === '__main' ? undefined : v === '__none' ? '' : v);
  return (
    <div className="settings-field">
      <span className="settings-field__label">More signatures</span>
      {list.map((s, i) => (
        <div key={s.id} className="settings-signature">
          <input className="settings-input settings-input--text" value={s.name} onChange={(e) => save(list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} aria-label="Its name" placeholder="Its name (“Short”, “Formal”)" />
          <textarea className="settings-input settings-input--text" rows={2} value={s.text} onChange={(e) => save(list.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} aria-label="The signature" style={{ height: 'auto', padding: '0.5rem 0.65rem', resize: 'vertical' }} />
          <button type="button" className="icon-btn" aria-label={`Remove “${s.name || 'this signature'}”`} onClick={() => save(list.filter((_, j) => j !== i))}>
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <div>
        <button type="button" className="btn-modern-secondary" onClick={() => save([...list, { id: newId('sig'), name: '', text: '' }])}>
          <PenLine size={13} /> Add a signature
        </button>
      </div>
      {list.length > 0 && (
        <div className="settings-signature__pick">
          <label>
            New emails{' '}
            <select className="settings-input" value={choice(account.signatureForNew)} onChange={(e) => updateMailAccount(personId, account.id, { signatureForNew: fromChoice(e.target.value) })}>
              <option value="__main">My signature</option>
              {list.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name || 'Unnamed'}
                </option>
              ))}
              <option value="__none">None</option>
            </select>
          </label>
          <label>
            Replies and forwards{' '}
            <select className="settings-input" value={choice(account.signatureForReplies)} onChange={(e) => updateMailAccount(personId, account.id, { signatureForReplies: fromChoice(e.target.value) })}>
              <option value="__main">My signature</option>
              {list.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name || 'Unnamed'}
                </option>
              ))}
              <option value="__none">None</option>
            </select>
          </label>
        </div>
      )}
      <span className="settings-note">Writing an email, its Signature menu switches between them.</span>
    </div>
  );
};

const where = () => (mailPrefsOnline() ? 'With your account' : 'In this browser');

export const InboxCard: React.FC<{ personId: string }> = ({ personId }) => {
  const prefs = useMailPrefs(personId);
  const inbox = prefs.inbox;
  const set = (patch: Partial<typeof inbox>) => changeMailPrefs(personId, (p) => ({ inbox: { ...p.inbox, ...patch } }));
  return (
    <section className="settings-card">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #7d7aff, #4b49c7)' }}>
          <Wand2 size={16} />
        </span>
        <div style={{ flex: 1 }}>
          <div className="t-headline">Your inbox</div>
          <div className="t-footnote">{where()}</div>
        </div>
      </div>
      <label className="settings-field mail-check">
        <input type="checkbox" checked={inbox.focused} onChange={(e) => set({ focused: e.target.checked })} /> Split the Inbox into Focused and Other (mailings and notifications in Other)
      </label>
      <label className="settings-field">
        <span className="settings-field__label">Undo send</span>
        <select className="settings-input" value={inbox.undoSeconds} onChange={(e) => set({ undoSeconds: Number(e.target.value) as typeof inbox.undoSeconds })}>
          <option value={0}>Off: emails go at once</option>
          <option value={5}>5 seconds to take it back</option>
          <option value={10}>10 seconds</option>
          <option value={30}>30 seconds</option>
        </select>
      </label>
      <label className="settings-field mail-check">
        <input type="checkbox" checked={inbox.nudges} onChange={(e) => set({ nudges: e.target.checked })} /> Nudges: point out emails waiting for your answer, and ones you sent that nobody answered, after
        <select className="settings-input" value={inbox.nudgeDays} onChange={(e) => set({ nudgeDays: Number(e.target.value) })} disabled={!inbox.nudges} style={{ width: 'auto', marginLeft: '0.4rem' }}>
          {[2, 3, 5, 7].map((d) => (
            <option key={d} value={d}>
              {d} days
            </option>
          ))}
        </select>
      </label>
      <label className="settings-field mail-check">
        <input type="checkbox" checked={inbox.shortcuts} onChange={(e) => set({ shortcuts: e.target.checked })} /> Mail’s keys (R reply, E archive, J and K to move; ? lists them)
      </label>
    </section>
  );
};

export const CategoriesCard: React.FC<{ personId: string }> = ({ personId }) => {
  const prefs = useMailPrefs(personId);
  const [name, setName] = useState('');
  const save = (categories: typeof prefs.categories) => changeMailPrefs(personId, () => ({ categories }));
  return (
    <section className="settings-card">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #ff9f0a, #a64a00)' }}>
          <Tag size={16} />
        </span>
        <div style={{ flex: 1 }}>
          <div className="t-headline">Categories</div>
          <div className="t-footnote">Coloured labels for emails, kept on the mail server where it allows · {where()}</div>
        </div>
      </div>
      {prefs.categories.map((c, i) => (
        <div key={c.id} className="settings-category">
          <span className="mail-cat__swatch" data-color={c.color} aria-hidden="true" />
          <input className="settings-input settings-input--text" value={c.name} onChange={(e) => save(prefs.categories.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} aria-label="Name" />
          <select className="settings-input" value={c.color} onChange={(e) => save(prefs.categories.map((x, j) => (j === i ? { ...x, color: e.target.value as typeof c.color } : x)))} aria-label="Colour" style={{ width: 'auto' }}>
            {CATEGORY_COLORS.map((col) => (
              <option key={col} value={col}>
                {col}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="icon-btn"
            aria-label={`Delete “${c.name}”`}
            onClick={async () => {
              if (await confirmAction({ title: `Delete the category “${c.name}”?`, description: 'Emails lose this label.', confirmLabel: 'Delete' })) save(prefs.categories.filter((x) => x.id !== c.id));
            }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <form
        className="settings-category"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          save([...prefs.categories, { id: categoryIdFor(name, prefs.categories.map((c) => c.id)), name: name.trim(), color: CATEGORY_COLORS[prefs.categories.length % CATEGORY_COLORS.length]! }]);
          setName('');
        }}
      >
        <input className="settings-input settings-input--text" value={name} onChange={(e) => setName(e.target.value)} placeholder="A new category" aria-label="A new category" />
        <button type="submit" className="btn-modern-secondary" disabled={!name.trim()}>
          <Plus size={13} /> Add
        </button>
      </form>
    </section>
  );
};

export const TemplatesCard: React.FC<{ personId: string }> = ({ personId }) => {
  const prefs = useMailPrefs(personId);
  const [editing, setEditing] = useState<(MyTemplate & { text: string }) | null>(null);
  const save = () => {
    if (!editing || !editing.name.trim()) return;
    const t: MyTemplate = { id: editing.id, name: editing.name.trim(), subject: editing.subject, html: textToHtml(editing.text) };
    changeMailPrefs(personId, (p) => ({ templates: p.templates.some((x) => x.id === t.id) ? p.templates.map((x) => (x.id === t.id ? t : x)) : [...p.templates, t] }));
    setEditing(null);
  };
  return (
    <section className="settings-card">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #64d2ff, #096e90)' }}>
          <FileText size={16} />
        </span>
        <div style={{ flex: 1 }}>
          <div className="t-headline">My templates</div>
          <div className="t-footnote">Emails you write often, beside your CRM’s templates. Blanks like [First name] are filled in from the CRM · {where()}</div>
        </div>
        <button type="button" className="btn-modern-secondary" onClick={() => setEditing({ id: newId('tpl'), name: '', subject: '', html: '', text: '' })}>
          <Plus size={13} /> New
        </button>
      </div>
      {prefs.templates.length === 0 && !editing && <p className="settings-note">None yet.</p>}
      {prefs.templates.map((t) => (
        <div key={t.id} className="settings-row">
          <div>
            <div className="t-headline">{t.name}</div>
            <div className="t-footnote">{t.subject || '(keeps the subject)'}</div>
          </div>
          <div style={{ display: 'flex', gap: '0.3rem' }}>
            <button type="button" className="btn-modern-secondary" onClick={() => setEditing({ ...t, text: htmlToText(t.html) })}>
              Change
            </button>
            <button type="button" className="icon-btn" aria-label={`Delete “${t.name}”`} onClick={() => changeMailPrefs(personId, (p) => ({ templates: p.templates.filter((x) => x.id !== t.id) }))}>
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      ))}
      {editing && (
        <form
          className="settings-template"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <input className="settings-input settings-input--text" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="Its name" aria-label="Name" autoFocus />
          <input className="settings-input settings-input--text" value={editing.subject} onChange={(e) => setEditing({ ...editing, subject: e.target.value })} placeholder="Subject (left empty, a reply keeps its own)" aria-label="Subject" />
          <textarea className="settings-input settings-input--text" rows={6} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} placeholder={'Hi [First name],\n\n…'} aria-label="What it says" style={{ height: 'auto', padding: '0.5rem 0.65rem', resize: 'vertical' }} />
          <div style={{ display: 'flex', gap: '0.4rem', justifyContent: 'flex-end' }}>
            <button type="button" className="btn-modern-secondary" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="submit" className="btn-modern-primary" disabled={!editing.name.trim()}>
              Save
            </button>
          </div>
        </form>
      )}
    </section>
  );
};

/** Which agent in The Business is the person's Copilot in Mail and the calendar. */
export const CopilotCard: React.FC<{ personId: string }> = ({ personId }) => {
  const choice = useCopilotChoice(personId);
  const [status, setStatus] = useState<BusinessStatus | null | undefined>(undefined);
  const [companyId, setCompanyId] = useState<string | undefined>(choice?.companyId);
  useEffect(() => {
    if (isWebEdition) return setStatus(null);
    let alive = true;
    void businessStatus(companyId).then((s) => alive && setStatus(s));
    return () => {
      alive = false;
    };
  }, [companyId]);
  const agents = status ? [...(status.mailAssistant ? [status.mailAssistant] : []), ...status.agents.filter((a) => a.id !== status.mailAssistant?.id)] : [];
  const company = status?.companies.find((c) => c.id === (companyId ?? status.companyId));
  return (
    <section className="settings-card">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #bf5af2, #5e5ce6)' }}>
          <Sparkles size={16} />
        </span>
        <div style={{ flex: 1 }}>
          <div className="t-headline">Your Copilot</div>
          <div className="t-footnote">An agent in The Business that summarises emails, drafts replies, prepares and recaps meetings, and finds times · On this device</div>
        </div>
      </div>
      {status === undefined && <p className="settings-note">Asking The Business…</p>}
      {status === null && <p className="settings-note">The Copilot works in the desktop app, where The Business runs.</p>}
      {status && !status.running && <p className="settings-note">The Business isn’t running. Open The Company once to start it.</p>}
      {status?.running && (
        <>
          {status.companies.length > 1 && (
            <label className="settings-field">
              <span className="settings-field__label">Organization</span>
              <select className="settings-input" value={companyId ?? status.companyId ?? ''} onChange={(e) => setCompanyId(e.target.value)}>
                {status.companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="settings-field">
            <span className="settings-field__label">Agent</span>
            <select
              className="settings-input"
              value={choice?.companyId === (companyId ?? status.companyId) ? choice?.agentId : ''}
              onChange={(e) => {
                const agent = agents.find((a) => a.id === e.target.value);
                const cid = companyId ?? status.companyId;
                setCopilot(personId, agent && cid ? { companyId: cid, agentId: agent.id, agentName: agent.name, companyName: company?.name } : null);
              }}
            >
              <option value="">None (no Copilot)</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {connectionName(a)}
                  {a.id === status.mailAssistant?.id ? ' (LiferOS’s Mail assistant)' : ''}
                </option>
              ))}
            </select>
          </label>
          <p className="settings-note">Each request is a task in The Company carrying only the email or meeting you’re looking at. Nothing is sent or changed by it: drafts go into your reply for you to send.</p>
        </>
      )}
    </section>
  );
};
