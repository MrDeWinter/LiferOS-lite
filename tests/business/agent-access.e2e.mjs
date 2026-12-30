// A new organization set up in LiferOS, and its lead agent arranging the team, in a real LiferOS window and The
// Business: the setup dialog (as Paperclip's onboarding opens it) adds the picked specialists, each with its own
// instructions and only its part of LiferOS; then the lead agent's tools, called through The Business's own gateway
// as the lead (what a run does), list the team, change an agent's access (the person is told, and Undo in Settings puts
// it back) and add a specialist; a specialist whose part the organization may not use is refused, and so is an agent
// that doesn't lead. Settings → AI connections is drawn in both looks.
//
// Runs as the test person in a throwaway Chrome profile and a temporary organization that's deleted afterwards. Needs
// LiferOS's dev server and The Business running. No agent runs, so no AI is used.

import fs from 'node:fs';
import path from 'node:path';
import { ORIGIN, TEST_PERSON as ME, call, check, finish, needs, outDir as makeOut, profileDir, puppeteer as loadPuppeteer, sleep, withTemporaryOrganization } from '../helpers.mjs';

await needs({ liferos: true, business: true });
const puppeteer = loadPuppeteer();
const outDir = makeOut('agent-access');

/** A request from LiferOS's own page (same origin, this computer). */
async function page(action, body) {
  const response = await fetch(`${ORIGIN}/api/liferos/connector/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ person: ME, ...body }),
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${action} → ${response.status} ${JSON.stringify(json).slice(0, 300)}`);
  return json;
}
const levels = (access) => Object.fromEntries(Object.entries(access ?? {}).filter(([, a]) => a.level !== 'off').map(([id, a]) => [id, a.level]));
const mine = async () => (await page('list', {})).connections;

/** A tool called as an agent through The Business's gateway (what the agent's run does), with LiferOS's answer. */
async function asAgent(connectionId, agentId, toolName, parameters = {}) {
  let result;
  try {
    result = await call('POST', `/tool-connections/${connectionId}/test-calls`, { agentId, toolName, parameters });
  } catch (error) {
    // The Business itself refuses a tool the agent doesn't have.
    return { raw: null, text: String(error?.message ?? error), error: true };
  }
  for (let i = 0; i < 40 && result?.actionRequestId && !result.result && /pending|running|queued/.test(String(result.status ?? '')); i++) {
    await sleep(250);
    result = await call('GET', `/tool-connections/${connectionId}/test-calls/${result.actionRequestId}`);
  }
  const text = JSON.stringify(result);
  return { raw: result, text, error: /"isError":true|"error":\{/.test(text) };
}

for (const c of await mine()) if (!c.business?.agentId) await page('revoke', { id: c.id }).catch(() => undefined);

const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 90_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('agent-access'), { recursive: true, force: true }), profileDir('agent-access')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

const errors = [];
async function open(theme) {
  const context = await browser.createBrowserContext();
  const tab = await context.newPage();
  await tab.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 1 });
  tab.on('pageerror', (e) => errors.push(String(e)));
  await tab.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded' });
  await tab.evaluate(
    ({ me, theme }) => {
      sessionStorage.setItem('liferos.stayLocal', 'yes');
      localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: 'Founder', title: '', avatar: '🦊', color: 'violet', setUp: true, region: { country: 'MT', timeZone: '', currency: 'EUR', weekStart: 'monday', dateOrder: 'dmy' } }], activeId: me }));
      localStorage.setItem('liferos.theme', theme);
    },
    { me: ME, theme },
  );
  await tab.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await tab.waitForSelector('.app-toolbar', { timeout: 90_000 });
  return { tab, context };
}

/** One of the app's own modules, the copy the page loaded. */
const appModule = (tab, file, run, arg) =>
  tab.evaluate(
    async (file, run, arg) => {
      const url = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(file)) ?? file;
      // eslint-disable-next-line no-new-func
      return new Function('mod', 'arg', `return (${run})(mod, arg);`)(await import(url), arg);
    },
    file,
    run,
    arg,
  );

const shot = async (tab, name) => tab.screenshot({ path: path.join(outDir, `${name}.png`) });
const textOf = (tab, selector) => tab.$eval(selector, (el) => el.textContent ?? '').catch(() => '');

