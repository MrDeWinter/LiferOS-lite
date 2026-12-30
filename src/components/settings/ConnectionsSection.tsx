import React, { useEffect, useMemo, useState } from 'react';
import { Bot, Check, Copy, KeyRound, Loader2, Plug, Trash2, TriangleAlert, Undo2, Users } from 'lucide-react';
import type { CrmSpace } from '../../types/crm';
import { useCrmState, visibleSpaces } from '../../lib/crm/store';
import { useMyCrm } from '../../lib/crm/useMyCrm';
import { formatRelative } from '../../lib/crm/format';
import { usePeople } from '../../lib/people';
import { confirmAction } from '../../lib/confirm';
import { businessStatus, type BusinessStatus } from '../../lib/business';
import {
  businessAgents,
  connectBusiness,
  connectionLog,
  createConnection,
  revokeConnection,
  rotateKey,
  setAgentAccess,
  setPerAgent,
  switchOnInBusiness,
  updateConnection,
  useConnections,
  type BusinessAgent,
  type Connection,
  type LogEntry,
} from '../../lib/connector/client';
// Plain JavaScript, shared with the server.
import { DEFAULT_CHANGES_PER_HOUR } from '../../lib/connector/tools.mjs';
import { AccessFields, accessAt, areasInUse, describeAccess, type Settings } from '../crm/ConnectionAccess';
import { CrmDialog, DialogButtons, FormField, SelectInput, TextInput } from '../crm/forms';
import { SectionHead } from './SectionHead';
import '../crm/crm.css';
import '../crm/customise.css';
import '../crm/connections.css';

/**
 * Settings → AI connections: AI apps that work in the person's LiferOS for them, through LiferOS's MCP connection:
 * The Business's agents (one click), or any app that speaks MCP (Claude, Cursor…, with a key). Each connection has
 * the rights the person gives it, area by area (ConnectionAccess.tsx); everything it changes shows as done by it, and
 * "ask first" actions wait for the person's yes in the CRM's notifications. Kept on the computer LiferOS runs on.
 */

/** A new connection: the CRM as an assistant (adds and changes, asks before anything reaches people), the rest off. */
const startingSettings = (): Settings => ({ access: accessAt({ crm: 'change' }), changesPerHour: DEFAULT_CHANGES_PER_HOUR });
/** A new organization in The Business: the CRM and Pages as an assistant, its lead arranging the team. */
const startingBusinessSettings = (): Settings => ({ access: accessAt({ crm: 'change', pages: 'change', business: 'change' }), changesPerHour: DEFAULT_CHANGES_PER_HOUR });
const settingsOf = (c: Connection): Settings => ({ access: c.access, changesPerHour: c.changesPerHour });
const noSpaceIn = (settings: Settings) => Array.isArray(settings.access.crm?.spaces) && settings.access.crm.spaces.length === 0 && settings.access.crm.level !== 'off';
/** An agent's own connection (its organization's card shows it). */
const isAgentOwn = (c: Connection) => Boolean(c.business?.agentId);
const problemText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const CopyButton: React.FC<{ text: string; label: string }> = ({ text, label }) => {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn-modern-secondary crm-conn__copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          window.setTimeout(() => setDone(false), 1500);
        } catch {
          setDone(false);
        }
      }}
    >
      {done ? <Check size={13} /> : <Copy size={13} />} {done ? 'Copied' : label}
    </button>
  );
};

