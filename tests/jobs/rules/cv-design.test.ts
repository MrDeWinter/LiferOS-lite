// CVs and letters as files: LiferOS's own templates (cvDesign.ts), Word files (cvFiles.ts), and the copy
// of what an application was sent with (sent.ts).
import assert from 'node:assert/strict';
import mammoth from 'mammoth';
import { CV_TEMPLATES, cvHtml, designOf, letterHtml, letterText, paperFor, resignationStart } from 'LIB/jobs/cvDesign';
import { cvDocx, letterDocx } from 'LIB/jobs/cvFiles';
import { cvForApplication, sentCopy } from 'LIB/jobs/sent';
import { splitCv } from 'LIB/jobs/cvSplit';
import { checkCv } from 'LIB/jobs/cvCheck';

const CV = `Alex Example
Customer success manager
alex@example.com · +46 70 123 45 67 · Stockholm, Sweden · linkedin.com/in/alex-example

Summary
Customer success manager <b>nine</b> years in B2B software & SaaS.

Experience
Head of customer success, Northwind Software
Mar 2021 – present
• Grew net revenue retention from 98% to 114% across 140 accounts
• Cut time to first value from 6 weeks to 3

Education
BSc Business Administration, Stockholm University, 2013 – 2016

Skills
CRM: Salesforce, Gainsight
Negotiation, SQL

Languages
Swedish (native), English (fluent)`;
const { resume } = splitCv(CV);
const PHOTO = 'data:image/webp;base64,UklGRhIAAABXRUJQVlA4TAYAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

// ---- Designs ----
{
  assert.equal(CV_TEMPLATES.filter((t) => t.machineSafe).length, 3, 'three one-column looks');
  assert.equal(CV_TEMPLATES.find((t) => t.id === 'sidebar')?.machineSafe, false, 'the sidebar says it is for people');
  const d = designOf(undefined, 'us');
  assert.deepEqual([d.template, d.paper, d.photo, d.size], ['classic', 'letter', false, 'normal'], 'letter paper in the US');
  assert.equal(designOf(undefined, 'se').paper, 'a4');
  assert.equal(paperFor(''), 'a4');
  assert.equal(designOf({ template: 'executive', accent: 'red' }).accent, CV_TEMPLATES.find((t) => t.id === 'executive')!.accent, 'only a real colour is taken');
}

// ---- The page: everything the CV says, escaped, in reading order ----
{
  for (const t of CV_TEMPLATES) {
    const html = cvHtml(resume, designOf({ template: t.id }), { photo: PHOTO });
    assert.ok(html.startsWith('<!DOCTYPE html>'), t.id);
    assert.ok(!/<script/i.test(html), `${t.id}: no scripts`);
    assert.ok(html.includes('&lt;b&gt;nine&lt;/b&gt;') && html.includes('B2B software &amp; SaaS'), `${t.id}: what the CV says is escaped`);
    for (const words of ['Alex Example', 'Head of customer success', 'Northwind Software', 'Mar 2021 – present', 'Stockholm University', 'Salesforce · Gainsight', 'Swedish (native)']) assert.ok(html.includes(words), `${t.id}: ${words}`);
    assert.ok(html.includes(`body class="t-${t.id}"`));
    assert.ok(!html.includes(PHOTO), `${t.id}: no photo unless asked`);
    assert.ok(/api\.fontshare\.com\/v2\/css/.test(html), `${t.id}: its fonts`);
  }
  const withPhoto = cvHtml(resume, designOf({ template: 'classic', photo: true }), { photo: PHOTO });
  assert.ok(withPhoto.includes(PHOTO), 'the photo when asked');
  assert.ok(!cvHtml(resume, designOf({ photo: true }), { photo: 'https://tracker.example/p.png' }).includes('tracker.example'), 'never a photo to fetch from elsewhere');
  const exec = cvHtml(resume, designOf({ template: 'executive' }));
  assert.ok(exec.includes('<b>98%</b>') && exec.includes('<b>140</b>'), 'Executive makes the numbers stand out');
  const side = cvHtml(resume, designOf({ template: 'sidebar' }));
  assert.ok(side.indexOf('Salesforce') < side.indexOf('Northwind Software'), 'the sidebar holds skills beside the jobs');
  const tech = cvHtml(resume, designOf({ template: 'tech' }));
  assert.ok(tech.indexOf('data-section="skills"') < tech.indexOf('data-section="work"'), 'Plain tech puts skills near the top');
  const sys = cvHtml(resume, designOf({ fonts: 'system' }));
  assert.ok(!sys.includes('fontshare'), 'the computer’s own fonts load nothing');
  const mailto = cvHtml(resume, designOf(undefined));
  assert.ok(mailto.includes('href="mailto:alex@example.com"') && mailto.includes('href="https://linkedin.com/in/alex-example"'));
  // Hidden sections stay out.
  assert.ok(!cvHtml({ ...resume, hidden: ['languages'] }, designOf(undefined)).includes('Swedish (native)'));
}

