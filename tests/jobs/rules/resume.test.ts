// A CV in parts (src/lib/jobs/resume.ts), split from text by rules (cvSplit.ts), and LinkedIn's own data (linkedin.ts).
import assert from 'node:assert/strict';
import { cleanResume, dateRange, mainCvOf, resumeText, sectionOrder, shownSections, toJsonResume, withMain, withTextFromParts } from 'LIB/jobs/resume';
import { splitCv, cvLanguage } from 'LIB/jobs/cvSplit';
import { fromLinkedIn, isLinkedInArchive } from 'LIB/jobs/linkedin';
import { checkCv } from 'LIB/jobs/cvCheck';
import { readDate, readRange } from 'LIB/jobs/cvDates';

const GOOD = `Alex Example
Customer success manager
alex@example.com · +46 70 123 45 67 · Stockholm, Sweden · linkedin.com/in/alex-example

Summary
Customer success manager with nine years in B2B software. Renewals, upsells and onboarding that sticks.

Experience
Head of customer success, Northwind Software
Mar 2021 – present
• Grew net revenue retention from 98% to 114% across 140 accounts
• Built the onboarding programme that cut time to first value from 6 weeks to 3
• Led a team of 8 customer success managers

Contoso AB | Customer success manager
Jan 2017 – Feb 2021 · Oslo
• Managed a book of 60 mid-market customers worth €6m a year
• Raised renewal rate from 85% to 93% in
two years

Education
BSc Business Administration, Stockholm University, 2013 – 2016
Upper secondary school, Nacka Gymnasium, 2012

Skills
CRM: Salesforce, Gainsight, HubSpot
Negotiation, onboarding, SQL

Languages
Swedish (native), English (fluent), Norwegian – good

Certifications
Certified Customer Success Manager, SuccessHacker, 2022

BOARD ROLES
• Board member, Nordic SaaS Association
`;

// ---- Dates as CVs write them ----
{
  assert.deepEqual(readRange('Mar 2021 – present'), { start: '2021-03', present: true, text: 'Mar 2021 – present' });
  assert.equal(readRange('03/2019 - 05/2021')?.end, '2021-05');
  assert.equal(readRange('2019–2021')?.start, '2019');
  assert.equal(readRange('januari 2020 – nu')?.present, true);
  assert.equal(readRange('March 2018 - Present (6 years 8 months)')?.start, '2018-03');
  assert.equal(readDate('Mar 2021'), '2021-03');
  assert.equal(readDate('2021-03-15'), '2021-03');
  assert.equal(readDate('2016'), '2016');
  assert.equal(readDate('nonsense'), undefined);
  assert.equal(dateRange('2021-03', undefined, 'en'), 'Mar 2021 – present');
  assert.equal(dateRange('2013', '2016', 'en', false), '2013 – 2016');
  assert.equal(dateRange(undefined, '2016', 'en', false), '2016');
  assert.ok(dateRange('2020-01', undefined, 'sv').endsWith('nu'), dateRange('2020-01', undefined, 'sv'));
}

