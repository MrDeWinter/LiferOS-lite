import React, { useEffect, useMemo, useRef } from 'react';
import { usePeople, type Person } from '../../lib/people';
import { useMyCrm } from '../../lib/crm/useMyCrm';
import { answerCompanion, type CompanionJob, type CompanionOutcome } from '../../lib/companion/answers';
import { companionNative, everyoneFrom, reportCompanionState, tellPhoneHere } from '../../lib/companion/host';
import { addMailAccount, mailAccountsOf, newMailAccountId, removeMailAccount, updateMailAccount } from '../../lib/mail/accounts';
import { discoverServers, testMailbox } from '../../lib/mail/relay';
import type { MailAccount, MailServer } from '../../lib/mail/types';
import { putRelayOnTimelines, relayPeople } from '../../lib/relay/crmRelay';
import { markPhoneText, notePhoneHere, onPhoneTextsChange, phoneTextsState } from '../../lib/relay/phoneTexts';
import { crmState, onCrmChange } from '../../lib/crm/store';
import { phoneCountry } from '../../lib/whatsapp/crmWhatsApp';
import { useReplyWatch } from '../../lib/crm/useReplyWatch';
import { calendarState, liveEvents, subscribe as onCalendarChange } from '../../lib/calendar/store';
import { remindersBetween } from '../../lib/calendar/reminders';
import { useChatNotices } from '../../lib/companion/chat';
import { useApprovalNotices } from '../../lib/companion/notices';
import { useGameNotices } from '../../lib/companion/games';
import { catchUpTempleForPhone } from '../../lib/temple/phoneCatchUp';

const TEXT_LIMIT = 4000;

/**
 * The phone's texts and calls with CRM people, put on their timelines here while the computer can't be reached: each
 * made into the item LiferOS's server would make of it (vite-plugins/relay/server.mjs, itemOf, with the same ids), so
 * when the computer gets the same ones later, nothing is added twice. Texts LiferOS asked the phone to send are left
 * to the computer, which knows them by its own outbox.
 */
