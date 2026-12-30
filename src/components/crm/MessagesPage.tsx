import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, MessageCircle, UserPlus, Users, X } from 'lucide-react';
import type { Contact, Lead } from '../../types/crm';
import { createRecord, newId, useCrmState } from '../../lib/crm/store';
import { conversationsIn, formatPhone } from '../../lib/crm/phones';
import { recordTitle, recordTypesFor, statusesOf } from '../../lib/crm/schema';
import { formatFullDate, formatRelative } from '../../lib/crm/format';
import { openSettings } from '../../lib/settings';
import { confirmAction } from '../../lib/confirm';
import { adoptStranger, forgetStranger, strangersOf, useWhatsApp, type WaItem } from '../../lib/whatsapp/client';
import { gifInText } from '../../lib/giphy';
import { RecordAvatar } from './cells';
import { CallIcon, MediaIcon, callSentence } from './MessagesTab';
import { MESSAGES_ICON } from './icons';
import { SearchBox } from './NotesTasksPages';
import { firstName, useCrm } from './CrmContext';
import './messages.css';

/**
 * The CRM's Messages page: every WhatsApp conversation with a lead or contact in
 * this space, the newest first, each opening on its Messages tab. With a work
 * number, people who wrote but aren't in the CRM yet are listed too, to add or forget.
 */

interface Stranger {
  number: string;
  name?: string;
  last: WaItem;
  count: number;
}