// ---- Splitting a text CV by rules ----
const { resume, unplaced } = splitCv(GOOD);
{
  const b = resume.basics;
  assert.equal(b.name, 'Alex Example');
  assert.equal(b.label, 'Customer success manager');
  assert.equal(b.email, 'alex@example.com');
  assert.equal(b.phone, '+46 70 123 45 67');
  assert.deepEqual(b.location, { city: 'Stockholm', region: 'Sweden' });
  assert.equal(b.profiles?.[0]?.network, 'LinkedIn');
  assert.ok(b.summary?.startsWith('Customer success manager with nine years'));

  assert.equal(resume.work.length, 2, JSON.stringify(resume.work, null, 1));
  const [w1, w2] = resume.work;
  assert.equal(w1.position, 'Head of customer success');
  assert.equal(w1.name, 'Northwind Software');
  assert.equal(w1.startDate, '2021-03');
  assert.equal(w1.endDate, undefined, 'present: no end');
  assert.equal(w1.highlights.length, 3);
  assert.equal(w2.position, 'Customer success manager', 'the employer written first is put second (AB is a company)');
  assert.equal(w2.name, 'Contoso AB');
  assert.equal(w2.location, 'Oslo');
  assert.equal(w2.endDate, '2021-02');
  assert.equal(w2.highlights[1], 'Raised renewal rate from 85% to 93% in two years', 'a point that wrapped is one point');

  assert.equal(resume.education.length, 2, JSON.stringify(resume.education));
  assert.deepEqual([resume.education[0].studyType, resume.education[0].area, resume.education[0].institution, resume.education[0].startDate, resume.education[0].endDate], ['BSc', 'Business Administration', 'Stockholm University', '2013', '2016']);
  assert.equal(resume.education[1].institution, 'Nacka Gymnasium');
  assert.equal(resume.education[1].endDate, '2012');

  assert.deepEqual(resume.skills[0], { ...resume.skills[0], name: 'CRM', keywords: ['Salesforce', 'Gainsight', 'HubSpot'] });
  assert.deepEqual(resume.skills.slice(1).map((s) => s.name), ['Negotiation', 'onboarding', 'SQL']);
  assert.deepEqual(resume.languages.map((l) => [l.language, l.fluency]), [['Swedish', 'native'], ['English', 'fluent'], ['Norwegian', 'good']]);
  assert.deepEqual([resume.certificates[0].name, resume.certificates[0].issuer, resume.certificates[0].date], ['Certified Customer Success Manager', 'SuccessHacker', '2022']);
  assert.equal(resume.own[0].title, 'Board roles', 'an unknown heading becomes an own section');
  assert.deepEqual(resume.own[0].items, ['Board member, Nordic SaaS Association']);
  assert.equal(unplaced, 0, JSON.stringify(resume.own));
  assert.deepEqual(sectionOrder(resume).slice(0, 7), ['summary', 'work', 'education', 'skills', 'languages', 'certificates', resume.own[0].id], 'the order it was written in');
}

// ---- The text a CV in parts is written as: everything kept, and it reads as well as the original ----
{
  const text = resumeText(resume);
  for (const words of ['Alex Example', 'Head of customer success, Northwind Software', 'Mar 2021 – present', '• Grew net revenue retention', 'BSc Business Administration, Stockholm University', 'CRM: Salesforce, Gainsight, HubSpot', 'Swedish (native)', 'Board roles', '• Board member']) assert.ok(text.includes(words), `${words} in:\n${text}`);
  const original = checkCv({ text: GOOD });
  const written = checkCv({ text });
  assert.ok(written.score >= original.score, `written ${written.score} vs original ${original.score}`);
  assert.equal(written.roles, 2);
  // Split again, it gives the same parts.
  const again = splitCv(text).resume;
  assert.deepEqual(again.work.map((w) => [w.position, w.name, w.startDate, w.endDate, w.highlights.length]), resume.work.map((w) => [w.position, w.name, w.startDate, w.endDate, w.highlights.length]));
  // Hidden sections are kept but not written.
  const hidden = { ...resume, hidden: ['languages'] };
  assert.ok(!resumeText(hidden).includes('Swedish (native)'));
  assert.ok(!shownSections(hidden).includes('languages'));
}

// ---- Nothing is lost: lines the rules can't place are kept under "Not placed" ----
{
  const odd = `Sam Sample\nsam@example.com\n\nExperience\nSomething without dates\nAnother loose line\n\nSkills\nSales`;
  const s = splitCv(odd);
  assert.ok(s.unplaced >= 2, JSON.stringify(s.resume.own));
  assert.equal(s.resume.own.at(-1)?.title, 'Not placed');
  assert.ok(s.resume.own.at(-1)!.items.includes('Something without dates'));
}

