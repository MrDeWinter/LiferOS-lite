// LiferOS's MCP connection (Settings → AI connections). AI apps on this computer (The Business's agents, through the
// connection Paperclip keeps to it, or Claude Desktop, Cursor and the like) call LiferOS's tools here, area by area
// (the CRM, Pages & boards, Mail, …), each with its own key and the rights the person gave it (areas.mjs,
// tools.mjs in src/lib/connector). The data lives in the person's LiferOS page (in the browser, until it moves
// online), so each call is handed to an open LiferOS window of that person, which runs it, checks the rights
// again, and answers (src/lib/connector/executor.ts). With no window open, the call says LiferOS isn't open.
//
// Connections are kept per person in ~/.liferos/connections/<person>.json, their keys only as a hash; what each
// connection did is kept in <person>.log.json (the last 300 calls). LIFEROS_CONNECTIONS_DIR: elsewhere (tests).
//
// The Business: an organization is connected either for all its agents alike (one connection, as before), or agent
// by agent (`business.perAgent`). Then the organization's connection is only its limit (what the person allows it at
// most; The Business never gets a key for it), and each agent with any access has a connection of its own
// (`business.agentId`, `business.limitId`), registered in The Business for that agent alone, so the agent sees only
// its own areas' tools. The organization's lead agent (`business.lead`) may arrange the others' access (the team
// area, tools/business.mjs), never beyond the limit.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AREAS, DEFAULT_CHANGES_PER_HOUR, RECORD_PARTS, TOOLS, accessFromLegacy, accessFromLevels, clampAccess, instructionsFor, mayUse, normalizeAccess, toolsFor, withNewParts, withoutBusinessArea } from '../../src/lib/connector/tools.mjs';
import { areasOn } from '../../src/lib/connector/areas.mjs';
import { SETUP_PARTS, SPECIALISTS, specialistFor, specialistOf } from '../../src/lib/connector/team.mjs';
import { install as installLiferosAgent, prepareOrganization } from '../careerCoach.mjs';

export const CONNECTIONS_DIR = process.env.LIFEROS_CONNECTIONS_DIR || path.join(os.homedir(), '.liferos', 'connections');

const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05', '2024-10-07'];
const FALLBACK_PROTOCOL = '2025-06-18';
/**
 * How long an AI app's call waits for the LiferOS window to answer. The Business gives up after 10 seconds and
 * then marks the connection broken, hiding its tools from its agents, so LiferOS answers first — with room to
 * spare, because The Business's clock starts before the call reaches LiferOS (an agent's helper and The Business's
 * gateway take a second or two): at 8 s, a slow call's "still working" arrived just after it gave up.
 */
const CALL_TIMEOUT_MS = 6_000;
/** How often The Business's view of a connection's health is checked (and mended), while LiferOS is open. */
const HEALTH_CHECK_MS = 2 * 60_000;
/** The window asks for work and waits this long when there's none. */
export const WORK_WAIT_MS = 25_000;
/** A window that asked for work this recently is there to answer. */
const WINDOW_GONE_MS = 40_000;
const LOG_KEEP = 300;
const WRITE_TOOLS = new Set(TOOLS.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name));
const AGENT_NAME_MS = 10 * 60_000;

const nowIso = () => new Date().toISOString();

function plain(message, status = 400) {
  return Object.assign(new Error(message), { plain: true, status });
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data));
  fs.renameSync(temp, file);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

const personKey = (person) => (typeof person === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(person) ? person : null);
const hashOf = (token) => crypto.createHash('sha256').update(token).digest('hex');
const newToken = () => `lfc_${crypto.randomBytes(24).toString('base64url')}`;
const newId = (prefix) => `${prefix}-${crypto.randomBytes(8).toString('base64url')}`;

// ---- What's kept --------------------------------------------------------------------------

/** Kept on globalThis, so an in-place restart of the dev server keeps waiting calls and windows. */
const state = (globalThis.__liferosConnector ??= { people: new Map(), tokens: null, agentNames: new Map() });

const fileOf = (person) => path.join(CONNECTIONS_DIR, `${person}.json`);
const logFileOf = (person) => path.join(CONNECTIONS_DIR, `${person}.log.json`);

/**
 * A connection from before areas: its CRM rights become its CRM area's, and every other area is off. Parts an area
 * gained since the connection was set get what its quick setting gives them (withNewParts).
 */
function migrated(c) {
  if (c.access) {
    const access = withNewParts(c.access);
    return access === c.access ? c : { ...c, access };
  }
  const { level: _level, spaces: _spaces, rights: _rights, notes: _notes, conversations: _conversations, sending: _sending, ...rest } = c;
  return { ...rest, access: accessFromLegacy(c) };
}

function personOf(person) {
  let p = state.people.get(person);
  if (p) {
    // Kept in memory across an in-place restart from before areas, or from before an area gained a part.
    const next = p.connections.map(migrated);
    if (next.some((c, i) => c !== p.connections[i])) {
      p.connections = next;
      save(p);
    }
    return p;
  }
  const kept = readJson(fileOf(person), { connections: [] }).connections ?? [];
  const connections = kept.map(migrated);
  p = {
    person,
    connections,
    jobs: [],
    waiters: new Set(),
    pending: new Map(),
    lastPoll: 0,
    writes: new Map(),
  };
  state.people.set(person, p);
  if (connections.some((c, i) => c !== kept[i])) save(p);
  return p;
}

function save(p) {
  writeJson(fileOf(p.person), { connections: p.connections });
  state.tokens = null;
}

/** Which person and connection a key belongs to (every person's file, read once). */
function findByToken(token) {
  if (!token) return null;
  if (!state.tokens) {
    state.tokens = new Map();
    let files = [];
    try {
      files = fs.readdirSync(CONNECTIONS_DIR).filter((f) => f.endsWith('.json') && !f.endsWith('.log.json'));
    } catch {
      files = [];
    }
    for (const file of files) {
      const person = personKey(file.slice(0, -'.json'.length));
      if (!person) continue;
      for (const c of personOf(person).connections) state.tokens.set(c.tokenHash, { person, id: c.id });
    }
  }
  const found = state.tokens.get(hashOf(token));
  if (!found) return null;
  const p = personOf(found.person);
  const connection = p.connections.find((c) => c.id === found.id);
  return connection ? { p, connection } : null;
}

/** A connection as the page and the window see it: everything but its key's hash. */
const viewOf = ({ tokenHash: _hash, ...rest }) => rest;

function log(p, entry) {
  const file = logFileOf(p.person);
  const list = readJson(file, []);
  list.push(entry);
  writeJson(file, list.slice(-LOG_KEEP));
}

// ---- A connection's settings ------------------------------------------------------------------

