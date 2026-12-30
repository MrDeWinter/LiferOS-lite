// The CV check in Chrome: a job search with two CVs and an application, made through the CRM's own store; the
// Profile's scores and their report, a PDF in two columns imported and pointed out, an application's CV check tab
// against its job (adding a missing skill), the Career coach told what it found, and Discover's "Your CV for this
// job" (when freehire answers). Light and dark. Screenshots: tests/.out/jobs-cv-check.
// Needs a LiferOS dev server (LIFEROS_TEST_ORIGIN, e.g. a UI-only one on 5178 with the job sources).
// Run: npm run test:jobs:browser
import path from 'node:path';
import fs from 'node:fs';
import { TEST_PERSON as ME, ORIGIN, check as checkThat, finish, needs, outDir as makeOut, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

/** check(what, ok, detail): what's checked first, so each line reads as a sentence. */
const check = (name, ok, detail = '') => checkThat(Boolean(ok), name, detail);
const puppeteer = loadPuppeteer();
const outDir = makeOut('jobs-cv-check');
await needs({ liferos: true });

const GOOD = `Alex Example
Customer success manager
alex@example.com · +46 70 123 45 67 · linkedin.com/in/alex-example

Summary
Customer success manager with nine years in B2B software, keeping customers growing through renewals and onboarding.

Experience
Head of customer success, Northwind Software
Mar 2021 – present
• Grew net revenue retention from 98% to 114% across 140 accounts
• Built the onboarding programme that cut time to first value from 6 weeks to 3
• Led a team of 8 customer success managers in Stockholm and Oslo
• Introduced health scores in Salesforce, catching 21 at-risk renewals a quarter

Customer success manager, Contoso
Jan 2017 – Feb 2021
• Managed a book of 60 mid-market customers worth €6m a year
• Raised renewal rate from 85% to 93% in two years
• Launched quarterly business reviews with every top-20 customer

Education
BSc Business Administration, Stockholm University, 2013 – 2016

Skills
Salesforce, Gainsight, account management, renewals, onboarding, stakeholder management, SQL, negotiation`;

const WEAK = `Sam Sample
sam@example.com

About me
I am a hard-working team player and results-driven self-starter who is passionate about customers.

Where I've been
Support, Fabrikam
2019 – 2024
Responsible for customers in the north
Worked on the CRM
Helped with events`;

const DESCRIPTION =
  'We are looking for a customer success manager to own renewals and expansion. You will run onboarding for enterprise customers, reduce churn, and drive expansion revenue. Renewals and expansion are the heart of the role; churn reduction too. Experience with enterprise customers and expansion playbooks, enterprise renewals, churn reporting in Salesforce or HubSpot.';

const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 90_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('jobs-cv-check'), { recursive: true, force: true }), profileDir('jobs-cv-check')),
  args: ['--no-first-run', '--no-default-browser-check'],
});
const page = (await browser.pages())[0] ?? (await browser.newPage());
await page.setViewport({ width: 1500, height: 1100, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error' && !/Failed to load resource|404|net::ERR|Supabase|realtime/i.test(m.text())) errors.push(m.text());
});
const shot = (name) => page.screenshot({ path: path.join(outDir, `${name}.png`) });

await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded' });
await page.evaluate((me) => {
  sessionStorage.setItem('liferos.stayLocal', 'yes');
  localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
  localStorage.setItem('liferos.theme', 'dark');
  localStorage.setItem('liferos.workspace.page', 'crm');
  localStorage.setItem('liferos.crm.lastRoute', '#crm/cvs');
}, ME);
await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
await page.waitForSelector('.app-toolbar', { timeout: 120_000 });
await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'workspace' })));
await sleep(2500);

// The job search, through the CRM's own store (the very modules LiferOS loaded).
const spaceId = await page.evaluate(
  async ({ me, GOOD, WEAK, DESCRIPTION }) => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const crm = await mod('/src/lib/crm/store.ts');
    const jobs = await mod('/src/lib/jobs/jobSearch.ts');
    for (let i = 0; i < 75 && crm.crmState().status !== 'ready'; i++) await new Promise((r) => setTimeout(r, 200));
    const space = crm.createSpace(me, 'Job search', '💼', 'jobs');
    crm.setActiveSpaceId(me, space.id);
    const now = new Date().toISOString();
    const profile = { ...jobs.jobProfileOf(space), targetRoles: ['Customer success manager'], skills: ['Salesforce'], cvs: [{ id: 'cv-good', name: 'Customer success CV', text: GOOD, updatedAt: now }, { id: 'cv-weak', name: 'Old CV', text: WEAK, updatedAt: now }] };
    crm.updateJobSearch(me, space.id, { jobProfile: profile });
    crm.createRecord(me, { id: 'app-csm', type: 'application', spaceId: space.id, title: 'Senior Customer Success Manager', companyName: 'Northwind', status: 'saved', contactIds: [], ownerId: me, assignedTo: [me], sharedWith: [], custom: {}, description: DESCRIPTION, skills: ['Salesforce', 'Gainsight', 'Churn analysis', 'HubSpot'] });
    return space.id;
  },
  { me: ME, GOOD, WEAK, DESCRIPTION },
);
check('a job search was made', Boolean(spaceId));

