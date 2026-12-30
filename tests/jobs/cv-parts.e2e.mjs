// CVs in parts, in Chrome: a text CV split into parts by rules and checked in
// the editor (a heading renamed, a section hidden, one of your own added), saved with its text written from the
// parts; a variant made and made the main CV; the CV downloaded as JSON Resume and imported back; LinkedIn's own
// data download (.zip) imported; and the Career coach's split checked and kept. Light and dark.
// Needs a LiferOS dev server (LIFEROS_TEST_ORIGIN, e.g. a UI-only one on 5178). Screenshots: tests/.out/jobs-cv-parts.
// Run: npm run test:jobs:parts
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { TEST_PERSON as ME, ORIGIN, ROOT, check as checkThat, finish, needs, outDir as makeOut, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const check = (name, ok, detail = '') => checkThat(Boolean(ok), name, detail);
const require = createRequire(path.join(ROOT, 'package.json'));
const JSZip = require('jszip');
const puppeteer = loadPuppeteer();
const outDir = makeOut('jobs-cv-parts');
const downloads = path.join(outDir, 'downloads');
fs.rmSync(downloads, { recursive: true, force: true });
fs.mkdirSync(downloads, { recursive: true });
await needs({ liferos: true });

const CV = `Alex Example
Customer success manager
alex@example.com · +46 70 123 45 67 · Stockholm, Sweden

Summary
Customer success manager with nine years in B2B software, keeping customers growing.

Experience
Head of customer success, Northwind Software
Mar 2021 – present
• Grew net revenue retention from 98% to 114% across 140 accounts
• Built the onboarding programme that cut time to first value from 6 weeks to 3
• Led a team of 8 customer success managers

Customer success manager, Contoso
Jan 2017 – Feb 2021
• Managed 60 mid-market customers worth €6m a year
• Raised renewal rate from 85% to 93%
• Launched quarterly business reviews

Education
BSc Business Administration, Stockholm University, 2013 – 2016

Skills
Salesforce, Gainsight, negotiation, SQL

Languages
Swedish (native), English (fluent)`;

const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 90_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('jobs-cv-parts'), { recursive: true, force: true }), profileDir('jobs-cv-parts')),
  args: ['--no-first-run', '--no-default-browser-check'],
});
const page = (await browser.pages())[0] ?? (await browser.newPage());
await page.setViewport({ width: 1500, height: 1100, deviceScaleFactor: 1 });
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true });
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

const inPage = (fn, arg) =>
  page.evaluate(
    async ({ fn, arg }) => {
      const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
      const crm = await mod('/src/lib/crm/store.ts');
      for (let i = 0; i < 75 && crm.crmState().status !== 'ready'; i++) await new Promise((r) => setTimeout(r, 200));
      // eslint-disable-next-line no-new-func
      return new Function('crm', 'mod', 'arg', `return (async () => { ${fn} })()`)(crm, mod, arg);
    },
    { fn, arg },
  );

const spaceId = await inPage(
  `const jobs = await mod('/src/lib/jobs/jobSearch.ts');
   const space = crm.createSpace(arg.me, 'Job search', '💼', 'jobs');
   crm.setActiveSpaceId(arg.me, space.id);
   crm.updateJobSearch(arg.me, space.id, { jobProfile: { ...jobs.jobProfileOf(space), targetRoles: ['Customer success manager'], cvs: [{ id: 'cv-text', name: 'Customer success CV', text: arg.CV, updatedAt: new Date().toISOString() }] } });
   return space.id;`,
  { me: ME, CV },
);
const cvs = () => inPage(`return crm.crmState().spaces.find((s) => s.id === arg).jobProfile.cvs;`, spaceId);
const searchState = () => inPage(`return crm.crmState().spaces.find((s) => s.id === arg).jobSearch ?? {};`, spaceId);