export const MessagesPage: React.FC = () => {
  const { personId, people: everyone, space, navigate, canEdit } = useCrm();
  const crm = useCrmState();
  const wa = useWhatsApp(personId);
  const [query, setQuery] = useState('');
  const conversations = useMemo(() => conversationsIn(crm, new Set([space.id])), [crm, space.id]);
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return conversations;
    return conversations.filter((c) => `${recordTitle(c.record)} ${c.last.message?.text ?? c.last.call?.notes ?? ''}`.toLowerCase().includes(needle));
  }, [conversations, query]);

  // A work number's strangers belong to its owner: they're listed in their own spaces.
  const own = space.ownerId === personId;
  const strangerCount = own && wa.status?.mode === 'work' ? wa.status.strangers : 0;
  const [strangers, setStrangers] = useState<WaItem[]>([]);
  useEffect(() => {
    if (strangerCount === 0) {
      setStrangers([]);
      return;
    }
    let alive = true;
    strangersOf(personId)
      .then((r) => alive && setStrangers(r.items))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [strangerCount, personId]);
  const newcomers = useMemo(() => {
    const byNumber = new Map<string, Stranger>();
    for (const item of strangers) {
      const have = byNumber.get(item.number);
      if (!have) byNumber.set(item.number, { number: item.number, name: item.name, last: item, count: 1 });
      else {
        have.count += 1;
        if (item.at > have.last.at) have.last = item;
        if (item.name) have.name = item.name;
      }
    }
    return [...byNumber.values()].sort((a, b) => b.last.at.localeCompare(a.last.at));
  }, [strangers]);
  const hasLeads = recordTypesFor(space).includes('lead');

  /** Adds someone who wrote as a lead or contact; their messages then go on its timeline. */
  const add = async (who: Stranger, type: 'lead' | 'contact') => {
    const words = (who.name ?? '').trim().split(/\s+/).filter(Boolean);
    const first = words[0] ?? formatPhone(who.number);
    const last = words.slice(1).join(' ') || undefined;
    const base = { id: newId(type), spaceId: space.id, ownerId: personId, assignedTo: [personId], sharedWith: [], custom: {}, createdAt: '', updatedAt: '' };
    const record: Lead | Contact =
      type === 'lead'
        ? { ...base, type: 'lead', firstName: first, lastName: last, phone: `+${who.number}`, status: statusesOf(space, 'lead')[0]?.id ?? 'new', ...(space.sources.includes('WhatsApp') ? { source: 'WhatsApp' } : {}) }
        : { ...base, type: 'contact', firstName: first, lastName: last, mobile: `+${who.number}` };
    const saved = createRecord(personId, record);
    await adoptStranger(personId, who.number).catch(() => undefined);
    setStrangers((list) => list.filter((i) => i.number !== who.number));
    navigate({ page: 'record', type, id: saved.id, tab: 'messages' });
  };

  const forget = async (who: Stranger) => {
    const ok = await confirmAction({
      title: `Forget the messages from ${who.name ?? formatPhone(who.number)}?`,
      description: 'They’re removed from this computer. If they write again, they show up here again.',
      confirmLabel: 'Forget',
    });
    if (!ok) return;
    await forgetStranger(personId, who.number).catch(() => undefined);
    setStrangers((list) => list.filter((i) => i.number !== who.number));
  };

  const state = wa.status?.state;
  const status =
    wa.available === false ? (
      <span className="crm-wa-status">WhatsApp is linked in LiferOS on your computer</span>
    ) : state === 'open' ? (
      <span className="crm-wa-status" data-ok>
        <CheckCircle2 size={13} /> WhatsApp connected{wa.status?.me ? ` · ${formatPhone(wa.status.me.number)}` : ''}
      </span>
    ) : state === 'unlinked' ? (
      <button type="button" className="btn-modern-secondary" onClick={() => openSettings('phone')}>
        <MessageCircle size={13} /> Link WhatsApp
      </button>
    ) : state ? (
      <button type="button" className="crm-wa-status crm-timeline__link" onClick={() => openSettings('phone')}>
        WhatsApp: {state === 'qr' ? 'waiting for the code to be scanned' : state === 'connecting' || state === 'reconnecting' ? 'connecting…' : 'not connected'}
      </button>
    ) : null;

  const owner = firstName(everyone[space.ownerId]?.name ?? 'someone else');
  const empty = query
    ? 'No conversations match.'
    : wa.available === false
      ? 'WhatsApp conversations with people in this space show up here. WhatsApp is linked in LiferOS on your computer.'
      : state === 'unlinked'
        ? 'Link your WhatsApp (Settings → Phone) and your conversations with people in this space show up here.'
        : own
          ? 'No conversations yet. WhatsApp messages, texts and calls with people in this space show up here while LiferOS is open.'
          : `No conversations here yet. This space is ${owner}’s: your WhatsApp with someone in it comes here when you choose so on their Messages tab.`;

  return (
    <div className="crm-view">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <span className="crm-breadcrumbs__root" data-static="">
            <span aria-hidden="true">{MESSAGES_ICON}</span>
            Messages
          </span>
          <span className="crm-breadcrumbs__count">{conversations.length}</span>
        </nav>
        <div className="crm-page-header__actions">{status}</div>
      </header>
      <div className="crm-toolbar">
        <div className="crm-toolbar__quick">
          <SearchBox value={query} onChange={setQuery} placeholder="Search conversations" />
        </div>
      </div>
      <div className="crm-view__body crm-view__body--padded">
        {newcomers.length > 0 && (
          <section aria-label="Not in your CRM yet">
            <h3 className="crm-convos__head">Not in your CRM yet</h3>
            <p className="crm-convos__note">They wrote to your work number. Add them to keep the conversation on their timeline, or forget them.</p>
            <ul className="crm-convos">
              {newcomers.map((who) => (
                <li key={who.number} className="crm-convo">
                  <span className="crm-convo__text">
                    <span className="crm-convo__name">{who.name ?? formatPhone(who.number)}</span>
                    <span className="crm-convo__last">
                      {who.last.media && <MediaIcon media={who.last.media} />}
                      <span>
                        {who.name ? `${formatPhone(who.number)} · ` : ''}
                        {who.last.text || who.last.media}
                      </span>
                    </span>
                  </span>
                  <span className="crm-convo__side">
                    <time dateTime={who.last.at} title={formatFullDate(who.last.at)}>
                      {formatRelative(who.last.at)}
                    </time>
                    <span>{who.count === 1 ? '1 message' : `${who.count} messages`}</span>
                  </span>
                  {canEdit && (
                    <span className="crm-stranger__actions">
                      {hasLeads && (
                        <button type="button" className="btn-modern-secondary" onClick={() => void add(who, 'lead')}>
                          <UserPlus size={13} /> Add as lead
                        </button>
                      )}
                      <button type="button" className="btn-modern-secondary" onClick={() => void add(who, 'contact')}>
                        <Users size={13} /> Add as contact
                      </button>
                      <button type="button" className="crm-icon-btn" onClick={() => void forget(who)} aria-label={`Forget ${who.name ?? formatPhone(who.number)}`} title="Forget">
                        <X size={13} />
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        {newcomers.length > 0 && shown.length > 0 && <h3 className="crm-convos__head">In your CRM</h3>}
        {shown.length === 0 ? (
          <p className="crm-empty-inline">{empty}</p>
        ) : (
          <ul className="crm-convos">
            {shown.map((c) => {
              const m = c.last.message;
              const call = c.last.call;
              // A GIF sent by text is a link: it says GIF.
              const linked = m?.text ? gifInText(m.text) : null;
              const media = m?.media ?? (linked ? 'GIF' : undefined);
              const words = linked ? linked.text : m?.text;
              return (
                <li key={c.record.id}>
                  <button type="button" className="crm-convo" onClick={() => navigate({ page: 'record', type: c.record.type, id: c.record.id, tab: 'messages' })}>
                    <RecordAvatar record={c.record} size={32} />
                    <span className="crm-convo__text">
                      <span className="crm-convo__name">{recordTitle(c.record)}</span>
                      <span className="crm-convo__last">
                        {media && <MediaIcon media={media} />}
                        {call && <CallIcon call={call} />}
                        <span>
                          {m ? `${m.direction === 'out' ? 'You: ' : ''}${words || media || ''}` : call ? callSentence(call, firstName(recordTitle(c.record))) : ''}
                        </span>
                      </span>
                    </span>
                    <span className="crm-convo__side">
                      <time dateTime={c.last.at} title={formatFullDate(c.last.at)}>
                        {formatRelative(c.last.at)}
                      </time>
                      <span>{[c.count ? (c.count === 1 ? '1 message' : `${c.count} messages`) : '', c.calls ? (c.calls === 1 ? '1 call' : `${c.calls} calls`) : ''].filter(Boolean).join(' · ')}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
