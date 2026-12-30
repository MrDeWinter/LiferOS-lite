// The Career coach's changes to a CV, one by one (cvReview.ts): checked against the CV, never trusted for what the
// CV says now, skills only reordered, numbers waiting for the person, and kept changes applied in a new CV.
import assert from 'node:assert/strict';
import { applyChanges, changePlace, cleanReview, placeholdersIn, readyToKeep, translationReview, withReview } from 'LIB/jobs/cvReview';
import { splitCv } from 'LIB/jobs/cvSplit';
import { resumeText } from 'LIB/jobs/resume';

const { resume } = splitCv(`Alex Example
Customer success manager
alex@example.com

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
Salesforce, Gainsight, SQL, Negotiation`);
const job = resume.work[0];
const cv = { id: 'cv-1', name: 'Main', text: resumeText(resume), resume, updatedAt: '' };

const raw = {
  cvId: 'cv-1',
  changes: [
    { field: 'label', after: 'Head of customer success', why: 'The job is a head role.' },
    { field: 'summary', after: 'Customer success leader who grows B2B accounts.', why: 'In the posting’s words.' },
    { field: 'point', section: 'work', entryId: job.id, index: 0, before: 'MADE UP BEFORE', after: 'Grew the Nordic accounts from [how many] to [how many]', why: 'A result reads better than a duty.', needs: 'How many Nordic accounts did you start and end with?' },
    { field: 'point', section: 'work', entryId: job.id, index: 1, after: 'Built the onboarding programme that new customers start with', why: 'Says what it was for.' },
    { field: 'drop-point', section: 'work', entryId: job.id, index: 2, why: 'Not about this job.' },
    { field: 'move-point', section: 'work', entryId: job.id, index: 1, to: 0, why: 'Onboarding matters most here.' },
    { field: 'skills-order', after: ['Gainsight', 'Salesforce', 'Python'], why: 'The job asks for Gainsight first.' },
    // Pointing at nothing that's there: left out.
    { field: 'point', section: 'work', entryId: 'work-nope', index: 0, after: 'x', why: '' },
    { field: 'point', section: 'work', entryId: job.id, index: 9, after: 'x', why: '' },
    { field: 'invent-a-job', after: 'CEO at Google', why: '' },
    // The same place twice: the first only.
    { field: 'point', section: 'work', entryId: job.id, index: 1, after: 'Second idea', why: '' },
  ],
  consider: { forLetter: ['Mention onboarding'], toCheck: [], skillsToBuild: ['Churn analysis'], heldBack: ['They want HubSpot; your CV doesn’t show it.'] },
};

const review = cleanReview(raw, cv, 'tailor', 'Seven changes for this job.', { applicationId: 'app-1', level: 'balanced' }, '2026-11-21T10:00:00Z')!;
{
  assert.ok(review, 'a review');
  assert.deepEqual([review.kind, review.cvId, review.applicationId, review.level], ['tailor', 'cv-1', 'app-1', 'balanced']);
  assert.equal(review.changes.length, 7, JSON.stringify(review.changes.map((c) => c.field)));
  const point0 = review.changes.find((c) => c.field === 'point' && c.index === 0)!;
  assert.equal(point0.before, 'Responsible for the Nordic accounts', '“before” is read from the CV, never the coach’s');
  assert.deepEqual(placeholdersIn(point0.after), ['[how many]', '[how many]']);
  assert.equal(readyToKeep(point0), false, 'a number only the person knows waits for them');
  const skills = review.changes.find((c) => c.field === 'skills-order')!;
  assert.equal(skills.after, 'Gainsight, Salesforce, SQL, Negotiation', 'only the skills that are there, never one added');
  assert.equal(review.changes.find((c) => c.field === 'point' && c.index === 1)!.after, 'Built the onboarding programme that new customers start with', 'the first change to a place');
  assert.equal(review.consider?.heldBack.length, 1);
  assert.equal(changePlace(resume, point0), 'Head of customer success, Northwind Software · point 1');
}

// ---- Keeping some, filling in the number, refusing the rest ----
{
  const changes = review.changes.map((c) => {
    if (c.field === 'point' && c.index === 0) return { ...c, after: 'Grew the Nordic accounts from 12 to 30', status: 'kept' as const };
    if (c.field === 'summary') return { ...c, status: 'refused' as const };
    return { ...c, status: 'kept' as const };
  });
  const next = applyChanges(resume, changes);
  assert.equal(next.basics.label, 'Head of customer success');
  assert.equal(next.basics.summary, resume.basics.summary, 'a refused change changes nothing');
  assert.deepEqual(next.work[0].highlights, ['Built the onboarding programme that new customers start with', 'Grew the Nordic accounts from 12 to 30'], 'rewritten, moved up, one left out');
  assert.deepEqual(next.skills.map((s) => s.name), ['Gainsight', 'Salesforce', 'SQL', 'Negotiation']);
  assert.deepEqual(resume.work[0].highlights, ['Responsible for the Nordic accounts', 'Built the onboarding programme', 'Organised the summer party'], 'the original stays as it is');
  assert.equal(next.work[0].id, resume.work[0].id);
  assert.ok(resumeText(next).includes('• Grew the Nordic accounts from 12 to 30'));
}

// ---- Nothing in it: no review; a CV not in parts: no review ----
{
  assert.equal(cleanReview({ changes: [{ field: 'nope' }] }, cv, 'points', ''), null);
  assert.equal(cleanReview(raw, { ...cv, resume: undefined }, 'tailor', ''), null);
}

// ---- A translation ----
{
  const t = translationReview({ basics: { name: 'Alex Example', label: 'Kundansvarig' }, work: [{ name: 'Northwind Software', position: 'Chef för kundframgång', startDate: '2021-03', highlights: ['Byggde introduktionsprogrammet'] }] }, cv, 'sv', 'Översatt.', '2026-11-21T10:00:00Z')!;
  assert.equal(t.kind, 'translate');
  assert.equal(t.resume?.language, 'sv');
  assert.ok(resumeText(t.resume!).includes('Erfarenhet'), 'written with its language’s headings');
  assert.equal(translationReview('nonsense', cv, 'sv', ''), null);
}

// ---- A newer suggestion for the same CV and job replaces an older open one; saved ones stay ----
{
  const a = { ...review, id: 'a' };
  const saved = { ...review, id: 'saved', done: { cvId: 'x', at: '' } };
  const b = { ...review, id: 'b' };
  const list = withReview(withReview([saved], a), b);
  assert.deepEqual(list.map((r) => r.id), ['saved', 'b']);
  assert.equal(withReview(Array.from({ length: 20 }, (_, i) => ({ ...review, id: `r${i}`, cvId: `cv${i}` })), b).length, 12, 'capped');
}

console.log(`${review.changes.length} changes checked, kept ones applied`);
