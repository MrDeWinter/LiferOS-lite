import type { PersonId } from '../../types/crm';
// Plain JavaScript, shared with the server.
import { AREAS, LEVEL_LABELS } from './areas.mjs';
import { SPECIALISTS } from './team.mjs';
import { addSpecialist, businessAgents, setAgentAccess, type BusinessAgent, type BusinessTeam } from './client';
import { crmState, notifyAccessChange } from '../crm/store';
import { Refused, clean, type AreaAccess, type AreaId, type AreaLevel, type ConnectorJob } from './shared';

/**
 * The Business's team tools (tools/business.mjs), for an organization's lead agent: which areas of LiferOS each of its
 * agents may use, and changing that within what the person allows the organization. The connections live on the
 * computer LiferOS runs on (vite-plugins/connector/server.mjs), which keeps every change within the limit again; the
 * person is told of each change (CRM → Notifications) and can undo it in Settings → AI connections.
 */

type Answer = { result: unknown; summary: string };
type Levels = Partial<Record<AreaId, AreaLevel>>;

interface AreaDef {
  id: AreaId;
  label: string;
  ready: boolean;
}
const READY = (AREAS as AreaDef[]).filter((a) => a.ready);
const QUICK: AreaLevel[] = ['off', 'read', 'change', 'full'];

/** An access as quick settings, area by area (custom when set part by part). */
function levelsOf(access: Record<string, AreaAccess> | undefined, lead: boolean): Levels {
  return Object.fromEntries(READY.filter((a) => a.id !== 'business' || lead).map((a) => [a.id, access?.[a.id]?.level ?? 'off'])) as Levels;
}

const labelOf = (id: string) => READY.find((a) => a.id === id)?.label ?? id;
const said = (levels: Levels) =>
  Object.entries(levels)
    .filter(([, level]) => level && level !== 'off')
    .map(([id, level]) => `${labelOf(id)} (${LEVEL_LABELS[level as AreaLevel].toLowerCase()})`)
    .join(', ') || 'nothing';

const norm = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');

/** An agent of the organization by its id or name. */
function agentNamed(team: BusinessTeam, asked: unknown): BusinessAgent {
  const wanted = norm(clean(asked, 120));
  if (!wanted) throw new Refused('Say which agent: its name or id, as business_list_agents gives it.');
  const found = team.agents.find((a) => a.id === clean(asked, 120)) ?? team.agents.find((a) => norm(a.name) === wanted) ?? team.agents.find((a) => norm(a.name).startsWith(wanted));
  if (!found) throw new Refused(`There’s no agent called “${clean(asked, 60)}” in ${team.organization.name}. Its agents are: ${team.agents.map((a) => a.name).join(', ')}.`);
  return found;
}

function describeTeam(team: BusinessTeam) {
  return {
    organization: team.organization.name,
    limit: levelsOf(team.organization.limit, true),
    agents: team.agents.map((a) => ({
      id: a.id,
      name: a.name,
      ...(a.title ? { title: a.title } : {}),
      ...(a.lead ? { lead: true } : {}),
      areas: a.connection ? levelsOf(a.connection.access, a.lead) : 'nothing yet',
      ...(a.connection?.business?.changedBy ? { lastChangedBy: a.connection.business.changedBy.name, changedAt: a.connection.business.changedBy.at } : {}),
      ...(a.connection?.business?.problem ? { problem: `The Business hasn’t taken its access yet: ${a.connection.business.problem}` } : {}),
    })),
    // LiferOS's specialists it doesn't have yet (business_add_specialist).
    specialistsToAdd: (SPECIALISTS as { kind: string; name: string; says: string }[]).filter((s) => !team.agents.some((a) => a.liferos === s.kind)).map((s) => ({ kind: s.kind, name: s.name, does: s.says })),
  };
}

