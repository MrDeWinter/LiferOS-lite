import type { AgentRef, PersonId } from '../../types/crm';
import { automationKey } from '../automation';
import { crmState, isPrivateSpace, requestApproval } from '../crm/store';
import { Refused, clean, type ConnectorJob, type People } from './shared';

/**
 * Automation for AI apps (Settings → AI connections, area `automation`; the tools are described in tools/automation.mjs):
 * the person's flows in Activepieces, through LiferOS's own route (vite-plugins/activepieces.mjs), which signs in as
 * them on this computer, so no sign-in reaches the page or the app. Values in flows and runs that look like keys or
 * passwords are shown as ‹hidden›, and written back as they were.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

interface Step {
  name: string;
  type: string;
  displayName?: string;
  valid?: boolean;
  skip?: boolean;
  settings?: { pieceName?: string; actionName?: string; triggerName?: string; input?: Record<string, unknown>; sourceCode?: { code?: string }; [key: string]: unknown };
  nextAction?: Step | null;
  firstLoopAction?: Step | null;
  children?: (Step | null)[] | null;
}

interface FlowVersion {
  id: string;
  displayName: string;
  trigger: Step;
  state?: 'LOCKED' | 'DRAFT';
  valid?: boolean;
  schemaVersion?: string | null;
  updated?: string;
}

interface Flow {
  id: string;
  status: 'ENABLED' | 'DISABLED';
  publishedVersionId?: string | null;
  updated?: string;
  created?: string;
  version: FlowVersion;
}

interface Run {
  id: string;
  flowId: string;
  flowVersion?: { displayName?: string };
  status: string;
  startTime?: string | null;
  finishTime?: string | null;
  created?: string;
  failedStep?: { name: string; displayName: string; message?: string };
  steps?: Record<string, unknown> | null;
  stepsCount?: number;
}

/** One call to the person's Activepieces, through LiferOS's route. */
async function ap<T>(personId: PersonId, people: People, method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api/liferos/activepieces/agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: automationKey(personId), name: people[personId]?.name ?? '', method, path, ...(body === undefined ? {} : { body }) }),
    });
  } catch {
    throw new Refused('Automation couldn’t be reached from LiferOS right now.');
  }
  const json = (await response.json().catch(() => ({}))) as { data?: T; error?: string };
  if (!response.ok) throw new Refused(json.error ? `Automation said: ${json.error}` : `Automation didn’t answer (${response.status}).`);
  return json.data as T;
}

// ---- What's never shown ------------------------------------------------------------------------------------

export const HIDDEN = '‹hidden›';
const SECRET_KEY = /(pass(word|phrase)?|secret|token|api[-_ ]?key|apikey|auth(orization)?|bearer|private[-_ ]?key|credential|cookie|session|signature)/i;
/** A key somewhere in a text (a header, a line of code): the whole value is hidden, so it can be put back whole. */
const SECRET_VALUE = /\b(sk|pk|rk)[-_][A-Za-z0-9_-]{16,}|\b(xox[abprs]|ghp|gho|ghs|ghu|glpat|AKIA|ASIA|AIza|ya29)[-_.A-Za-z0-9]{12,}|\bBearer\s+[A-Za-z0-9._~+/=-]{12,}|\bBasic\s+[A-Za-z0-9+/=]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;

/** A copy with every value that looks like a key or password (by its name or its look) shown as ‹hidden›. */
export function hideSecrets(value: unknown, key = '', depth = 0): unknown {
  if (depth > 40) return HIDDEN;
  if (typeof value === 'string') return (key && SECRET_KEY.test(key) && value.trim()) || SECRET_VALUE.test(value) ? HIDDEN : value;
  if (Array.isArray(value)) return value.map((v) => hideSecrets(v, key, depth + 1));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, hideSecrets(v, k, depth + 1)]));
  return value;
}