// ---- No Experience heading: jobs are still found by their dates ----
{
  const weak = `Sam Sample\nsam@example.com\n\nAbout me\nI like customers.\n\nWhere I've been\nSupport, Fabrikam\n2019 – 2024\nResponsible for customers in the north\nWorked on the CRM`;
  const s = splitCv(weak).resume;
  assert.equal(s.work.length, 1, JSON.stringify(s));
  assert.equal(s.work[0].name, 'Fabrikam');
  assert.equal(s.work[0].highlights.length, 2, 'lines without bullets are its points');
}

// ---- Another language: its headings are known and kept, and it's written in that language ----
{
  const sv = `Kim Exempel\nkim@example.se · 070-123 45 67\n\nProfil\nErfaren projektledare med fokus på bygg och att leverera i tid och för rätt pris.\n\nArbetslivserfarenhet\nProjektledare, Bygg AB\njan 2018 – nu\n• Ledde 14 projekt till ett värde av 120 miljoner kronor\n\nUtbildning\nCivilingenjör Väg- och vatten, KTH, 2012 – 2017`;
  assert.equal(cvLanguage(sv), 'sv');
  const s = splitCv(sv).resume;
  assert.equal(s.language, 'sv');
  assert.equal(s.work[0].position, 'Projektledare');
  assert.equal(s.work[0].endDate, undefined);
  assert.equal(s.education[0].studyType, 'Civilingenjör');
  assert.equal(s.titles?.work, 'Arbetslivserfarenhet', 'the heading the person used');
  assert.equal(s.titles?.education, undefined, 'Utbildning is already the Swedish default');
  const text = resumeText(s);
  assert.ok(text.includes('Arbetslivserfarenhet') && text.includes('Utbildning') && /2018 – nu/.test(text), text);
}

// ---- JSON Resume in and out ----
{
  const json = toJsonResume(resume, '2026-11-21T12:00:00.000Z');
  assert.equal((json.work as unknown[]).length, 2);
  assert.ok(!('id' in (json.work as Record<string, unknown>[])[0]), 'ids stay inside LiferOS');
  const back = cleanResume(JSON.parse(JSON.stringify(json)));
  assert.deepEqual(back.work.map((w) => w.position), resume.work.map((w) => w.position));
  assert.equal(back.own[0].title, 'Board roles', 'own sections travel in meta.liferos');
  assert.deepEqual(back.order?.length, resume.order?.length);
  assert.equal(resumeText(back), resumeText(resume));
}

// ---- Cleaning what claims to be a CV ----
{
  const dirty = cleanResume({
    basics: { name: '  Ada  ', url: 'javascript:alert(1)', email: 42, extra: 'x', profiles: [{ network: 'GitHub', url: 'github.com/ada' }] },
    work: [{ company: 'Acme', position: 'Engineer', startDate: 'Mar 2020', endDate: '2022-05-04', highlights: 'Built it\n- Shipped it' }, { nothing: true }],
    skills: [{ name: 'TS', keywords: 'React, Node' }],
    own: [{ title: 'Talks', items: ['One'] }],
    order: ['work', 'bogus'],
    hidden: ['nope'],
  });
  assert.equal(dirty.basics.name, 'Ada');
  assert.equal(dirty.basics.url, undefined, 'only web addresses');
  assert.equal(dirty.basics.email, '42');
  assert.equal(dirty.basics.profiles?.[0].url, 'https://github.com/ada');
  assert.equal(dirty.work.length, 1);
  assert.deepEqual([dirty.work[0].name, dirty.work[0].startDate, dirty.work[0].endDate], ['Acme', '2020-03', '2022-05']);
  assert.deepEqual(dirty.work[0].highlights, ['Built it', 'Shipped it']);
  assert.deepEqual(dirty.skills[0].keywords, ['React', 'Node']);
  assert.ok(dirty.work[0].id && dirty.own[0].id, 'every entry gets an id');
  assert.deepEqual(dirty.order, ['work']);
  assert.equal(dirty.hidden, undefined);
  assert.ok(!('extra' in dirty.basics));
}