// ---- Letters in the CV's look ----
{
  const letter = { kind: 'cover' as const, to: 'Fabrikam\nOslo', subject: 'Customer success manager', greeting: 'Dear hiring manager,', body: 'First paragraph <here>.\n\nSecond paragraph.', closing: 'Kind regards,', date: '2026-11-21', updatedAt: '' };
  const html = letterHtml(letter, resume, designOf({ template: 'sidebar' }));
  assert.ok(html.includes('body class="t-classic"'), 'letters are one column, even from the sidebar look');
  assert.ok(html.includes('21 November 2026') && html.includes('First paragraph &lt;here&gt;.') && html.includes('Kind regards,<br>Alex Example'));
  const text = letterText(letter, resume);
  assert.ok(text.startsWith('21 November 2026\n\nFabrikam\nOslo\n\nCustomer success manager\n\nDear hiring manager,'), text);
  assert.ok(text.endsWith('Kind regards,\nAlex Example'));
  assert.ok(resignationStart('en', 'Head of sales', 'Northwind').includes('as Head of sales at Northwind'));
  assert.ok(resignationStart('sv').startsWith('Jag skriver'));
}

// ---- Word files: real text, the CV's parts in order ----
{
  for (const t of ['classic', 'executive', 'tech', 'sidebar'] as const) {
    const blob = await cvDocx(resume, designOf({ template: t }));
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(await blob.arrayBuffer()) });
    for (const words of ['Alex Example', 'Head of customer success', 'Northwind Software', 'Grew net revenue retention from 98% to 114% across 140 accounts', 'Stockholm University', 'Salesforce · Gainsight']) assert.ok(value.includes(words), `${t} docx: ${words}`);
    assert.ok(value.indexOf('Northwind Software') < value.indexOf('Stockholm University'), `${t}: in order`);
    // Read back, the Word file's text reads as well as the CV it came from.
    if (t === 'classic') assert.ok(checkCv({ text: value }).roles === 1, value.slice(0, 300));
  }
  const letter = await letterDocx({ kind: 'resignation', body: 'I am leaving.\n\nThank you.', closing: 'Kind regards,', updatedAt: '' }, resume, designOf(undefined));
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(await letter.arrayBuffer()) });
  assert.ok(value.includes('I am leaving.') && value.includes('Thank you.') && value.includes('Kind regards,'), value);
}

// ---- What was sent ----
{
  const cvs = [
    { id: 'a', name: 'General', text: 'General CV\nSales\nlots of words', updatedAt: '', main: true },
    { id: 'b', name: 'Customer success', text: CV, resume, design: designOf({ template: 'executive' }), updatedAt: '' },
  ];
  const app = { id: 'app', type: 'application', title: 'Customer success manager', skills: ['Salesforce'], description: 'Customer success, renewals, onboarding, Salesforce.', status: 'saved', contactIds: [] } as never;
  assert.equal(cvForApplication(app, cvs)?.id, 'b', 'the one that reads best for the job');
  assert.equal(cvForApplication({ ...(app as object), cvId: 'a' } as never, cvs)?.id, 'a', 'the one chosen');
  assert.equal(cvForApplication({ ...(app as object), cvToSend: { cvId: 'a', why: '', at: '' } } as never, cvs)?.id, 'a', 'the coach’s pick');
  const sent = sentCopy({ ...(app as object), coverLetter: { kind: 'cover', body: 'Hi', updatedAt: '' } } as never, { cvs }, 'applied', '2026-11-21T10:00:00Z')!;
  assert.deepEqual([sent.at, sent.how, sent.cv?.id, sent.cv?.design?.template, sent.letter?.body], ['2026-11-21T10:00:00Z', 'applied', 'b', 'executive', 'Hi']);
  assert.ok(sent.cv?.resume && sent.cv.text === CV, 'the parts and the text, as they were');
  assert.equal(sentCopy(app, { cvs: [] }, 'applied'), undefined, 'nothing to keep without a CV or a letter');
}

console.log(`${CV_TEMPLATES.length} looks, Word files read back, sent copies kept`);