/** What an agent sent back, with every ‹hidden› value put back as it is in the flow now (by step name and place). */
export function restoreSecrets(sent: unknown, now: unknown): unknown {
  if (sent === HIDDEN) return now;
  if (Array.isArray(sent)) return sent.map((v, i) => restoreSecrets(v, Array.isArray(now) ? now[i] : undefined));
  if (sent && typeof sent === 'object') {
    const was = (now && typeof now === 'object' ? now : {}) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(sent as Record<string, unknown>).map(([k, v]) => [k, restoreSecrets(v, was[k])]));
  }
  return sent;
}

/** Every step of a flow by its name (steps are found by name, wherever they are in the flow). */
function stepsByName(trigger: Step | null | undefined): Map<string, Step> {
  const found = new Map<string, Step>();
  const visit = (step: Step | null | undefined) => {
    if (!step || found.has(step.name)) return;
    found.set(step.name, step);
    visit(step.nextAction);
    visit(step.firstLoopAction);
    (step.children ?? []).forEach(visit);
  };
  visit(trigger);
  return found;
}

/** A flow's steps in order, as lines the agent reads (settings with secrets hidden). */
function stepLines(trigger: Step): unknown[] {
  const lines: unknown[] = [];
  const visit = (step: Step | null | undefined, depth: number, inside?: string) => {
    if (!step) return;
    const s = step.settings ?? {};
    lines.push({
      step: step.name,
      what: step.displayName,
      kind: step.type === 'PIECE_TRIGGER' ? 'trigger' : step.type === 'EMPTY' ? 'no trigger yet' : step.type.toLowerCase().replace(/_/g, ' '),
      ...(s.pieceName ? { piece: s.pieceName } : {}),
      ...(s.actionName ? { action: s.actionName } : {}),
      ...(s.triggerName ? { trigger: s.triggerName } : {}),
      ...(s.input && Object.keys(s.input).length ? { settings: hideSecrets(s.input) } : {}),
      ...(s.sourceCode?.code ? { code: String(hideSecrets(s.sourceCode.code, '')).slice(0, 4000) } : {}),
      ...(step.valid === false ? { incomplete: true } : {}),
      ...(step.skip ? { skipped: true } : {}),
      ...(inside ? { inside } : {}),
    });
    if (step.firstLoopAction) visit(step.firstLoopAction, depth + 1, `${step.name} (each item)`);
    (step.children ?? []).forEach((child, i) => visit(child, depth + 1, `${step.name} (branch ${i + 1})`));
    visit(step.nextAction, depth, inside);
  };
  visit(trigger, 0);
  return lines;
}

const triggerOf = (flow: Flow) => {
  const t = flow.version.trigger;
  if (!t || t.type === 'EMPTY') return 'none yet';
  return [t.displayName, t.settings?.pieceName?.replace('@activepieces/piece-', '')].filter(Boolean).join(' · ');
};
const isWebhook = (flow: Flow) => /piece-webhook$/.test(flow.version.trigger?.settings?.pieceName ?? '') && /catch_(webhook|request)/i.test(flow.version.trigger?.settings?.triggerName ?? '');

function flowLine(flow: Flow) {
  const steps = stepsByName(flow.version.trigger).size - 1;
  return {
    id: flow.id,
    name: flow.version.displayName,
    on: flow.status === 'ENABLED',
    trigger: triggerOf(flow),
    steps: Math.max(0, steps),
    published: flow.publishedVersionId ? (flow.version.state === 'DRAFT' ? 'has changes not published yet' : 'yes') : 'never',
    ...(flow.version.valid === false ? { incomplete: 'some steps aren’t filled in yet' } : {}),
    changed: (flow.version.updated ?? flow.updated)?.slice(0, 16).replace('T', ' '),
  };
}

// ---- The tools -------------------------------------------------------------------------------------------

class AutomationWork {
  constructor(
    readonly personId: PersonId,
    readonly people: People,
    readonly job: ConnectorJob,
  ) {}

  get c() {
    return this.job.connection;
  }

  get agent(): AgentRef {
    return { name: this.job.agent.name, ...(this.job.agent.via ? { via: this.job.agent.via } : {}), connectionId: this.c.id };
  }

  get who(): string {
    return this.c.actsFor || 'The person';
  }

  call<T>(method: string, path: string, body?: unknown) {
    return ap<T>(this.personId, this.people, method, path, body);
  }

