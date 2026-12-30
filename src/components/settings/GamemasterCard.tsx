import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Wand2 } from 'lucide-react';
import { dateLocale } from '../../lib/region';
import { openSettings } from '../../lib/settings';
import { addLiferosAgent, businessStatus, type BusinessStatus } from '../../lib/business';
import type { BusinessAgents } from '../../lib/chat/agents';
import { addSpecialist, setAgentAccess, updateConnection, useConnections, type AreaAccess, type Connection } from '../../lib/connector/client';
import { WHEN_CHOICES, askForWeeklyQuests, asksWhen, setGamemaster, useGamemaster, type GamemasterChoice, type GamemasterReason } from '../../lib/temple/gamemaster';
import { SegmentedControl } from '../ui/SegmentedControl';
import { AgentOptions, NoAgents } from './OdinSection';

const GLOW = 'linear-gradient(145deg, #9b6bff, #3fb6d9)';
type Private = 'journal' | 'body' | 'calendar';
const PRIVATE: { part: Private; label: string; says: string }[] = [
  { part: 'journal', label: 'My journal, morning previews and evening reviews', says: 'What you wrote, planned and looked back on, the last week or two.' },
  { part: 'body', label: 'My body', says: 'Day totals from your phone (steps, workouts, sleep, water, resting heart rate, heart-rate variability), Energy, and your height, weight and BMI. Never the hour by hour.' },
  { part: 'calendar', label: 'My calendar', says: 'What’s on from two days ago to two weeks ahead, from the calendars you add below, so its quests fit around your days.' },
];

/** The Temple area, Change, as a patch: suggest quests and record what the person says they did. */
const TEMPLE_CHANGE = { temple: { level: 'change' } } as unknown as Partial<Connection['access']>;
const readPatch = (part: Private, on: boolean) => ({ temple: { rights: { [part]: { read: on, create: false, edit: false, delete: false } } } }) as unknown as Partial<Connection['access']>;
const templeOn = (a: AreaAccess | undefined) => Boolean(a && a.level !== 'off');
const WHY: Record<GamemasterReason, string> = {
  week: 'for the week',
  asked: 'when you asked',
  done: 'when you’d done all your quests',
  morning: 'after your morning preview',
  evening: 'after your evening review',
};

