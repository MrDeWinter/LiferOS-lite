// LiferOS in The Business (Paperclip): the skills LiferOS gives its AI
// workforce, and the agents that work for LiferOS: the Career coach for the
// CRM's job search, the Mail assistant for Mail, and the Temple's journal
// companion (on LiferOS's fast chat adapter, skills/liferos-business/fast-chat-adapter).
//
// While LiferOS runs, every active organization in The Business gets (and
// keeps up to date):
//   - "LiferOS guide" (skills/liferos-business/liferos-guide): what LiferOS
//     already has and what can be connected, given once to the
//     organization's lead agent so it knows from the start;
//   - "LiferOS Career coach" (skills/career-ops/liferos/career-coach), with
//     career-ops' modes as references, so the lead agent can hire the coach;
//   - "LiferOS Mail assistant" (skills/liferos-business/mail-assistant).
//
// GET  /api/liferos/business/status?companyId=…  → is The Business running,
//      its active organizations and agents, and whether LiferOS's agents are there.
// POST /api/liferos/business/install { companyId, fromAgentId, agent }
//      → adds a LiferOS agent ('career-coach' or 'mail-assistant'), reusing
//        the picked agent's AI connection.
// POST /api/liferos/business/install { companyId, agent: 'journal-companion', openRouterKey, model? }
//      → adds the journal companion: the fast chat adapter (once per Business),
//        the OpenRouter key as a secret in the organization, and the agent with
//        its instructions; for one that's there, sets its key again.
// (/api/liferos/career-coach/status and …/install are the same, for the coach.)
//
// Requests themselves go from the browser straight to Paperclip's API (tasks
// and comments); see src/lib/jobs/careerCoach.ts and src/lib/mail/assistant.ts.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { SPECIALISTS } from '../src/lib/connector/team.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Each of LiferOS's agents' own instructions (AGENTS.md), with {{name}}, {{organization}} and {{lead}} filled in.
const TEAM_DIR = path.join(ROOT, 'skills', 'liferos-business', 'team');
const CAREER_OPS = path.join(ROOT, 'skills', 'career-ops');
const PORT = Number(process.env.PAPERCLIP_PORT) || 3100;
const API = `http://127.0.0.1:${PORT}/api`;
const SYNC_EVERY_MS = 60_000;
// Organizations whose lead agent already got the guide (so removing it in The Business sticks).
// Throwaway dev state, like ~/.liferos/activepieces: delete the file to hand the guide out again.
const STATE_FILE = path.join(os.homedir(), '.liferos', 'business', 'guide-given.json');

const COACH_SLUG = 'liferos-career-coach';
const MAIL_SLUG = 'liferos-mail-assistant';
const GUIDE_SLUG = 'liferos-guide';

// The journal companion: LiferOS's own adapter (each turn is one streamed call to a fast model), its instructions,
// and the secret holding the person's OpenRouter key in the organization.
const FAST_CHAT = 'liferos_fast_chat';
const FAST_CHAT_DIR = path.join(ROOT, 'skills', 'liferos-business', 'fast-chat-adapter');
const COMPANION_DIR = path.join(ROOT, 'skills', 'liferos-business', 'journal-companion');
const COMPANION_SECRET = 'LiferOS journal companion (OpenRouter key)';
const COMPANION_MODEL = 'anthropic/claude-haiku-5.5';

