// Agent by agent in The Business (Settings → AI connections): an organization's connection becomes its limit, each
// agent gets its own connection registered for it alone, the lead agent's has the team's tools, an agent never goes
// beyond the limit, lowering the limit lowers the agents, a lead agent's change can be undone, an agent let go loses
// its connection, and the organization can go back to one connection for all.
//
// Runs as the test person (never a real profile) in a temporary organization that's deleted afterwards. Needs
// LiferOS's dev server and The Business running. No agent runs, so no AI is used.

import { BUSINESS, ORIGIN, TEST_PERSON, call, check, finish, needs, withTemporaryOrganization } from '../helpers.mjs';

await needs({ liferos: true, business: true });

/** A request from LiferOS's own page (same origin, this computer). */
async function page(action, body) {
  const response = await fetch(`${ORIGIN}/api/liferos/connector/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ person: TEST_PERSON, ...body }),
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${action} → ${response.status} ${JSON.stringify(json).slice(0, 300)}`);
  return json;
}

const levels = (access) => Object.fromEntries(Object.entries(access ?? {}).filter(([, a]) => a.level !== 'off').map(([id, a]) => [id, a.level]));
const mine = async () => (await page('list', {})).connections;

/** The tool names The Business has for one of its connections, and what it would hand an agent from it. */
const catalogOf = async (id) => ((await call('GET', `/tool-connections/${id}/catalog`))?.catalog ?? []).filter((e) => e.status !== 'disabled').map((e) => e.toolName);
const handedTo = async (connectionId, agentId) => (await call('GET', `/tool-connections/${connectionId}/test-agents/${agentId}/access`))?.access;
/** The tools The Business would let an agent use from one of its connections. */
const allowedFor = async (connectionId, agentId) => ((await handedTo(connectionId, agentId))?.tools ?? []).filter((t) => t.decision === 'allowed').map((t) => t.toolName);
/** Taken out of The Business (it keeps a removed connection, archived). */
const archived = (id) => call('GET', `/tool-connections/${id}`).then((c) => (c?.connection ?? c)?.status === 'archived', () => true);

// Anything the test person had before (an earlier run that stopped half-way) goes first.
for (const c of await mine()) if (!c.business?.agentId) await page('revoke', { id: c.id }).catch(() => undefined);