/**
 * The CRM settings a page sent the way connections had them before areas (a level, record rights, notes,
 * conversations, sending, spaces), as the CRM area's. Apps and scripts that still send them keep working.
 */
function crmFromLegacy(input) {
  const crm = {};
  if (input.level) crm.level = { read: 'read', assistant: 'change', full: 'full' }[input.level] ?? input.level;
  const rights = {};
  for (const type of RECORD_PARTS) if (input.rights?.[type]) rights[type] = input.rights[type];
  if (typeof input.notes === 'boolean') rights.notes = { create: input.notes, edit: input.notes };
  if (typeof input.conversations === 'boolean') rights.conversations = { read: input.conversations };
  if (Object.keys(rights).length) crm.rights = rights;
  if (input.sending) crm.outward = { sending: input.sending };
  if (input.spaces !== undefined) crm.spaces = input.spaces;
  return Object.keys(crm).length ? crm : null;
}

/**
 * A connection's settings from what the page sent, area by area, on top of its current ones (areas.mjs). Only The
 * Business's connections have the team area; an agent's stays within its organization's `limit`.
 */
function settingsFrom(input, current, { business = false, limit = null } = {}) {
  const legacy = crmFromLegacy(input);
  const asked = { ...(input.access && typeof input.access === 'object' ? input.access : {}) };
  if (legacy) asked.crm = { ...legacy, ...(asked.crm ?? {}), rights: { ...(legacy.rights ?? {}), ...(asked.crm?.rights ?? {}) } };
  // A new connection that says nothing gets the CRM as an assistant (adds and changes, asks before sending);
  // one that names any area gets only what it names.
  if (!current && Object.keys(asked).length === 0) asked.crm = { level: 'change' };
  const perHour = Math.round(Number(input.changesPerHour ?? current?.changesPerHour ?? DEFAULT_CHANGES_PER_HOUR));
  let access = normalizeAccess(asked, current?.access ?? null);
  if (!business) access = withoutBusinessArea(access);
  if (limit) access = clampAccess(access, limit);
  return {
    access,
    changesPerHour: Number.isFinite(perHour) ? Math.min(10_000, Math.max(1, perHour)) : DEFAULT_CHANGES_PER_HOUR,
  };
}

// ---- The Business, agent by agent ---------------------------------------------------------------------

/** An agent's own connection, within its organization's limit. */
const isAgentConnection = (c) => c?.app === 'business' && Boolean(c.business?.agentId);
/** An organization connected agent by agent: its connection is only the limit. */
const isLimit = (c) => c?.app === 'business' && !c.business?.agentId && Boolean(c.business?.perAgent);
const agentConnectionsOf = (p, org) => p.connections.filter((c) => c.business?.limitId === org.id);

/** The organization's agents in The Business (not the ones that were let go), and which of them leads it. */
async function agentsOf(companyId) {
  const list = await paperclip('GET', `/companies/${companyId}/agents`);
  const agents = (Array.isArray(list) ? list : (list?.items ?? [])).filter((a) => typeof a?.id === 'string' && a.status !== 'terminated');
  const own = agents.filter((a) => !a.metadata?.liferos);
  const lead = own.find((a) => a.role === 'ceo') ?? own.find((a) => !a.reportsTo);
  return agents.map((a) => ({
    id: a.id,
    name: String(a.name ?? 'Agent').slice(0, 80),
    title: a.title ? String(a.title).slice(0, 120) : null,
    reportsTo: a.reportsTo ?? null,
    lead: a.id === lead?.id,
    status: a.status ?? null,
    liferos: a.metadata?.liferos ?? null,
  }));
}

/**
 * What the lead agent starts with: it looks at every area the organization may use, changes nothing there itself
 * (its team does), and arranges the team.
 */
function leadAccess(limit) {
  const levels = Object.fromEntries(AREAS.filter((a) => a.ready).map((a) => [a.id, a.id === 'business' ? 'change' : 'read']));
  return accessFromLevels(levels, null, limit);
}

/** Only the lead arranges the team: anyone else's team area stays off. */
const forAgent = (access, agent) => (agent.lead ? access : withoutBusinessArea(access));

