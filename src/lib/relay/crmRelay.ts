import { useEffect, useRef } from 'react';
import type { TimelineCall, TimelineMessage } from '../../types/crm';
import { crmState, logCall, logMessage, notifyMissedCall, notifyNewMessage, setCallNotes, useCrmState, type CrmState } from '../crm/store';
import { crmPeopleForNumber, listFingerprint, numbersToKeep } from '../crm/phones';
import { recordTitle } from '../crm/schema';
import { useLeader } from '../leader';
import { phoneCountry } from '../whatsapp/crmWhatsApp';
import { ackRelay, allowRelayPeople, retryText, sendText, useRelay, type RelayItem, type RelayText } from './client';
import { markPhoneText, phoneTextsState, queuePhoneText, retryPhoneText, usePhoneTexts, type PhoneText } from './phoneTexts';

/**
 * Texts, calls and the CRM (the Relay app): the person's phone sends its texts
 * and calls with people in the CRM, and they go on those people's timelines (in
 * the person's own spaces, and in shared ones where they chose so), notes after
 * calls with them. The phone is told who's in the CRM (numbers and names, so its
 * note prompts can say who called); it never looks further than that. A new text,
 * or a missed call, from one of them is also a CRM notification.
 */

/** A text or call is news (a notification) when it's at most this old; the first 30 days a phone brings aren't. */
const NEWS_MS = 3 * 24 * 60 * 60_000;

/** The CRM people the phone may send texts and calls about, with their names. */
export function relayPeople(s: CrmState, personId: string, country?: string): { number: string; name: string }[] {
  return numbersToKeep(s, personId, country).map((number) => {
    const match = crmPeopleForNumber(s, personId, number, country).find((m) => m.canEdit && m.auto);
    // Names as Relay's connection keeps them (at most 80 characters), so both work out the same fingerprint.
    return { number, name: match ? recordTitle(match.record).slice(0, 80) : '' };
  });
}

/** A text written in LiferOS keeps one entry id: the one given when the phone said it went, which the phone's own copy carries too. */
export const sentTextId = (outboxId: string) => `sms-out/${outboxId}`;

/** Puts one thing from the phone on the timelines of the CRM people it's with. Answers how many. */
export function putRelayOnTimelines(personId: string, item: Omit<RelayItem, 'ref'>, country?: string): number {
  const matches = crmPeopleForNumber(crmState(), personId, item.number, country).filter((m) => m.canEdit && m.auto);
  if (matches.length === 0) return 0;
  const news = !item.history && Date.now() - Date.parse(item.at) < NEWS_MS;
  if (item.kind === 'sms' && (item.direction === 'in' || item.direction === 'out')) {
    const message: TimelineMessage = {
      channel: 'sms',
      direction: item.direction,
      number: item.number,
      messageId: item.outbox ? sentTextId(item.outbox) : item.id,
      ...(item.text ? { text: item.text } : {}),
      ...(item.history ? { earlier: true } : {}),
    };
    const put = matches.filter((m) => logMessage(personId, m.record, message, item.at, { quiet: true })).length;
    if (put && item.direction === 'in' && news) notifyNewMessage(personId, matches[0]!.record, 'sms', item.text ?? '');
    return put;
  }
  if (item.kind === 'call' && item.direction) {
    const call: TimelineCall = { direction: item.direction, number: item.number, callId: item.id, seconds: item.seconds ?? 0, ...(item.history ? { earlier: true } : {}) };
    const put = matches.filter((m) => logCall(personId, m.record, call, item.at, { quiet: true })).length;
    if (put && item.direction === 'missed' && news) notifyMissedCall(personId, matches[0]!.record);
    return put;
  }
  if (item.kind === 'call-notes') return matches.filter((m) => setCallNotes(personId, m.record, item.id, item.notes ?? '')).length;
  return 0;
}

/** Online, texts wait in the account for the person's phone, whichever LiferOS they were written in (phoneTexts.ts). */
const textsOnline = () => {
  const s = phoneTextsState().status;
  return s === 'ready' || s === 'loading';
};

/** A text in the online account as the screens show the relay's. */
export const asRelayText = (t: PhoneText): RelayText => ({ id: t.id, number: t.number, text: t.text, status: t.status === 'discarded' ? 'failed' : t.status, ...(t.error ? { error: t.error } : {}), createdAt: t.createdAt, ...(t.sentAt ? { at: t.sentAt } : {}) });

/**
 * Sends a text from the person's phone; it goes on the timeline once the phone
 * has sent it. Online it waits in the account, so the phone sends it with the
 * computer off too; on this computer alone it goes through the relay, and when
 * the connection hasn't heard about this person yet, it's told who's in the CRM
 * and the text goes again, once.
 */
export async function sendTextTo(personId: string, number: string, text: string, country?: string): Promise<RelayText> {
  if (textsOnline()) return asRelayText(await queuePhoneText(number, text));
  try {
    return (await sendText(personId, number, text)).item;
  } catch (error) {
    if ((error as { status?: number }).status !== 403) throw error;
    await allowRelayPeople(personId, relayPeople(crmState(), personId, country));
    return (await sendText(personId, number, text)).item;
  }
}