/** A new app's key, shown once, with how to connect it. */
const KeyDialog: React.FC<{ connection: Connection; token: string; address: string; onClose: () => void }> = ({ connection, token, address, onClose }) => {
  const config = JSON.stringify({ mcpServers: { liferos: { type: 'http', url: address, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
  const command = `claude mcp add --transport http liferos ${address} --header "Authorization: Bearer ${token}"`;
  return (
    <CrmDialog overSheet open onOpenChange={(open) => !open && onClose()} title={`Connect ${connection.name}`} description="Copy the key now: LiferOS keeps only a fingerprint of it, so it can’t show it again." width={620} footer={<button type="button" className="btn-modern-primary" onClick={onClose}>Done</button>}>
      <FormField label="Address" wide>
        <div className="crm-conn__key">
          <code>{address}</code>
          <CopyButton text={address} label="Copy" />
        </div>
      </FormField>
      <FormField label="Key" wide hint="It works like a password for this connection: keep it to the app it’s for. New key or Revoke stops it.">
        <div className="crm-conn__key">
          <code>{token}</code>
          <CopyButton text={token} label="Copy" />
        </div>
      </FormField>
      <FormField label="Apps that take an mcpServers setting (Cursor, Claude Code’s .mcp.json and others)" wide>
        <pre className="crm-conn__snippet">{config}</pre>
        <CopyButton text={config} label="Copy the setting" />
      </FormField>
      <FormField label="Claude Code" wide>
        <pre className="crm-conn__snippet">{command}</pre>
        <CopyButton text={command} label="Copy the command" />
      </FormField>
      <p className="crm-custom__note">It answers apps on this computer, while LiferOS is open here.</p>
    </CrmDialog>
  );
};

/** Adding an app, or changing what a connection may do. */
const ConnectionDialog: React.FC<{ personId: string; editing: Connection | null; spaces: CrmSpace[]; onClose: () => void; onMade: (made: { connection: Connection; token: string; mcpUrl: string }) => void }> = ({
  personId,
  editing,
  spaces,
  onClose,
  onMade,
}) => {
  const { me } = usePeople();
  const [name, setName] = useState(editing?.name ?? '');
  const [settings, setSettings] = useState<Settings>(editing ? settingsOf(editing) : startingSettings());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const noSpace = noSpaceIn(settings);
  const submit = async () => {
    if (!name.trim() || noSpace) return;
    setBusy(true);
    setProblem(null);
    try {
      if (editing) {
        await updateConnection(personId, editing.id, { name: name.trim(), ...settings });
        onClose();
      } else {
        onMade(await createConnection(personId, { name: name.trim(), app: 'other', actsFor: me.name, ...settings }));
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const limit = Boolean(editing?.business?.perAgent);
  return (
    <CrmDialog
      overSheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={editing ? (limit ? `What ${editing.business?.companyName ?? editing.name} may use at most` : `What ${editing.name} may do`) : 'Connect an AI app'}
      description={
        editing
          ? limit
            ? 'Its agents each have their own access, never more than this. Lowering it here lowers theirs at once.'
            : undefined
          : 'Any app that speaks MCP (Claude, Cursor and others) can work in your LiferOS for you. It gets its own key and only the rights you give it, area by area.'
      }
      width={620}
      onSubmit={() => void submit()}
      footer={<DialogButtons onCancel={onClose} submitLabel={busy ? 'Saving…' : editing ? 'Save' : 'Make the key'} disabled={busy || !name.trim() || noSpace} />}
    >
      <FormField label="Name" required wide hint={editing ? undefined : 'The app it’s for: it shows on timelines as having done what it does.'}>
        <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Claude Desktop" autoFocus={!editing} />
      </FormField>
      <AccessFields value={settings} onChange={setSettings} spaces={spaces} team={limit} label={limit ? 'What its agents may use, at most' : undefined} />
      {noSpace && <p className="crm-custom__problem">Choose at least one CRM space.</p>}
      {problem && <p className="crm-custom__problem">{problem}</p>}
    </CrmDialog>
  );
};

/** Connecting an organization in The Business: LiferOS sets it up there, nothing to copy. */
const BusinessDialog: React.FC<{ personId: string; spaces: CrmSpace[]; onClose: () => void; onDone: (message: string | null) => void }> = ({ personId, spaces, onClose, onDone }) => {
  const { me } = usePeople();
  const [status, setStatus] = useState<BusinessStatus | null | undefined>(undefined);
  const [companyId, setCompanyId] = useState('');
  const [settings, setSettings] = useState<Settings>(startingBusinessSettings);
  const [perAgent, setPerAgentChoice] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void businessStatus().then((s) => {
      if (!live) return;
      setStatus(s);
      setCompanyId(s?.companies[0]?.id ?? '');
    });
    return () => {
      live = false;
    };
  }, []);
  const company = status?.companies.find((c) => c.id === companyId);
  const submit = async () => {
    if (!company) return;
    setBusy(true);
    setProblem(null);
    try {
      const made = await connectBusiness(personId, {
        companyId: company.id,
        companyName: company.name,
        actsFor: me.name,
        access: settings.access,
        changesPerHour: settings.changesPerHour,
        perAgent,
        team: perAgent && settings.access.business?.level !== 'off',
      });
      // If The Business didn't switch it on, its card says why, with Try again.
      onDone(made.problem ? null : perAgent ? `${company.name} is connected. Its lead agent can look at what you allowed and give its agents what each needs.` : `${company.name} in The Business can now work in your LiferOS.`);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  };
  const ready = Boolean(status?.running && company);
  return (
    <CrmDialog
      overSheet
      open
      onOpenChange={(open) => !open && onClose()}
      title="Connect The Business"
      description="Its agents get your LiferOS as one of their apps, with only what you allow here: LiferOS sets it up there, with a key only The Business keeps. Everything they change shows as done by the agent."
      width={620}
      onSubmit={() => void submit()}
      footer={<DialogButtons onCancel={onClose} submitLabel={busy ? 'Connecting…' : 'Connect'} disabled={busy || !ready || noSpaceIn(settings)} />}
    >
      {status === undefined ? (
        <p className="crm-custom__note">
          <Loader2 size={13} className="spin" /> Looking for The Business…
        </p>
      ) : !status?.running ? (
        <p className="crm-custom__note">
          <TriangleAlert size={13} /> The Business isn’t running. Open The Company to start it, then come back.
        </p>
      ) : status.companies.length === 0 ? (
        <p className="crm-custom__note">The Business has no organization yet. Make one in The Company first.</p>
      ) : (
        <>
          <FormField label="Organization" wide hint="Its agents work in your LiferOS for you. Each organization gets its own connection.">
            <SelectInput value={companyId} onChange={setCompanyId} choices={status.companies.map((c) => ({ value: c.id, label: c.name }))} aria-label="Organization" />
          </FormField>
          <FormField label="Its agents" wide>
            <div className="crm-custom__people">
              <label className="crm-custom__check">
                <input type="radio" name="business-agents" checked={perAgent} onChange={() => setPerAgentChoice(true)} />
                Each agent gets only what its work needs (recommended)
              </label>
              <label className="crm-custom__check">
                <input type="radio" name="business-agents" checked={!perAgent} onChange={() => setPerAgentChoice(false)} />
                Every agent gets all of it
              </label>
            </div>
            <p className="crm-custom__note">
              {perAgent
                ? 'What you allow below is the most any of its agents may use. Its lead agent looks at all of it and gives each agent the areas its work needs; you can change any agent’s here. An agent with fewer tools answers sooner.'
                : 'Every agent gets every tool you allow below, in every run.'}
            </p>
          </FormField>
          <AccessFields value={settings} onChange={setSettings} spaces={spaces} team={perAgent} label={perAgent ? 'What its agents may use, at most' : undefined} />
        </>
      )}
      {problem && <p className="crm-custom__problem">{problem}</p>}
    </CrmDialog>
  );
};

/** One agent's access, within its organization's limit. */
const AgentDialog: React.FC<{ personId: string; org: Connection; agent: BusinessAgent; spaces: CrmSpace[]; onClose: () => void; onSaved: (message: string | null) => void }> = ({
  personId,
  org,
  agent,
  spaces,
  onClose,
  onSaved,
}) => {
  const [settings, setSettings] = useState<Settings>({ access: agent.connection?.access ?? accessAt({}), changesPerHour: org.changesPerHour });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const done = await setAgentAccess(personId, org.id, agent.id, { access: settings.access });
      onSaved(done.problem ? null : `${agent.name}’s access is saved. It gets its tools from its next run.`);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <CrmDialog
      overSheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={`What ${agent.name} may use`}
      description={`Only what ${org.business?.companyName ?? 'the organization'} may use, at most. ${agent.lead ? 'It leads the organization, so it can also arrange its agents’ access.' : 'Areas it may not use don’t show up in its runs at all.'}`}
      width={620}
      onSubmit={() => void submit()}
      footer={<DialogButtons onCancel={onClose} submitLabel={busy ? 'Saving…' : 'Save'} disabled={busy || noSpaceIn(settings)} />}
    >
      <AccessFields value={settings} onChange={setSettings} spaces={spaces} team={agent.lead} limit={org.access} label={`What ${agent.name} may use`} />
      {noSpaceIn(settings) && <p className="crm-custom__problem" data-wide="">Choose at least one CRM space.</p>}
      {problem && <p className="crm-custom__problem" data-wide="">{problem}</p>}
    </CrmDialog>
  );
};

/** An organization connected for all its agents alike, made agent by agent. */
const PerAgentDialog: React.FC<{ personId: string; org: Connection; onClose: () => void; onDone: (message: string | null, problem: string | null) => void }> = ({ personId, org, onClose, onDone }) => {
  const [team, setTeam] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const name = org.business?.companyName ?? org.name;
  const submit = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const done = await setPerAgent(personId, org.id, { on: true, team });
      onDone(`Each agent in ${name} has its own access now.`, done.problems.length ? `Some agents aren’t set up in The Business yet: ${done.problems.join(' ')}` : null);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <CrmDialog
      overSheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Give each agent in ${name} its own access`}
      description="What you allow the organization now becomes the most any of its agents may use. Each agent then gets its own tools only, so a run has fewer to choose from."
      width={560}
      onSubmit={() => void submit()}
      footer={<DialogButtons onCancel={onClose} submitLabel={busy ? 'Setting it up…' : 'Give each agent its own'} disabled={busy} />}
    >
      <ul className="crm-custom__note" data-wide="" style={{ margin: 0, paddingLeft: '1.1rem', display: 'grid', gap: '0.3rem' }}>
        <li>Its lead agent can look at everything the organization may use, and changes it through the agents it arranges.</li>
        <li>Every other agent keeps what it can do now, so nothing changes for them until you or the lead agent narrow it.</li>
        <li>Agents hired later start with nothing in LiferOS until they’re given something.</li>
      </ul>
      <label className="crm-custom__check" data-wide="">
        <input type="checkbox" checked={team} onChange={(e) => setTeam(e.target.checked)} />
        Let its lead agent arrange its agents’ access (you’re told of every change, and can undo it)
      </label>
      {busy && (
        <p className="crm-custom__note" data-wide="">
          <Loader2 size={13} className="spin" /> Setting up each agent in The Business. This takes a few seconds per agent.
        </p>
      )}
      {problem && <p className="crm-custom__problem" data-wide="">{problem}</p>}
    </CrmDialog>
  );
};

/**
 * An organization's agents, each with what it may use in LiferOS: from The Business (who they are, who leads), with
 * their connections as every window has them (so a change shows at once).
 */
const TeamPanel: React.FC<{
  personId: string;
  org: Connection;
  own: Connection[];
  onEdit: (agent: BusinessAgent) => void;
  onMessage: (message: string | null) => void;
  onProblem: (problem: string | null) => void;
}> = ({ personId, org, own, onEdit, onMessage, onProblem }) => {
  const [agents, setAgents] = useState<BusinessAgent[] | null | undefined>(undefined);
  const [working, setWorking] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Asked again when an agent's connection comes or goes (an agent let go, a lead that changed).
  const known = own.map((c) => `${c.business?.agentId}:${c.business?.lead ? 1 : 0}`).sort().join(',');
  useEffect(() => {
    let live = true;
    void businessAgents(personId, org.id)
      .then((team) => {
        if (!live) return;
        // The lead first, then the others as The Business lists them.
        setAgents([...team.agents.filter((a) => a.lead), ...team.agents.filter((a) => !a.lead)]);
        setProblem(null);
      })
      .catch((error) => {
        if (!live) return;
        setAgents(null);
        setProblem(problemText(error));
      });
    return () => {
      live = false;
    };
  }, [personId, org.id, known]);

  const undo = async (agent: BusinessAgent) => {
    setWorking(agent.id);
    onProblem(null);
    try {
      await setAgentAccess(personId, org.id, agent.id, { undo: true });
      onMessage(`${agent.name} is back to what it could use before.`);
    } catch (error) {
      onProblem(problemText(error));
    } finally {
      setWorking(null);
    }
  };
  const retry = async (c: Connection) => {
    setWorking(c.business?.agentId ?? c.id);
    onProblem(null);
    try {
      const done = await switchOnInBusiness(personId, c.id);
      if (done.ready) onMessage(`${c.business?.agentName ?? 'The agent'} can use LiferOS now.`);
    } catch (error) {
      onProblem(problemText(error));
    } finally {
      setWorking(null);
    }
  };

  if (agents === undefined) {
    return (
      <p className="crm-custom__note">
        <Loader2 size={13} className="spin" /> Looking for its agents…
      </p>
    );
  }
  if (!agents) return <p className="crm-custom__note">{problem ?? 'The Business isn’t running, so its agents can’t be shown. Open The Company to start it.'}</p>;
  if (!agents.length) return <p className="crm-custom__note">It has no agents yet.</p>;
  return (
    <div className="crm-conn__team" aria-label={`${org.business?.companyName ?? org.name}’s agents`}>
      {agents.map((agent) => {
        const c = own.find((x) => x.business?.agentId === agent.id) ?? null;
        const inUse = c ? areasInUse(c.access) : [];
        const change = c?.business?.changedBy;
        return (
          <div key={agent.id} className="crm-conn__agent">
            <div className="crm-custom__row" style={{ borderTop: 0, padding: 0 }}>
              <span className="crm-conn__agent-name">
                <Bot size={13} aria-hidden="true" /> {agent.name}
              </span>
              {agent.lead && <span className="crm-custom__chip">Leads the team</span>}
              {inUse.length ? (
                inUse.map((a) => (
                  <span key={a.id} className="crm-custom__chip">
                    {a.label} · {a.level}
                  </span>
                ))
              ) : (
                <span className="crm-conn__meta">Nothing in LiferOS</span>
              )}
              <span className="crm-custom__actions">
                <button type="button" className="btn-modern-ghost" onClick={() => onEdit({ ...agent, connection: c })}>
                  Edit
                </button>
              </span>
            </div>
            {change && (
              <p className="crm-custom__note crm-conn__meta">
                Changed by {change.name} {formatRelative(change.at)}
                {change.why ? `: ${change.why}` : ''}{' '}
                <button type="button" className="crm-timeline__link" disabled={working === agent.id} onClick={() => void undo({ ...agent, connection: c })}>
                  <Undo2 size={12} aria-hidden="true" /> Undo
                </button>
              </p>
            )}
            {c?.business?.problem && (
              <p className="crm-custom__problem">
                The Business hasn’t taken its access yet. {c.business.problem}{' '}
                <button type="button" className="crm-timeline__link" disabled={working === agent.id} onClick={() => void retry(c)}>
                  {working === agent.id ? 'Trying…' : 'Try again'}
                </button>
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
};

/** What a connection did, newest first. */
const ConnectionLog: React.FC<{ personId: string; id: string }> = ({ personId, id }) => {
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  useEffect(() => {
    let live = true;
    void connectionLog(personId, id)
      .then((r) => live && setEntries(r.entries))
      .catch(() => live && setEntries([]));
    return () => {
      live = false;
    };
  }, [personId, id]);
  if (!entries) return <p className="crm-custom__note">Loading…</p>;
  if (!entries.length) return <p className="crm-custom__note">Nothing yet.</p>;
  return (
    <ol className="crm-conn__log" aria-label="What it did">
      {entries.slice(0, 40).map((e, i) => (
        <li key={`${e.at}-${i}`} data-ok={e.ok ? '' : undefined}>
          <time dateTime={e.at} title={new Date(e.at).toLocaleString()}>
            {formatRelative(e.at)}
          </time>
          <span className="crm-conn__who">{e.agent}</span>
          <span className="crm-conn__what">{e.ok ? e.text : `Couldn’t: ${e.text}`}</span>
        </li>
      ))}
    </ol>
  );
};

export const ConnectionsSection: React.FC = () => {
  const { me } = usePeople();
  const personId = me.id;
  // The CRM's spaces, for the CRM area's "Where".
  useMyCrm();
  const crm = useCrmState();
  const live = useConnections(personId);
  const spaces = useMemo(() => visibleSpaces(crm, personId), [crm, personId]);
  const [dialog, setDialog] = useState<'new' | 'business' | Connection | null>(null);
  const [agentDialog, setAgentDialog] = useState<{ org: Connection; agent: BusinessAgent } | null>(null);
  const [perAgentFor, setPerAgentFor] = useState<Connection | null>(null);
  const [key, setKey] = useState<{ connection: Connection; token: string; address: string } | null>(null);
  const [logOpen, setLogOpen] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [switching, setSwitching] = useState<string | null>(null);
  // Agents' own connections show on their organization's card.
  const connections = live.connections.filter((c) => !isAgentOwn(c)).sort((a, b) => (a.app === b.app ? a.name.localeCompare(b.name) : a.app === 'business' ? -1 : 1));
  const agentsOf = (org: Connection) => live.connections.filter((c) => c.business?.limitId === org.id);

  const sameForAll = async (org: Connection) => {
    const name = org.business?.companyName ?? org.name;
    const ok = await confirmAction({
      title: `Give every agent in ${name} all of it again?`,
      description: 'Every agent gets every tool its organization may use, in every run, and each agent’s own access is forgotten. Its lead agent can’t arrange the team any more.',
      confirmLabel: 'Same for all',
    });
    if (!ok) return;
    setProblem(null);
    try {
      const done = await setPerAgent(personId, org.id, { on: false });
      setMessage(`Every agent in ${name} may use the same again.`);
      if (done.problems.length) setProblem(done.problems.join(' '));
    } catch (error) {
      setProblem(problemText(error));
    }
  };

  const revoke = async (c: Connection) => {
    const ok = await confirmAction({
      title: `Revoke ${c.name}?`,
      description: c.app === 'business' ? 'Its agents can’t use your LiferOS any more, and LiferOS takes the connection out of The Business. What they already did stays.' : 'Its key stops working at once. What it already did stays.',
      confirmLabel: 'Revoke',
    });
    if (!ok) return;
    setProblem(null);
    try {
      const done = await revokeConnection(personId, c.id);
      setMessage(done.business === 'not-reached' ? `${c.name} is revoked. The Business wasn’t running, so its own entry for LiferOS stays there until you remove it (it can’t use it).` : `${c.name} is revoked.`);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  const switchOn = async (c: Connection) => {
    setSwitching(c.id);
    setMessage(null);
    setProblem(null);
    try {
      const done = await switchOnInBusiness(personId, c.id);
      if (done.ready) setMessage(`${c.business?.companyName ?? c.name} in The Business can now work in your LiferOS.`);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setSwitching(null);
    }
  };

  const newKey = async (c: Connection) => {
    const ok = await confirmAction({ title: `A new key for ${c.name}?`, description: 'The key it has now stops working at once; put the new one in the app.', confirmLabel: 'New Key' });
    if (!ok) return;
    try {
      const made = await rotateKey(personId, c.id);
      setKey({ connection: made.connection, token: made.token, address: live.mcpUrl ?? '' });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <>
      <SectionHead
        title="AI connections"
        scope="On this computer"
        intro="AI apps can work in your LiferOS for you: The Business’s agents, or an app like Claude or Cursor. Each connection gets only what you allow it, area by area and part by part; everything it changes shows as done by it, and anything that would reach other people can wait for your yes (in the CRM’s notifications). It never sees your keys or passwords, and works while LiferOS is open on this computer."
      />
      {live.available !== false && (
        <div className="settings-actions-row" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
          <button type="button" className="btn-modern-primary" onClick={() => setDialog('business')}>
            Connect The Business
          </button>
          <button type="button" className="btn-modern-secondary" onClick={() => setDialog('new')}>
            <Plug size={13} /> Connect an app
          </button>
        </div>
      )}
      {message && (
        <p className="crm-custom__note" role="status">
          <Check size={13} /> {message}
        </p>
      )}
      {(problem || live.problem) && <p className="crm-custom__problem">{problem ?? live.problem}</p>}
      <div className="crm-custom__section">
        {live.available === false ? (
          <section className="crm-custom__card">
            <p className="crm-custom__note">Connections are set up in LiferOS on your computer (the desktop app), where the apps run. Open LiferOS there.</p>
          </section>
        ) : live.available === null ? null : connections.length === 0 ? (
          <section className="crm-custom__card">
            <p className="crm-custom__note">No connections yet. Connect The Business, so its agents can work in your LiferOS for you, or another AI app you use.</p>
          </section>
        ) : (
          connections.map((c) => (
            <section key={c.id} className="crm-custom__card" aria-label={`Connection ${c.name}`}>
              <div className="crm-custom__row" style={{ borderTop: 0, padding: 0 }}>
                <span className="crm-custom__name">{c.name}</span>
                {areasInUse(c.access).map((a) => (
                  <span key={a.id} className="crm-custom__chip">
                    {a.label} · {a.level}
                  </span>
                ))}
                <span className="crm-custom__actions">
                  <button type="button" className="btn-modern-ghost" onClick={() => setLogOpen((o) => (o === c.id ? null : c.id))} aria-expanded={logOpen === c.id}>
                    What it did
                  </button>
                  <button type="button" className="btn-modern-ghost" onClick={() => setDialog(c)}>
                    Edit
                  </button>
                  {c.app === 'other' && (
                    <button type="button" className="btn-modern-ghost" onClick={() => void newKey(c)}>
                      <KeyRound size={13} /> New key
                    </button>
                  )}
                  <button type="button" className="crm-icon-btn" onClick={() => void revoke(c)} aria-label={`Revoke ${c.name}`}>
                    <Trash2 size={13} />
                  </button>
                </span>
              </div>
              <p className="crm-custom__note">
                {c.business?.perAgent ? 'At most: ' : ''}
                {describeAccess(c.access, spaces)}
              </p>
              {c.app === 'business' && !c.business?.perAgent && (
                <p className="crm-custom__note">
                  <Users size={13} aria-hidden="true" /> Every agent gets all of it, in every run.{' '}
                  <button type="button" className="crm-timeline__link" onClick={() => setPerAgentFor(c)}>
                    Give each agent its own access…
                  </button>
                </p>
              )}
              {c.business?.perAgent && (
                <>
                  <TeamPanel
                    personId={personId}
                    org={c}
                    own={agentsOf(c)}
                    onEdit={(agent) => setAgentDialog({ org: c, agent })}
                    onMessage={(said) => {
                      setMessage(said);
                      setProblem(null);
                    }}
                    onProblem={setProblem}
                  />
                  <p className="crm-custom__note">
                    <button type="button" className="crm-timeline__link" onClick={() => void sameForAll(c)}>
                      Give every agent all of it again
                    </button>
                  </p>
                </>
              )}
              {c.business?.problem && (
                <p className="crm-custom__problem">
                  {c.business.on ? 'The Business still has your earlier settings.' : 'The Business hasn’t switched this connection on yet, so its agents can’t use your LiferOS.'} {c.business.problem}{' '}
                  <button type="button" className="crm-timeline__link" disabled={switching === c.id} onClick={() => void switchOn(c)}>
                    {switching === c.id ? 'Trying…' : 'Try again'}
                  </button>
                </p>
              )}
              <p className="crm-custom__note crm-conn__meta">
                {[c.actsFor ? `Works for ${c.actsFor}` : null, c.lastUsedAt ? `last used ${formatRelative(c.lastUsedAt)}` : 'not used yet', c.app === 'other' ? `key ending ${c.tokenHint}` : c.business?.perAgent ? 'each agent’s key is kept by The Business' : 'its key is kept by The Business'].filter(Boolean).join(' · ')}
              </p>
              {logOpen === c.id && <ConnectionLog personId={personId} id={c.id} />}
            </section>
          ))
        )}
      </div>
      {(dialog === 'new' || (dialog && typeof dialog === 'object')) && (
        <ConnectionDialog
          personId={personId}
          editing={dialog === 'new' ? null : (dialog as Connection)}
          spaces={spaces}
          onClose={() => setDialog(null)}
          onMade={(made) => {
            setDialog(null);
            setKey({ connection: made.connection, token: made.token, address: made.mcpUrl });
          }}
        />
      )}
      {dialog === 'business' && (
        <BusinessDialog
          personId={personId}
          spaces={spaces}
          onClose={() => setDialog(null)}
          onDone={(said) => {
            setDialog(null);
            setMessage(said);
          }}
        />
      )}
      {agentDialog && (
        <AgentDialog
          personId={personId}
          org={agentDialog.org}
          agent={agentDialog.agent}
          spaces={spaces}
          onClose={() => setAgentDialog(null)}
          onSaved={(said) => {
            setAgentDialog(null);
            setMessage(said);
          }}
        />
      )}
      {perAgentFor && (
        <PerAgentDialog
          personId={personId}
          org={perAgentFor}
          onClose={() => setPerAgentFor(null)}
          onDone={(said, trouble) => {
            setPerAgentFor(null);
            setMessage(said);
            setProblem(trouble);
          }}
        />
      )}
      {key && <KeyDialog connection={key.connection} token={key.token} address={key.address} onClose={() => setKey(null)} />}
    </>
  );
};