/** A new agent connection (nothing in The Business yet: applyAgentAccess registers it when it may use something). */
function newAgentConnection(org, agent, access) {
  return {
    id: newId('con'),
    name: `${agent.name} · ${org.business.companyName}`,
    app: 'business',
    actsFor: org.actsFor ?? '',
    business: { companyId: org.business.companyId, companyName: org.business.companyName, agentId: agent.id, agentName: agent.name, limitId: org.id, lead: agent.lead },
    access: forAgent(clampAccess(access, org.access), agent),
    changesPerHour: org.changesPerHour ?? DEFAULT_CHANGES_PER_HOUR,
    tokenHash: hashOf(newToken()),
    tokenHint: '',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
}

const replaceConnection = (p, next) => {
  p.connections = p.connections.map((x) => (x.id === next.id ? next : x));
  save(p);
  return next;
};

/** The name The Business shows for LiferOS: per person, and per agent when it's an agent's own. */
const businessName = (c) => `LiferOS${c.actsFor ? ` (${c.actsFor})` : ''}${c.business?.agentName ? ` · ${c.business.agentName}` : ''}`;

/**
 * Registers a connection in The Business with its key (kept in The Business's own vault), forwarding which agent
 * calls so timelines can name it, and switches it on there. Answers { connection, problem, made }.
 */
async function registerInBusiness(p, connection, token) {
  const companyId = connection.business.companyId;
  const connect = (name) =>
    paperclip('POST', `/companies/${companyId}/tools/apps/connect`, { link: mcpUrl(), name, authMode: 'bearer', credentialValues: { 'credentials.authorization': token } });
  let made;
  try {
    made = await connect(businessName(connection));
  } catch (error) {
    // A name The Business already has (a leftover from an earlier try): the same name, told apart.
    if (!/already|exists|duplicate|unique/i.test(String(error?.message ?? ''))) throw error;
    made = await connect(`${businessName(connection)} (${connection.id.slice(-4)})`);
  }
  const paperclipConnectionId = made?.connectionId ?? made?.connection?.id ?? null;
  if (paperclipConnectionId) {
    try {
      const current = await paperclip('GET', `/tool-connections/${paperclipConnectionId}`);
      const config = current?.config && typeof current.config === 'object' ? current.config : {};
      await paperclip('PATCH', `/tool-connections/${paperclipConnectionId}`, {
        config: { ...config, headerPolicy: { ...(config.headerPolicy ?? {}), forwardContextHeaders: ['agent_id', 'company_id', 'issue_id'] } },
      });
    } catch {
      // Without it, the timeline names the connection instead of the agent.
    }
  }
  const latest = p.connections.find((x) => x.id === connection.id) ?? connection;
  const next = replaceConnection(p, { ...latest, business: { ...latest.business, ...(paperclipConnectionId ? { paperclipConnectionId } : {}) } });
  const done = await switchOnInBusiness(p, next, Array.isArray(made?.catalog) ? made.catalog : null);
  return { ...done, made };
}

/**
 * Brings an agent's connection in The Business in line with what it may do now: registered (with a fresh key) once it
 * may use anything, its tools brought up to date, or taken out of The Business when it may use nothing.
 */
async function applyAgentAccess(p, id) {
  const c = p.connections.find((x) => x.id === id);
  if (!c) return { connection: null, problem: null };
  if (!paperclip) return { connection: c, problem: 'The Business can only be reached from LiferOS on your computer.' };
  const uses = areasOn(c.access).length > 0;
  const there = c.business?.paperclipConnectionId;
  if (uses && !there) {
    const token = newToken();
    const keyed = replaceConnection(p, { ...c, tokenHash: hashOf(token), tokenHint: token.slice(-4) });
    try {
      return await registerInBusiness(p, keyed, token);
    } catch (error) {
      const problem = String(error?.message ?? error).slice(0, 300);
      const latest = p.connections.find((x) => x.id === id) ?? keyed;
      return { connection: replaceConnection(p, { ...latest, business: { ...latest.business, on: false, problem, checkedAt: nowIso() } }), problem };
    }
  }
  if (!uses && there) {
    await paperclip('DELETE', `/tool-connections/${there}`).catch(() => undefined);
    const { paperclipConnectionId: _gone, on: _on, tools: _tools, problem: _problem, ...business } = c.business;
    return { connection: replaceConnection(p, { ...c, business: { ...business, checkedAt: nowIso() } }), problem: null };
  }
  if (uses) return switchOnInBusiness(p, c);
  return { connection: c, problem: null };
}

// One sync at a time per connection: a later change waits for the one before, then applies what's current.
const syncChains = new Map();
function queueSync(p, id, work = () => applyAgentAccess(p, id)) {
  const before = syncChains.get(id) ?? Promise.resolve();
  const next = before.catch(() => undefined).then(work);
  syncChains.set(id, next);
  void next.finally(() => {
    if (syncChains.get(id) === next) syncChains.delete(id);
  }).catch(() => undefined);
  return next;
}

/** Takes an agent's connection out of LiferOS and The Business. */
async function removeAgentConnection(p, c) {
  p.connections = p.connections.filter((x) => x.id !== c.id);
  save(p);
  if (c.business?.paperclipConnectionId && paperclip) await paperclip('DELETE', `/tool-connections/${c.business.paperclipConnectionId}`).catch(() => undefined);
}

/**
 * The agents of an organization with their access: agents that were let go lose their connection, and who leads
 * the organization is kept on each agent's connection (it decides whether the team's tools are offered).
 */
async function agentsWithAccess(p, org) {
  const agents = await agentsOf(org.business.companyId);
  for (const c of agentConnectionsOf(p, org)) {
    const agent = agents.find((a) => a.id === c.business.agentId);
    if (!agent) {
      await removeAgentConnection(p, c);
      continue;
    }
    if (Boolean(c.business.lead) !== agent.lead || c.business.agentName !== agent.name) {
      replaceConnection(p, { ...c, name: `${agent.name} · ${org.business.companyName}`, access: forAgent(c.access, agent), business: { ...c.business, lead: agent.lead, agentName: agent.name } });
      void queueSync(p, c.id);
    }
  }
  const mine = agentConnectionsOf(p, org);
  return agents.map((agent) => ({ ...agent, connection: mine.find((c) => c.business.agentId === agent.id) ?? null }));
}

/** An organization's connection, from its own id or one of its agents'. */
function organizationOf(p, c) {
  const org = c.business?.limitId ? p.connections.find((x) => x.id === c.business.limitId) : c;
  if (!org || org.app !== 'business' || org.business?.agentId) throw plain('That organization isn’t connected any more.', 404);
  return org;
}

/**
 * Sets one agent's access (whole access, or quick settings per area), within the organization's limit, and brings it
 * up to date in The Business, now or (`wait: false`, for an agent's call, which must answer within seconds) in the
 * background. `by` is the lead agent that changed it (kept, with what it was before, so the person can undo it).
 */
async function setAgentAccess(p, org, agentId, input) {
  if (!isLimit(org)) throw plain('Give each agent its own access first (Settings → AI connections).', 409);
  const agents = await agentsWithAccess(p, org);
  const agent = agents.find((a) => a.id === agentId);
  if (!agent) throw plain(`There’s no such agent in ${org.business.companyName} any more.`, 404);
  const existing = agent.connection;
  let access;
  if (input.undo) {
    const before = existing?.business?.changedBy?.before;
    if (!before) throw plain('There’s nothing to undo for this agent.', 409);
    access = clampAccess(normalizeAccess({}, before), org.access);
  } else if (input.levels && typeof input.levels === 'object') {
    access = accessFromLevels(input.levels, existing?.access ?? null, org.access);
  } else {
    access = clampAccess(normalizeAccess(input.access && typeof input.access === 'object' ? input.access : {}, existing?.access ?? null), org.access);
  }
  access = forAgent(access, agent);
  const by = input.by && typeof input.by === 'object' ? { name: String(input.by.name ?? 'An agent').slice(0, 80), ...(input.by.agentId ? { agentId: String(input.by.agentId) } : {}) } : null;
  const base = existing ?? newAgentConnection(org, agent, access);
  const { changedBy: _was, ...business } = base.business;
  const next = {
    ...base,
    access,
    business: {
      ...business,
      lead: agent.lead,
      agentName: agent.name,
      // The person's own change stands by itself; a lead agent's can be undone.
      ...(by ? { changedBy: { ...by, at: nowIso(), before: existing?.access ?? normalizeAccess({}, null), ...(input.why ? { why: String(input.why).slice(0, 300) } : {}) } } : {}),
    },
    updatedAt: nowIso(),
  };
  if (existing) replaceConnection(p, next);
  else {
    p.connections.push(next);
    save(p);
  }
  const synced = queueSync(p, next.id);
  if (input.wait === false) return { connection: next, agent, pending: true };
  const done = await synced;
  return { connection: done.connection ?? next, agent, problem: done.problem ?? null };
}

/**
 * An organization connected for all its agents alike becomes connected agent by agent: its settings become the limit
 * (with its lead arranging the team unless `team` is false), the lead starts by looking at everything and arranging,
 * and every other agent keeps what it could do (or what `agents` says), so nothing changes for them until someone
 * narrows it. Its own connection leaves The Business last, so the agents are never without their tools.
 */
async function connectPerAgent(p, org, { team = true, agents: asked = null, others = 'same' } = {}) {
  // Asked first: with The Business unreachable, nothing changes.
  const agents = await agentsOf(org.business.companyId);
  const limit = team ? normalizeAccess({ business: { level: 'change' } }, org.access) : org.access;
  const before = org.access;
  // The limit itself never works as a key: the one The Business had for all its agents stops at once.
  const limitOrg = replaceConnection(p, { ...org, access: limit, business: { ...org.business, perAgent: true }, tokenHash: hashOf(newToken()), tokenHint: '', updatedAt: nowIso() });
  // One at a time: each is a new app in The Business at the same address.
  const results = [];
  for (const agent of agents) {
    const wanted = asked?.[agent.id];
    const access = wanted ? accessFromLevels(wanted, null, limit) : agent.lead ? leadAccess(limit) : others === 'same' ? withoutBusinessArea(before) : normalizeAccess({}, null);
    const c = newAgentConnection(limitOrg, agent, access);
    // An agent given nothing has no connection until it's given something.
    if (!areasOn(c.access).length) continue;
    p.connections.push(c);
    save(p);
    const done = await queueSync(p, c.id);
    results.push({ agent: agent.name, problem: done.problem });
  }
  const latest = p.connections.find((x) => x.id === org.id) ?? limitOrg;
  if (latest.business.paperclipConnectionId && paperclip) await paperclip('DELETE', `/tool-connections/${latest.business.paperclipConnectionId}`).catch(() => undefined);
  const { paperclipConnectionId: _gone, on: _on, tools: _tools, problem: _problem, ...business } = latest.business;
  const done = replaceConnection(p, { ...latest, business: { ...business, perAgent: true, checkedAt: nowIso() } });
  const problems = results.filter((r) => r.problem).map((r) => `${r.agent}: ${r.problem}`);
  return { connection: done, problems };
}

/** Back to one connection for all the organization's agents alike, with the limit's settings. */
async function connectForAll(p, org) {
  for (const c of agentConnectionsOf(p, org)) await removeAgentConnection(p, c);
  const latest = p.connections.find((x) => x.id === org.id) ?? org;
  const token = newToken();
  const { perAgent: _per, ...business } = latest.business;
  const next = replaceConnection(p, { ...latest, business, tokenHash: hashOf(token), tokenHint: token.slice(-4), updatedAt: nowIso() });
  const done = await registerInBusiness(p, next, token);
  return { connection: done.connection, problems: done.problem ? [done.problem] : [] };
}

// ---- The window that runs the calls -----------------------------------------------------------

function wake(p) {
  for (const w of p.waiters) w();
  p.waiters.clear();
}

/** Hands a call to the person's LiferOS window and waits for its answer. */
function dispatch(p, job) {
  if (Date.now() - p.lastPoll > WINDOW_GONE_MS) {
    return Promise.resolve({ ok: false, error: 'LiferOS isn’t open on the computer it runs on (or is still opening), so nothing was done. It works while LiferOS is open; try again in a moment.' });
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      p.pending.delete(job.id);
      if (!job.pickedAt) {
        // Not picked up: withdrawn, so it never happens after the app was told it didn't.
        p.jobs = p.jobs.filter((j) => j.id !== job.id);
        resolve({ ok: false, error: 'LiferOS didn’t pick this up in time (its window may be busy or reloading), so nothing was done. Try again in a moment.' });
      } else {
        resolve({ ok: false, error: 'LiferOS is still working on this, so it may still happen. Check whether it did (read it back) before trying it again.' });
      }
    }, callTimeoutMs);
    p.pending.set(job.id, (outcome) => {
      clearTimeout(timer);
      resolve(outcome);
    });
    p.jobs.push(job);
    wake(p);
  });
}

