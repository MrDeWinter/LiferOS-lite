import { useEffect, useState } from 'react';
import { isWebEdition } from '../edition';
import type { AreaId, AreaLevel, ConnectionView } from './executor';

/**
 * The person's connections (Settings → AI connections) as LiferOS's pages see them: AI apps that may use their CRM
 * through LiferOS's MCP connection (vite-plugins/connector.mjs). The connections are kept on the computer
 * LiferOS runs on; the web version has none and says so. Every window hears about a change at once.
 */

export type Connection = ConnectionView;
export type { AreaAccess, AreaId, AreaLevel, Outward } from './executor';

/** What a new connection is, and what it may do, area by area (areas.mjs; the CRM as an assistant unless said). */
export interface NewConnection {
  name: string;
  app: 'business' | 'other';
  business?: { companyId: string; companyName: string };
  actsFor: string;
  access?: Partial<Connection['access']>;
  changesPerHour?: number;
}

export type ConnectionPatch = Partial<Omit<NewConnection, 'app' | 'business' | 'actsFor'>>;

export interface LogEntry {
  at: string;
  connectionId: string;
  tool: string;
  agent: string;
  ok: boolean;
  text: string;
}

/** This LiferOS has no connections (the web version). */
export class ConnectionsUnavailable extends Error {}

const CHANNEL = 'liferos-connector';

async function call<T>(action: string, body: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/liferos/connector/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('LiferOS didn’t answer. Is it still running?');
  }
  const json = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!json || typeof json !== 'object') throw new ConnectionsUnavailable('Connections are set up in LiferOS on your computer (the desktop app).');
  if (!response.ok) throw new Error(json.error ?? 'Connections didn’t answer as expected.');
  return json;
}

/** Tells the other windows (and this one) that the connections changed. */
function changed() {
  window.dispatchEvent(new Event(CHANNEL));
  try {
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage('changed');
    channel.close();
  } catch {
    // no BroadcastChannel: only this window hears it
  }
}

const changing = async <T>(work: Promise<T>): Promise<T> => {
  const result = await work;
  changed();
  return result;
};

export const listConnections = (person: string) => call<{ connections: Connection[]; mcpUrl: string | null; windowSeen: string | null }>('list', { person });
export const createConnection = (person: string, input: NewConnection) => changing(call<{ connection: Connection; token: string; mcpUrl: string }>('create', { person, ...input }));
export const updateConnection = (person: string, id: string, patch: ConnectionPatch) =>
  changing(call<{ connection: Connection; businessSynced?: boolean; businessProblem?: string }>('update', { person, id, patch }));
export const rotateKey = (person: string, id: string) => changing(call<{ connection: Connection; token: string }>('rotate', { person, id }));
export const revokeConnection = (person: string, id: string) => changing(call<{ ok: true; business?: 'removed' | 'not-reached' }>('revoke', { person, id }));
export const connectionLog = (person: string, id?: string) => call<{ entries: LogEntry[] }>('log', { person, ...(id ? { id } : {}) });
/**
 * Connects an organization in The Business: LiferOS makes the connection and The Business keeps its key. `perAgent`:
 * what's allowed is the organization's limit, its lead agent looks at everything and arranges the team (unless
 * `team` is false), and other agents start with what `agents` gives them (quick settings per area), or nothing.
 */
export const connectBusiness = (
  person: string,
  input: { companyId: string; companyName: string; actsFor: string; access?: Partial<Connection['access']>; changesPerHour?: number; perAgent?: boolean; team?: boolean; agents?: Record<string, Partial<Record<AreaId, AreaLevel>>> },
) => changing(call<{ connection: Connection; actions?: { reading: number | null; changing: number | null }; ready: boolean; problem?: string }>('business', { person, ...input }));
/** Switches a connection on in The Business again, after it refused or wasn't running. */
export const switchOnInBusiness = (person: string, id: string) => changing(call<{ connection: Connection; ready: boolean; problem?: string }>('switch-on', { person, id }));

/** An agent of an organization in The Business, with its own connection when it has one. */
export interface BusinessAgent {
  id: string;
  name: string;
  title: string | null;
  reportsTo: string | null;
  /** It leads the organization: it arranges the others' access. */
  lead: boolean;
  status: string | null;
  /** One of LiferOS's own agents ('career-coach', 'mail-assistant', …). */
  liferos: string | null;
  connection: Connection | null;
}

export interface BusinessTeam {
  organization: { id: string; companyId: string; name: string; perAgent: boolean; limit: Connection['access'] };
  agents: BusinessAgent[];
}

