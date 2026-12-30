import React, { useMemo } from 'react';
import { usePeople, type Person } from '../../lib/people';
import { everyoneFrom } from '../../lib/companion/host';
import { useMyCrm } from '../../lib/crm/useMyCrm';
import { useWhatsApp } from '../../lib/whatsapp/client';
import { useWhatsAppCrm } from '../../lib/whatsapp/crmWhatsApp';
import { useRelay } from '../../lib/relay/client';
import { useRelayCrm } from '../../lib/relay/crmRelay';
import { useCompanionRunner } from '../../lib/companion/runner';
import { useActivityMark, useChatNotices } from '../../lib/companion/chat';
import { useApprovalNotices } from '../../lib/companion/notices';
import { useGameNotices } from '../../lib/companion/games';

/** Loads the person's CRM and puts their WhatsApp messages with CRM people on the timelines. */
const WhatsAppWork: React.FC<{ personId: string }> = ({ personId }) => {
  const source = useMyCrm();
  useWhatsAppCrm(personId, source);
  return null;
};

/** Loads the person's CRM and puts the texts and calls their phone sent (LiferCompanion) on the timelines. */
const RelayWork: React.FC<{ personId: string }> = ({ personId }) => {
  const source = useMyCrm();
  useRelayCrm(personId, source);
  return null;
};

/**
 * Answers what the person's LiferCompanion asks (Today, the Temple, the Workspace, the CRM, Mail, chat), in one of
 * their windows, and tells the phone what's new in chat.
 */
const CompanionWork: React.FC<{ me: Person }> = ({ me }) => {
  const { people } = usePeople();
  const everyone = useMemo(() => everyoneFrom(people), [people]);
  // The CRM is loaded here too, so the phone's CRM and Mail find it ready.
  useMyCrm();
  const leader = useCompanionRunner(me, everyone);
  useChatNotices(me.id, everyone, leader);
  // A request from an agent waiting for the person goes to the phone too, with Send it and Don't send.
  useApprovalNotices(me.id, everyone, leader);
  // An invitation to play together and a game that ended, too (the Games tab).
  useGameNotices(me.id, everyone, leader);
  useActivityMark(true);
  return null;
};

/**
 * The phone's parts that work anywhere in LiferOS: while WhatsApp is linked on
 * this computer, or a phone is set up with LiferCompanion, their messages, texts
 * and calls with people in the CRM go on their timelines (and new ones are CRM
 * notifications), and the companion's questions are answered, whichever wing is
 * open.
 */
export const PhoneEverywhere: React.FC = () => {
  const { me } = usePeople();
  const wa = useWhatsApp(me.id);
  const relay = useRelay(me.id);
  const linked = wa.available === true && wa.status !== null && wa.status.state !== 'unlinked';
  const paired = relay.available === true && (relay.snapshot?.devices.length ?? 0) > 0;
  return (
    <>
      {linked && <WhatsAppWork personId={me.id} />}
      {paired && <RelayWork personId={me.id} />}
      {paired && <CompanionWork me={me} />}
    </>
  );
};
