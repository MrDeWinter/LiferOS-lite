// The CV check (src/lib/jobs/cvCheck.ts): rules only, every point explained, unknown never counted against a CV.
import assert from 'node:assert/strict';
import { checkCv, bestCvFor, factsStillApply, levelOf } from 'LIB/jobs/cvCheck';

const today = new Date('2026-11-21T12:00:00');

const GOOD = `Alex Example
Customer success manager
alex@example.com · +46 70 123 45 67 · linkedin.com/in/alex-example

Summary
Customer success manager with nine years in B2B software. I keep customers growing: renewals, upsells and onboarding that sticks.

Experience
Head of customer success, Northwind Software
Mar 2021 – present
• Grew net revenue retention from 98% to 114% across 140 accounts
• Built the onboarding programme that cut time to first value from 6 weeks to 3
• Led a team of 8 customer success managers in Stockholm and Oslo
• Introduced health scores in Salesforce, catching 21 at-risk renewals a quarter
• Negotiated 30 renewals worth €4.2m with procurement teams

Customer success manager, Contoso
Jan 2017 – Feb 2021
• Managed a book of 60 mid-market customers worth €6m a year
• Raised renewal rate from 85% to 93% in two years
• Launched quarterly business reviews with every top-20 customer
• Trained 12 new hires on the product and on account planning

Education
BSc Business Administration, Stockholm University, 2013 – 2016

Skills
Salesforce, Gainsight, account management, renewals, onboarding, stakeholder management, SQL, negotiation

Languages
Swedish, English, Norwegian
`;

const WEAK = `Sam Sample
sam@example.com

About me
I am a hard-working team player and results-driven self-starter who is passionate about sales.

Where I've been
Sales, Fabrikam
2019 – 2024
Responsible for customers in the north
Worked on the CRM
Helped with events
`;

const SWEDISH = `Kim Exempel
kim@example.se · 070-123 45 67

Profil
Erfaren projektledare med fokus på bygg och att leverera i tid och för rätt pris, som har arbetat med stora projekt.

Erfarenhet
Projektledare, Bygg AB
2018 – nu
• Ledde 14 projekt till ett värde av 120 miljoner kronor
• Minskade förseningar med 30% genom ny planering och för bättre samarbete med beställare
• Ansvarade för budget och för inköp i alla projekt

Utbildning
Civilingenjör, KTH, 2012 – 2017

Kompetenser
Projektledning, budget, upphandling, AutoCAD och planering för bygg med kvalitet och miljö
`;

// ---- A good CV, no job: high, the job part left out ----
{
  const c = checkCv({ text: GOOD, today });
  assert.equal(c.readable, true);
  assert.equal(c.english, true);
  assert.equal(c.forJob, false);
  assert.equal(c.parts.find((p) => p.id === 'job')!.checked, false, 'no job: its part is left out');
  assert.equal(Math.round(c.parts.reduce((n, p) => n + p.weight, 0)), 100, 'the parts left share the 100');
  assert.equal(c.roles, 2);
  assert.equal(c.points, 9);
  assert.ok(c.checks.find((x) => x.id === 'sections')!.value === 1, 'Experience, Education and Skills found');
  assert.equal(c.checks.find((x) => x.id === 'columns')!.value, null, 'pasted text: layout not checked');
  assert.ok(c.checks.find((x) => x.id === 'numbers')!.value! >= 0.99);
  assert.ok(c.checks.find((x) => x.id === 'doing-words')!.value! >= 0.99, c.checks.find((x) => x.id === 'doing-words')!.reason);
  assert.equal(c.checks.find((x) => x.id === 'points-per-job')!.value, 1);
  assert.ok(c.score >= 75, `a good CV is ready (${c.score})`);
  assert.equal(c.level, 'ready');
  for (const x of c.checks) assert.ok(x.reason.length > 10, `every check says why: ${x.id}`);
}

// ---- A weak CV: duties, empty phrases, a heading nobody knows, no points per job ----
{
  const c = checkCv({ text: WEAK, today });
  assert.ok(c.score < 60, `a weak CV needs work (${c.score})`);
  assert.equal(c.level, 'work');
  const ids = c.toFix.map((x) => x.id);
  assert.ok(ids.includes('sections'), 'its headings are pointed out');
  assert.ok(ids.includes('empty-phrases'));
  assert.ok(c.checks.find((x) => x.id === 'empty-phrases')!.reason.includes('team player'));
  assert.ok(ids.includes('contact'), 'no phone number');
  assert.ok(c.toFix.every((x, i) => i === 0 || c.toFix[i - 1].worth >= x.worth), 'most points first');
}