const go = async (hash) => {
  await page.evaluate((h) => {
    window.history.pushState(null, '', h);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, hash);
  await sleep(1200);
};

// ---- The Profile: each CV with its score ----
await go('#crm/cvs');
await page.waitForSelector('.job-cv__check', { timeout: 30_000 });
const scores = await page.$$eval('.job-cv__check', (els) => els.map((e) => e.getAttribute('aria-label')));
check('each CV shows its CV check', scores.length === 2, scores.join(' | '));
const good = Number(/: (\d+) of 100/.exec(scores[0] ?? '')?.[1]);
const weak = Number(/: (\d+) of 100/.exec(scores[1] ?? '')?.[1]);
check('the good CV is ready and the weak one needs work', good >= 75 && weak < 60, `${good} / ${weak}`);
await page.evaluate(() => document.querySelector('.job-cv__check')?.scrollIntoView({ block: 'center' }));
await shot('profile-dark');

const buttons = await page.$$('.job-cv__check');
await buttons[1].click();
await page.waitForSelector('.cv-check', { timeout: 10_000 });
const report = await page.$eval('.cv-check', (el) => el.textContent);
check('the report says what to fix first', /Fix these first/.test(report) && /Section names programs know/.test(report), report.slice(0, 200));
check('…and why, in plain words', /responsible for/i.test(report) && /team player/.test(report));
check('…and that it’s rules only', /Rules only, no AI/.test(report));
check('…and leaves out what it can’t see', /Pasted text has no layout/.test(report));
await shot('report-weak-dark');
await page.keyboard.press('Escape');
await sleep(400);

// ---- A two-column PDF, imported: the columns are pointed out ----
const pdfPage = await browser.newPage();
const columns = (side) => `<html><body style="font: 11pt Arial; margin: 40px"><div style="display:flex; gap: 60px"><div style="width: 30%">${side}</div><div style="flex:1">${GOOD.split('\n').map((l) => `<div>${l}</div>`).join('')}</div></div></body></html>`;
await pdfPage.setContent(columns(Array.from({ length: 40 }, (_, i) => `<div>Skill number ${i + 1}</div>`).join('')));
const pdfPath = path.join(outDir, 'two-columns.pdf');
await pdfPage.pdf({ path: pdfPath, format: 'A4' });
await pdfPage.setContent(`<html><body style="font: 11pt Arial; margin: 40px">${GOOD.split('\n').map((l) => `<div>${l}</div>`).join('')}</body></html>`);
const onePath = path.join(outDir, 'one-column.pdf');
await pdfPage.pdf({ path: onePath, format: 'A4' });
await pdfPage.close();

const importPdf = async (file, name) => {
  const add = await page.$$('.job-profile__add');
  for (const b of add) if ((await b.evaluate((el) => el.textContent)).includes('Add a CV')) await b.click();
  await page.waitForSelector('.job-cv-import input[type=file]', { timeout: 10_000 });
  const input = await page.$('.job-cv-import input[type=file]');
  await input.uploadFile(file);
  for (let i = 0; i < 40; i++) {
    const text = await page.$eval('.crm-dialog textarea', (t) => t.value).catch(() => '');
    if (text.length > 200) break;
    await sleep(250);
  }
  const nameBox = await page.$('.crm-dialog input');
  await nameBox.click();
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await nameBox.type(name);
  await page.keyboard.press('Enter');
  await sleep(1200);
};
await importPdf(pdfPath, 'Two columns');
await importPdf(onePath, 'One column');
const facts = await page.evaluate(async (spaceId) => {
  const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
  const crm = await mod('/src/lib/crm/store.ts');
  const space = crm.crmState().spaces.find((s) => s.id === spaceId);
  return Object.fromEntries(space.jobProfile.cvs.map((cv) => [cv.name, cv.file ?? null]));
}, spaceId);
check('an imported PDF keeps what its pages showed', facts['Two columns']?.kind === 'pdf' && facts['Two columns']?.pages >= 1, JSON.stringify(facts['Two columns']));
check('…two columns are seen', facts['Two columns']?.columnPages >= 1, JSON.stringify(facts['Two columns']));
check('…one column is not taken for two', facts['One column']?.columnPages === 0, JSON.stringify(facts['One column']));
const all = await page.$$('.job-cv__check');
await all[2].click();
await page.waitForSelector('.cv-check', { timeout: 10_000 });
const colReport = await page.$eval('.cv-check', (el) => el.textContent);
check('…and the report says to use one column', /side by side in columns/.test(colReport), colReport.slice(0, 300));
check('…and holds it below ready', !/Ready to send/.test(colReport), colReport.slice(0, 40));
await page.keyboard.press('Escape');
await sleep(400);

// ---- An application: the CV against its job ----
await go('#crm/applications/app-csm?tab=cvcheck');
await page.waitForSelector('.cv-check', { timeout: 15_000 });
const appReport = await page.$eval('.cv-check', (el) => el.textContent);
check('the application has a CV check tab against its job', /Checked against this job/.test(appReport) && /The skills the job asks for/.test(appReport), appReport.slice(0, 200));
const options = await page.$eval('.cv-check-pick select', (s) => ({ picked: s.selectedIndex, scores: [...s.options].map((o) => Number(/\((\d+) of 100\)/.exec(o.textContent)?.[1])) })).catch(() => ({ picked: -1, scores: [] }));
check('…starting on the CV that reads best for it', options.picked >= 0 && options.scores[options.picked] === Math.max(...options.scores), JSON.stringify(options));
check('…naming the posting’s words it lacks', /expansion/.test(appReport));
await shot('application-dark');
const chip = await page.$$('.cv-check__chips .job-chip');
let added = '';
for (const b of chip) {
  const t = (await b.evaluate((el) => el.textContent)).trim();
  if (t.includes('HubSpot')) {
    await b.click();
    added = t;
  }
}
await sleep(800);
const skills = await page.evaluate(async (spaceId) => {
  const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
  const crm = await mod('/src/lib/crm/store.ts');
  return crm.crmState().spaces.find((s) => s.id === spaceId).jobProfile.skills;
}, spaceId);
check('a missing skill can be added to the profile', added && skills.includes('HubSpot'), skills.join(', '));
const chipsAfter = await page.$$eval('.cv-check__chips .job-chip', (els) => els.map((e) => e.textContent.trim()));
check('…and isn’t offered again', !chipsAfter.some((t) => t.includes('HubSpot')), chipsAfter.join(', '));

// The Career coach is told what the check found when tailoring.
const payload = await page.evaluate(async (spaceId) => {
  const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
  const crm = await mod('/src/lib/crm/store.ts');
  const coach = await mod('/src/lib/jobs/careerCoach.ts');
  const jobs = await mod('/src/lib/jobs/jobSearch.ts');
  const space = crm.crmState().spaces.find((s) => s.id === spaceId);
  const app = crm.crmState().records.find((r) => r.id === 'app-csm');
  const profile = jobs.jobProfileOf(space);
  const tailor = coach.buildPayload('tailor-cv', app, 'Northwind', profile, profile.cvs.slice(0, 1));
  const evaluate = coach.buildPayload('evaluate', app, 'Northwind', profile, profile.cvs.slice(0, 1));
  return { tailor: tailor.cvChecks, evaluate: evaluate.cvChecks ?? null };
}, spaceId);
check('tailoring tells the coach the score and what to fix', payload.tailor?.[0]?.cvId === 'cv-good' && typeof payload.tailor[0].score === 'number' && Array.isArray(payload.tailor[0].toFix), JSON.stringify(payload.tailor));
check('…other requests don’t carry it', payload.evaluate === null);

// ---- Light look ----
await page.evaluate(() => {
  localStorage.setItem('liferos.theme', 'light');
  document.documentElement.classList.remove('dark');
  document.documentElement.dataset.theme = 'light';
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.app-toolbar', { timeout: 120_000 });
await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'workspace' })));
await sleep(2000);
await go('#crm/applications/app-csm?tab=cvcheck');
await page.waitForSelector('.cv-check', { timeout: 15_000 });
await shot('application-light');