const go = async (hash) => {
  await page.evaluate((h) => {
    window.history.pushState(null, '', h);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, hash);
  await sleep(1200);
};
/** Clicks the first match with these words; tries again when the page redrew it meanwhile. */
const clickText = async (selector, text) => {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      for (const el of await page.$$(selector)) {
        if ((await el.evaluate((e) => e.textContent ?? '')).trim().includes(text)) {
          await el.click();
          return true;
        }
      }
      return false;
    } catch (e) {
      if (!/detached|not clickable|Execution context/i.test(String(e))) throw e;
      await sleep(300);
    }
  }
  return false;
};
const menu = async (cvName, item) => {
  await page.click(`button[aria-label="More for ${cvName}"]`);
  await page.waitForSelector('[role="menuitem"]', { timeout: 5000 });
  const ok = await clickText('[role="menuitem"]', item);
  await sleep(600);
  return ok;
};
/** The input of a field in the open editor, by its label (the nth one). */
const field = async (label, nth = 0) => {
  const handles = await page.$$('.cv-editor .cv-field');
  const found = [];
  for (const h of handles) if ((await h.evaluate((e) => e.querySelector('.crm-form__label')?.textContent ?? '')).trim() === label) found.push(h);
  return found[nth] ? found[nth].$('input, textarea, select') : null;
};
const typeInto = async (handle, text) => {
  await handle.click();
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await handle.type(text);
};

// ---- A text CV split into parts by rules ----
await go('#crm/cvs');
await page.waitForSelector('.job-cv-item', { timeout: 30_000 });
check('CVs have their own page in the sidebar', (await page.$$eval('.crm-sidebar__nav button, .crm-sidebar__nav a', (els) => els.map((e) => e.textContent.trim()))).some((t) => t.includes('CVs & letters')));
check('a text CV says it’s kept as text', /as text/i.test(await page.$eval('.job-cv__meta', (e) => e.textContent)));
const actions = await page.$$eval('.cv-card__actions button', (els) => els.map((e) => e.textContent.trim()));
check('its main actions are in view, not only in a menu', actions.includes('Edit') && actions.includes('Split into parts') && actions.includes('New variant'), actions.join(' | '));
check('its menu offers splitting it into parts', await menu('Customer success CV', 'Split into parts'));
await page.waitForSelector('.cv-editor', { timeout: 10_000 });
const notice = await page.$eval('.cv-editor__notice', (e) => e.textContent);
check('the editor says it was split by rules, to check', /split your CV by rules/.test(notice), notice);
const titles = await page.$$eval('.cv-editor .cv-entry__label', (els) => els.map((e) => e.textContent));
check('each job is its own part', titles.includes('Head of customer success, Northwind Software') && titles.includes('Customer success manager, Contoso'), titles.join(' | '));
check('the CV check shows as you edit', /CV check/.test(await page.$eval('.cv-editor__score', (e) => e.textContent)));
await shot('editor-dark');

await typeInto(await field('Headline'), 'Head of customer success');
// Rename Experience's heading, hide Languages, add a section of your own.
const headings = await page.$$('.cv-editor .cv-section__title');
for (const h of headings) if ((await h.evaluate((e) => e.getAttribute('aria-label'))) === 'Heading of Experience') await typeInto(h, 'Where I have worked');
for (const s of await page.$$('.cv-editor .cv-section')) {
  const label = await s.evaluate((e) => e.querySelector('.cv-section__title')?.getAttribute('aria-label') ?? '');
  if (label === 'Heading of Languages') await (await s.$('button[aria-label^="Hide the section"]')).click();
}
await clickText('.cv-editor__add .job-chip', 'One of your own');
await sleep(300);
const ownTitle = (await page.$$('.cv-editor .cv-section[data-own] .cv-section__title')).at(-1);
await typeInto(ownTitle, 'Board roles');
const ownLines = (await page.$$('.cv-editor .cv-section[data-own] textarea')).at(-1);
await ownLines.type('Board member, Nordic SaaS Association');
await clickText('.cv-editor ~ * button, .crm-dialog button', 'See it as text');
await sleep(300);
const asText = await page.$eval('.cv-editor__text', (e) => e.textContent);
check('“See it as text” shows what everything reads', asText.includes('Where I have worked') && asText.includes('Board roles') && !asText.includes('Swedish (native)'), asText.slice(0, 300));
await clickText('.crm-dialog button', 'Save CV');
await sleep(1200);
let saved = (await cvs())[0];
check('saved in parts', saved.resume && saved.resume.work.length === 2, JSON.stringify(saved.resume?.work?.map((w) => w.position)));
check('…its text written from the parts', saved.text.includes('Head of customer success\n') && saved.text.includes('Where I have worked') && saved.text.includes('• Board member, Nordic SaaS Association'), saved.text.slice(0, 200));
check('…a hidden section kept but not written', saved.resume.languages.length === 2 && !saved.text.includes('Swedish (native)'));
check('…and the card says so', /in parts/i.test(await page.$eval('.job-cv__meta', (e) => e.textContent)));
check('…with Design & download in view', (await page.$$eval('.cv-card__actions button', (els) => els.map((e) => e.textContent.trim()))).includes('Design & download'));