// ---- What the page asks for -----------------------------------------------------------------------

let port = null;
let paperclip = null;
let callTimeoutMs = CALL_TIMEOUT_MS;

export function startConnector(options = {}) {
  port = options.port ?? port;
  paperclip = options.paperclip ?? paperclip;
  callTimeoutMs = options.callTimeoutMs ?? callTimeoutMs;
}

export const mcpUrl = () => (port ? `http://127.0.0.1:${port}/api/liferos/mcp` : null);

/**
 * The Business's side of a connection follows what it may do in LiferOS: every tool LiferOS offers it (a level's) is
 * switched on there for all its agents, and the ones The Business holds back for review (new or changed tools, on a
 * connection that's already on) count as reviewed, so nobody is asked twice (LiferOS asks first itself, for what the
 * connection's level says). Tools LiferOS no longer offers are taken off. Paperclip switches the connection on only
 * when this succeeds, so a refusal is thrown in its own words. `entries` from a connect, else The Business looks at
 * LiferOS's tools again first.
 */
async function syncBusinessTools(connection, entries = null) {
  const id = connection.business?.paperclipConnectionId;
  if (!id) throw plain('The Business has no entry for this connection. Revoke it and connect The Business again.');
  if (!paperclip) throw plain('The Business can only be reached from LiferOS on your computer.', 501);
  let catalog = Array.isArray(entries) && entries.every((e) => typeof e?.status === 'string') ? entries : null;
  if (!catalog) {
    if (!entries) await paperclip('POST', `/tool-connections/${id}/catalog/refresh`);
    catalog = (await paperclip('GET', `/tool-connections/${id}/catalog`))?.catalog ?? [];
  }
  // Only the tools LiferOS offers this connection now. A link-made connection keeps tools LiferOS no longer has
  // (renamed, or past its rights) active in Paperclip's list, so they're left out of what its agents may use.
  const names = new Set(toolsFor(connection).map((t) => t.name));
  const offered = catalog.filter((e) => typeof e?.id === 'string' && e.status !== 'disabled' && names.has(e.toolName));
  if (names.size && !offered.length) throw plain('The Business found none of LiferOS’s tools at its address. Is LiferOS still running?', 502);
  const held = catalog.filter((e) => typeof e?.id === 'string' && e.status === 'quarantined').map((e) => e.id);
  // An agent's own connection is for that agent alone; an organization's, for all its agents.
  const agentId = connection.business.agentId ?? null;
  await paperclip('POST', `/companies/${connection.business.companyId}/tools/apps/${id}/finish`, {
    preserveExistingAccess: false,
    enabledCatalogEntryIds: offered.map((e) => e.id),
    askFirstCatalogEntryIds: [],
    // Paperclip wants exactly the ones it holds back, each once, or none at all.
    ...(held.length ? { reviewedCatalogEntryIds: held } : {}),
    access: agentId ? { agentIds: [agentId] } : 'all_agents',
  });
  // Allowed isn't enough: The Business hands a connection to an agent's run only once it's installed for it. An
  // agent's is installed for that agent only; an organization's for the whole organization, keeping any install it
  // has (an agent's, from accepting its card).
  if (agentId) {
    await paperclip('PUT', `/tool-connections/${id}/installs`, { installs: [{ targetType: 'agent', targetId: agentId }] });
    return;
  }
  const company = { targetType: 'company', targetId: connection.business.companyId };
  const current = ((await paperclip('GET', `/tool-connections/${id}/installs`))?.installs ?? [])
    .filter((i) => (i?.targetType === 'company' || i?.targetType === 'agent') && typeof i.targetId === 'string')
    .map((i) => ({ targetType: i.targetType, targetId: i.targetId }));
  const installs = [...current.filter((i) => !(i.targetType === company.targetType && i.targetId === company.targetId)), company];
  await paperclip('PUT', `/tool-connections/${id}/installs`, { installs });
}