  async flow(id: unknown): Promise<Flow> {
    const flowId = clean(id, 60);
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(flowId)) throw new Refused('There’s no flow with that id. automation_list_flows gives them.');
    return this.call<Flow>('GET', `/flows/${flowId}`);
  }

  get running() {
    return this.c.access.automation?.outward?.running ?? 'never';
  }
}

async function listFlows(work: AutomationWork, args: Args): Promise<Answer> {
  const limit = Math.min(100, Math.max(1, Number(args.limit) || 50));
  const query = new URLSearchParams({ limit: String(limit) });
  if (clean(args.name, 80)) query.set('name', clean(args.name, 80));
  if (typeof args.on === 'boolean') query.set('status', args.on ? 'ENABLED' : 'DISABLED');
  const page = await work.call<{ data: Flow[] }>('GET', `/flows?${query}`);
  const flows = (page.data ?? []).map(flowLine);
  return { result: { flows, ...(flows.length ? {} : { note: 'No flows yet.' }) }, summary: `Listed ${flows.length} flow${flows.length === 1 ? '' : 's'}` };
}

async function getFlow(work: AutomationWork, args: Args): Promise<Answer> {
  const flow = await work.flow(args.flowId);
  return {
    result: {
      ...flowLine(flow),
      ...(isWebhook(flow) ? { runsWith: 'a webhook: automation_run_flow sends it data' } : {}),
      steps: stepLines(flow.version.trigger),
      definition: { trigger: hideSecrets(flow.version.trigger), schemaVersion: flow.version.schemaVersion ?? null },
    },
    summary: `Read the flow ${flow.version.displayName}`,
  };
}

/** A definition the agent sent, with the trigger found and ‹hidden› values put back as they are now. */
function definitionFrom(given: unknown, now?: Flow): { trigger: Step; schemaVersion: string | null } {
  if (!given || typeof given !== 'object' || Array.isArray(given)) throw new Refused('definition is the flow as Activepieces keeps it: {"trigger": {…}, "schemaVersion": …}.');
  const d = given as { trigger?: unknown; schemaVersion?: unknown; template?: { trigger?: unknown; schemaVersion?: unknown } };
  const source = d.trigger ? d : d.template?.trigger ? d.template : null;
  if (!source?.trigger || typeof source.trigger !== 'object') throw new Refused('definition needs its trigger: {"trigger": {"name": "trigger", "type": "PIECE_TRIGGER", …}}.');
  // ‹hidden› values go back to what they are now, step by step.
  const current = stepsByName(now?.version.trigger);
  const restore = (step: Step | null | undefined): Step | null => {
    if (!step || typeof step !== 'object') return null;
    const was = current.get(step.name);
    return {
      ...step,
      settings: step.settings ? (restoreSecrets(step.settings, was?.settings) as Step['settings']) : step.settings,
      nextAction: restore(step.nextAction),
      ...(step.firstLoopAction !== undefined ? { firstLoopAction: restore(step.firstLoopAction) } : {}),
      ...(Array.isArray(step.children) ? { children: step.children.map((c) => restore(c)) } : {}),
    };
  };
  const trigger = restore(source.trigger as Step)!;
  if (JSON.stringify(trigger).includes(HIDDEN)) throw new Refused('Some ‹hidden› values have no step of the same name to come from: keep each step’s name as it was, or write those values out.');
  return { trigger, schemaVersion: typeof source.schemaVersion === 'string' ? source.schemaVersion : (now?.version.schemaVersion ?? null) };
}

async function createFlow(work: AutomationWork, args: Args): Promise<Answer> {
  const name = clean(args.name, 120).replace(/[./]/g, ' ');
  if (!name) throw new Refused('A flow needs a name.');
  const imported = args.definition !== undefined ? definitionFrom(args.definition) : null;
  let flow = await work.call<Flow>('POST', '/flows', { displayName: name });
  if (imported) flow = await work.call<Flow>('POST', `/flows/${flow.id}`, { type: 'IMPORT_FLOW', request: { displayName: name, trigger: imported.trigger, schemaVersion: imported.schemaVersion, notes: null } });
  return { result: { created: true, flow: flowLine(flow), note: 'It’s off until it’s switched on.' }, summary: `Created the flow ${name}` };
}