try {
  await withTemporaryOrganization('Team setup', async (companyId) => {
    const company = await call('GET', `/companies/${companyId}`);
    const director = await call('POST', `/companies/${companyId}/agents`, { name: 'The Director', role: 'ceo', adapterType: 'antigravity_local', adapterConfig: { model: 'gemini-3.8-flash-high' } });
    const helper = await call('POST', `/companies/${companyId}/agents`, { name: 'Helper', role: 'general', reportsTo: director.id, adapterType: 'antigravity_local', adapterConfig: { model: 'gemini-3.8-flash-high' } });

    const { tab } = await open('dark');
    await appModule(tab, '/src/lib/settings.ts', 'm => m.openWing("company")');
    await sleep(1500);

    // Paperclip's onboarding hands over to LiferOS before the first task.
    await tab.evaluate((detail) => {
      window.__setupDone = false;
      window.dispatchEvent(new CustomEvent('liferos:organization-setup', { detail: { ...detail, done: () => (window.__setupDone = true) }, cancelable: true }));
    }, { companyId, companyName: company.name, leadAgentId: director.id, leadName: 'The Director' });
    await tab.waitForSelector('.crm-dialog', { timeout: 15_000 });
    check(/Set up .* in LiferOS/.test(await textOf(tab, '.crm-dialog')), 'the setup dialog opens over the board');
    // A business: the sales CRM, pages, Mail and Automation to start with. Mail and Automation off, Odin on.
    const tick = (label) => tab.$$eval('.crm-conn__area label.crm-conn__area-name', (labels, label) => labels.find((l) => l.textContent?.trim() === label)?.querySelector('input')?.click(), label);
    await tick('Mail');
    await tick('Automation');
    await tick('Odin');
    await sleep(300);
    await shot(tab, 'setup-dark');
    await tab.$$eval('.crm-dialog button[type=submit]', (b) => b[0].click());
    await tab.waitForFunction(() => /is ready/.test(document.querySelector('.crm-dialog')?.textContent ?? ''), { timeout: 120_000 });
    const ready = await textOf(tab, '.crm-dialog');
    check(/Sales assistant/.test(ready) && /Writer/.test(ready) && /Odin guide/.test(ready) && !/Not everything worked/.test(ready), 'the specialists are added', ready.slice(0, 300));
    await shot(tab, 'setup-ready-dark');
    await tab.$$eval('.crm-dialog .btn-modern-primary', (b) => b[0].click());
    check(await tab.evaluate(() => window.__setupDone), 'the onboarding goes on when it’s finished');

    const agents = await call('GET', `/companies/${companyId}/agents`);
    const byName = (name) => agents.find((a) => a.name === name);
    const sales = byName('Sales assistant');
    const writer = byName('Writer');
    const odin = byName('Odin guide');
    check(Boolean(sales && writer && odin) && [sales, writer, odin].every((a) => a.reportsTo === director.id && a.adapterType === 'antigravity_local'), 'they report to the lead, on its AI connection');
    const own = [sales, writer, odin].every((a) => !String(a?.adapterConfig?.instructionsFilePath ?? '').includes(director.id));
    check(own, 'each has instructions of its own (not the lead’s)', [sales, writer, odin].map((a) => a?.adapterConfig?.instructionsFilePath).join(' | '));
    const writerFile = writer?.adapterConfig?.instructionsFilePath;
    const writerText = writerFile && fs.existsSync(writerFile) ? fs.readFileSync(writerFile, 'utf8') : '';
    check(/You are Writer, an agent at .*You report to The Director/s.test(writerText), 'its instructions name it, the organization and its lead', writerText.slice(0, 120));

    let list = await mine();
    const org = list.find((c) => c.business?.companyId === companyId && !c.business.agentId);
    const own_ = (id) => list.find((c) => c.business?.agentId === id);
    check(JSON.stringify(levels(org?.access)) === JSON.stringify({ crm: 'change', pages: 'change', odin: 'change', business: 'change' }), 'the organization may use what was picked', JSON.stringify(levels(org?.access)));
    check(JSON.stringify(levels(own_(sales.id)?.access)) === '{"crm":"change"}' && JSON.stringify(levels(own_(writer.id)?.access)) === '{"pages":"change"}' && JSON.stringify(levels(own_(odin.id)?.access)) === '{"odin":"change"}', 'each specialist has only its own part');
    check(own_(director.id)?.business?.lead && !own_(helper.id), 'the lead looks and arranges; the agent that was there starts with nothing');
    const leadConn = own_(director.id).business.paperclipConnectionId;

    // The lead's tools, through The Business's gateway, answered by this LiferOS window.
    const team = await asAgent(leadConn, director.id, 'business_list_agents');
    check(!team.error && /Sales assistant/.test(team.text) && /specialistsToAdd/.test(team.text) && /tutor/.test(team.text), 'the lead lists its team', team.text.slice(0, 300));
    const changed = await asAgent(leadConn, director.id, 'business_set_agent_access', { agent: 'Writer', areas: { crm: 'read', mail: 'change' }, why: 'To look up who a page is about' });
    check(!changed.error && /keptWithinLimit/.test(changed.text), 'the lead changes the writer’s access, kept within the limit', changed.text.slice(0, 300));
    list = await mine();
    check(JSON.stringify(levels(own_(writer.id)?.access)) === JSON.stringify({ crm: 'read', pages: 'change' }) && own_(writer.id)?.business?.changedBy?.name === 'The Director', 'the change is kept with who made it', JSON.stringify(levels(own_(writer.id)?.access)));
    await sleep(800);
    const told = await appModule(tab, '/src/lib/crm/store.ts', 'm => m.crmState().notifications.filter((n) => n.kind === "access").map((n) => (n.agent?.name ?? "") + " " + n.text)');
    check(told.some((t) => /The Director changed Writer’s access: CRM off → read/.test(t)), 'the person is told', JSON.stringify(told));

    const tutor = await asAgent(leadConn, director.id, 'business_add_specialist', { kind: 'tutor', why: 'For the coding lessons' });
    check(!tutor.error && /"added":true/.test(tutor.text), 'the lead adds the Tutor', tutor.text.slice(0, 300));
    const automation = await asAgent(leadConn, director.id, 'business_add_specialist', { kind: 'automation-builder' });
    check(automation.error && /may not use Automation/.test(automation.text), 'a specialist for a part it may not use is refused', automation.text.slice(0, 200));

    // An agent that doesn't lead has no team tools.
    list = await mine();
    const writerConn = own_(writer.id).business.paperclipConnectionId;
    const notLead = await asAgent(writerConn, writer.id, 'business_list_agents');
    check(notLead.error || !/Sales assistant/.test(notLead.text), 'an agent that doesn’t lead can’t arrange the team', notLead.text.slice(0, 200));

    // Settings → AI connections: the team, the lead's change with Undo.
    await appModule(tab, '/src/lib/settings.ts', 'm => m.openSettings("connections")');
    await tab.waitForSelector('.crm-conn__team', { timeout: 20_000 });
    await tab.waitForFunction(() => document.querySelectorAll('.crm-conn__agent').length >= 5, { timeout: 20_000 });
    await sleep(500);
    await shot(tab, 'settings-dark');
    const undoRow = await tab.$$eval('.crm-conn__agent', (rows) => rows.findIndex((r) => r.textContent?.includes('Writer') && r.textContent.includes('Undo')));
    check(undoRow >= 0, 'Settings shows the lead’s change with Undo');
    await tab.$$eval('.crm-conn__agent', (rows) => [...rows].find((r) => r.textContent?.includes('Writer') && r.textContent.includes('Undo'))?.querySelector('.crm-timeline__link')?.click());
    await sleep(1500);
    list = await mine();
    check(JSON.stringify(levels(own_(writer.id)?.access)) === '{"pages":"change"}' && !own_(writer.id)?.business?.changedBy, 'Undo puts it back', JSON.stringify(levels(own_(writer.id)?.access)));

    // An agent's own editor, kept within the limit.
    await tab.$$eval('.crm-conn__agent', (rows) => [...rows].find((r) => r.textContent?.includes('Odin guide'))?.querySelector('.btn-modern-ghost')?.click());
    await tab.waitForSelector('.crm-dialog', { timeout: 10_000 });
    await sleep(700);
    const editor = await textOf(tab, '.crm-dialog');
    check(/What Odin guide may use/.test(editor) && /Not for this organization/.test(editor), 'an agent’s editor shows what the organization may not use', editor.slice(0, 200));
    await shot(tab, 'agent-editor-dark');
    await tab.keyboard.press('Escape');

    const light = await open('light');
    await appModule(light.tab, '/src/lib/settings.ts', 'm => m.openSettings("connections")');
    await light.tab.waitForSelector('.crm-conn__team', { timeout: 20_000 });
    await light.tab.waitForFunction(() => document.querySelectorAll('.crm-conn__agent').length >= 5, { timeout: 20_000 });
    await sleep(500);
    await shot(light.tab, 'settings-light');
    await light.context.close();

    await page('revoke', { id: org.id });
  });
} finally {
  await browser.close();
  for (const c of await mine().catch(() => [])) if (!c.business?.agentId) await page('revoke', { id: c.id }).catch(() => undefined);
}

check(!errors.length, 'no errors on the page', errors.slice(0, 3).join(' | '));
console.log(`Pictures: ${outDir}`);
finish();
