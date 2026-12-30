import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Dumbbell, MessageSquare } from 'lucide-react';
import { dateLocale } from '../../lib/region';
import { openSettings } from '../../lib/settings';
import { openChat } from '../../lib/chat/panel';
import { addLiferosAgent, businessStatus, type BusinessStatus } from '../../lib/business';
import type { BusinessAgents } from '../../lib/chat/agents';
import { addSpecialist, setAgentAccess, updateConnection, useConnections, type AreaAccess, type Connection } from '../../lib/connector/client';
import { askCoach, setCoach, useCoach, type CoachAsk, type CoachChoice } from '../../lib/training/coach';
import { SegmentedControl } from '../ui/SegmentedControl';
import { AgentOptions, NoAgents } from './OdinSection';

const GLOW = 'linear-gradient(145deg, #e0457b, #f59e0b)';
/** The Temple area at Change, as a patch: read training, suggest routines, record what the person says they did. */
const TEMPLE_CHANGE = { temple: { level: 'change' } } as unknown as Partial<Connection['access']>;
/** "Your routines, directly": changing and deleting them without asking first. */
const directPatch = (on: boolean) => ({ temple: { rights: { routines: { read: false, create: false, edit: on, delete: on } } } }) as unknown as Partial<Connection['access']>;
/** "What I eat", a private part: reading the food log, suggesting meal plans, logging a meal the person said they ate. */
const foodPatch = (on: boolean) => ({ temple: { rights: { food: { read: on, create: on, edit: on, delete: false } } } }) as unknown as Partial<Connection['access']>;
const templeOn = (a: AreaAccess | undefined) => Boolean(a && a.level !== 'off' && a.rights?.training?.read);

/**
 * Settings → The Temple → Training coach: opt-in. Who coaches (LiferOS's Training coach unless the person picks
 * another agent), whether it may change routines directly (otherwise its changes are suggestions), and asking it.
 */