// ---- A variant, made the main CV ----
check('its menu offers a variant', await menu('Customer success CV', 'New variant'));
await page.waitForSelector('.cv-editor', { timeout: 10_000 });
await typeInto(await field('Name of this CV'), 'Product CV');
await typeInto(await field('What it’s for'), 'Product roles');
await clickText('.crm-dialog button', 'Save CV');
await sleep(1200);
let all = await cvs();
check('the variant is a new CV made from the first', all.length === 2 && all[1].from === 'cv-text' && all[1].purpose === 'Product roles' && all[1].resume, JSON.stringify(all.map((c) => [c.name, c.from, c.purpose])));
check('…and the original stays as it was', all[0].name === 'Customer success CV' && all[0].text === saved.text);
const metas = await page.$$eval('.cv-card', (els) => els.map((e) => e.textContent));
check('the card says what it’s for and what it was made from', /For Product roles · variant of “Customer success CV”/.test(metas[1] ?? ''), metas.join(' | '));
check('the first is the main CV until another is chosen', (await page.$$eval('.job-cv__badge', (els) => els.map((e) => e.closest('.job-cv-item').querySelector('.job-cv__name').textContent))).join() === 'Customer success CVMain');
await menu('Product CV', 'Make it your main CV');
all = await cvs();
check('making it the main CV marks it, and only it', all[1].main === true && !all[0].main);
await shot('profile-dark');

// ---- JSON Resume out and back in ----
await menu('Customer success CV', 'Download as JSON Resume');
let json = null;
for (let i = 0; i < 30 && !json; i++) {
  await sleep(300);
  const f = fs.readdirSync(downloads).find((n) => n.endsWith('.json'));
  if (f) json = JSON.parse(fs.readFileSync(path.join(downloads, f), 'utf8'));
}
check('downloaded as a JSON Resume file', json && json.basics?.name === 'Alex Example' && json.work?.length === 2 && json.meta?.liferos?.own?.[0]?.title === 'Board roles', JSON.stringify(json)?.slice(0, 200));
const importFiles = async (files) => {
  await clickText('.job-profile__add', 'Add a CV');
  await page.waitForSelector('.job-cv-import input[type=file]', { timeout: 10_000 });
  await (await page.$('.job-cv-import input[type=file]')).uploadFile(...files);
  await page.waitForSelector('.cv-editor', { timeout: 15_000 });
};
const jsonPath = path.join(downloads, fs.readdirSync(downloads).find((n) => n.endsWith('.json')));
await importFiles([jsonPath]);
const jsonNotice = await page.$eval('.cv-editor__notice', (e) => e.textContent);
check('a JSON Resume file opens in the editor, in parts', /JSON Resume file/.test(jsonNotice) && (await page.$$('.cv-editor .cv-entry__label')).length >= 3);
await clickText('.crm-dialog button', 'Cancel');
await sleep(500);