// ---- Main CV and variants ----
{
  const cvs = [{ id: 'a', name: 'A', text: 'x', updatedAt: '' }, { id: 'b', name: 'B', text: 'y', updatedAt: '' }];
  assert.equal(mainCvOf(cvs)?.id, 'a', 'the first, when none is marked');
  const marked = withMain(cvs, 'b');
  assert.equal(mainCvOf(marked)?.id, 'b');
  assert.equal(marked.filter((c) => c.main).length, 1);
  const parts = withTextFromParts({ id: 'c', name: 'C', text: 'old', resume, updatedAt: '' });
  assert.equal(parts.text, resumeText(resume));
}

// ---- LinkedIn's own data download ----
{
  const files = [
    { name: 'Profile.csv', text: 'First Name,Last Name,Maiden Name,Address,Birth Date,Headline,Summary,Industry,Zip Code,Geo Location,Twitter Handles,Websites,Instant Messengers\nAlex,Example,,,,Customer success manager,"Nine years in B2B software.",Software,,"Stockholm, Sweden",,[PORTFOLIO:alex.example.com],\n' },
    { name: 'Basic_LinkedInDataExport/Positions.csv', text: 'Company Name,Title,Description,Location,Started On,Finished On\nNorthwind Software,Head of customer success,"Leads the team.\n- Grew retention to 114%\n- Built onboarding",Stockholm,Mar 2021,\nContoso,Customer success manager,,Oslo,Jan 2017,Feb 2021\n' },
    { name: 'Education.csv', text: 'School Name,Start Date,End Date,Notes,Degree Name,Activities\nStockholm University,2013,2016,Business Administration,BSc,\n' },
    { name: 'Skills.csv', text: 'Name\nSalesforce\nNegotiation\n' },
    { name: 'Languages.csv', text: 'Name,Proficiency\nSwedish,Native or bilingual proficiency\n' },
    { name: 'Email Addresses.csv', text: 'Email Address,Confirmed,Primary,Updated On\nold@example.com,Yes,No,\nalex@example.com,Yes,Yes,\n' },
    { name: 'Certifications.csv', text: 'Notes:\n"This file holds your certifications"\n\nName,Url,Authority,Started On,Finished On,License Number\nCCSM,https://example.com/c,SuccessHacker,Jun 2022,,\n' },
  ];
  assert.ok(isLinkedInArchive(files));
  const r = fromLinkedIn(files);
  assert.equal(r.basics.name, 'Alex Example');
  assert.equal(r.basics.label, 'Customer success manager');
  assert.equal(r.basics.email, 'alex@example.com', 'the primary address');
  assert.equal(r.basics.url, 'https://alex.example.com');
  assert.deepEqual(r.basics.location, { city: 'Stockholm', region: 'Sweden' });
  assert.equal(r.work.length, 2);
  assert.deepEqual([r.work[0].startDate, r.work[0].endDate, r.work[0].summary, r.work[0].highlights], ['2021-03', undefined, 'Leads the team.', ['Grew retention to 114%', 'Built onboarding']]);
  assert.deepEqual([r.education[0].institution, r.education[0].studyType, r.education[0].area], ['Stockholm University', 'BSc', 'Business Administration']);
  assert.deepEqual(r.skills.map((s) => s.name), ['Salesforce', 'Negotiation']);
  assert.equal(r.languages[0].fluency, 'Native or bilingual proficiency');
  assert.deepEqual([r.certificates[0].name, r.certificates[0].issuer, r.certificates[0].date], ['CCSM', 'SuccessHacker', '2022-06'], 'notes above the header are skipped');
  assert.ok(checkCv({ text: resumeText(r) }).roles === 2);
}

console.log(`split ${resume.work.length} jobs, ${resume.education.length} schools, ${resume.skills.length} skills; written CV scores ${checkCv({ text: resumeText(resume) }).score}`);