export const CoachCard: React.FC<{ personId: string; name: string; found: BusinessAgents | null; onCheck: () => void }> = ({ personId, name, found, onCheck }) => {
  const choice = useCoach(personId);
  const save = useCallback((patch: Partial<CoachChoice>) => setCoach(personId, { ...choice, ...patch }), [personId, choice]);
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

  // LiferOS's Training coach coaches unless the person picked another agent.
  useEffect(() => {
    const there = status?.trainingCoach;
    if (!choice.on || !there || !status?.companyId || choice.agent) return;
    save({ agent: { id: there.id, companyId: status.companyId, name: there.name } });
  }, [choice.on, choice.agent, status, save]);

  const companyId = choice.agent?.companyId ?? status?.companyId ?? '';
  const companyName = status?.companies.find((c) => c.id === companyId)?.name ?? 'the organization';
  const org = connections.find((c) => c.app === 'business' && c.business?.companyId === companyId && !c.business.agentId) ?? null;
  const perAgent = Boolean(org?.business?.perAgent);
  const own = choice.agent ? (connections.find((c) => c.business?.agentId === choice.agent!.id) ?? null) : null;
  const access = perAgent ? own?.access : org?.access;
  const mayUse = templeOn(access?.temple);
  const direct = Boolean(access?.temple?.rights?.routines?.edit);
  const eats = Boolean(access?.temple?.rights?.food?.read);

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

  const allowOrganization = async (connection: Connection) => {
    if (!templeOn(connection.access.temple)) await updateConnection(personId, connection.id, { access: TEMPLE_CHANGE });
  };

  const add = () =>
    act('add', async () => {
      if (!status?.companyId || !org) return;
      await allowOrganization(org);
      if (perAgent) {
        const made = await addSpecialist(personId, org.id, 'training-coach');
        save({ agent: { id: made.agent.id, companyId: status.companyId, name: made.agent.name } });
        if (made.problem) throw new Error(made.problem);
      } else {
        const from = status.lead?.id ?? status.agents[0]?.id;
        if (!from) throw new Error('Add an agent to The Business first, so the Training coach can use the same AI connection.');
        const made = await addLiferosAgent(status.companyId, from, 'training-coach');
        save({ agent: { id: made.agentId, companyId: status.companyId, name: 'Training coach' } });
      }
      onCheck();
      await loadStatus();
      return `The Training coach is in ${companyName} now, and may read your training.`;
    });

  const letUse = () =>
    act('temple', async () => {
      if (!org || !choice.agent) return;
      await allowOrganization(org);
      if (perAgent) {
        const done = await setAgentAccess(personId, org.id, choice.agent.id, { levels: { temple: 'change' } });
        if (done.problem) throw new Error(done.problem);
      }
      return `${choice.agent.name} may read your training now.`;
    });

  const setDirect = (on: boolean) =>
    act('direct', async () => {
      if (!org || !choice.agent) return;
      if (!perAgent) {
        await updateConnection(personId, org.id, { access: directPatch(on) });
        return;
      }
      // The organization's limit has to allow it first; turning it off is the agent's alone.
      if (on && !org.access.temple?.rights?.routines?.edit) await updateConnection(personId, org.id, { access: directPatch(true) });
      const done = await setAgentAccess(personId, org.id, choice.agent.id, { access: directPatch(on) });
      if (done.problem) throw new Error(done.problem);
    });

  const setFood = (on: boolean) =>
    act('food', async () => {
      if (!org || !choice.agent) return;
      if (!perAgent) {
        await updateConnection(personId, org.id, { access: foodPatch(on) });
        return;
      }
      if (on && !org.access.temple?.rights?.food?.read) await updateConnection(personId, org.id, { access: foodPatch(true) });
      const done = await setAgentAccess(personId, org.id, choice.agent.id, { access: foodPatch(on) });
      if (done.problem) throw new Error(done.problem);
    });

  const ask = (what: CoachAsk) =>
    act(what, async () => {
      const outcome = await askCoach(personId, name, what);
      if (outcome === 'no-business') throw new Error('The Business isn’t running. Start it, then ask again.');
      if (outcome === 'busy') throw new Error(`${choice.agent?.name ?? 'The coach'} is still on the last thing you asked. It answers there first.`);
      if (outcome === 'off') throw new Error('Choose who coaches you first.');
      return `${choice.agent?.name ?? 'The coach'} is on it. What it suggests shows in the Temple’s Training tab, and on your phone.`;
    });

  const chat = () => {
    const agent = agents.find((a) => a.id === choice.agent?.id);
    if (agent) openChat({ kind: 'agent', agent });
  };

  return (
    <section className="settings-card" aria-label="Training coach">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: GLOW }}>
          <Dumbbell size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">Training coach</div>
          <div className="t-footnote">An agent who knows your training: it explains your next targets and suggests routines and changes you accept.</div>
        </div>
        <SegmentedControl
          ariaLabel="Training coach"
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
        <span className="settings-note">Off: no agent looks at your training, and your plan is yours to build. On, an agent in The Business reads your routines, workouts, bests and the week’s muscles, and suggests changes you accept or pass on.</span>
      ) : (
        <>
          <ul className="phone-points">
            <li>It reads your training through LiferOS’s Temple tools: exercises by name only, never their pictures. Your body (weight, heart rate, Energy) only if its Temple access includes your body.</li>
            <li>Its routines and changes wait in the Training tab (and on your phone) until you accept them. It records a workout only when you tell it you did it, and never gives XP.</li>
          </ul>

          {status === undefined ? (
            <span className="settings-note">Looking for The Business…</span>
          ) : !status?.running ? null : status.trainingCoach ? (
            <span className="settings-note" data-tone="ok">
              <CheckCircle2 size={12} /> {status.trainingCoach.name} is in {companyName}. Change its model or instructions there (The Company → {status.trainingCoach.name}).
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
                LiferOS’s Training coach comes with its own instructions and uses your lead agent’s AI.{!perAgent && !templeOn(org.access.temple) ? ` Every agent of ${companyName} may then use your Temple too (Settings → AI connections narrows that).` : ''}
              </span>
              <div className="settings-row" style={{ justifyContent: 'flex-start' }}>
                <button type="button" className="btn-modern-secondary" disabled={Boolean(busy)} onClick={() => void add()}>
                  {busy === 'add' ? 'Adding the Training coach…' : `Add the Training coach to ${companyName}`}
                </button>
              </div>
            </>
          )}

          {agents.length ? (
            <label className="settings-field">
              <span className="settings-field__label">Who coaches you</span>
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

          {choice.agent && org && !mayUse && (
            <>
              <span className="settings-note" data-tone="error">
                <AlertTriangle size={12} /> {choice.agent.name} may not read your training yet, so it has nothing to go on.
              </span>
              <div className="settings-row" style={{ justifyContent: 'flex-start' }}>
                <button type="button" className="btn-modern-secondary" disabled={Boolean(busy)} onClick={() => void letUse()}>
                  {busy === 'temple' ? 'Letting it…' : `Let ${choice.agent.name} read your training`}
                </button>
              </div>
            </>
          )}

          {choice.agent && org && mayUse && (
            <div className="settings-field">
              <span className="settings-field__label">Your routines</span>
              <label className="crm-custom__check">
                <input type="checkbox" checked={direct} disabled={Boolean(busy)} onChange={(e) => void setDirect(e.target.checked)} />
                It may change and delete them without asking first
              </label>
              <span className="settings-field__label">What you eat (private: only if you tick it)</span>
              <label className="crm-custom__check">
                <input type="checkbox" checked={eats} disabled={Boolean(busy)} onChange={(e) => void setFood(e.target.checked)} />
                It may read my food log, suggest meal plans, and log a meal I tell it I ate
              </label>
              <span className="settings-note">
                Off (the usual), every change it wants is a suggestion you accept. On, when you ask it in the chat it changes a routine itself; the routine says it did, with Undo. {perAgent ? `Only ${choice.agent.name} gets this.` : `Every agent of ${companyName} gets this.`}
              </span>
            </div>
          )}

          {choice.agent && (
            <>
              {choice.last && (
                <span className="settings-note">
                  Last asked for {choice.last.ask === 'plan' ? 'a first plan' : 'a look at your training'}, {new Date(choice.last.at).toLocaleString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}
                  {choice.last.identifier ? ` (task ${choice.last.identifier} in The Business)` : ''}.
                </span>
              )}
              <div className="settings-row" style={{ justifyContent: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
                <button type="button" className="btn-modern-ghost" disabled={Boolean(busy)} onClick={() => void ask('review')}>
                  {busy === 'review' ? 'Asking…' : 'Ask for a look at my training'}
                </button>
                <button type="button" className="btn-modern-ghost" disabled={Boolean(busy)} onClick={() => void ask('plan')}>
                  {busy === 'plan' ? 'Asking…' : 'Ask for a first plan'}
                </button>
                {agents.some((a) => a.id === choice.agent?.id) && (
                  <button type="button" className="btn-modern-ghost" onClick={chat}>
                    <MessageSquare size={13} /> Chat with {choice.agent.name}
                  </button>
                )}
              </div>
              <span className="settings-note">Each ask is a run of its agent’s AI, while LiferOS and The Business are running.</span>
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