/** Settings → The Temple → Gamemaster: who suggests the week's quests, what it may read, and the weekly ask. */
export const GamemasterCard: React.FC<{ personId: string; name: string; found: BusinessAgents | null; onCheck: () => void }> = ({ personId, name, found, onCheck }) => {
  const choice = useGamemaster(personId);
  const save = useCallback((patch: Partial<GamemasterChoice>) => setGamemaster(personId, { ...choice, ...patch }), [personId, choice]);
  const { connections, available } = useConnections(personId);
  const [status, setStatus] = useState<BusinessStatus | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const agents = found?.kind === 'ready' ? found.agents : [];

  const loadStatus = useCallback(async () => setStatus(await businessStatus(choice.agent?.companyId)), [choice.agent?.companyId]);
  useEffect(() => {
    if (choice.on) void loadStatus();
  }, [choice.on, loadStatus]);

  // LiferOS's Gamemaster suggests unless the person picked another agent.
  useEffect(() => {
    const there = status?.gamemaster;
    if (!choice.on || !there || !status?.companyId || choice.agent) return;
    save({ agent: { id: there.id, companyId: status.companyId, name: there.name } });
  }, [choice.on, choice.agent, status, save]);

  const companyId = choice.agent?.companyId ?? status?.companyId ?? '';
  const companyName = status?.companies.find((c) => c.id === companyId)?.name ?? 'the organization';
  // The organization's connection to LiferOS, and the agent's own when it's connected agent by agent.
  const org = connections.find((c) => c.app === 'business' && c.business?.companyId === companyId && !c.business.agentId) ?? null;
  const perAgent = Boolean(org?.business?.perAgent);
  const own = choice.agent ? (connections.find((c) => c.business?.agentId === choice.agent!.id) ?? null) : null;
  const access = perAgent ? own?.access : org?.access;
  const mayUseTemple = templeOn(access?.temple);

  const act = async (label: string, work: () => Promise<string | void>) => {
    setBusy(label);
    setProblem(null);
    setNote(null);
    try {
      const said = await work();
      if (said) setNote(said);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  /** The organization may use the Temple (Change), so its Gamemaster has something to do. */
  const allowOrganization = async (connection: Connection) => {
    if (!templeOn(connection.access.temple)) await updateConnection(personId, connection.id, { access: TEMPLE_CHANGE });
  };

  const add = () =>
    act('add', async () => {
      if (!status?.companyId || !org) return;
      await allowOrganization(org);
      if (perAgent) {
        const made = await addSpecialist(personId, org.id, 'gamemaster');
        save({ agent: { id: made.agent.id, companyId: status.companyId, name: made.agent.name } });
        if (made.problem) throw new Error(made.problem);
      } else {
        const from = status.lead?.id ?? status.agents[0]?.id;
        if (!from) throw new Error('Add an agent to The Business first, so the Gamemaster can use the same AI connection.');
        const made = await addLiferosAgent(status.companyId, from, 'gamemaster');
        save({ agent: { id: made.agentId, companyId: status.companyId, name: 'Gamemaster' } });
      }
      onCheck();
      await loadStatus();
      return `The Gamemaster is in ${companyName} now, and may use your Temple.`;
    });

  /** The chosen agent may use the Temple (Change), within what the organization may. */
  const letUseTemple = () =>
    act('temple', async () => {
      if (!org || !choice.agent) return;
      await allowOrganization(org);
      if (perAgent) {
        const done = await setAgentAccess(personId, org.id, choice.agent.id, { levels: { temple: 'change' } });
        if (done.problem) throw new Error(done.problem);
      }
      return `${choice.agent.name} may use your Temple now.`;
    });

  const setRead = (part: Private, on: boolean) =>
    act(part, async () => {
      if (!org || !choice.agent) return;
      if (!perAgent) {
        await updateConnection(personId, org.id, { access: readPatch(part, on) });
        return;
      }
      // The organization's limit has to allow it first; turning it off is the agent's alone (others may keep it).
      if (on && !org.access.temple?.rights?.[part]?.read) await updateConnection(personId, org.id, { access: readPatch(part, true) });
      const done = await setAgentAccess(personId, org.id, choice.agent.id, { access: readPatch(part, on) });
      if (done.problem) throw new Error(done.problem);
    });

  const askNow = () =>
    act('ask', async () => {
      const outcome = await askForWeeklyQuests(personId, name, { force: true });
      if (outcome === 'no-business') throw new Error('The Business isn’t running. Start it, then ask again.');
      if (outcome === 'asked') return `${choice.agent?.name ?? 'The Gamemaster'} is on it. Its suggestions show under Quests in the Temple, and on your phone.`;
      if (outcome === 'off') throw new Error('Choose who suggests your quests first.');
    });

  const last = choice.last ?? (choice.asked ? { ...choice.asked, reason: 'week' as const } : undefined);
  const askedWords = last
    ? `Last asked ${WHY[last.reason]}, ${new Date(last.at).toLocaleString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}${last.identifier ? ` (task ${last.identifier} in The Business)` : ''}.`
    : 'Not asked yet. It’s asked while LiferOS and The Business are running.';
  const readsJournal = Boolean(access?.temple?.rights?.journal?.read);

  return (
    <section className="settings-card" aria-label="Gamemaster">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: GLOW }}>
          <Wand2 size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">Gamemaster</div>
          <div className="t-footnote">Quests suggested from how you’ve been doing and what you plan. You accept or pass on each.</div>
        </div>
        <SegmentedControl
          ariaLabel="Gamemaster"
          size="small"
          value={choice.on ? 'on' : 'off'}
          onChange={(value) => save({ on: value === 'on' })}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'on', label: 'On' },
          ]}
        />
      </div>
      {!choice.on ? (
        <span className="settings-note">Off: nobody suggests quests, and you make your own. On, an agent in The Business suggests quests that fit: each week, when you’ve done yours, and after your morning preview and evening review.</span>
      ) : (
        <>
          <ul className="phone-points">
            <li>It reads your levels and XP, rituals and focus time, quests, goals and habits through LiferOS’s Temple tools, and your journal and body only if you tick them below.</li>
            <li>It never gives XP. Its quests wait under Quests (and on your phone) until you accept them; it claims a quest or ticks a habit for you only when you tell it you did it.</li>
          </ul>

          {status === undefined ? (
            <span className="settings-note">Looking for The Business…</span>
          ) : !status?.running ? null : status.gamemaster ? (
            <span className="settings-note" data-tone="ok">
              <CheckCircle2 size={12} /> {status.gamemaster.name} is in {companyName}. Change its model or instructions there (The Company → {status.gamemaster.name}).
            </span>
          ) : available === false ? null : !org ? (
            <span className="settings-note">
              Connect {companyName} to LiferOS first, so its agents can reach your Temple.{' '}
              <button type="button" className="settings-link" onClick={() => openSettings('connections')}>
                Open AI connections
              </button>
            </span>
          ) : (
            <>
              <span className="settings-note">
                LiferOS’s Gamemaster comes with its own instructions and uses your lead agent’s AI.{!perAgent && !templeOn(org.access.temple) ? ` Every agent of ${companyName} may then use your Temple too (Settings → AI connections narrows that).` : ''}
              </span>
              <div className="settings-row" style={{ justifyContent: 'flex-start' }}>
                <button type="button" className="btn-modern-secondary" disabled={Boolean(busy)} onClick={() => void add()}>
                  {busy === 'add' ? 'Adding the Gamemaster…' : `Add the Gamemaster to ${companyName}`}
                </button>
              </div>
            </>
          )}

          {agents.length ? (
            <label className="settings-field">
              <span className="settings-field__label">Who suggests your quests</span>
              <select
                className="settings-input"
                value={agents.some((a) => a.id === choice.agent?.id) ? choice.agent!.id : ''}
                onChange={(e) => {
                  const agent = agents.find((a) => a.id === e.target.value);
                  save({ agent: agent ? { id: agent.id, companyId: agent.companyId, name: agent.name } : undefined });
                }}
              >
                {!agents.some((a) => a.id === choice.agent?.id) && <option value="">Choose an agent</option>}
                <AgentOptions agents={agents} />
              </select>
            </label>
          ) : (
            <NoAgents found={found} onCheck={onCheck} />
          )}

          {choice.agent && org && !mayUseTemple && (
            <>
              <span className="settings-note" data-tone="error">
                <AlertTriangle size={12} /> {choice.agent.name} may not use your Temple yet, so it has nothing to go on.
              </span>
              <div className="settings-row" style={{ justifyContent: 'flex-start' }}>
                <button type="button" className="btn-modern-secondary" disabled={Boolean(busy)} onClick={() => void letUseTemple()}>
                  {busy === 'temple' ? 'Letting it…' : `Let ${choice.agent.name} use the Temple`}
                </button>
              </div>
            </>
          )}

          {choice.agent && org && mayUseTemple && (
            <div className="settings-field">
              <span className="settings-field__label">What else it may read (private: only if you tick it)</span>
              {PRIVATE.map((p) => (
                <React.Fragment key={p.part}>
                  <label className="crm-custom__check">
                    <input type="checkbox" checked={Boolean(access?.temple?.rights?.[p.part]?.read)} disabled={Boolean(busy)} onChange={(e) => void setRead(p.part, e.target.checked)} />
                    {p.label}
                  </label>
                  <span className="settings-note">{p.says}</span>
                </React.Fragment>
              ))}
              <span className="settings-note">
                Ticked, it goes to The Business on this computer and from there to the AI its agent uses, when the Gamemaster reads it. {perAgent ? `Only ${choice.agent.name} gets it; ` : `Every agent of ${companyName} gets it; `}
                Settings → AI connections shows the same.
              </span>
            </div>
          )}

          {choice.agent && (
            <div className="settings-field">
              <span className="settings-field__label">When it suggests quests by itself</span>
              {WHEN_CHOICES.map((c) => (
                <React.Fragment key={c.key}>
                  <label className="crm-custom__check">
                    <input type="checkbox" checked={asksWhen(choice, c.key)} onChange={(e) => save({ when: { ...choice.when, [c.key]: e.target.checked } })} />
                    {c.label}
                  </label>
                  <span className="settings-note">
                    {c.says}
                    {c.journal && asksWhen(choice, c.key) && !readsJournal ? ' Only once it may read your journal (above), where your previews and reviews are.' : ''}
                  </span>
                </React.Fragment>
              ))}
              <span className="settings-note">Each at most once a day, one task at a time, while LiferOS and The Business are running. Every suggestion is a run of its agent’s AI.</span>
            </div>
          )}

          {choice.agent && (
            <>
              <span className="settings-note">{askedWords}</span>
              <div className="settings-row" style={{ justifyContent: 'flex-start' }}>
                <button type="button" className="btn-modern-ghost" disabled={Boolean(busy)} onClick={() => void askNow()}>
                  {busy === 'ask' ? 'Asking…' : 'Ask for this week’s quests now'}
                </button>
              </div>
            </>
          )}
        </>
      )}
      {note && (
        <span className="settings-note" data-tone="ok">
          <CheckCircle2 size={12} /> {note}
        </span>
      )}
      {(problem || (choice.on && choice.problem)) && (
        <span className="settings-note" data-tone="error">
          <AlertTriangle size={12} /> {problem ?? choice.problem}
        </span>
      )}
    </section>
  );
};