/** Asks the person first, for running a flow or letting it run by itself (CRM → Notifications). */
function askFirst(work: AutomationWork, flow: Flow, what: 'run' | 'enable' | 'publish', text: string, details: Record<string, string>): Answer {
  const s = crmState();
  const own = s.spaces.find((sp) => sp.ownerId === work.personId && isPrivateSpace(sp)) ?? s.spaces.find((sp) => sp.ownerId === work.personId);
  if (!own) throw new Refused('LiferOS couldn’t ask the person right now: their CRM, where approvals are shown, isn’t open yet. Try again in a moment.');
  const line = what === 'run' ? `wants to run the flow “${flow.version.displayName}”` : what === 'enable' ? `wants to switch on the flow “${flow.version.displayName}”` : `wants to publish changes to the flow “${flow.version.displayName}”, which is on`;
  const asked = requestApproval(work.personId, { spaceId: own.id }, work.agent, { connectionId: work.c.id, action: 'run_flow', to: flow.version.displayName, text, details: { ...details, flowId: flow.id, what } }, line);
  return {
    result: { done: false, waitingForApproval: true, requestId: asked.id, message: `${work.who} was asked to approve it in LiferOS (CRM → Notifications). It happens when they do; get_request tells what became of it. Don’t ask again.` },
    summary: `Asked to ${line.replace(/^wants to /, '')} (waiting for approval)`,
  };
}

async function updateFlow(work: AutomationWork, args: Args): Promise<Answer> {
  let flow = await work.flow(args.flowId);
  const did: string[] = [];
  const name = args.name !== undefined ? clean(args.name, 120).replace(/[./]/g, ' ') : '';
  if (args.name !== undefined && !name) throw new Refused('A flow’s name can’t be empty.');
  const imported = args.definition !== undefined ? definitionFrom(args.definition, flow) : null;
  const switchOn = args.on === true && flow.status !== 'ENABLED';
  const switchOff = args.on === false && flow.status === 'ENABLED';
  const publishing = args.publish === true;
  // What lets a flow run by itself is checked before anything changes.
  const runsByItself = switchOn || (publishing && (flow.status === 'ENABLED' || args.on === true));
  if (runsByItself && work.running === 'never') throw new Refused('This connection may not let flows run (switching one on, or publishing one that’s on). Nothing was changed.');
  if (name && name !== flow.version.displayName) {
    flow = await work.call<Flow>('POST', `/flows/${flow.id}`, { type: 'CHANGE_NAME', request: { displayName: name } });
    did.push('renamed');
  }
  if (imported) {
    flow = await work.call<Flow>('POST', `/flows/${flow.id}`, { type: 'IMPORT_FLOW', request: { displayName: flow.version.displayName, trigger: imported.trigger, schemaVersion: imported.schemaVersion, notes: null } });
    did.push('steps changed');
  }
  if (switchOff) {
    flow = await work.call<Flow>('POST', `/flows/${flow.id}`, { type: 'CHANGE_STATUS', request: { status: 'DISABLED' } });
    did.push('switched off');
  }
  if (runsByItself && work.running === 'ask') {
    const asked = askFirst(work, flow, switchOn ? 'enable' : 'publish', switchOn ? `Switch on “${flow.version.displayName}”${publishing ? ' with its latest changes' : ''}: it runs by itself from then on.` : `Publish the latest changes to “${flow.version.displayName}”: it runs with them from then on.`, { publish: publishing ? 'true' : 'false', enable: switchOn ? 'true' : 'false' });
    return { result: { ...(did.length ? { changed: did } : {}), ...(asked.result as object) }, summary: asked.summary };
  }
  if (publishing) {
    flow = await work.call<Flow>('POST', `/flows/${flow.id}`, { type: 'LOCK_AND_PUBLISH', request: {} });
    did.push('published');
  }
  if (switchOn) {
    flow = await work.call<Flow>('POST', `/flows/${flow.id}`, { type: 'CHANGE_STATUS', request: { status: 'ENABLED' } });
    did.push('switched on');
  }
  if (!did.length) throw new Refused('Nothing to change.');
  return { result: { changed: did, flow: flowLine(flow) }, summary: `Changed the flow ${flow.version.displayName}: ${did.join(', ')}` };
}