function logPhoneEvents(personId: string, deviceId: string, events: unknown): number {
  let put = 0;
  for (const raw of Array.isArray(events) ? events.slice(0, 500) : []) {
    const event = raw as { kind?: string; id?: unknown; number?: unknown; at?: unknown; history?: boolean; direction?: string; text?: unknown; seconds?: unknown; notes?: unknown; outbox?: unknown };
    const id = String(event?.id ?? '').slice(0, 100);
    const number = String(event?.number ?? '').replace(/[^\d+]/g, '');
    if (!id || !number || event.outbox) continue;
    const atMs = typeof event.at === 'number' ? event.at : Date.parse(String(event.at));
    const base = { id: `${deviceId}/${id}`, number, at: new Date(Number.isFinite(atMs) ? atMs : Date.now()).toISOString(), device: deviceId, ...(event.history ? { history: true } : {}) };
    if (event.kind === 'sms' && (event.direction === 'in' || event.direction === 'out')) {
      const text = String(event.text ?? '');
      put += putRelayOnTimelines(personId, { ...base, kind: 'sms', direction: event.direction, text: text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}…` : text });
    } else if (event.kind === 'call' && ['in', 'out', 'missed', 'declined'].includes(String(event.direction))) {
      put += putRelayOnTimelines(personId, { ...base, kind: 'call', direction: event.direction as 'in', seconds: Math.max(0, Math.min(86_400, Math.round(Number(event.seconds) || 0))) });
    } else if (event.kind === 'call-notes' && String(event.notes ?? '').trim()) {
      put += putRelayOnTimelines(personId, { ...base, kind: 'call-notes', notes: String(event.notes).trim().slice(0, TEXT_LIMIT) });
    }
  }
  return put;
}

const serverOf = (value: unknown, fallbackPort: number): MailServer => {
  const s = (value ?? {}) as Partial<MailServer>;
  const port = Number(s.port) || fallbackPort;
  return { host: String(s.host ?? '').trim(), port, secure: port === 993 || port === 465 };
};

/**
 * The mailboxes on this phone (LiferCompanion's own form, "Add a mailbox"): the same steps as Mail's own setup
 * (MailSetup.tsx): the address's servers found, the password tried on both before anything is kept, kept on this phone
 * only as the person's (one per address). Passwords never come back to the phone's screens.
 */
/**
 * The phone said how a text written in LiferOS went (SmsSender.kt, for a `ptext-` id): kept on the text, and a sent one
 * goes on the timelines of the CRM people it went to, under the same entry the phone's own copy joins.
 */
async function textSent(personId: string, deviceId: string, args: Record<string, unknown>): Promise<{ ok: true }> {
  const id = String(args.id ?? '');
  if (!/^ptext-[A-Za-z0-9_-]{6,40}$/.test(id)) throw new Error('That isn’t a text from LiferOS.');
  const ok = args.ok === true;
  await markPhoneText(id, ok, typeof args.error === 'string' ? args.error : undefined);
  const text = phoneTextsState().texts.find((x) => x.id === id);
  if (ok && text) putRelayOnTimelines(personId, { kind: 'sms', id, number: text.number, direction: 'out', at: new Date().toISOString(), text: text.text, device: deviceId, outbox: id }, phoneCountry());
  return { ok: true };
}

/**
 * Texts written anywhere in LiferOS that wait for this phone (relay/phoneTexts.ts): handed to the phone, which sends
 * each id once (SmsSender.kt). As on the computer's relay, the phone only texts people in the person's CRM: a text to
 * anyone else waits (the person may have just added them elsewhere, and the CRM here hears of it a moment later) and,
 * still nobody in the CRM after ten minutes, isn't handed over and says so.
 */
const TEXT_WAITS_FOR_CRM_MS = 10 * 60_000;

function useTextHandover(personId: string): void {
  useEffect(() => {
    const handed = new Set<string>();
    const refused = new Set<string>();
    const check = () => {
      const waiting = phoneTextsState().texts.filter((x) => x.status === 'waiting' && !handed.has(x.id));
      if (!waiting.length || crmState().status !== 'ready') return;
      const allowed = new Set(relayPeople(crmState(), personId, phoneCountry()).map((p) => p.number));
      const notes: unknown[] = [];
      for (const x of waiting) {
        if (!allowed.has(x.number)) {
          if (Date.now() - Date.parse(x.createdAt) < TEXT_WAITS_FOR_CRM_MS || refused.has(x.id)) continue;
          refused.add(x.id);
          void markPhoneText(x.id, false, 'Your phone only texts people in your CRM from LiferOS.').catch(() => refused.delete(x.id));
          continue;
        }
        handed.add(x.id);
        notes.push({ kind: 'text', key: `text:${x.id}`, id: x.id, number: x.number, text: x.text });
      }
      if (notes.length) tellPhoneHere(notes);
    };
    check();
    const offs = [onPhoneTextsChange(check), onCrmChange(check)];
    return () => offs.forEach((off) => off());
  }, [personId]);
}

/** How far ahead the phone is given its reminders: further than the news check's quarter of an hour ever stretches. */
const REMINDERS_AHEAD_MS = 36 * 3_600_000;

/**
 * The calendar's reminders for the next day and a half, handed to the phone whenever they change, as a whole list: it
 * rings each with an alarm of its own, nothing of LiferOS open (CalendarAlarms.kt), and takes back the ones gone.
 */
function useReminderAlarms(): void {
  useEffect(() => {
    let told = '';
    const tell = () => {
      const s = calendarState();
      if (s.status !== 'ready') return;
      const now = Date.now();
      const list = remindersBetween(liveEvents(s), new Date(now - 10 * 60_000), new Date(now + REMINDERS_AHEAD_MS));
      const said = JSON.stringify(list);
      if (said === told) return;
      told = said;
      tellPhoneHere([{ kind: 'reminders', key: 'reminders', list }]);
    };
    tell();
    const off = onCalendarChange(tell);
    // A new hour brings new reminders into reach.
    const timer = window.setInterval(tell, 15 * 60_000);
    return () => {
      off();
      window.clearInterval(timer);
    };
  }, []);
}

async function phoneMailboxes(personId: string, op: string, args: Record<string, unknown>): Promise<unknown> {
  const list = () => ({ mailboxes: mailAccountsOf(personId).map((a) => ({ id: a.id, email: a.email, name: a.name })) });
  if (op === 'mailboxes') return list();
  if (op === 'mailbox-find') {
    const servers = await discoverServers(String(args.email ?? '').trim());
    return { found: servers.found, imap: servers.imap, smtp: servers.smtp, username: servers.username, sentAutomatically: servers.sentAutomatically, ...(servers.note ? { note: servers.note } : {}) };
  }
  if (op === 'mailbox-add') {
    const email = String(args.email ?? '').trim().toLowerCase();
    const password = String(args.password ?? '');
    if (!email || !password) throw new Error('The address and its password are both needed.');
    const account: MailAccount = {
      id: newMailAccountId(),
      email,
      name: String(args.name ?? '').trim(),
      username: String(args.username ?? '').trim() || email,
      password,
      imap: serverOf(args.imap, 993),
      smtp: serverOf(args.smtp, 465),
      sentAutomatically: Boolean(args.sentAutomatically),
      signature: '',
      addedAt: new Date().toISOString(),
    };
    // Sending may have worked on the other usual port: the one that did is kept.
    const tested = await testMailbox(account);
    const same = mailAccountsOf(personId).find((a) => a.email.toLowerCase() === email);
    if (same) updateMailAccount(personId, same.id, { ...account, id: same.id, smtp: tested.smtp, signature: same.signature });
    else addMailAccount(personId, { ...account, smtp: tested.smtp });
    return list();
  }
  if (op === 'mailbox-remove') {
    removeMailAccount(personId, String(args.id ?? ''));
    return list();
  }
  throw new Error('This LiferOS doesn’t know that yet. Update LiferCompanion.');
}

/**
 * LiferOS inside LiferCompanion (host.ts): answers the phone's questions here, with the person's own rights and the
 * same steps as the computer's window, when the computer can't be reached. Mounted only in that hidden view.
 */
export const CompanionHost: React.FC<{ me: Person }> = ({ me }) => {
  const { people } = usePeople();
  const everyone = useMemo(() => everyoneFrom(people), [people]);
  // The CRM is loaded here, as on the computer, so the phone's CRM and Mail find it ready.
  useMyCrm();
  // What's new in chat and requests waiting for the person go to the phone as notifications (OnlineRunner shows them
  // only while the computer can't be reached, since otherwise the computer's window tells it).
  useChatNotices(me.id, everyone, true);
  useApprovalNotices(me.id, everyone, true);
  useGameNotices(me.id, everyone, true);
  useTextHandover(me.id);
  // The person's background work that needs no secrets, done here too: leads past their reply target, reminders.
  useReplyWatch(me.id, { whenHidden: true });
  useReminderAlarms();
  const meRef = useRef(me);
  meRef.current = me;
  const everyoneRef = useRef(everyone);
  everyoneRef.current = everyone;

  useEffect(() => {
    const native = companionNative();
    if (!native) return;
    const host = {
      ask: async (id: string, job: CompanionJob) => {
        const phoneOnly = (job.area as string) === 'phone';
        // This phone is here with LiferCompanion, so texts can be written for it anywhere in LiferOS.
        notePhoneHere(job.device.id, job.device.name);
        // The Temple or the games on the phone's screen (Today carries the levels too): read again and their XP counted
        // here first (phoneCatchUp.ts).
        if (job.area === 'temple' || job.area === 'games' || job.area === 'today') {
          try {
            await catchUpTempleForPhone(meRef.current.id, meRef.current.earlierQuestIds);
          } catch {
            // counting is caught up next time; the answer still goes
          }
        }
        let outcome: CompanionOutcome;
        try {
          outcome =
            phoneOnly && job.op === 'events'
              ? { ok: true, answer: { put: logPhoneEvents(meRef.current.id, job.device.id, job.args.events) } }
              : phoneOnly && job.op === 'text-sent'
                ? { ok: true, answer: await textSent(meRef.current.id, job.device.id, job.args ?? {}) }
              : phoneOnly
                ? { ok: true, answer: await phoneMailboxes(meRef.current.id, job.op, job.args ?? {}) }
                : await answerCompanion(meRef.current, job, everyoneRef.current);
        } catch (error) {
          outcome = { ok: false, error: error instanceof Error ? error.message : String(error) };
        }
        try {
          native.answered(id, JSON.stringify(outcome));
        } catch {
          // the phone has gone
        }
      },
      // Mailboxes the person sent from the computer (Settings → Phone): kept here as theirs on this phone, one per
      // address (a newer copy replaces the one here).
      putMailboxes: (list: MailAccount[]) => {
        const personId = meRef.current.id;
        const here = mailAccountsOf(personId);
        for (const sent of Array.isArray(list) ? list : []) {
          if (!sent?.email || !sent.password) continue;
          // A mailbox from a LiferOS before signatures has none; Write email expects one (empty is none).
          const account = { ...sent, signature: sent.signature ?? '' };
          const same = here.find((a) => a.email.toLowerCase() === account.email.toLowerCase());
          if (same) updateMailAccount(personId, same.id, { ...account, id: same.id });
          else addMailAccount(personId, { ...account, id: account.id || newMailAccountId() });
        }
      },
    };
    (window as unknown as { __liferosCompanion?: typeof host }).__liferosCompanion = host;
    reportCompanionState('ready', { id: me.id, name: me.name });
    return () => {
      delete (window as unknown as { __liferosCompanion?: typeof host }).__liferosCompanion;
    };
  }, [me.id, me.name]);
  return null;
};