/** A text that didn't go goes again (as a new text): like sendTextTo, the connection is told who's in the CRM when it didn't know. */
export async function retryTextTo(personId: string, id: string, country?: string): Promise<RelayText> {
  if (id.startsWith('ptext-')) return asRelayText(await retryPhoneText(id));
  try {
    return (await retryText(personId, id)).item;
  } catch (error) {
    if ((error as { status?: number }).status !== 403) throw error;
    await allowRelayPeople(personId, relayPeople(crmState(), personId, country));
    return (await retryText(personId, id)).item;
  }
}

/**
 * While LiferOS is open: keeps the phone's list of CRM people up to date, and
 * puts what the phone sent on the timelines. `source`: where the person's CRM is
 * loaded from (null while it loads).
 */
export function useRelayCrm(personId: string, source: 'local' | 'online' | null): void {
  const leader = useLeader(`liferos-relay-${personId}`);
  const relay = useRelay(personId);
  const crm = useCrmState();
  const loaded = source !== null && crm.status === 'ready' && crm.source === source;
  const ready = leader && loaded;
  const snapshot = relay.snapshot;
  const paired = (snapshot?.devices.length ?? 0) > 0;
  const country = phoneCountry();

  // Who's in the CRM: any window whose CRM gives different people than the
  // connection has sends them (every window shows the same CRM), at once when a
  // person is added, and again when the connection has forgotten.
  const sending = useRef<string | null>(null);
  const theirs = snapshot?.peopleFingerprint;
  useEffect(() => {
    if (!loaded || !paired) return;
    const people = relayPeople(crm, personId, country);
    const mine = listFingerprint(people.map((p) => `${p.number} ${p.name}`));
    if (mine === theirs || sending.current === mine) return;
    sending.current = mine;
    allowRelayPeople(personId, people)
      .catch(() => undefined)
      .finally(() => {
        if (sending.current === mine) sending.current = null;
      });
  }, [loaded, paired, crm, personId, country, theirs]);

  // A text written here goes on the timeline as soon as the phone says it went (its own copy then joins the same entry).
  // One written in the online account and passed on through here is marked there too (phoneTexts.ts).
  const outbox = snapshot?.outbox;
  const logged = useRef(new Set<string>());
  useEffect(() => {
    if (!ready || !outbox) return;
    for (const text of outbox) {
      if ((text.status !== 'sent' && text.status !== 'failed') || logged.current.has(text.id)) continue;
      logged.current.add(text.id);
      if (text.id.startsWith('ptext-')) void markPhoneText(text.id, text.status === 'sent', text.error).catch(() => logged.current.delete(text.id));
      if (text.status === 'sent') putRelayOnTimelines(personId, { kind: 'sms', id: text.id, number: text.number, direction: 'out', at: text.at ?? text.createdAt, text: text.text, device: text.device ?? '', outbox: text.id }, country);
    }
  }, [ready, outbox, personId, country]);

  // Texts written in the online account (the website, an agent, another computer) go to the phone through here too
  // while this computer is on and a phone is paired with it: at once, under their own ids, so the phone never sends one
  // twice when its own LiferOS hands it over as well.
  const online = usePhoneTexts();
  const passed = useRef(new Set<string>());
  useEffect(() => {
    if (!ready || !paired || online.status !== 'ready') return;
    const known = new Set((outbox ?? []).map((t) => t.id));
    for (const text of online.texts) {
      if (text.status !== 'waiting' || known.has(text.id) || passed.current.has(text.id)) continue;
      passed.current.add(text.id);
      void (async () => {
        try {
          await sendText(personId, text.number, text.text, text.id);
        } catch (error) {
          if ((error as { status?: number }).status !== 403) throw error;
          await allowRelayPeople(personId, relayPeople(crmState(), personId, country));
          await sendText(personId, text.number, text.text, text.id);
        }
      })().catch((error: unknown) => {
        // Not in the CRM: the phone won't send it from either side, so it says so; otherwise its own LiferOS still can.
        if ((error as { status?: number }).status === 403) void markPhoneText(text.id, false, error instanceof Error ? error.message : String(error)).catch(() => undefined);
        else passed.current.delete(text.id);
      });
    }
  }, [ready, paired, online, outbox, personId, country]);

  // What the phone sent goes on the timelines; then the connection forgets it.
  const items = snapshot?.items;
  const working = useRef(false);
  useEffect(() => {
    if (!ready || working.current || !items || items.length === 0) return;
    working.current = true;
    const refs: string[] = [];
    for (const item of items) {
      putRelayOnTimelines(personId, item, country);
      refs.push(item.ref);
    }
    ackRelay(personId, refs)
      .catch(() => undefined)
      .finally(() => {
        working.current = false;
      });
    // Runs for each new batch (the CRM changing doesn't bring new ones).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, items, personId, country]);
}