/** An organization's agents with what each may use (`id`: the organization's connection, or one of its agents'). */
export const businessAgents = (person: string, id: string) => call<BusinessTeam>('agents', { person, id });
/**
 * One agent's access, within the organization's limit: whole (`access`), by quick settings (`levels`), or back to
 * what it was before its lead agent changed it (`undo`). `by` and `wait: false` are for the lead agent's own calls.
 */
export const setAgentAccess = (
  person: string,
  id: string,
  agentId: string,
  input: { access?: Partial<Connection['access']>; levels?: Partial<Record<AreaId, AreaLevel>>; undo?: boolean; by?: { name: string; agentId?: string }; why?: string; wait?: boolean },
) => changing(call<{ connection: Connection; agent: { id: string; name: string; lead: boolean }; pending?: boolean; problem?: string }>('agent-access', { person, id, agentId, ...input }));
/** One of LiferOS's specialists added to an organization connected agent by agent, with its own areas. */
export const addSpecialist = (person: string, id: string, kind: string, input: { by?: { name: string; agentId?: string }; why?: string; wait?: boolean } = {}) =>
  changing(call<{ agent: { id: string; name: string; created: boolean }; connection: Connection; pending?: boolean; problem?: string }>('add-specialist', { person, id, kind, ...input }));
/**
 * A new organization set up in LiferOS: what it's for, the parts of LiferOS it helps with (setup parts, team.mjs), how
 * far it may go in each area (`levels`, Change unless said), and the specialists to add (kinds).
 */
export const setUpOrganization = (
  person: string,
  input: { companyId: string; companyName: string; actsFor: string; purpose: 'personal' | 'business'; parts: string[]; levels?: Partial<Record<AreaId, AreaLevel>>; team: string[] },
) => changing(call<{ connection: Connection; team: { kind: string; agentId: string; name: string }[]; ready: boolean; problem?: string }>('setup-organization', { person, ...input }));
/** An organization agent by agent (`on`), or all its agents alike again. */
export const setPerAgent = (person: string, id: string, input: { on: boolean; team?: boolean; others?: 'same' | 'none' }) =>
  changing(call<{ connection: Connection; problems: string[] }>('per-agent', { person, id, ...input }));

export interface ConnectionsLive {
  /** Null until LiferOS has answered; false on the web version. */
  available: boolean | null;
  connections: Connection[];
  mcpUrl: string | null;
  problem?: string;
}

/** The person's connections, kept up to date in every window. */
export function useConnections(person: string): ConnectionsLive & { refresh: () => Promise<void> } {
  const [live, setLive] = useState<ConnectionsLive>({ available: null, connections: [], mcpUrl: null });
  /** Whether the list was read; false when the ask failed. */
  const refresh = async (): Promise<boolean> => {
    try {
      const list = await listConnections(person);
      setLive({ available: true, connections: list.connections, mcpUrl: list.mcpUrl });
      return true;
    } catch (error) {
      if (error instanceof ConnectionsUnavailable) setLive({ available: false, connections: [], mcpUrl: null });
      else setLive((l) => ({ ...l, problem: error instanceof Error ? error.message : String(error) }));
      return false;
    }
  };
  // On the computer, an ask that failed is asked again until it works: one failed ask while LiferOS's server was
  // still starting (2026-12-03, after a cold boot) left the window without the person's connections, so it never
  // ran their agents' calls and every agent was told LiferOS wasn't open until the window was reloaded. The website
  // has no connections, so there it's asked once.
  useEffect(() => {
    if (isWebEdition) return;
    let stopped = false;
    let timer: number | undefined;
    let tries = 0;
    const again = async () => {
      if (stopped) return;
      if (await refresh()) {
        tries = 0;
        return;
      }
      tries += 1;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void again(), Math.min(60_000, 3000 * tries));
    };
    const onSeen = () => {
      if (document.visibilityState === 'visible' && tries > 0) void again();
    };
    void again();
    document.addEventListener('visibilitychange', onSeen);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onSeen);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [person]);
  useEffect(() => {
    if (isWebEdition) void refresh();
    const onChange = () => void refresh();
    window.addEventListener(CHANNEL, onChange);
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(CHANNEL);
      channel.onmessage = onChange;
    } catch {
      channel = null;
    }
    return () => {
      window.removeEventListener(CHANNEL, onChange);
      channel?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [person]);
  return {
    ...live,
    refresh: async () => {
      await refresh();
    },
  };
}
