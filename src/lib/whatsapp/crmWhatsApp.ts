import { useEffect, useRef } from 'react';
import type { TimelineMessage } from '../../types/crm';
import { crmState, logMessage, notifyNewMessage, useCrmState } from '../crm/store';
import { crmPeopleForNumber, defaultCountry, listFingerprint, numbersToKeep } from '../crm/phones';
import { activeRegion } from '../region';
import { useLeader } from '../leader';
import { ackMessages, allowNumbers, sendWhatsApp, sendWhatsAppFile, useWhatsApp, type WaGif, type WaItem } from './client';

/**
 * WhatsApp and the CRM: messages with people in the CRM go on their timelines.
 * While LiferOS is open on the computer WhatsApp is linked to, the connector is
 * told the numbers of the person's CRM people (in their own spaces, and in
 * shared ones where they chose so), so anyone else's messages are dropped as
 * they arrive. What it kept is put on those people's timelines here, then the
 * connector forgets it. A new message from one of them is also a CRM notification.
 */

/** A message is news (a notification) when it's at most this old; history and older ones aren't. */
const NEWS_MS = 3 * 24 * 60 * 60_000;

/** The country numbers without a country code are read in: where the person lives, else their own WhatsApp number's. */
export function phoneCountry(ownNumber?: string | null): string | undefined {
  return defaultCountry(activeRegion().country, ownNumber);
}

/** A message from the connector as its timeline entry. */
export function timelineMessageOf(item: WaItem): TimelineMessage {
  return {
    channel: 'whatsapp',
    direction: item.direction,
    number: item.number,
    messageId: item.id,
    ...(item.text ? { text: item.text } : {}),
    ...(item.media ? { media: item.media } : {}),
    ...(item.gif ? { gif: item.gif } : {}),
    ...(item.file ? { file: item.file } : {}),
    ...(item.edited ? { edited: true } : {}),
    ...(item.history ? { earlier: true } : {}),
    ...(item.removed ? { removed: true } : {}),
  };
}

/** Puts one message on the timelines of the CRM people it's with (whose messages go there by themselves). Answers how many. */
export function putWhatsAppOnTimelines(personId: string, item: WaItem, country?: string): number {
  const matches = crmPeopleForNumber(crmState(), personId, item.number, country).filter((m) => m.canEdit && m.auto);
  if (matches.length === 0) return 0;
  const message = timelineMessageOf(item);
  const put = matches.filter((m) => logMessage(personId, m.record, message, item.at, { quiet: true })).length;
  if (put && item.direction === 'in' && !item.history && !item.removed && !item.edited && Date.now() - Date.parse(item.at) < NEWS_MS) {
    notifyNewMessage(personId, matches[0]!.record, 'whatsapp', item.text ?? item.media ?? '');
  }
  return put;
}

/**
 * Sends a WhatsApp message (with a GIF, when there is one) and puts it on the
 * timelines at once (the connector's copy of it then changes nothing). When
 * the connector hasn't heard about this person yet, it's told who's in the CRM
 * and the message goes again, once.
 */
export async function sendWhatsAppTo(personId: string, number: string, text: string, country?: string, gif?: WaGif): Promise<WaItem> {
  let item: WaItem;
  try {
    item = (await sendWhatsApp(personId, number, text, gif)).item;
  } catch (error) {
    if ((error as { status?: number }).status !== 403) throw error;
    await allowNumbers(personId, numbersToKeep(crmState(), personId, country));
    item = (await sendWhatsApp(personId, number, text, gif)).item;
  }
  putWhatsAppOnTimelines(personId, item, country);
  return item;
}

/** Sends a file by WhatsApp (the words as its caption) and puts it on the timelines at once, like sendWhatsAppTo. */
export async function sendWhatsAppFileTo(personId: string, number: string, file: File, caption: string, country?: string): Promise<WaItem> {
  let item: WaItem;
  try {
    item = (await sendWhatsAppFile(personId, number, file, caption)).item;
  } catch (error) {
    if ((error as { status?: number }).status !== 403) throw error;
    await allowNumbers(personId, numbersToKeep(crmState(), personId, country));
    item = (await sendWhatsAppFile(personId, number, file, caption)).item;
  }
  putWhatsAppOnTimelines(personId, item, country);
  return item;
}

/**
 * While LiferOS is open: keeps the connector's list of CRM numbers up to date,
 * and puts the messages it kept on the timelines. `source`: where the person's
 * CRM is loaded from (null while it loads).
 */
export function useWhatsAppCrm(personId: string, source: 'local' | 'online' | null): void {
  const leader = useLeader(`liferos-whatsapp-${personId}`);
  const wa = useWhatsApp(personId);
  const crm = useCrmState();
  const loaded = source !== null && crm.status === 'ready' && crm.source === source;
  const ready = leader && loaded;
  const linked = wa.available === true && wa.status !== null && wa.status.state !== 'unlinked';
  const country = phoneCountry(wa.status?.me?.number);

  // Who's in the CRM: any window whose CRM gives a different list than the
  // connector has sends it (every window shows the same CRM), at once when a
  // person is added, and again after LiferOS restarts.
  const sending = useRef<string | null>(null);
  const theirs = wa.status?.allowFingerprint;
  useEffect(() => {
    if (!loaded || !linked) return;
    const numbers = numbersToKeep(crm, personId, country);
    const mine = listFingerprint(numbers);
    if (mine === theirs || sending.current === mine) return;
    sending.current = mine;
    allowNumbers(personId, numbers)
      .catch(() => undefined)
      .finally(() => {
        if (sending.current === mine) sending.current = null;
      });
  }, [loaded, linked, crm, personId, country, theirs]);

  // What's waiting goes on the timelines (one window does it); then the connector forgets it.
  const working = useRef(false);
  useEffect(() => {
    if (!ready || working.current || wa.items.length === 0) return;
    working.current = true;
    const refs: string[] = [];
    for (const item of wa.items) {
      putWhatsAppOnTimelines(personId, item, country);
      if (item.ref) refs.push(item.ref);
    }
    ackMessages(personId, refs)
      .catch(() => undefined)
      .finally(() => {
        working.current = false;
      });
    // Runs for each new batch of messages (the CRM changing doesn't bring new ones).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, wa.items, personId, country]);
}