// ---- LinkedIn's own data download ----
const zip = new JSZip();
zip.file('Profile.csv', 'First Name,Last Name,Maiden Name,Address,Birth Date,Headline,Summary,Industry,Zip Code,Geo Location,Twitter Handles,Websites,Instant Messengers\nRobin,Linked,,,,Account executive,"Seven years selling SaaS.",Software,,"Oslo, Norway",,,\n');
zip.file('Positions.csv', 'Company Name,Title,Description,Location,Started On,Finished On\nFabrikam,Account executive,"- Closed €2m in new business\n- Opened the Danish market",Oslo,Feb 2020,\nTailspin,Sales development representative,,Oslo,Jan 2018,Jan 2020\n');
zip.file('Education.csv', 'School Name,Start Date,End Date,Notes,Degree Name,Activities\nBI Norwegian Business School,2014,2017,Marketing,Bachelor,\n');
zip.file('Skills.csv', 'Name\nSalesforce\nNegotiation\n');
zip.file('messages.csv', 'FROM,TO,CONTENT\nsomeone,me,never read\n');
const zipPath = path.join(outDir, 'linkedin-data.zip');
fs.writeFileSync(zipPath, await zip.generateAsync({ type: 'nodebuffer' }));
await importFiles([zipPath]);
check('LinkedIn’s .zip opens in the editor, in parts', /From your LinkedIn data/.test(await page.$eval('.cv-editor__notice', (e) => e.textContent)));
const linkedJobs = await page.$$eval('.cv-editor .cv-entry__label', (els) => els.map((e) => e.textContent));
check('…with its jobs, and education', linkedJobs.includes('Account executive, Fabrikam') && linkedJobs.includes('Bachelor Marketing BI Norwegian Business School'), linkedJobs.join(' | '));
await clickText('.crm-dialog button', 'Save CV');
await sleep(1200);
all = await cvs();
const linked = all.find((c) => c.resume?.basics?.name === 'Robin Linked');
check('…and saved, with its points', linked && linked.resume.work[0].highlights.length === 2 && linked.text.includes('• Closed €2m in new business'), JSON.stringify(linked?.resume?.work?.[0]));
check('…never reading its messages', !JSON.stringify(linked).includes('never read'));

// ---- The Career coach's split, checked and kept ----
await inPage(
  `const coach = await mod('/src/lib/jobs/careerCoach.ts');
   const answer = coach.parseCoachAnswer('Done.\\n\\n\`\`\`liferos-result\\n' + JSON.stringify({ kind: 'split-cv', summary: 'Split it.', resume: { basics: { name: 'Alex Example', label: 'Coach headline' }, work: [{ name: 'Northwind Software', position: 'Head of customer success', startDate: '2021-03', highlights: ['Grew retention'] }], own: [{ title: 'Not placed', items: [] }] } }) + '\\n\`\`\`');
   const jobs = await mod('/src/lib/jobs/jobSearch.ts');
   const space = crm.crmState().spaces.find((s) => s.id === arg.spaceId);
   crm.updateJobSearch(arg.me, space.id, { jobSearch: { ...jobs.jobSearchOf(space), coachRequests: [{ id: 'coach-split', kind: 'split-cv', issueId: 'issue-1', status: 'sent', sentAt: new Date().toISOString(), cvId: 'cv-text' }] } });
   jobs.applyProfileCoachAnswer(arg.me, space.id, 'coach-split', answer);
   return Boolean(answer?.resume);`,
  { me: ME, spaceId },
);
await sleep(800);
check('the coach’s split waits on its CV, to check', await page.$eval('.job-cv__split', (e) => /split it into parts/.test(e.textContent)).catch(() => false));
await clickText('.job-cv__split button', 'Check the parts');
await page.waitForSelector('.cv-editor', { timeout: 10_000 });
check('…opened with what to check', /Career coach \(AI\) split your CV/.test(await page.$eval('.cv-editor__notice', (e) => e.textContent)));
check('…showing the coach’s parts', (await (await field('Headline')).evaluate((e) => e.value)) === 'Coach headline');
await clickText('.crm-dialog button', 'Save CV');
await sleep(1200);
check('kept: the CV takes its parts and the waiting split is gone', (await cvs())[0].resume.basics.label === 'Coach headline' && !(await searchState()).cvSplit);

// ---- Light, and a narrower window ----
await page.evaluate(() => {
  localStorage.setItem('liferos.theme', 'light');
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.app-toolbar', { timeout: 120_000 });
await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'workspace' })));
await sleep(2000);
await go('#crm/cvs');
await page.waitForSelector('.job-cv-item', { timeout: 30_000 });
await shot('profile-light');
await page.click('button[aria-label="Edit Robin’s CV"]').catch(async () => {
  const edits = await page.$$('button[aria-label^="Edit "]');
  await edits.at(-1).click();
});
await page.waitForSelector('.cv-editor', { timeout: 10_000 });
await shot('editor-light');
await page.setViewport({ width: 1100, height: 900, deviceScaleFactor: 1 });
await sleep(500);
const overflow = await page.$eval('.cv-editor', (el) => el.scrollWidth > el.clientWidth + 2);
check('the editor fits a small laptop’s window', !overflow);
await shot('editor-small');

check('no errors on the page', errors.length === 0, errors.slice(0, 4).join(' | '));
await browser.close();
finish();