const SKILLS = [
  {
    slug: GUIDE_SLUG,
    name: 'LiferOS guide',
    description: 'What LiferOS already has, what can be connected to this organization and how. For the lead agent.',
    dir: path.join(ROOT, 'skills', 'liferos-business', 'liferos-guide'),
    references: [],
  },
  {
    slug: COACH_SLUG,
    name: 'LiferOS Career coach',
    description: 'Job-search help for LiferOS: evaluations, tailored CVs, cover letters, reading CVs, interview and offer preparation (career-ops methods).',
    dir: path.join(CAREER_OPS, 'liferos', 'career-coach'),
    references: ['_shared.md', '_writing.md', 'oferta.md', 'cover.md', 'interview-prep.md', 'offer-prep.md', 'deep.md', 'contacto.md', 'followup.md', 'titles.md'].map((name) => ({ name, file: path.join(CAREER_OPS, 'modes', name) })),
    homepageUrl: 'https://github.com/career-ops-hq/career-ops',
    authorName: 'LiferOS · career-ops (MIT)',
  },
  {
    slug: MAIL_SLUG,
    name: 'LiferOS Mail assistant',
    description: 'Sorts new emails in LiferOS Mail (needs a reply, newsletters, notifications, spam) and points out possible leads. LiferOS does only the moves the person allowed.',
    dir: path.join(ROOT, 'skills', 'liferos-business', 'mail-assistant'),
    references: [],
  },
];

/** The agents LiferOS can add to an organization, each with its own skill. */
const LIFEROS_AGENTS = {
  'career-coach': {
    slug: COACH_SLUG,
    name: 'Career coach',
    capabilities: 'Helps with the job search in LiferOS: evaluates jobs against the real CV, tailors CVs and cover letters without inventing facts, reads CVs, prepares interviews and offer negotiations. Works from the inputs attached to each task.',
  },
  'mail-assistant': {
    slug: MAIL_SLUG,
    name: 'Mail assistant',
    capabilities: 'Sorts new emails in LiferOS Mail: what needs a reply, newsletters, notifications and spam, and points out possible new business. Works only from the email lines attached to each task; never sends, moves or deletes anything itself.',
  },
  'food-reader': {
    slug: null,
    name: 'Food reader',
    capabilities: 'Reads photos and descriptions of food and drink for the person’s food log in LiferOS’s Temple: what each item is, about how much, and its calories, protein, carbs and fat. One fast model call a task (LiferOS’s fast chat adapter); no tools.',
  },
  'world-helper': {
    slug: null,
    name: 'Worldbuilding helper',
    capabilities: 'Sorts the person’s own answers about a card of their story world (in LiferOS’s Worlds) into the card’s sections, never adding anything they didn’t say. One fast model call a task (LiferOS’s fast chat adapter); no tools.',
  },
  'journal-companion': {
    slug: null,
    name: 'Journal companion',
    capabilities: 'Talks with the person by voice in the Temple’s journal: asks questions that help them reflect, plan their day and review it. Answers in about a second (LiferOS’s fast chat adapter, one call to a fast model per turn); no tools.',
  },
  // LiferOS's other specialists (src/lib/connector/team.mjs): instructions of their own, no skill.
  ...Object.fromEntries(SPECIALISTS.filter((s) => !['career-coach', 'mail-assistant'].includes(s.kind)).map((s) => [s.kind, { slug: null, name: s.name, capabilities: s.capabilities }])),
};

/** Settings an agent's AI connection has that are that agent's own: never copied to another agent. */
const OWN_SETTINGS = ['paperclipSkillSync', 'instructionsFilePath', 'instructionsRootPath', 'instructionsEntryFile', 'instructionsBundleMode'];

/** A LiferOS agent's own instructions, for this organization, or null when it has none. */
async function instructionsOf(kind, { name, organization, lead }) {
  const text = await fs.readFile(path.join(TEAM_DIR, kind, 'AGENTS.md'), 'utf8').catch(() => null);
  return text ? text.replaceAll('{{name}}', name).replaceAll('{{organization}}', organization).replaceAll('{{lead}}', lead) : null;
}

