// The Career coach's changes to a CV, one by one, in Chrome: asking to tailor
// with a level, the coach's tailoring as a list of changes on the application (a number to fill in, keep, refuse,
// keep every one that's ready), saved as a new CV that becomes the one for the job, the original untouched; better
// points kept in the CV itself; a translation checked and kept as a new CV; and a resignation letter by the coach.
// The coach's answers are fed in as The Business would deliver them (its own tests cover The Business).
// Needs a LiferOS dev server (LIFEROS_TEST_ORIGIN, e.g. a UI-only one on 5178). Screenshots: tests/.out/jobs-cv-review.
// Run: npm run test:jobs:review
import path from 'node:path';
import fs from 'node:fs';
import { TEST_PERSON as ME, ORIGIN, check as checkThat, finish, needs, outDir as makeOut, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const check = (name, ok, detail = '') => checkThat(Boolean(ok), name, detail);
const puppeteer = loadPuppeteer();
const outDir = makeOut('jobs-cv-review');
await needs({ liferos: true });

const CV = `Alex Example
Customer success manager
alex@example.com · +46 70 123 45 67

Summary
Customer success manager in B2B software.

Experience
Head of customer success, Northwind Software
Mar 2021 – present
• Responsible for the Nordic accounts
• Built the onboarding programme
• Organised the summer party

Education
BSc Business Administration, Stockholm University, 2013 – 2016

Skills
Salesforce, Gainsight, SQL`;

const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 90_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('jobs-cv-review'), { recursive: true, force: true }), profileDir('jobs-cv-review')),
  args: ['--no-first-run', '--no-default-browser-check'],
});
const page = (await browser.pages())[0] ?? (await browser.newPage());
await page.setViewport({ width: 1500, height: 1100, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error' && !/Failed to load resource|404|net::ERR|Supabase|realtime|career coach|Business/i.test(m.text())) errors.push(m.text());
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

const seeded = await inPage(
  `const jobs = await mod('/src/lib/jobs/jobSearch.ts');
   const split = await mod('/src/lib/jobs/cvSplit.ts');
   const parts = await mod('/src/lib/jobs/resume.ts');
   const space = crm.createSpace(arg.me, 'Job search', '💼', 'jobs');
   crm.setActiveSpaceId(arg.me, space.id);
   const resume = split.splitCv(arg.CV).resume;
   crm.updateJobSearch(arg.me, space.id, {
     jobProfile: { ...jobs.jobProfileOf(space), cvs: [{ id: 'cv-1', name: 'Main CV', text: parts.resumeText(resume), resume, updatedAt: new Date().toISOString() }] },
     jobSearch: { ...jobs.jobSearchOf(space), coach: { enabled: true, companyId: 'company-test', agentId: 'agent-test', cvId: 'cv-1' } },
   });
   crm.createRecord(arg.me, { id: 'app-1', type: 'application', spaceId: space.id, title: 'Head of customer success', companyName: 'Fabrikam', status: 'saved', contactIds: [], ownerId: arg.me, assignedTo: [arg.me], sharedWith: [], custom: {}, description: 'Lead customer success: onboarding, Gainsight, the Nordic accounts.', skills: ['Gainsight', 'Salesforce'] });
   return { spaceId: space.id, jobId: resume.work[0].id };`,
  { me: ME, CV },
);
const { spaceId, jobId } = seeded;
const state = () => inPage(`const s = crm.crmState(); const sp = s.spaces.find((x) => x.id === arg); return { cvs: sp.jobProfile.cvs, letters: sp.jobProfile.letters ?? [], reviews: sp.jobSearch?.cvReviews ?? [], app: s.records.find((r) => r.id === 'app-1') };`, spaceId);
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
const answer = (kind, body) => `\`\`\`liferos-result\n${JSON.stringify({ kind, summary: 'Done.', ...body })}\n\`\`\``;

// ---- Asking to tailor, with a level ----
await go('#crm/applications/app-1?tab=coach');
await page.waitForSelector('.job-coach__asks', { timeout: 15_000 });
for (const li of await page.$$('.job-coach__asks li')) if ((await li.evaluate((e) => e.textContent)).includes('Tailor my CV')) await (await li.$('button')).click();
await page.waitForSelector('.job-levels', { timeout: 5000 });
const dialog = await page.$eval('.crm-dialog', (e) => e.textContent);
check('tailoring asks how freely, three levels', /Close to your words/.test(dialog) && /Balanced/.test(dialog) && /Bold/.test(dialog) && /never adds anything your CV doesn’t show/.test(dialog));
check('…and says the CV goes in parts, so changes come one by one', /Your CV in parts/.test(dialog));
await shot('ask-tailor-dark');
await page.keyboard.press('Escape');
await sleep(400);

// ---- The coach's tailoring, as changes ----
await inPage(
  `const coach = await mod('/src/lib/jobs/careerCoach.ts');
   crm.updateRecord(arg.me, 'app-1', { coach: [{ id: 'q-tailor', kind: 'tailor-cv', level: 'bold', issueId: 'i1', status: 'sent', sentAt: new Date().toISOString() }] }, {});
   const a = coach.parseCoachAnswer(arg.text);
   crm.applyCoachAnswer(arg.me, 'app-1', 'q-tailor', a, undefined, {});`,
  {
    me: ME,
    text: answer('tailor-cv', {
      review: {
        cvId: 'cv-1',
        changes: [
          { field: 'label', after: 'Head of customer success', why: 'The job is a head role.' },
          { field: 'summary', after: 'Customer success leader in B2B software.', why: 'In the posting’s words.' },
          { field: 'point', section: 'work', entryId: jobId, index: 0, after: 'Grew the Nordic accounts from [how many] to [how many]', why: 'A result reads better than a duty.', needs: 'How many Nordic accounts did you start and end with?' },
          { field: 'drop-point', section: 'work', entryId: jobId, index: 2, why: 'Not about this job.' },
          { field: 'skills-order', after: ['Gainsight', 'Salesforce'], why: 'The job asks for Gainsight first.' },
        ],
        consider: { forLetter: ['Say how you built onboarding.'], toCheck: [], skillsToBuild: [], heldBack: ['They want churn analysis; your CV doesn’t show it.'] },
      },
    }),
  },
);
await go('#crm/applications/app-1?tab=cvcheck');
await page.waitForSelector('[aria-label="Tailored for this job"]', { timeout: 15_000 });
const line = await page.$eval('[aria-label="Tailored for this job"]', (e) => e.textContent);
check('the application shows the coach’s changes waiting', /5 changes to “Main CV” \(bold\)/.test(line), line);
await clickText('[aria-label="Tailored for this job"] button', 'Check them');
await page.waitForSelector('.cv-changes', { timeout: 10_000 });
check('each change says where, what it says now, what it would say, and why', (await page.$$('.cv-change')).length === 5 && /Head of customer success, Northwind Software · point 1/.test(await page.$eval('.cv-changes', (e) => e.textContent)));
const waiting = (await page.$$('.cv-change'))[2];
check('a point whose number only you know asks for it, and can’t be kept yet', /How many Nordic accounts/.test(await waiting.evaluate((e) => e.textContent)) && (await waiting.$eval('.cv-change__btn', (b) => b.disabled)));
check('…what it held back is said', /Held back: your CV doesn’t show these/.test(await page.$eval('.cv-review', (e) => e.textContent)));
await shot('review-dark');
const box = await waiting.$('textarea');
await box.click();
await page.keyboard.down('Control');
await page.keyboard.press('KeyA');
await page.keyboard.up('Control');
await box.type('Grew the Nordic accounts from 12 to 30');
await sleep(200);
// Refuse the summary, keep every other one that's ready.
await (await (await page.$$('.cv-change'))[1].$('button[data-refuse]')).click();
await clickText('.cv-review__all button', 'Keep every one that’s ready');
await sleep(400);
const kept = await page.$$eval('.cv-change', (els) => els.map((e) => e.dataset.status));
check('keep and refuse one by one', kept.join() === 'kept,refused,kept,kept,kept', kept.join());
const scores = await page.$eval('.cv-review__scores', (e) => e.textContent);
check('the CV check shows now and with what’s kept', /CV check for this job/.test(scores) && /with the 4 changes kept/.test(scores), scores);
await clickText('.crm-dialog button', 'Save as a new CV');
await sleep(1200);
let s = await state();
const made = s.cvs.find((c) => c.from === 'cv-1');
const original = s.cvs.find((c) => c.id === 'cv-1');
check('saved as a new CV made from the original', made && made.resume.basics.label === 'Head of customer success' && made.resume.work[0].highlights.join('|') === 'Grew the Nordic accounts from 12 to 30|Built the onboarding programme' && made.resume.skills[0].name === 'Gainsight', JSON.stringify(made?.resume?.work?.[0]?.highlights));
check('…the original untouched', original.resume.work[0].highlights.length === 3 && original.resume.basics.label === 'Customer success manager');
check('…and it becomes the CV for this job', s.app.cvId === made?.id);
check('…the review marked saved', s.reviews.find((r) => r.kind === 'tailor')?.done?.cvId === made?.id);
check('the tab says where it went', /Saved .* as “Main CV for Head of customer success”, the CV for this job/.test(await page.$eval('[aria-label="Tailored for this job"]', (e) => e.textContent)));

// ---- Better points, kept in the CV itself ----
await go('#crm/cvs');
await page.waitForSelector('.job-cv-item', { timeout: 15_000 });
await page.click('button[aria-label="More for Main CV"]');
await page.waitForSelector('[role="menuitem"]');
const items = await page.$$eval('[role="menuitem"]', (els) => els.map((e) => e.textContent));
check('with the coach on, a CV in parts can get better points and a translation', items.some((t) => t.includes('Better points')) && items.some((t) => t.includes('Translate it')), items.join(' | '));
await clickText('[role="menuitem"]', 'Translate it');
await page.waitForSelector('.crm-dialog select', { timeout: 5000 });
check('translating asks into which language, and says what it sends', /Into/.test(await page.$eval('.crm-dialog', (e) => e.textContent)) && /“Main CV”, with its parts/.test(await page.$eval('.crm-dialog', (e) => e.textContent)));
await page.keyboard.press('Escape');
await sleep(400);
await inPage(
  `const coach = await mod('/src/lib/jobs/careerCoach.ts');
   const jobs = await mod('/src/lib/jobs/jobSearch.ts');
   const space = crm.crmState().spaces.find((x) => x.id === arg.spaceId);
   crm.updateJobSearch(arg.me, space.id, { jobSearch: { ...jobs.jobSearchOf(space), coachRequests: [
     { id: 'q-points', kind: 'improve-points', issueId: 'i2', status: 'sent', sentAt: new Date().toISOString(), cvId: 'cv-1' },
     { id: 'q-sv', kind: 'translate-cv', issueId: 'i3', status: 'sent', sentAt: new Date().toISOString(), cvId: 'cv-1', language: 'sv' },
     { id: 'q-resign', kind: 'resignation-letter', issueId: 'i4', status: 'sent', sentAt: new Date().toISOString(), cvId: 'cv-1' },
   ] } });
   jobs.applyProfileCoachAnswer(arg.me, space.id, 'q-points', coach.parseCoachAnswer(arg.points));
   jobs.applyProfileCoachAnswer(arg.me, space.id, 'q-sv', coach.parseCoachAnswer(arg.sv));
   jobs.applyProfileCoachAnswer(arg.me, space.id, 'q-resign', coach.parseCoachAnswer(arg.resign));`,
  {
    me: ME,
    spaceId,
    points: answer('improve-points', { review: { cvId: 'cv-1', changes: [{ field: 'point', section: 'work', entryId: jobId, index: 1, after: 'Built the onboarding programme every new customer starts with', why: 'Says what it was for.' }] } }),
    sv: answer('translate-cv', { resume: { basics: { name: 'Alex Example', label: 'Kundansvarig' }, work: [{ name: 'Northwind Software', position: 'Chef för kundframgång', startDate: '2021-03', highlights: ['Byggde introduktionsprogrammet'] }] } }),
    resign: answer('resignation-letter', { documents: [{ title: 'Resignation letter', markdown: 'I am writing to resign from my position.\n\nMy last day will be **[date]**.' }] }),
  },
);
await sleep(800);
const rows = await page.$$eval('.job-cv__split', (els) => els.map((e) => e.textContent));
check('the CV’s row shows the better points and the translation waiting', rows.some((t) => /suggested 1 better point/.test(t)) && rows.some((t) => /translated it into Swedish/.test(t)), rows.join(' | '));
await clickText('.job-cv__split button', 'Check them');
await page.waitForSelector('.cv-changes', { timeout: 10_000 });
await clickText('.cv-review__all button', 'Keep every one that’s ready');
await clickText('.cv-review__replace', 'itself');
await sleep(300);
await clickText('.crm-dialog button', 'Change it');
await sleep(1200);
s = await state();
check('better points can change the CV itself', s.cvs.find((c) => c.id === 'cv-1').resume.work[0].highlights[1] === 'Built the onboarding programme every new customer starts with');

await clickText('.job-cv__split button', 'Check it');
await page.waitForSelector('.cv-editor', { timeout: 10_000 });
check('a translation opens to check, as a new CV', /translated “Main CV” into Swedish/.test(await page.$eval('.cv-editor__notice', (e) => e.textContent)));
await shot('translation-dark');
await clickText('.crm-dialog button', 'Save CV');
await sleep(1200);
s = await state();
const sv = s.cvs.find((c) => c.name === 'Main CV (Swedish)');
check('…kept in Swedish, made from the original', sv && sv.from === 'cv-1' && sv.resume.language === 'sv' && sv.text.includes('Erfarenhet'), sv?.text?.slice(0, 120));
check('…and the review is done', s.reviews.filter((r) => !r.done).length === 0, JSON.stringify(s.reviews.map((r) => [r.kind, Boolean(r.done)])));
check('the coach’s resignation letter joins the letters, as plain text', s.letters.some((l) => l.kind === 'resignation' && l.name.startsWith('Resignation letter by the Career coach') && l.body.includes('My last day will be [date].')));

// ---- The Profile points to the CVs page ----
await go('#crm/profile');
await page.waitForSelector('.job-profile', { timeout: 15_000 });
check('the Profile points to CVs & letters', await clickText('.job-profile__add', 'Open CVs & letters'));
await sleep(800);
check('…which opens it', (await page.evaluate(() => location.hash)) === '#crm/cvs' && (await page.$$('.cv-card')).length >= 2);
await shot('cvs-page-dark');

// ---- Light ----
await page.evaluate(() => localStorage.setItem('liferos.theme', 'light'));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.app-toolbar', { timeout: 120_000 });
await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'workspace' })));
await sleep(2000);
await go('#crm/applications/app-1?tab=cvcheck');
await page.waitForSelector('.job-docs', { timeout: 15_000 });
await shot('application-light');
await go('#crm/cvs');
await page.waitForSelector('.cv-card', { timeout: 15_000 });
await shot('cvs-page-light');

check('no errors on the page', errors.length === 0, errors.slice(0, 4).join(' | '));
await browser.close();
finish();