/**
 * Which tools The Business was last given for a connection, as one value: it changes when LiferOS gains tools or
 * a tool's description or arguments change (The Business keeps its own copy, which agents read).
 */
const toolsFingerprint = (connection) =>
  hashOf(
    toolsFor(connection)
      .map((t) => `${t.name}:${t.description ?? ''}:${JSON.stringify(t.inputSchema ?? {})}`)
      .sort()
      .join('|'),
  ).slice(0, 16);

// Connections being brought up to date in The Business now (one at a time each).
const resyncing = new Set();

/**
 * When LiferOS offers a connection tools The Business wasn't given (a new version of LiferOS added some), they're
 * given to it in the background, as Try again would: checked whenever the person's LiferOS window asks for work.
 */
function keepBusinessToolsCurrent(p) {
  if (!paperclip) return;
  mendBusinessHealth(p);
  for (const c of p.connections) {
    if (resyncing.has(c.id) || syncChains.has(c.id)) continue;
    // After a refusal, again in ten minutes (or at once with Try again on its card).
    const waiting = c.business?.problem && Date.now() - (Date.parse(c.business.checkedAt) || 0) < 10 * 60_000;
    // An agent's connection that couldn't be registered yet (The Business wasn't running, say).
    if (isAgentConnection(c) && !c.business.paperclipConnectionId) {
      if (!waiting && areasOn(c.access).length) void queueSync(p, c.id).catch(() => undefined);
      continue;
    }
    if (!c.business?.paperclipConnectionId || !c.business.on) continue;
    if (c.business.tools === toolsFingerprint(c) || waiting) continue;
    resyncing.add(c.id);
    void switchOnInBusiness(p, c)
      .catch(() => undefined)
      .finally(() => resyncing.delete(c.id));
  }
}

// When each connection's health in The Business was last looked at.
const healthCheckedAt = new Map();

/**
 * A call that ever runs past The Business's limit makes it mark the connection broken ("error"), and then every
 * agent loses LiferOS's tools until someone checks it again. So LiferOS looks every couple of minutes and, when it
 * says error while LiferOS is answering, runs The Business's own health check, which puts it right.
 */
function mendBusinessHealth(p) {
  for (const c of p.connections) {
    const id = c.business?.paperclipConnectionId;
    if (!id || !c.business.on) continue;
    if (Date.now() - (healthCheckedAt.get(c.id) ?? 0) < HEALTH_CHECK_MS) continue;
    healthCheckedAt.set(c.id, Date.now());
    void (async () => {
      const got = await paperclip('GET', `/tool-connections/${id}`);
      const health = (got?.connection ?? got)?.healthStatus;
      if (health === 'error') await paperclip('POST', `/tool-connections/${id}/health-check`, {});
    })().catch(() => undefined);
  }
}

/**
 * Switches the connection on in The Business (or brings its tools up to date) and keeps how that went on the
 * connection, for the Connections page: `on` once The Business has it on, `problem` while the last try failed,
 * `tools` for which tools it was given.
 */
async function switchOnInBusiness(p, connection, entries = null) {
  let problem = null;
  try {
    await syncBusinessTools(connection, entries);
  } catch (error) {
    problem = String(error?.message ?? error).slice(0, 300);
  }
  // Onto the connection as it is now (its access may have changed meanwhile; then its tools differ from what was
  // given, and it's brought up to date again).
  const latest = p.connections.find((x) => x.id === connection.id);
  if (!latest) return { connection, problem };
  const { problem: _earlier, ...business } = latest.business ?? {};
  const next = { ...latest, business: { ...business, ...(problem ? { problem } : { on: true, tools: toolsFingerprint(connection) }), checkedAt: nowIso() } };
  p.connections = p.connections.map((x) => (x.id === connection.id ? next : x));
  save(p);
  return { connection: next, problem };
}

/**
 * Connects an organization in The Business (Connect The Business, and setting a new organization up): LiferOS makes
 * the connection, and asks Paperclip to connect to it with the new key (kept in The Business’s own vault), forwarding
 * which agent calls, so the timeline can name it. Answers { status, json } for the page.
 */
