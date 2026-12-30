import React, { useEffect } from 'react';
import { IdentityGate } from '../account/IdentityGate';
import type { PeopleState } from '../../lib/people';
import { setActiveRegion } from '../../lib/region';
import { useWorkspaceData } from '../../lib/useWorkspaceData';
import { connectBoardsOnline, disconnectBoardsOnline } from '../../lib/kanbanStore';
import { usePeopleChatConnection } from '../../lib/chat/people';
import { TempleEverywhere } from '../temple/TempleEverywhere';
import { VaultHost } from '../vault/VaultHost';
import { OpenKeysScreen } from './OpenKeysScreen';
import { connectCalendar } from '../../lib/calendar/store';
import { connectWorlds } from '../../lib/worlds/store';
import { CompanionHost } from './CompanionHost';
import { connectAcademyOnline, disconnectAcademyOnline } from '../../lib/academyProgress';
import { connectPhoneTexts } from '../../lib/relay/phoneTexts';
import { GamesTogetherHost } from '../games/GamesTogetherHost';

/**
 * LiferCompanion's own LiferOS (companion.html, opened by OnlineRunner.kt as the app comes on screen, while the computer
 * can't be reached, and for half a minute now and then by the news check, NewsJob.kt): what answers the phone
 * (CompanionHost) needs, connected as LiferOS itself connects it: the person, their pages, notebooks and boards (with
 * the bridge the answers change them through), the Temple, the CRM (in CompanionHost), people chat, Worlds (a memo's
 * words are written down when the computer's LiferOS is open, since Whisper isn't run on the phone), the Academy's
 * games with their games together, the calendar and texts written anywhere for this phone.
 *
 * It does the person's background work that needs no secrets, so that work goes on with the computer off:
 * the Temple's counting (TempleEverywhere),
 * settling games played together, leads past their reply target, the calendar's reminders as the phone's own alarms,
 * and texts handed to the phone. Every source is counted once by its key, so a computer doing the same adds nothing.
 *
 * Left out on purpose, because they kept the phone busy in a page nobody sees (2026-11-18: the whole website took a
 * quarter of a processor core and about 630 MB with the screen off): every wing and the animated background, and the
 * work that needs secrets kept on another device: Mail's checks, CRM logging, rules and assistant (the mailboxes are
 * the computer's), Google sync and Social's schedule.
 */
const CompanionRuntime: React.FC<{ people: PeopleState }> = ({ people }) => {
  const { me, mode, client } = people;
  const online = mode === 'online' && client !== null;
  setActiveRegion(me.region);
  useWorkspaceData(people, () => undefined);
  useEffect(() => {
    if (!online || !client) return;
    connectBoardsOnline(client, me.id);
    return () => disconnectBoardsOnline();
  }, [online, client, me.id]);
  // The person's calendar, for the phone's own reminder alarms (CompanionHost).
  useEffect(() => {
    void connectCalendar(me.id, online ? client : null);
  }, [me.id, online, client]);
  useEffect(() => {
    if (online && client) void connectWorlds(me.id, client);
  }, [online, client, me.id]);
  usePeopleChatConnection(online ? client : null, online ? me.id : null);
  // The Academy's games are kept with the person's Academy progress online (ws_progress).
  useEffect(() => {
    if (!online || !client) return;
    void connectAcademyOnline(client, me.id);
    // Texts written anywhere in LiferOS, for this phone to send (CompanionHost hands them over).
    connectPhoneTexts(client, me.id);
    return () => {
      disconnectAcademyOnline();
      connectPhoneTexts(null, null);
    };
  }, [online, client, me.id]);
  return (
    <>
      {/* The Temple with its counting, as on the website: cards finished, CRM wins, quests reached, days folded (it runs
          while this page is open, and the news check opens it now and then, NewsJob.kt). */}
      <TempleEverywhere />
      {/* Keys that follow the person's account, where the owner allows it (lib/vault). */}
      <VaultHost />
      <OpenKeysScreen />
      <CompanionHost me={me} />
      <GamesTogetherHost />
    </>
  );
};

export const CompanionApp: React.FC = () => <IdentityGate>{(people) => <CompanionRuntime people={people} />}</IdentityGate>;