// ---- Discover: your CV for an opened job (needs freehire) ----
await go('#crm/discover');
const row = await page.waitForSelector('.job-row', { timeout: 30_000 }).catch(() => null);
if (!row) {
  console.log('  (Discover skipped: no jobs came back from freehire)');
} else {
  await row.click();
  const brief = await page.waitForSelector('.cv-check-brief', { timeout: 30_000 }).catch(() => null);
  check('an opened job says how your CV reads for it', Boolean(brief));
  if (brief) {
    await page.evaluate(() => document.querySelector('.cv-check-brief')?.scrollIntoView({ block: 'center' }));
    await shot('discover-light');
  }
}

// ---- A small laptop: the report fits, and the tabs stay on one line ----
await page.setViewport({ width: 1100, height: 900, deviceScaleFactor: 1 });
await go('#crm/applications/app-csm?tab=cvcheck');
await page.waitForSelector('.cv-check', { timeout: 15_000 });
const overflow = await page.$eval('.cv-check', (el) => el.scrollWidth > el.clientWidth + 2);
check('the report fits a small laptop’s window', !overflow);
const tabHeights = await page.$$eval('.crm-tabs__tab', (els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().height)))]);
check('…and every tab name stays on one line', tabHeights.length === 1, tabHeights.join(', '));
await shot('application-small');

check('no errors on the page', errors.length === 0, errors.slice(0, 4).join(' | '));
await browser.close();
finish();