export async function runBusinessTool(personId: PersonId, job: ConnectorJob): Promise<Answer> {
  const c = job.connection;
  if (!c.business?.agentId) throw new Refused('Only an organization’s lead agent arranges its team, on its own connection.');
  // Asked again, so a lead that changed in The Business counts at once.
  const team = await businessAgents(personId, c.id);
  const me = team.agents.find((a) => a.id === c.business?.agentId);
  if (!me?.lead) throw new Refused('Only the organization’s lead agent arranges its team.');
  const args = job.args ?? {};
  switch (job.tool) {
    case 'business_list_agents': {
      const result = describeTeam(team);
      return { result, summary: `Looked at ${team.agents.length} agents’ access` };
    }
    case 'business_set_agent_access': {
      const agent = agentNamed(team, args.agent);
      const raw = args.areas && typeof args.areas === 'object' ? (args.areas as Record<string, unknown>) : {};
      const asked: Levels = {};
      for (const [id, level] of Object.entries(raw)) {
        if (!READY.some((a) => a.id === id)) throw new Refused(`There’s no area called ${clean(id, 30)}. The areas are: ${READY.map((a) => a.id).join(', ')}.`);
        if (!QUICK.includes(level as AreaLevel)) throw new Refused(`${clean(id, 30)}: the levels are off, read, change and full.`);
        asked[id as AreaId] = level as AreaLevel;
      }
      if (!Object.keys(asked).length) throw new Refused('Say which areas and how far, e.g. {"odin": "change", "crm": "off"}.');
      if (agent.id === me.id && asked.business === 'off') throw new Refused('That would take away your own way to arrange the team. The person can do that in LiferOS (Settings → AI connections).');
      if (asked.business && asked.business !== 'off' && !agent.lead) throw new Refused('Only the lead agent arranges the team, so the business area stays off for other agents.');
      // The person is told of every change, in their notifications, which live in the CRM.
      if (crmState().status !== 'ready') throw new Refused('LiferOS is still opening. Try again in a moment.');
      const before = levelsOf(agent.connection?.access, agent.lead);
      const why = clean(args.why, 300);
      const done = await setAgentAccess(personId, c.id, agent.id, { levels: asked, by: { name: job.agent.name, ...(job.agent.agentId ? { agentId: job.agent.agentId } : {}) }, ...(why ? { why } : {}), wait: false });
      const now = levelsOf(done.connection.access, agent.lead);
      const lowered = (Object.entries(asked) as [AreaId, AreaLevel][]).filter(([id, level]) => level !== 'off' && now[id] !== level).map(([id]) => `${labelOf(id)}: ${now[id] === 'off' ? 'off' : LEVEL_LABELS[now[id] as AreaLevel].toLowerCase()}`);
      const changed = (Object.keys(asked) as AreaId[]).filter((id) => before[id] !== now[id]);
      const line = changed.length ? `changed ${agent.name}’s access: ${changed.map((id) => `${labelOf(id)} ${LEVEL_LABELS[(before[id] ?? 'off') as AreaLevel].toLowerCase()} → ${LEVEL_LABELS[(now[id] ?? 'off') as AreaLevel].toLowerCase()}`).join(', ')}` : null;
      if (line) notifyAccessChange(personId, job.agent, line, why || undefined);
      return {
        result: {
          changed: changed.length > 0,
          agent: agent.name,
          areas: now,
          ...(lowered.length ? { keptWithinLimit: `The organization may use no more than this, so these stay lower: ${lowered.join(', ')}. The person can raise the organization’s limit in LiferOS.` } : {}),
          message: changed.length ? `${agent.name} may now use ${said(now)}. It gets its new tools from its next run; the person was told and can undo it.` : `${agent.name}’s access was already that: ${said(now)}.`,
        },
        summary: line ? `${line.charAt(0).toUpperCase()}${line.slice(1)}` : `Left ${agent.name}’s access as it was`,
      };
    }
    case 'business_add_specialist': {
      const specialist = (SPECIALISTS as { kind: string; name: string; levels: Levels }[]).find((s) => s.kind === clean(args.kind, 40));
      if (!specialist) throw new Refused(`LiferOS has no specialist called ${clean(args.kind, 40)}. It has: ${(SPECIALISTS as { kind: string }[]).map((s) => s.kind).join(', ')}.`);
      const there = team.agents.find((a) => a.liferos === specialist.kind);
      if (there) return { result: { added: false, agent: there.name, message: `${there.name} is already in the organization. business_set_agent_access changes what it may use.` }, summary: `${there.name} was already there` };
      if (crmState().status !== 'ready') throw new Refused('LiferOS is still opening. Try again in a moment.');
      const why = clean(args.why, 300);
      const done = await addSpecialist(personId, c.id, specialist.kind, { by: { name: job.agent.name, ...(job.agent.agentId ? { agentId: job.agent.agentId } : {}) }, ...(why ? { why } : {}), wait: false });
      const now = levelsOf(done.connection.access, false);
      notifyAccessChange(personId, job.agent, `added ${done.agent.name} to the team, with ${said(now)}`, why || undefined);
      return {
        result: { added: true, agent: done.agent.name, id: done.agent.id, areas: now, message: `${done.agent.name} reports to you and may use ${said(now)}. Assign it work as you would any agent; the person was told.` },
        summary: `Added ${done.agent.name}, with ${said(now)}`,
      };
    }
    default:
      throw new Refused(`LiferOS doesn’t know ${job.tool}.`);
  }
}