async function deleteFlow(work: AutomationWork, args: Args): Promise<Answer> {
  const flow = await work.flow(args.flowId);
  await work.call('DELETE', `/flows/${flow.id}`);
  return { result: { deleted: true, id: flow.id }, summary: `Deleted the flow ${flow.version.displayName}` };
}

const STATUS_WORDS: Record<string, string> = {
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
  RUNNING: 'running',
  QUEUED: 'waiting to run',
  PAUSED: 'paused (waiting)',
  TIMEOUT: 'took too long',
  INTERNAL_ERROR: 'failed in Automation itself',
  QUOTA_EXCEEDED: 'stopped: over its limit',
  MEMORY_LIMIT_EXCEEDED: 'stopped: out of memory',
  CANCELED: 'canceled',
  LOG_SIZE_EXCEEDED: 'stopped: its log grew too big',
};

function runLine(run: Run) {
  const took = run.startTime && run.finishTime ? Math.max(0, Date.parse(run.finishTime) - Date.parse(run.startTime)) : null;
  return {
    id: run.id,
    flowId: run.flowId,
    flow: run.flowVersion?.displayName,
    result: STATUS_WORDS[run.status] ?? run.status.toLowerCase(),
    started: (run.startTime ?? run.created)?.slice(0, 19).replace('T', ' '),
    ...(took !== null ? { tookSeconds: Math.round(took / 100) / 10 } : {}),
    ...(run.failedStep ? { failedAt: run.failedStep.displayName, why: run.failedStep.message?.slice(0, 500) } : {}),
  };
}

async function listRuns(work: AutomationWork, args: Args): Promise<Answer> {
  const limit = Math.min(100, Math.max(1, Number(args.limit) || 25));
  const query = new URLSearchParams({ limit: String(limit) });
  if (args.flowId) query.set('flowId', clean(args.flowId, 60));
  if (args.failed) ['FAILED', 'INTERNAL_ERROR', 'TIMEOUT', 'QUOTA_EXCEEDED', 'MEMORY_LIMIT_EXCEEDED'].forEach((s) => query.append('status', s));
  const page = await work.call<{ data: Run[] }>('GET', `/flow-runs?${query}`);
  const runs = (page.data ?? []).map(runLine);
  return { result: { runs }, summary: `Listed ${runs.length} run${runs.length === 1 ? '' : 's'}` };
}

/** Something a step got or gave, secrets hidden and cut short. */
function shortly(value: unknown, max = 2000): unknown {
  const hidden = hideSecrets(value);
  const text = JSON.stringify(hidden);
  if (text === undefined || text.length <= max) return hidden;
  return `${text.slice(0, max)}… (cut short)`;
}

async function getRun(work: AutomationWork, args: Args): Promise<Answer> {
  const runId = clean(args.runId, 60);
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(runId)) throw new Refused('There’s no run with that id. automation_list_runs gives them.');
  const run = await work.call<Run>('GET', `/flow-runs/${runId}`);
  const steps = Object.entries(run.steps ?? {}).map(([name, raw]) => {
    const step = (raw ?? {}) as { type?: string; status?: string; input?: unknown; output?: unknown; errorMessage?: unknown; duration?: number };
    return {
      step: name,
      result: step.status?.toLowerCase(),
      ...(typeof step.duration === 'number' ? { tookSeconds: Math.round(step.duration / 100) / 10 } : {}),
      ...(step.input !== undefined ? { got: shortly(step.input) } : {}),
      ...(step.output !== undefined ? { gave: shortly(step.output) } : {}),
      ...(step.errorMessage ? { why: shortly(step.errorMessage, 1000) } : {}),
    };
  });
  return { result: { ...runLine(run), steps, ...(run.steps ? {} : { note: 'What each step did isn’t kept any more (or the run hasn’t started).' }) }, summary: `Read a run of ${run.flowVersion?.displayName ?? 'a flow'}` };
}