// ---- Against a job: skills and words named, the missing ones listed ----
{
  const job = {
    title: 'Senior Customer Success Manager',
    skills: ['salesforce', 'gainsight', 'churn-analysis', 'Customer onboarding', 'hubspot'],
    description:
      'We are looking for a customer success manager to own renewals and expansion. You will run onboarding for enterprise customers, reduce churn, and drive expansion revenue. Renewals and expansion are the heart of the role; churn reduction too. Experience with enterprise customers and expansion playbooks, enterprise renewals, churn reporting.',
  };
  const c = checkCv({ text: GOOD, job, today });
  assert.equal(c.forJob, true);
  const skills = c.checks.find((x) => x.id === 'job-skills')!;
  assert.ok(skills.reason.includes('2 of the 5'), skills.reason);
  assert.deepEqual(skills.skills, ['Churn analysis', 'Customer onboarding', 'HubSpot']);
  const words = c.checks.find((x) => x.id === 'job-words')!;
  assert.ok(words.examples!.some((w) => w.includes('expansion')), `missing words: ${words.examples}`);
  assert.ok(words.examples!.every((w) => !['experience', 'team', 'role'].includes(w)), 'generic words never count');
  assert.equal(c.checks.find((x) => x.id === 'job-title')!.value, 1, 'customer success manager is in it');
  const without = checkCv({ text: GOOD, today });
  assert.notEqual(c.score, without.score, 'the job changes the score');
}

// ---- Not English: English-only checks are left out, not failed ----
{
  const c = checkCv({ text: SWEDISH, today });
  assert.equal(c.english, false);
  assert.equal(c.checks.find((x) => x.id === 'doing-words')!.value, null);
  assert.equal(c.checks.find((x) => x.id === 'empty-phrases')!.value, null);
  assert.equal(c.checks.find((x) => x.id === 'sections')!.value, 1, 'Swedish headings are known');
  assert.equal(c.roles, 1, 'nu counts as now');
  assert.ok(c.checks.find((x) => x.id === 'numbers')!.value! > 0.9);
}

// ---- A scan: no text, one thing to fix ----
{
  const c = checkCv({ text: '  \n ', file: { kind: 'pdf', pages: 2, textLength: 3 }, today });
  assert.equal(c.readable, false);
  assert.equal(c.score, 0);
  assert.equal(c.toFix.length, 1);
  assert.ok(c.toFix[0].reason.includes('scan'));
}

// ---- What the file showed: columns and pages count; a rewritten text drops them ----
{
  const cols = checkCv({ text: GOOD, file: { kind: 'pdf', pages: 1, columnPages: 1, textLength: GOOD.length }, today });
  assert.equal(cols.checks.find((x) => x.id === 'columns')!.value, 0);
  assert.ok(cols.toFix.some((x) => x.id === 'columns'));
  assert.ok(cols.score < 75, `columns on every page hold it below ready (${cols.score})`);
  const somePages = checkCv({ text: GOOD, file: { kind: 'pdf', pages: 2, columnPages: 1, textLength: GOOD.length }, today });
  assert.ok(somePages.score >= 75, 'columns on one page of two cost points but don’t hold it back');
  const plain = checkCv({ text: GOOD, file: { kind: 'pdf', pages: 1, columnPages: 0, textLength: GOOD.length }, today });
  assert.ok(plain.score > cols.score);
  assert.equal(factsStillApply({ kind: 'pdf', pages: 1, textLength: 100 }, 'x'.repeat(400)), undefined, 'four times longer: no longer the same file');
  const tables = checkCv({ text: GOOD, file: { kind: 'docx', tables: 2, textLength: GOOD.length }, today });
  assert.equal(tables.checks.find((x) => x.id === 'tables')!.value, 0);
}

// ---- Gaps are told, never counted ----
{
  const gapped = GOOD.replace('Jan 2017 – Feb 2021', 'Jan 2017 – Feb 2019');
  const c = checkCv({ text: gapped, today });
  const gap = c.checks.find((x) => x.id === 'gaps')!;
  assert.ok(gap.reason.includes('between Feb 2019 and Mar 2021'), gap.reason);
  assert.equal(gap.worth, 0);
  assert.equal(c.score, checkCv({ text: GOOD, today }).score);
}

// ---- The best CV for a job, and the levels ----
{
  const best = bestCvFor([{ text: WEAK }, { text: GOOD }], { title: 'Customer success manager' });
  assert.equal(best!.cv.text, GOOD);
  assert.equal(levelOf(75), 'ready');
  assert.equal(levelOf(74), 'close');
  assert.equal(levelOf(59), 'work');
}

console.log(`good ${checkCv({ text: GOOD, today }).score}, weak ${checkCv({ text: WEAK, today }).score}, Swedish ${checkCv({ text: SWEDISH, today }).score}`);