async function paperclip(method, route, body) {
  const response = await fetch(`${API}${route}`, {
    method,
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(data?.error ?? data?.message ?? `The Business answered ${response.status}`);
  return data;
}

const listOf = (data) => (Array.isArray(data) ? data : (data?.items ?? []));
const skillsOfAgent = (agent) => agent?.adapterConfig?.paperclipSkillSync?.desiredSkills ?? [];
const hasSkill = (agent, slug) => skillsOfAgent(agent).some((key) => key === slug || key.endsWith(`/${slug}`));
/** One of LiferOS's agents ('career-coach', 'mail-assistant'): added by LiferOS, or hired by the organization with its skill. */
const isLiferosAgent = (agent, kind) => agent?.status !== 'terminated' && (agent?.metadata?.liferos === kind || Boolean(LIFEROS_AGENTS[kind].slug && hasSkill(agent, LIFEROS_AGENTS[kind].slug)));
const isCoach = (agent) => isLiferosAgent(agent, 'career-coach');
/** The organization's own agents (not LiferOS's), e.g. to borrow an AI connection from. */
const workers = (agents) => agents.filter((a) => a.status !== 'terminated' && !Object.keys(LIFEROS_AGENTS).some((kind) => isLiferosAgent(a, kind)));
const leadOf = (agents) => workers(agents).find((a) => a.role === 'ceo') ?? workers(agents).find((a) => !a.reportsTo);

// ---- Keeping the skills in every organization ---------------------------------------------

// `${companyId}:${slug}` -> hash of what was last written; kept on disk, so a restarted dev server (or a
// second one) doesn't write unchanged skills again.
const SYNCED_FILE = path.join(os.homedir(), '.liferos', 'business', 'skills-synced.json');
let syncedContent = null;
async function synced() {
  if (!syncedContent) {
    try {
      syncedContent = new Map(Object.entries(JSON.parse(await fs.readFile(SYNCED_FILE, 'utf8'))));
    } catch {
      syncedContent = new Map();
    }
  }
  return syncedContent;
}
async function rememberSynced(key, hash) {
  const map = await synced();
  map.set(key, hash);
  await fs.mkdir(path.dirname(SYNCED_FILE), { recursive: true });
  await fs.writeFile(SYNCED_FILE, JSON.stringify(Object.fromEntries(map), null, 2));
}

async function readSkillFiles(skill) {
  const files = [{ path: 'SKILL.md', content: await fs.readFile(path.join(skill.dir, 'SKILL.md'), 'utf8') }];
  for (const ref of skill.references) files.push({ path: `references/${ref.name}`, content: await fs.readFile(ref.file, 'utf8') });
  return files;
}

/** Makes sure the skill exists in the organization with the current files. Returns the skill. */
async function ensureSkill(companyId, skill, existing) {
  const files = await readSkillFiles(skill);
  const hash = createHash('sha256').update(files.map((f) => `${f.path}\n${f.content}`).join('\n\0')).digest('hex');
  let found = existing.find((s) => s.slug === skill.slug);
  if (!found) {
    found = await paperclip('POST', `/companies/${companyId}/skills`, {
      name: skill.name,
      slug: skill.slug,
      description: skill.description,
      markdown: files[0].content,
      authorName: skill.authorName ?? 'LiferOS',
      homepageUrl: skill.homepageUrl ?? null,
      categories: ['LiferOS'],
    });
  }
  // Keyed by the skill's id too: a skill made again (or another organization's) is written once more.
  const key = `${companyId}:${skill.slug}:${found.id}`;
  if ((await synced()).get(key) !== hash) {
    for (const file of files) await paperclip('PATCH', `/companies/${companyId}/skills/${found.id}/files`, file);
    await rememberSynced(key, hash);
  }
  return found;
}

async function readGiven() {
  try {
    return JSON.parse(await fs.readFile(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

async function writeGiven(given) {
  await fs.mkdir(path.dirname(STATE_FILE), { recursive: true });
  await fs.writeFile(STATE_FILE, JSON.stringify(given, null, 2));
}

let syncing = null;
const LOCK_FILE = path.join(os.homedir(), '.liferos', 'business', 'sync.lock');

/** One LiferOS at a time syncs (several dev servers may run); a lock older than two minutes is stale. */
async function withLock(task) {
  await fs.mkdir(path.dirname(LOCK_FILE), { recursive: true });
  try {
    const handle = await fs.open(LOCK_FILE, 'wx');
    await handle.writeFile(String(process.pid));
    await handle.close();
  } catch {
    const stat = await fs.stat(LOCK_FILE).catch(() => null);
    if (stat && Date.now() - stat.mtimeMs < 120_000) return;
    await fs.rm(LOCK_FILE, { force: true });
    return withLock(task);
  }
  try {
    await task();
  } finally {
    await fs.rm(LOCK_FILE, { force: true });
  }
}

/** Installs/updates LiferOS's skills in every active organization and gives the guide to each lead agent once. */
function syncBusiness() {
  // Tests that open somebody's real Business only look at it.
  if (process.env.LIFEROS_BUSINESS_SYNC === 'off') return Promise.resolve();
  if (!syncing) {
    syncing = withLock(async () => {
      const all = listOf(await paperclip('GET', '/companies'));
      const companies = all.filter((c) => c.status !== 'archived');
      const given = await readGiven();
      // Organizations deleted in The Business are forgotten here too (archived ones are kept).
      const known = new Set(all.map((c) => c.id));
      const gone = all.length ? Object.keys(given).filter((id) => !known.has(id)) : [];
      if (gone.length) {
        for (const id of gone) delete given[id];
        await writeGiven(given);
      }
      // LiferOS's fast chat adapter, when it's there, runs LiferOS's current code.
      await ensureFastChat({ install: false }).catch(() => undefined);
      for (const company of companies) await prepareCompany(company.id, given);
    }).finally(() => {
      syncing = null;
    });
  }
  return syncing;
}

/** LiferOS's skills in one organization, and the guide given to its lead agent once. */
async function prepareCompany(companyId, given) {
  const existing = listOf(await paperclip('GET', `/companies/${companyId}/skills`));
  const installed = {};
  for (const skill of SKILLS) installed[skill.slug] = await ensureSkill(companyId, skill, existing);
  if (given[companyId]) return;
  const lead = leadOf(await paperclip('GET', `/companies/${companyId}/agents`));
  if (!lead) return;
  const guide = await paperclip('GET', `/companies/${companyId}/skills/${installed[GUIDE_SLUG].id}`);
  if (!hasSkill(lead, GUIDE_SLUG)) {
    await paperclip('POST', `/agents/${lead.id}/skills/sync`, { mode: 'add', desiredSkills: [guide.key ?? GUIDE_SLUG] });
  }
  given[companyId] = { agentId: lead.id, at: new Date().toISOString() };
  await writeGiven(given);
}

/**
 * A new organization, ready now rather than at the next minute's sync: LiferOS's skills, and the guide for its lead
 * agent before its first task starts.
 */
export async function prepareOrganization(companyId) {
  await prepareCompany(companyId, await readGiven());
}

// ---- Status and adding the coach ------------------------------------------------------------

async function status(companyId) {
  let companies;
  try {
    companies = listOf(await paperclip('GET', '/companies')).filter((c) => c.status !== 'archived');
  } catch {
    return { running: false, companies: [], agents: [], coach: null, skillInstalled: false };
  }
  syncBusiness().catch(() => undefined);
  const company = companies.find((c) => c.id === companyId) ?? companies[0];
  if (!company) return { running: true, companies: [], agents: [], coach: null, mailAssistant: null, skillInstalled: false };
  const agents = await paperclip('GET', `/companies/${company.id}/agents`);
  const skills = listOf(await paperclip('GET', `/companies/${company.id}/skills`).catch(() => []));
  const describe = (agent) => (agent ? { id: agent.id, name: agent.name, status: agent.status, adapterType: agent.adapterType, model: agent.adapterConfig?.model || null } : null);
  const lead = leadOf(agents);
  return {
    running: true,
    companyId: company.id,
    companies: companies.map((c) => ({ id: c.id, name: c.name, prefix: c.issuePrefix })),
    agents: workers(agents).map((a) => ({ id: a.id, name: a.name, adapterType: a.adapterType, model: a.adapterConfig?.model || null })),
    lead: lead ? { id: lead.id, name: lead.name, knowsLiferOS: hasSkill(lead, GUIDE_SLUG) } : null,
    coach: describe(agents.find(isCoach)),
    mailAssistant: describe(agents.find((a) => isLiferosAgent(a, 'mail-assistant'))),
    journalCompanion: describe(agents.find((a) => isLiferosAgent(a, 'journal-companion'))),
    foodReader: describe(agents.find((a) => isLiferosAgent(a, 'food-reader'))),
    worldHelper: describe(agents.find((a) => isLiferosAgent(a, 'world-helper'))),
    gamemaster: describe(agents.find((a) => isLiferosAgent(a, 'gamemaster'))),
    trainingCoach: describe(agents.find((a) => isLiferosAgent(a, 'training-coach'))),
    socialMediaManager: describe(agents.find((a) => isLiferosAgent(a, 'social-media-manager'))),
    skillInstalled: skills.some((s) => s.slug === COACH_SLUG),
  };
}

// ---- The journal companion ------------------------------------------------------------------

/** The fast chat adapter's files, as one hash (a change means The Business should load them again). */
async function fastChatHash() {
  const names = ['package.json', 'index.js', 'server.js'];
  const files = await Promise.all(names.map((name) => fs.readFile(path.join(FAST_CHAT_DIR, name), 'utf8')));
  return createHash('sha256').update(files.join('\n\0')).digest('hex');
}

/**
 * The fast chat adapter, installed into The Business from LiferOS's folder the first time it's needed, and loaded
 * again when LiferOS's copy changed (The Business keeps the code it first imported until it's told to reload).
 */
async function ensureFastChat({ install = true } = {}) {
  const adapters = listOf(await paperclip('GET', '/adapters'));
  const there = adapters.some((a) => a.type === FAST_CHAT);
  if (!there && !install) return;
  if (!there) await paperclip('POST', '/adapters/install', { packageName: FAST_CHAT_DIR, isLocalPath: true });
  const hash = await fastChatHash();
  const key = `adapter:${FAST_CHAT}`;
  // Just installed, it may still be a copy imported earlier in The Business's life: loaded again either way.
  if (there && (await synced()).get(key) === hash) return;
  await paperclip('POST', `/adapters/${FAST_CHAT}/reload`);
  await rememberSynced(key, hash);
}

/** The organization's secret holding the OpenRouter key: made, or given the key again (a new version). */
async function ensureCompanionSecret(companyId, key) {
  const secrets = listOf(await paperclip('GET', `/companies/${companyId}/secrets`));
  const found = secrets.find((s) => s.name === COMPANION_SECRET && s.status !== 'archived' && s.status !== 'deleted');
  if (found) {
    await paperclip('POST', `/secrets/${found.id}/rotate`, { value: key });
    return found.id;
  }
  const created = await paperclip('POST', `/companies/${companyId}/secrets`, {
    name: COMPANION_SECRET,
    value: key,
    description: 'The OpenRouter key LiferOS’s journal companion answers with. Set from LiferOS (Settings → The Temple).',
  });
  return created.id;
}

/**
 * Adds the journal companion to an organization, or for the one there, sets its key again. Its instructions are
 * the agent's own once it's made (editable in The Business), so they're only written when it's added.
 */
/** LiferOS's agents on the fast chat adapter: their instructions, model and how they answer. */
const FAST_AGENTS = {
  'journal-companion': { dir: COMPANION_DIR, model: COMPANION_MODEL, config: { temperature: 0.7, maxTokens: 400 } },
  // Reads a task's photos and words once and answers on the task (the adapter's taskMode); a vision model.
  // 3,000 tokens: a plate split into its parts, with what was seen first, is longer than the first readings were.
  'food-reader': { dir: path.join(ROOT, 'skills', 'liferos-business', 'food-reader'), model: 'anthropic/claude-haiku-5.5', config: { taskMode: true, temperature: 0.2, maxTokens: 3000 } },
  // Sorts a card's answers into its sections (Worlds' guided cards); reads the task's words only.
  'world-helper': { dir: path.join(ROOT, 'skills', 'liferos-business', 'world-helper'), model: 'anthropic/claude-haiku-5.5', config: { taskMode: true, temperature: 0.2, maxTokens: 3000 } },
};

async function installCompanion(companyId, key, model, kind = 'journal-companion') {
  const fast = FAST_AGENTS[kind];
  if (!fast) throw new Error('LiferOS doesn’t have that kind of agent.');
  if (typeof key !== 'string' || !key.trim()) throw new Error('Add your OpenRouter key first (Settings → Keys & connections).');
  await ensureFastChat();
  const secretId = await ensureCompanionSecret(companyId, key.trim());
  const env = { OPENROUTER_API_KEY: { type: 'secret_ref', secretId, version: 'latest' } };
  const agents = await paperclip('GET', `/companies/${companyId}/agents`);
  const already = agents.find((a) => isLiferosAgent(a, kind));
  if (already) {
    if (already.adapterType === FAST_CHAT && already.adapterConfig?.env?.OPENROUTER_API_KEY?.secretId !== secretId) {
      // Only what changes: The Business merges it into the rest. It shows some settings hidden ("maxTokens" among
      // them) and puts back only hidden env values, so sending its whole answer back wrote the hiding over them.
      await paperclip('PATCH', `/agents/${already.id}`, { adapterConfig: { env: { ...(already.adapterConfig?.env ?? {}), ...env } } });
    }
    return { agentId: already.id, created: false };
  }

/**
 * Sets the model of one of LiferOS's fast agents (the Food reader: how carefully it reads), with its answer length,
 * and nothing else of its settings.
 */
async function setFastModel(companyId, kind, model) {
  const fast = FAST_AGENTS[kind];
  if (!fast) throw new Error('LiferOS doesn’t have that kind of agent.');
  if (typeof model !== 'string' || !/^[a-z0-9-]+\/[a-z0-9.:_-]+$/i.test(model)) throw new Error('That isn’t a model LiferOS can use.');
  const agents = await paperclip('GET', `/companies/${companyId}/agents`);
  const agent = agents.find((a) => isLiferosAgent(a, kind));
  if (!agent) throw new Error(`Add the ${LIFEROS_AGENTS[kind].name} first.`);
  await paperclip('PATCH', `/agents/${agent.id}`, { adapterConfig: { model, maxTokens: fast.config.maxTokens } });
  return { agentId: agent.id, model };
}
  const role = LIFEROS_AGENTS[kind];
  const lead = leadOf(agents);
  const agent = await paperclip('POST', `/companies/${companyId}/agents`, {
    name: role.name,
    role: 'general',
    title: role.name,
    capabilities: role.capabilities,
    reportsTo: lead?.id ?? null,
    adapterType: FAST_CHAT,
    adapterConfig: { model: model || fast.model, ...fast.config, env },
    instructionsBundle: { entryFile: 'AGENTS.md', files: { 'AGENTS.md': await fs.readFile(path.join(fast.dir, 'AGENTS.md'), 'utf8') } },
    metadata: { liferos: kind },
  });
  return { agentId: agent.id, created: true };
}

/**
 * Adds one of LiferOS's agents to an organization (or finds the one already there): its skill when it has one, its
 * own instructions, reporting to the organization's lead agent, on the AI connection (adapter and model) of the agent
 * the person picked, or else the lead's. Answers { agentId, name, created }.
 */
export async function install(companyId, fromAgentId, kind = 'career-coach') {
  const role = LIFEROS_AGENTS[kind];
  if (!role || kind in FAST_AGENTS) throw new Error('LiferOS doesn’t have that kind of agent.');
  let skill = null;
  let fresh = null;
  if (role.slug) {
    const existing = listOf(await paperclip('GET', `/companies/${companyId}/skills`));
    skill = await ensureSkill(companyId, SKILLS.find((s) => s.slug === role.slug), existing);
    fresh = await paperclip('GET', `/companies/${companyId}/skills/${skill.id}`);
  }

  const agents = await paperclip('GET', `/companies/${companyId}/agents`);
  const already = agents.find((a) => isLiferosAgent(a, kind));
  if (already) return { agentId: already.id, name: already.name, skillId: skill?.id ?? null, created: false };
  const lead = leadOf(agents);
  const from = agents.find((a) => a.id === fromAgentId) ?? lead ?? workers(agents)[0];
  if (!from) throw new Error(`Add an agent to The Business first, so the ${role.name} can use the same AI connection.`);
  // Its instructions are its own: the borrowed connection's instructions file (and skills) stay with that agent.
  const adapterConfig = Object.fromEntries(Object.entries(from.adapterConfig ?? {}).filter(([key]) => !OWN_SETTINGS.includes(key)));
  const company = await paperclip('GET', `/companies/${companyId}`).catch(() => null);
  const instructions = await instructionsOf(kind, { name: role.name, organization: company?.name ?? 'this organization', lead: lead?.name ?? 'the lead agent' });
  const agent = await paperclip('POST', `/companies/${companyId}/agents`, {
    name: role.name,
    role: 'general',
    title: role.name,
    capabilities: role.capabilities,
    reportsTo: lead?.id ?? from.reportsTo ?? from.id,
    adapterType: from.adapterType,
    adapterConfig,
    ...(skill ? { desiredSkills: [fresh?.key ?? skill.key ?? role.slug] } : {}),
    ...(instructions ? { instructionsBundle: { entryFile: 'AGENTS.md', files: { 'AGENTS.md': instructions } } } : {}),
    metadata: { liferos: kind },
  });
  return { agentId: agent.id, name: agent.name ?? role.name, skillId: skill?.id ?? null, created: true };
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

export function careerCoachPlugin() {
  return {
    name: 'liferos-career-coach',
    configureServer(server) {
      // Keep LiferOS's skills in The Business while LiferOS runs (quietly skips when it isn't running).
      const timer = setInterval(() => syncBusiness().catch(() => undefined), SYNC_EVERY_MS);
      setTimeout(() => syncBusiness().catch(() => undefined), 5000);
      server.httpServer?.once('close', () => clearInterval(timer));

      for (const base of ['/api/liferos/business', '/api/liferos/career-coach']) {
        server.middlewares.use(`${base}/status`, async (req, res) => {
          const url = new URL(req.url ?? '', 'http://localhost');
          try {
            send(res, 200, await status(url.searchParams.get('companyId') ?? undefined));
          } catch (error) {
            send(res, 500, { error: error instanceof Error ? error.message : String(error) });
          }
        });
        server.middlewares.use(`${base}/install`, async (req, res) => {
          if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
          // The OpenRouter key travels in this request: only LiferOS's own pages may send it.
          if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return send(res, 403, { error: 'Only LiferOS itself may add its agents.' });
          try {
            const { companyId, fromAgentId, agent, openRouterKey, model } = await readBody(req);
            if (!companyId) return send(res, 400, { error: 'Choose an organization in The Business.' });
            if (agent === 'journal-companion' || agent === 'food-reader' || agent === 'world-helper') return send(res, 200, await installCompanion(companyId, openRouterKey, model, agent));
            send(res, 200, await install(companyId, fromAgentId, agent ?? 'career-coach'));
          } catch (error) {
            send(res, 500, { error: error instanceof Error ? error.message : String(error) });
          }
        });
        server.middlewares.use(`${base}/agent-model`, async (req, res) => {
          if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
          if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return send(res, 403, { error: 'Only LiferOS itself may change its agents.' });
          try {
            const { companyId, agent, model } = await readBody(req);
            if (!companyId) return send(res, 400, { error: 'Choose an organization in The Business.' });
            send(res, 200, await setFastModel(companyId, agent, model));
          } catch (error) {
            send(res, 500, { error: error instanceof Error ? error.message : String(error) });
          }
        });
      }
    },
  };
}
