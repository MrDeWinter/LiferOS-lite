// CVs and letters as files, in Chrome: designing a CV in parts (look, colour,
// photo) with its live preview, downloading it as Word and as a PDF (through a stand-in for the desktop app's
// direct PDF, which tests/desktop/app.e2e.mjs checks for real), a cover letter on an application, what was sent kept
// when it's marked Applied (and not changed by later edits), a cover letter from the Career coach, and a
// resignation letter. Light and dark. Needs a LiferOS dev server (LIFEROS_TEST_ORIGIN, e.g. a UI-only one on 5178).
// Screenshots: tests/.out/jobs-cv-files. Run: npm run test:jobs:files
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { TEST_PERSON as ME, ORIGIN, ROOT, check as checkThat, finish, needs, outDir as makeOut, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const check = (name, ok, detail = '') => checkThat(Boolean(ok), name, detail);
const require = createRequire(path.join(ROOT, 'package.json'));
const mammoth = require('mammoth');
const puppeteer = loadPuppeteer();
const outDir = makeOut('jobs-cv-files');
const downloads = path.join(outDir, 'downloads');
fs.rmSync(downloads, { recursive: true, force: true });
fs.mkdirSync(downloads, { recursive: true });
await needs({ liferos: true });

const CV = `Alex Example
Customer success manager
alex@example.com · +46 70 123 45 67 · Stockholm, Sweden

Summary
Customer success manager with nine years in B2B software.

Experience
Head of customer success, Northwind Software
Mar 2021 – present
• Grew net revenue retention from 98% to 114% across 140 accounts
• Led a team of 8 customer success managers

Education
BSc Business Administration, Stockholm University, 2013 – 2016

Skills
Salesforce, Gainsight, negotiation`;
// A tiny real picture, as a profile photo is kept.
const PHOTO = 'data:image/webp;base64,UklGRhIAAABXRUJQVlA4TAYAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 90_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('jobs-cv-files'), { recursive: true, force: true }), profileDir('jobs-cv-files')),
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
await page.evaluate(
  ({ me, photo }) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', picture: photo, setUp: true }], activeId: me }));
    localStorage.setItem('liferos.theme', 'dark');
    localStorage.setItem('liferos.workspace.page', 'crm');
    localStorage.setItem('liferos.crm.lastRoute', '#crm/cvs');
  },
  { me: ME, photo: PHOTO },
);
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
   const split = await mod('/src/lib/jobs/cvSplit.ts');
   const parts = await mod('/src/lib/jobs/resume.ts');
   const space = crm.createSpace(arg.me, 'Job search', '💼', 'jobs');
   crm.setActiveSpaceId(arg.me, space.id);
   const resume = split.splitCv(arg.CV).resume;
   crm.updateJobSearch(arg.me, space.id, { jobProfile: { ...jobs.jobProfileOf(space), cvs: [{ id: 'cv-1', name: 'Customer success CV', text: parts.resumeText(resume), resume, updatedAt: new Date().toISOString() }] } });
   for (const [id, title] of [['app-1', 'Customer success manager'], ['app-2', 'Account manager']]) crm.createRecord(arg.me, { id, type: 'application', spaceId: space.id, title, companyName: 'Fabrikam', status: 'saved', contactIds: [], ownerId: arg.me, assignedTo: [arg.me], sharedWith: [], custom: {}, description: 'Customer success, renewals, Salesforce.', skills: ['Salesforce'] });
   return space.id;`,
  { me: ME, CV },
);
const state = () => inPage(`const s = crm.crmState(); return { cvs: s.spaces.find((x) => x.id === arg).jobProfile.cvs, letters: s.spaces.find((x) => x.id === arg).jobProfile.letters ?? [], apps: s.records.filter((r) => r.type === 'application' && r.spaceId === arg) };`, spaceId);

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
const srcdoc = () => page.$eval('.cv-preview iframe', (f) => f.getAttribute('srcdoc') ?? '');
const newDownload = async (ext, after = 0) => {
  for (let i = 0; i < 40; i++) {
    const files = fs.readdirSync(downloads).filter((n) => n.endsWith(ext) && fs.statSync(path.join(downloads, n)).mtimeMs > after);
    if (files.length) return path.join(downloads, files[0]);
    await sleep(250);
  }
  return null;
};
const docxText = async (file) => (await mammoth.extractRawText({ path: file })).value;

// ---- Designing a CV ----
await go('#crm/cvs');
await page.waitForSelector('.job-cv-item', { timeout: 30_000 });
await page.click('button[aria-label="More for Customer success CV"]');
await page.waitForSelector('[role="menuitem"]');
check('a CV in parts can be designed', await clickText('[role="menuitem"]', 'Design and download'));
await page.waitForSelector('.cv-preview iframe', { timeout: 10_000 });
check('the preview is the page itself, sandboxed', (await page.$eval('.cv-preview iframe', (f) => f.getAttribute('sandbox'))) === '' && (await srcdoc()).includes('t-classic'));
const tags = await page.$$eval('.cv-template', (els) => els.map((e) => e.textContent));
check('each look says who it’s for', tags.filter((t) => t.includes('Safe for programs')).length === 3 && tags.some((t) => t.includes('Sidebar') && t.includes('For people')), tags.join(' | '));
await clickText('.cv-template', 'Sidebar');
await sleep(300);
check('the sidebar look warns where not to use it', /choose a one-column look/.test(await page.$eval('.cv-docs', (e) => e.textContent)));
await clickText('.cv-template', 'Executive');
await page.click('.cv-swatch[aria-label="Teal"]');
await clickText('.cv-design .job-toggle', 'Show my profile photo');
await sleep(400);
const html = await srcdoc();
check('the preview follows the look, the colour and the photo', html.includes('t-executive') && html.includes('--accent:#0f766e') && html.includes(PHOTO));
check('…and says photos are skipped by programs', /Programs that read CVs skip photos/.test(await page.$eval('.cv-design', (e) => e.textContent)));
await shot('designer-dark');

let t0 = Date.now();
await clickText('.cv-downloads button', 'Word');
const word = await newDownload('.docx', t0 - 1000);
const wordText = word ? await docxText(word) : '';
check('Word: a real document with the CV in it', wordText.includes('Alex Example') && wordText.includes('Grew net revenue retention from 98% to 114% across 140 accounts'), wordText.slice(0, 120));

// The desktop app's direct PDF, stood in for: it gets the very page the preview shows.
await page.evaluate(() => {
  window.liferosDesktop = {
    printPdf: async (html, options) => {
      window.__pdf = { html, options };
      return new TextEncoder().encode('%PDF-1.7 stand-in');
    },
  };
});
t0 = Date.now();
await clickText('.cv-downloads button', 'PDF');
const pdf = await newDownload('.pdf', t0 - 1000);
const asked = await page.evaluate(() => window.__pdf);
check('PDF: made from the same page, on its paper', pdf && fs.readFileSync(pdf, 'utf8').startsWith('%PDF') && asked?.html?.includes('t-executive') && asked.options.paper === 'a4', JSON.stringify(asked?.options));
await clickText('.crm-dialog button', 'Done');
await sleep(800);
let s = await state();
check('the design is kept on the CV', s.cvs[0].design?.template === 'executive' && s.cvs[0].design.accent === '#0f766e' && s.cvs[0].design.photo === true, JSON.stringify(s.cvs[0].design));

// ---- An application: its cover letter, and what was sent ----
await go('#crm/applications/app-1?tab=cvcheck');
await page.waitForSelector('.job-docs', { timeout: 15_000 });
check('the tab is CV & letter', (await page.$$eval('.crm-tabs__tab', (els) => els.map((e) => e.textContent))).some((t) => t.startsWith('CV & letter')));
check('it says what will be kept when it’s sent', /When you mark it Applied, LiferOS keeps a copy/.test(await page.$eval('[aria-label="What you sent"]', (e) => e.textContent)));
await clickText('.job-docs button', 'Write a cover letter');
await page.waitForSelector('.cv-letter', { timeout: 10_000 });
const greeting = await page.$eval('.cv-letter input[value]', (e) => e.value).catch(() => '');
const body = (await page.$$('.cv-letter textarea'))[1];
await body.type('I have helped 140 customers grow, and I would like to do the same at Fabrikam.\n\nI could start in March.');
await sleep(400);
const letterPage = await srcdoc();
check('the letter is in the CV’s look, with its header', letterPage.includes('t-executive') && letterPage.includes('Alex Example') && letterPage.includes('do the same at Fabrikam') && letterPage.includes('Fabrikam'), greeting);
await shot('letter-dark');
await clickText('.crm-dialog button', 'Save letter');
await sleep(800);
s = await state();
let app = s.apps.find((a) => a.id === 'app-1');
check('the cover letter is kept on the application', app.coverLetter?.body.includes('I could start in March.') && app.coverLetter.subject === 'Customer success manager' && app.coverLetter.greeting === 'Dear hiring manager,');

await inPage(`crm.updateRecord(arg.me, 'app-1', { status: 'applied' }, {});`, { me: ME });
await sleep(800);
s = await state();
app = s.apps.find((a) => a.id === 'app-1');
check('marking it Applied keeps what it went with', app.sent?.how === 'applied' && app.sent.cv?.id === 'cv-1' && app.sent.cv.design?.template === 'executive' && app.sent.letter?.body.includes('I could start in March.'), JSON.stringify(app.sent?.cv?.design));
// Changing the CV afterwards doesn't change what was sent.
await inPage(
  `const jobs = await mod('/src/lib/jobs/jobSearch.ts');
   const space = crm.crmState().spaces.find((x) => x.id === arg.spaceId);
   const p = jobs.jobProfileOf(space);
   crm.updateJobSearch(arg.me, space.id, { jobProfile: { ...p, cvs: p.cvs.map((c) => ({ ...c, design: { ...c.design, template: 'tech' } })) } });`,
  { me: ME, spaceId },
);
await sleep(600);
app = (await state()).apps.find((a) => a.id === 'app-1');
check('…and a later change to the CV doesn’t change it', app.sent.cv.design.template === 'executive');
await page.waitForSelector('[aria-label="What you sent"] button', { timeout: 10_000 });
check('the tab shows what was sent', /Kept .* when you marked it Applied: your CV “Customer success CV” and the cover letter/.test(await page.$eval('[aria-label="What you sent"]', (e) => e.textContent)));
t0 = Date.now();
const sentButtons = await page.$$('[aria-label="What you sent"] button');
for (const b of sentButtons) if ((await b.evaluate((e) => e.textContent.trim())) === 'Word') {
  await b.click();
  break;
}
const sentWord = await newDownload('.docx', t0 - 1000);
check('…and downloads it as it was', sentWord && (await docxText(sentWord)).includes('Head of customer success'));
await shot('application-dark');

// ---- A cover letter from the Career coach becomes the letter ----
await inPage(
  `const coach = await mod('/src/lib/jobs/careerCoach.ts');
   const rec = crm.crmState().records.find((r) => r.id === 'app-2');
   crm.updateRecord(arg.me, 'app-2', { coach: [{ id: 'q1', kind: 'cover-letter', issueId: 'i1', status: 'sent', sentAt: new Date().toISOString() }] }, {});
   const answer = coach.parseCoachAnswer('\`\`\`liferos-result\\n' + JSON.stringify({ kind: 'cover-letter', summary: 'Wrote it.', documents: [{ title: 'Cover letter', markdown: '# Cover letter\\n\\nI **grew** retention to 114%.\\n\\n- One point\\n\\nKind regards,\\nAlex' }] }) + '\\n\`\`\`');
   crm.applyCoachAnswer(arg.me, 'app-2', 'q1', answer, undefined, {});
   return Boolean(rec);`,
  { me: ME },
);
await sleep(800);
const coachLetter = (await state()).apps.find((a) => a.id === 'app-2').coverLetter;
check('the coach’s cover letter becomes the application’s letter, as plain text', coachLetter?.body.startsWith('I grew retention to 114%.') && coachLetter.body.includes('• One point') && !coachLetter.body.includes('#'), coachLetter?.body);

// ---- A resignation letter ----
await go('#crm/cvs');
await page.waitForSelector('.job-cv-item', { timeout: 15_000 });
await clickText('.job-profile__add', 'Write a resignation letter');
await page.waitForSelector('.cv-letter', { timeout: 10_000 });
const resignation = await page.$$eval('.cv-letter textarea', (els) => els.map((e) => e.value));
check('a resignation letter starts from the job you have now', resignation[0] === 'Northwind Software' && resignation[1].includes('as Head of customer success at Northwind Software'), resignation.join(' | '));
await clickText('.crm-dialog button', 'Save letter');
await sleep(800);
s = await state();
check('…and is kept on the profile', s.letters.length === 1 && s.letters[0].name === 'Resignation letter to Northwind Software' && s.letters[0].kind === 'resignation');
check('…listed under Letters', (await page.$$eval('.job-cv__name', (els) => els.map((e) => e.textContent))).includes('Resignation letter to Northwind Software'));

// ---- Light ----
await page.evaluate(() => localStorage.setItem('liferos.theme', 'light'));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.app-toolbar', { timeout: 120_000 });
await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'workspace' })));
await sleep(2000);
await go('#crm/applications/app-1?tab=cvcheck');
await page.waitForSelector('.job-docs', { timeout: 15_000 });
await shot('application-light');
await clickText('.job-docs button', 'Design and download');
await page.waitForSelector('.cv-preview iframe', { timeout: 10_000 });
await sleep(800);
await shot('designer-light');
await page.setViewport({ width: 1100, height: 900, deviceScaleFactor: 1 });
await sleep(500);
check('the designer fits a small laptop’s window', !(await page.$eval('.cv-docs', (el) => el.scrollWidth > el.clientWidth + 2)));
await shot('designer-small');

check('no errors on the page', errors.length === 0, errors.slice(0, 4).join(' | '));
await browser.close();
finish();