/** Runs a webhook flow (at once, or when the person approves). Answers what the flow gave back, when it does. */
async function runNow(personId: PersonId, people: People, flow: Flow, payload: unknown, wait: boolean): Promise<unknown> {
  if (!isWebhook(flow)) throw new Refused(`“${flow.version.displayName}” doesn’t start with a webhook, so it can’t be run from here: it runs on its own trigger (${triggerOf(flow)}).`);
  if (flow.status !== 'ENABLED') throw new Refused(`“${flow.version.displayName}” is off: switch it on first.`);
  return ap(personId, people, 'POST', `/webhooks/${flow.id}${wait ? '/sync' : ''}`, payload ?? {});
}

async function runFlow(work: AutomationWork, args: Args): Promise<Answer> {
  const flow = await work.flow(args.flowId);
  if (work.running === 'never') throw new Refused('This connection doesn’t run flows.');
  if (!isWebhook(flow)) throw new Refused(`“${flow.version.displayName}” doesn’t start with a webhook, so it can’t be run from here: it runs on its own trigger (${triggerOf(flow)}).`);
  if (flow.status !== 'ENABLED') throw new Refused(`“${flow.version.displayName}” is off: it has to be switched on to run.`);
  const payload = args.payload && typeof args.payload === 'object' ? args.payload : {};
  if (JSON.stringify(payload).length > 200_000) throw new Refused('payload is too big (200 KB at most).');
  if (work.running === 'ask') {
    return askFirst(work, flow, 'run', `Run “${flow.version.displayName}” with: ${JSON.stringify(payload).slice(0, 300)}`, { payload: JSON.stringify(payload), wait: args.wait ? 'true' : 'false' });
  }
  const answer = await runNow(work.personId, work.people, flow, payload, Boolean(args.wait));
  return { result: { ran: true, ...(args.wait ? { answer: shortly(answer, 4000) } : { note: 'It’s running; automation_list_runs shows how it went.' }) }, summary: `Ran the flow ${flow.version.displayName}` };
}

/** The person said yes (NotificationsPanel → approveRequest): run the flow, switch it on, or publish it. */
export async function runFlowNow(personId: PersonId, people: People, details: Record<string, string>): Promise<string> {
  const flow = await ap<Flow>(personId, people, 'GET', `/flows/${details.flowId}`);
  const name = flow.version.displayName;
  if (details.what === 'run') {
    let payload: unknown = {};
    try {
      payload = JSON.parse(details.payload ?? '{}');
    } catch {
      // Ran with nothing, then.
    }
    await runNow(personId, people, flow, payload, details.wait === 'true');
    return `Ran “${name}”.`;
  }
  if (details.publish === 'true') await ap(personId, people, 'POST', `/flows/${flow.id}`, { type: 'LOCK_AND_PUBLISH', request: {} });
  if (details.enable === 'true') await ap(personId, people, 'POST', `/flows/${flow.id}`, { type: 'CHANGE_STATUS', request: { status: 'ENABLED' } });
  return details.enable === 'true' ? `Switched on “${name}”.` : `Published the changes to “${name}”.`;
}

// ---- The tools, by name ---------------------------------------------------------------------------------

const HANDLERS: Record<string, (work: AutomationWork, args: Args) => Promise<Answer>> = {
  automation_list_flows: listFlows,
  automation_get_flow: getFlow,
  automation_create_flow: createFlow,
  automation_update_flow: updateFlow,
  automation_delete_flow: deleteFlow,
  automation_list_runs: listRuns,
  automation_get_run: getRun,
  automation_run_flow: runFlow,
};

/** Runs one of Automation's tools (its rights are checked by the caller, mayUse, and again here per action). */
export async function runAutomationTool(personId: PersonId, people: People, job: ConnectorJob): Promise<Answer> {
  const handler = HANDLERS[job.tool];
  if (!handler) throw new Refused(`LiferOS doesn’t know ${job.tool}.`);
  return handler(new AutomationWork(personId, people, job), job.args ?? {});
}