async function connectOrganization(p, body) {
  const companyId = String(body.companyId ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(companyId)) throw plain('Choose an organization in The Business.');
  if (!paperclip || !port) throw plain('The Business can only be connected in LiferOS on your computer.', 501);
  const companyName = String(body.companyName ?? '').trim().slice(0, 120) || 'The Business';
  const actsFor = String(body.actsFor ?? '').trim().slice(0, 80);
  // One connection per organization: connecting again replaces the earlier one (its key stops working), and the
  // earlier one's agents' connections go with it.
  const earlier = p.connections.find((c) => c.app === 'business' && !c.business?.agentId && c.business?.companyId === companyId);
  for (const x of earlier ? [earlier, ...agentConnectionsOf(p, earlier)] : []) {
    if (x.business?.paperclipConnectionId) await paperclip('DELETE', `/tool-connections/${x.business.paperclipConnectionId}`).catch(() => undefined);
  }
  const token = newToken();
  const connection = {
    id: newId('con'),
    name: `The Business · ${companyName}`,
    app: 'business',
    // What it's for, when the person said (setting it up): its lead agent is told.
    business: { companyId, companyName, ...(body.purpose === 'personal' || body.purpose === 'business' ? { purpose: body.purpose } : {}) },
    actsFor,
    ...settingsFrom(body, null, { business: true }),
    tokenHash: hashOf(token),
    tokenHint: token.slice(-4),
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  p.connections = [...p.connections.filter((c) => c !== earlier && (!earlier || c.business?.limitId !== earlier.id)), connection];
  save(p);
  // Agent by agent: the organization's connection is only its limit, its lead looks at everything and
  // arranges the team, and the others start with what `agents` gives them (or nothing, until the lead or the
  // person gives them something).
  if (body.perAgent) {
    try {
      const done = await connectPerAgent(p, connection, { team: body.team !== false, agents: body.agents ?? null, others: 'none' });
      return { status: 200, json: { connection: viewOf(done.connection), ready: !done.problems.length, ...(done.problems.length ? { problem: done.problems.join(' ') } : {}) } };
    } catch (error) {
      for (const x of [connection, ...agentConnectionsOf(p, connection)]) await removeAgentConnection(p, x);
      throw plain(`The Business couldn’t connect to LiferOS: ${error?.message ?? error}`, 502);
    }
  }
  try {
    // Its agents may use what LiferOS offers them, without being asked again in The Business.
    const done = await registerInBusiness(p, connection, token);
    return {
      status: 200,
      json: {
        connection: viewOf(done.connection),
        actions: { reading: done.made?.actions?.readOnly?.length ?? null, changing: done.made?.actions?.canMakeChanges?.length ?? null },
        ready: !done.problem,
        ...(done.problem ? { problem: done.problem } : {}),
      },
    };
  } catch (error) {
    p.connections = p.connections.filter((c) => c.id !== connection.id);
    save(p);
    throw plain(`The Business couldn’t connect to LiferOS: ${error?.message ?? error}`, 502);
  }
}

/**
 * One request from LiferOS's page. Answers { status, json }. `signal` aborts when the page stops waiting for the
 * answer (a window's `work` that it gave up on must not take the calls).
 */
export async function handlePageAction(action, body, { signal } = {}) {
  try {
    const person = personKey(body?.person);
    if (!person) throw plain('Which person this is for wasn’t said.');
    const p = personOf(person);
    const find = () => {
      const c = p.connections.find((x) => x.id === String(body.id ?? ''));
      if (!c) throw plain('That connection isn’t there any more.', 404);
      return c;
    };
    switch (action) {
      case 'list':
        return { status: 200, json: { connections: p.connections.map(viewOf), mcpUrl: mcpUrl(), windowSeen: p.lastPoll ? new Date(p.lastPoll).toISOString() : null } };
      case 'create': {
        const name = String(body.name ?? '').trim().slice(0, 80);
        if (!name) throw plain('Give the connection a name, e.g. the app it’s for.');
        const token = newToken();
        const connection = {
          id: newId('con'),
          name,
          app: body.app === 'business' ? 'business' : 'other',
          // Who it acts for, by name (the server doesn't know LiferOS's profiles), for the agent's instructions.
          actsFor: String(body.actsFor ?? '').trim().slice(0, 80),
          ...(body.app === 'business' && body.business ? { business: { companyId: String(body.business.companyId ?? ''), companyName: String(body.business.companyName ?? '').slice(0, 120) } } : {}),
          ...settingsFrom(body, null),
          tokenHash: hashOf(token),
          tokenHint: token.slice(-4),
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
        p.connections.push(connection);
        save(p);
        return { status: 200, json: { connection: viewOf(connection), token, mcpUrl: mcpUrl() } };
      }
      case 'update': {
        const c = find();
        // An agent's own access: through its organization, within its limit.
        if (isAgentConnection(c)) {
          const done = await setAgentAccess(p, organizationOf(p, c), c.business.agentId, { access: body.patch?.access ?? {} });
          return { status: 200, json: { connection: viewOf(done.connection), businessSynced: !done.problem, ...(done.problem ? { businessProblem: done.problem } : {}) } };
        }
        const next = { ...c, ...settingsFrom(body.patch ?? {}, c, { business: c.app === 'business' }), ...(body.patch?.name ? { name: String(body.patch.name).trim().slice(0, 80) || c.name } : {}), updatedAt: nowIso() };
        replaceConnection(p, next);
        // An organization's limit: its agents keep within the new one.
        if (isLimit(next)) {
          const changed = agentConnectionsOf(p, next)
            .map((a) => ({ a, access: clampAccess(a.access, next.access) }))
            .filter(({ a, access }) => JSON.stringify(access) !== JSON.stringify(a.access));
          const synced = await Promise.all(changed.map(({ a, access }) => (replaceConnection(p, { ...a, access, updatedAt: nowIso() }), queueSync(p, a.id))));
          const problems = synced.map((d) => d.problem).filter(Boolean);
          return { status: 200, json: { connection: viewOf(next), businessSynced: !problems.length, ...(problems.length ? { businessProblem: problems[0] } : {}) } };
        }
        // The Business: its list of LiferOS's tools follows the new rights.
        if (!next.business?.paperclipConnectionId) return { status: 200, json: { connection: viewOf(next) } };
        const done = await switchOnInBusiness(p, next);
        return { status: 200, json: { connection: viewOf(done.connection), businessSynced: !done.problem, ...(done.problem ? { businessProblem: done.problem } : {}) } };
      }
      case 'switch-on': {
        // The Business: switching it on again, after it refused or wasn't running.
        const c = find();
        if (!c.business) throw plain('Only The Business is switched on from here.');
        if (isAgentConnection(c)) {
          const done = await queueSync(p, c.id);
          return { status: 200, json: { connection: viewOf(done.connection ?? c), ready: !done.problem, ...(done.problem ? { problem: done.problem } : {}) } };
        }
        if (isLimit(c)) {
          // Every agent of it whose last try failed.
          const done = await Promise.all(agentConnectionsOf(p, c).filter((a) => a.business.problem).map((a) => queueSync(p, a.id)));
          const problem = done.map((d) => d.problem).find(Boolean) ?? null;
          return { status: 200, json: { connection: viewOf(c), ready: !problem, ...(problem ? { problem } : {}) } };
        }
        const done = await switchOnInBusiness(p, c);
        return { status: 200, json: { connection: viewOf(done.connection), ready: !done.problem, ...(done.problem ? { problem: done.problem } : {}) } };
      }
      case 'rotate': {
        const c = find();
        const token = newToken();
        const next = { ...c, tokenHash: hashOf(token), tokenHint: token.slice(-4), updatedAt: nowIso() };
        p.connections = p.connections.map((x) => (x.id === c.id ? next : x));
        save(p);
        return { status: 200, json: { connection: viewOf(next), token } };
      }
      case 'revoke': {
        const c = find();
        // An organization's agents go with it.
        const going = [c, ...agentConnectionsOf(p, c)];
        p.connections = p.connections.filter((x) => !going.includes(x));
        save(p);
        // The Business: its own connections to LiferOS go too (they couldn't use them any more anyway).
        let business = null;
        for (const x of going) {
          if (!x.business?.paperclipConnectionId || !paperclip) continue;
          const said = await paperclip('DELETE', `/tool-connections/${x.business.paperclipConnectionId}`)
            .then(() => 'removed')
            .catch(() => 'not-reached');
          if (business !== 'not-reached') business = said;
        }
        return { status: 200, json: { ok: true, ...(business ? { business } : {}) } };
      }
      case 'agents': {
        // An organization's agents with what each may use (its own id, or one of its agents').
        const org = organizationOf(p, find());
        if (!paperclip) throw plain('The Business can only be reached from LiferOS on your computer.', 501);
        const agents = await agentsWithAccess(p, org);
        return {
          status: 200,
          json: {
            organization: { id: org.id, companyId: org.business.companyId, name: org.business.companyName, perAgent: isLimit(org), limit: org.access },
            agents: agents.map(({ connection, ...agent }) => ({ ...agent, connection: connection ? viewOf(connection) : null })),
          },
        };
      }
      case 'agent-access': {
        // One agent's access: from Settings (`access`), or from the lead agent's call (`levels`, `by`, `wait: false`).
        const org = organizationOf(p, find());
        const done = await setAgentAccess(p, org, String(body.agentId ?? ''), body);
        return { status: 200, json: { connection: viewOf(done.connection), agent: { id: done.agent.id, name: done.agent.name, lead: done.agent.lead }, ...(done.pending ? { pending: true } : {}), ...(done.problem ? { problem: done.problem } : {}) } };
      }
      case 'per-agent': {
        // An organization: each agent its own access (`on`), or all its agents alike again.
        const org = organizationOf(p, find());
        if (!paperclip || !port) throw plain('The Business can only be connected in LiferOS on your computer.', 501);
        if (body.on === false) {
          if (!isLimit(org)) return { status: 200, json: { connection: viewOf(org), problems: [] } };
          const done = await connectForAll(p, org);
          return { status: 200, json: { connection: viewOf(done.connection), problems: done.problems } };
        }
        if (isLimit(org)) return { status: 200, json: { connection: viewOf(org), problems: [] } };
        const done = await connectPerAgent(p, org, { team: body.team !== false, agents: body.agents ?? null, others: body.others === 'none' ? 'none' : 'same' });
        return { status: 200, json: { connection: viewOf(done.connection), problems: done.problems } };
      }
      case 'business':
        return await connectOrganization(p, body);
      case 'setup-organization': {
        // A new organization (its first task waits for this): LiferOS's skills and its guide for the lead agent, a
        // specialist for each part of LiferOS the person picked, and LiferOS connected agent by agent, the
        // organization allowed what those parts need (`levels`, Change unless said) and each specialist only its own.
        const companyId = String(body.companyId ?? '');
        if (!/^[0-9a-f-]{36}$/i.test(companyId)) throw plain('Choose an organization in The Business.');
        if (!paperclip || !port) throw plain('The Business can only be connected in LiferOS on your computer.', 501);
        const parts = SETUP_PARTS.filter((part) => Array.isArray(body.parts) && body.parts.includes(part.id));
        if (!parts.length) throw plain('Pick at least one part of LiferOS for it to help with.');
        const asked = body.levels && typeof body.levels === 'object' ? body.levels : {};
        const access = { business: { level: 'change' } };
        for (const part of parts) access[part.area] = { level: ['read', 'change', 'full'].includes(asked[part.area]) ? asked[part.area] : 'change' };
        await prepareOrganization(companyId).catch(() => undefined);
        const problems = [];
        const team = [];
        const wanted = Array.isArray(body.team) ? body.team : [];
        for (const part of parts) {
          const specialist = specialistFor(part.id);
          if (!specialist || !wanted.includes(specialist.kind)) continue;
          try {
            const made = await installLiferosAgent(companyId, null, specialist.kind);
            team.push({ kind: specialist.kind, agentId: made.agentId, name: made.name, levels: specialist.levels });
          } catch (error) {
            problems.push(`${specialist.name}: ${error?.message ?? error}`);
          }
        }
        const connected = await connectOrganization(p, {
          ...body,
          access,
          perAgent: true,
          team: true,
          agents: Object.fromEntries(team.map((t) => [t.agentId, t.levels])),
        });
        const said = [connected.json.problem, ...problems].filter(Boolean);
        return { status: 200, json: { ...connected.json, team: team.map(({ levels: _levels, ...t }) => t), ready: !said.length, ...(said.length ? { problem: said.join(' ') } : {}) } };
      }
      case 'add-specialist': {
        // One of LiferOS's specialists, added to an organization connected agent by agent (by the person, or by its
        // lead agent's call: `by`, `wait: false`), with its own areas within the limit.
        const org = organizationOf(p, find());
        if (!isLimit(org)) throw plain('Give each agent its own access first (Settings → AI connections).', 409);
        const specialist = specialistOf(String(body.kind ?? ''));
        if (!specialist) throw plain(`LiferOS has no such specialist. It has: ${SPECIALISTS.map((s) => s.kind).join(', ')}.`);
        // A specialist whose part the organization may not use would have nothing to do.
        if (!areasOn(accessFromLevels(specialist.levels, null, org.access)).length) {
          const areas = Object.keys(specialist.levels).map((id) => AREAS.find((a) => a.id === id)?.label ?? id).join(' and ');
          throw plain(`${org.business.companyName} may not use ${areas}, so the ${specialist.name} would have nothing to do. The person can allow it in LiferOS (Settings → AI connections) first.`, 409);
        }
        const made = await installLiferosAgent(org.business.companyId, null, specialist.kind);
        const done = await setAgentAccess(p, org, made.agentId, { levels: specialist.levels, by: body.by, why: body.why, wait: body.wait });
        return { status: 200, json: { agent: { id: made.agentId, name: made.name, created: made.created }, connection: viewOf(done.connection), ...(done.pending ? { pending: true } : {}), ...(done.problem ? { problem: done.problem } : {}) } };
      }
      case 'log': {
        const entries = readJson(logFileOf(person), []);
        const id = body.id ? String(body.id) : null;
        // An organization's: its agents' too.
        const org = id ? p.connections.find((c) => c.id === id) : null;
        const ids = new Set(id ? [id, ...(org ? agentConnectionsOf(p, org).map((c) => c.id) : [])] : []);
        return { status: 200, json: { entries: entries.filter((e) => !id || ids.has(e.connectionId)).slice(-100).reverse() } };
      }
      case 'work': {
        // The person's LiferOS window, asking for calls to run (one window per person asks, see runner.ts).
        p.lastPoll = Date.now();
        keepBusinessToolsCurrent(p);
        if (!p.jobs.length && !signal?.aborted) {
          await new Promise((resolve) => {
            const finish = () => {
              clearTimeout(timer);
              p.waiters.delete(finish);
              signal?.removeEventListener('abort', finish);
              resolve();
            };
            const timer = setTimeout(finish, WORK_WAIT_MS);
            p.waiters.add(finish);
            signal?.addEventListener('abort', finish, { once: true });
          });
          p.lastPoll = Date.now();
        }
        // A window that stopped waiting (it reloaded, or its CRM did) takes nothing: the calls go to the next ask.
        if (signal?.aborted) return { status: 499, json: { jobs: [] } };
        const jobs = p.jobs;
        p.jobs = [];
        for (const job of jobs) job.pickedAt = Date.now();
        return { status: 200, json: { jobs: jobs.map(({ pickedAt: _picked, ...job }) => job) } };
      }
      case 'done': {
        const resolve = p.pending.get(String(body.jobId ?? ''));
        if (resolve) {
          p.pending.delete(String(body.jobId));
          resolve(body.outcome && typeof body.outcome === 'object' ? body.outcome : { ok: false, error: 'LiferOS answered nothing.' });
        }
        return { status: 200, json: { ok: true } };
      }
      default:
        return { status: 404, json: { error: 'LiferOS doesn’t know that connections request.' } };
    }
  } catch (error) {
    if (error?.plain) return { status: error.status ?? 400, json: { error: error.message } };
    return { status: 500, json: { error: `Connections didn’t answer as expected: ${error?.message ?? error}` } };
  }
}

// ---- MCP ----------------------------------------------------------------------------------------------

/** Which agent of The Business is calling (Paperclip says, when its connection forwards it), by name. */
async function agentOf(connection, headers) {
  const via = connection.app === 'business' ? 'The Business' : null;
  const agentId = String(headers['x-paperclip-agent-id'] ?? '');
  if (!agentId || !paperclip || !/^[0-9a-f-]{36}$/i.test(agentId)) return { name: connection.name, ...(via ? { via } : {}) };
  const cached = state.agentNames.get(agentId);
  if (cached && Date.now() - cached.at < AGENT_NAME_MS) return { name: cached.name, via, agentId };
  const agent = await paperclip('GET', `/agents/${agentId}`).catch(() => null);
  const name = agent?.name ? String(agent.name).slice(0, 80) : connection.name;
  state.agentNames.set(agentId, { name, at: Date.now() });
  return { name, via, agentId };
}

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const toolText = (text, isError = false) => ({ content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) });

async function answer(message, ctx) {
  const { id, method, params } = message ?? {};
  const isRequest = id !== undefined && id !== null;
  if (message?.jsonrpc !== '2.0' || typeof method !== 'string') return isRequest ? rpcError(id, -32600, 'Not a JSON-RPC 2.0 request.') : null;
  // Notifications (initialized, cancelled…) need no answer.
  if (!isRequest) return null;
  const { p, connection } = ctx;
  switch (method) {
    case 'initialize': {
      const asked = params?.protocolVersion;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : FALLBACK_PROTOCOL,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'liferos', title: 'LiferOS', version: '1.1.0' },
          instructions: instructionsFor(connection, connection.actsFor),
        },
      };
    }
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools: toolsFor(connection) } };
    case 'tools/call': {
      const name = String(params?.name ?? '');
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return rpcError(id, -32602, `There’s no tool called ${name}.`);
      if (!mayUse(connection, tool)) return { jsonrpc: '2.0', id, result: toolText(`This connection may not use ${name}. The person can change that in LiferOS (Settings → AI connections).`, true) };
      // An agent's own connection answers that agent only.
      const caller = String(ctx.headers['x-paperclip-agent-id'] ?? '');
      if (isAgentConnection(connection) && caller && caller !== connection.business.agentId) {
        return { jsonrpc: '2.0', id, result: toolText('This connection belongs to another agent of the organization, so it can’t be used here.', true) };
      }
      const args = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {};
      // A safety net against an agent going round in circles: so many changes an hour, at most.
      if (WRITE_TOOLS.has(name)) {
        const hourAgo = Date.now() - 3_600_000;
        const times = (p.writes.get(connection.id) ?? []).filter((t) => t > hourAgo);
        if (times.length >= connection.changesPerHour) {
          return { jsonrpc: '2.0', id, result: toolText(`This connection has made ${times.length} changes in the last hour, the most it may. Wait a while, or ask the person to raise its limit in LiferOS (Settings → AI connections).`, true) };
        }
        times.push(Date.now());
        p.writes.set(connection.id, times);
      }
      const agent = await agentOf(connection, ctx.headers);
      const job = { id: newId('job'), connection: viewOf(connection), tool: name, args, agent, at: nowIso() };
      const outcome = await dispatch(p, job);
      connection.lastUsedAt = nowIso();
      save(p);
      log(p, { at: nowIso(), connectionId: connection.id, tool: name, agent: agent.name, ok: Boolean(outcome.ok), text: String((outcome.ok ? outcome.summary : outcome.error) ?? '').slice(0, 300) });
      if (!outcome.ok) return { jsonrpc: '2.0', id, result: toolText(String(outcome.error ?? 'That didn’t work.'), true) };
      const text = typeof outcome.result === 'string' ? outcome.result : JSON.stringify(outcome.result, null, 1);
      return { jsonrpc: '2.0', id, result: { ...toolText(text), ...(outcome.result && typeof outcome.result === 'object' && !Array.isArray(outcome.result) ? { structuredContent: outcome.result } : {}) } };
    }
    default:
      return rpcError(id, -32601, `LiferOS doesn’t offer ${method}.`);
  }
}

/**
 * One MCP request (Streamable HTTP, answered as JSON: LiferOS never needs to send anything unasked).
 * `headers` are the request's (lower-case names), `body` its parsed JSON. Answers { status, json?, headers }.
 */
export async function handleMcp(headers, body) {
  const auth = String(headers.authorization ?? '');
  const token = /^Bearer\s+(\S+)$/i.exec(auth)?.[1] ?? null;
  const found = findByToken(token);
  // An organization connected agent by agent is only a limit: each agent calls with its own key.
  if (!found || isLimit(found.connection)) {
    return {
      status: 401,
      headers: { 'WWW-Authenticate': 'Bearer realm="LiferOS"' },
      json: rpcError(null, -32001, 'LiferOS doesn’t know this key. Make a connection in LiferOS (Settings → AI connections) and use its key.'),
    };
  }
  const ctx = { ...found, headers };
  const messages = Array.isArray(body) ? body : [body];
  if (messages.length === 0) return { status: 400, json: rpcError(null, -32600, 'An empty batch.') };
  const answers = (await Promise.all(messages.map((m) => answer(m, ctx)))).filter(Boolean);
  if (answers.length === 0) return { status: 202 };
  return { status: 200, json: Array.isArray(body) ? answers : answers[0] };
}