await withTemporaryOrganization('Agent access', async (companyId) => {
  const agent = (name, extra = {}) => call('POST', `/companies/${companyId}/agents`, { name, role: 'general', adapterType: 'process', adapterConfig: { command: 'echo' }, ...extra });
  const director = await agent('The Director', { role: 'ceo' });
  const writer = await agent('Writer', { reportsTo: director.id });
  const odin = await agent('Odin guide', { reportsTo: director.id });

  // Connected agent by agent: the limit, and the lead's own connection.
  const made = await page('business', {
    companyId,
    companyName: 'Agent access test',
    actsFor: 'Tester',
    perAgent: true,
    access: { crm: { level: 'change' }, pages: { level: 'change' }, odin: { level: 'change' }, business: { level: 'change' } },
  });
  check(made.ready, 'connecting agent by agent works', JSON.stringify(made).slice(0, 300));
  const org = made.connection;
  check(org.business.perAgent && !org.business.paperclipConnectionId, 'the organization’s connection is only its limit (not in The Business)');
  let list = await mine();
  const leadConn = list.find((c) => c.business?.agentId === director.id);
  check(Boolean(leadConn?.business?.paperclipConnectionId && leadConn.business.on && leadConn.business.lead), 'the lead has its own connection, on in The Business');
  check(JSON.stringify(levels(leadConn?.access)) === JSON.stringify({ crm: 'read', pages: 'read', odin: 'read', business: 'change' }), 'the lead looks at everything and arranges the team', JSON.stringify(levels(leadConn?.access)));
  check(!list.some((c) => c.business?.agentId === writer.id || c.business?.agentId === odin.id), 'other agents start with nothing');

  const leadTools = await catalogOf(leadConn.business.paperclipConnectionId);
  check(leadTools.includes('business_set_agent_access') && leadTools.includes('crm_search') && !leadTools.includes('crm_create_record'), 'the lead’s tools: the team’s, and reading only', `${leadTools.length} tools`);
  const leadAllowed = await allowedFor(leadConn.business.paperclipConnectionId, director.id);
  const writerFromLead = await allowedFor(leadConn.business.paperclipConnectionId, writer.id);
  check(leadAllowed.length === leadTools.length && writerFromLead.length === 0, 'The Business hands the lead’s connection to the lead alone', `${leadAllowed.length} for the lead, ${writerFromLead.length} for the writer`);

  // The writer: Pages only.
  const set = await page('agent-access', { id: org.id, agentId: writer.id, levels: { pages: 'change' } });
  check(!set.problem && set.connection.business.paperclipConnectionId, 'the writer gets its own connection in The Business', set.problem ?? '');
  const writerTools = await allowedFor(set.connection.business.paperclipConnectionId, writer.id);
  check(writerTools.length > 0 && writerTools.every((t) => t.startsWith('pages_') || t === 'get_request'), 'the writer may use Pages’ tools only', `${writerTools.length} tools`);
  const odinFromWriter = await allowedFor(set.connection.business.paperclipConnectionId, odin.id);
  check(odinFromWriter.length === 0, 'and Odin guide gets none of the writer’s');

  // Odin guide asks for more than the limit: kept within it.
  const odinSet = await page('agent-access', { id: org.id, agentId: odin.id, levels: { odin: 'full', mail: 'full' } });
  check(JSON.stringify(levels(odinSet.connection.access)) === JSON.stringify({ odin: 'change' }), 'never beyond the limit', JSON.stringify(levels(odinSet.connection.access)));
  const odinTools = await allowedFor(odinSet.connection.business.paperclipConnectionId, odin.id);
  check(odinTools.every((t) => t.startsWith('odin_') || t === 'get_request'), 'Odin guide sees Odin’s tools only', `${odinTools.length} tools`);
  const noTeam = await page('agent-access', { id: org.id, agentId: odin.id, levels: { business: 'change' } });
  check(levels(noTeam.connection.access).business === undefined, 'only the lead arranges the team');

  // The lead changes the writer (as its tool would), and the person undoes it.
  const byLead = await page('agent-access', { id: org.id, agentId: writer.id, levels: { crm: 'read' }, by: { name: 'The Director', agentId: director.id }, why: 'To look up clients', wait: false });
  check(byLead.pending && byLead.connection.business.changedBy?.name === 'The Director', 'a lead’s change is kept with who made it');
  const undone = await page('agent-access', { id: org.id, agentId: writer.id, undo: true });
  check(JSON.stringify(levels(undone.connection.access)) === JSON.stringify({ pages: 'change' }) && !undone.connection.business.changedBy, 'Undo puts it back');

  // Lowering the limit lowers the agents.
  await page('update', { id: org.id, patch: { access: { pages: { level: 'read' } } } });
  list = await mine();
  const writerNow = list.find((c) => c.business?.agentId === writer.id);
  check(levels(writerNow.access).pages === 'read', 'a lower limit lowers its agents', JSON.stringify(levels(writerNow.access)));
  const writerToolsNow = await allowedFor(writerNow.business.paperclipConnectionId, writer.id);
  check(!writerToolsNow.includes('pages_update_page') && writerToolsNow.includes('pages_get_page'), 'and The Business lets it read only', `${writerToolsNow.length} tools`);

  // Nothing at all: out of The Business.
  const off = await page('agent-access', { id: org.id, agentId: odin.id, levels: { odin: 'off' } });
  check(!off.connection.business.paperclipConnectionId, 'an agent with nothing has no connection in The Business');

  // An agent let go loses its connection.
  await call('POST', `/agents/${writer.id}/terminate`, {});
  const team = await page('agents', { id: org.id });
  check(!team.agents.some((a) => a.id === writer.id) && !(await mine()).some((c) => c.business?.agentId === writer.id), 'an agent let go loses its connection');
  check(await archived(writerNow.business.paperclipConnectionId), 'and its connection leaves The Business');

  // Back to one connection for all its agents.
  const back = await page('per-agent', { id: org.id, on: false });
  check(!back.connection.business.perAgent && back.connection.business.paperclipConnectionId && !(await mine()).some((c) => c.business?.limitId === org.id), 'back to one connection for all', JSON.stringify(back.problems));
  // And agent by agent again, from there: every agent keeps what it could do.
  const again = await page('per-agent', { id: org.id, on: true });
  list = await mine();
  const director2 = list.find((c) => c.business?.agentId === director.id);
  const odin2 = list.find((c) => c.business?.agentId === odin.id);
  check(!again.problems.length && director2?.business?.lead && JSON.stringify({ ...levels(odin2?.access), business: 'change' }) === JSON.stringify(levels(back.connection.access)), 'switching over keeps every other agent’s access', JSON.stringify({ odin: levels(odin2?.access), org: levels(back.connection.access) }));
  check(await archived(back.connection.business.paperclipConnectionId), 'the connection for all leaves The Business');

  // Revoking the organization takes its agents’ connections with it.
  const ids = list.filter((c) => c.business?.limitId === org.id).map((c) => c.business.paperclipConnectionId).filter(Boolean);
  await page('revoke', { id: org.id });
  check(!(await mine()).length, 'revoking the organization takes its agents with it');
  const left = await Promise.all(ids.map(archived));
  check(ids.length > 0 && left.every(Boolean), 'and their connections leave The Business');
});

finish();
console.log(`(${BUSINESS})`);
