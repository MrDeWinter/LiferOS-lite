import type { Application, JobCv, JobProfile, SentCopy } from '../../types/crm';
import { mainCvOf } from './resume';
import { bestCvFor, checkJobOf } from './cvCheck';

/**
 * What an application was sent with: the CV the person chose for it (else the one the Career coach picked,
 * else the main CV) and its cover letter, copied as they were at that moment. Kept when the application is
 * marked Applied, so the person can see later exactly what that employer has, whatever changed since.
 */

/** The CV that goes with an application now: the one chosen for it, else the Career coach's pick, else the one that reads best for the job (by the CV check), else the main CV. */
export function cvForApplication(application: Pick<Application, 'cvId' | 'cvToSend' | 'title' | 'description' | 'skills'>, cvs: JobCv[]): JobCv | undefined {
  const byId = (id: string | undefined) => (id ? cvs.find((c) => c.id === id) : undefined);
  return byId(application.cvId) ?? byId(application.cvToSend?.cvId) ?? bestCvFor(cvs, checkJobOf(application))?.cv ?? mainCvOf(cvs);
}

export function sentCopy(application: Application, profile: Pick<JobProfile, 'cvs'>, how: SentCopy['how'], at = new Date().toISOString()): SentCopy | undefined {
  const cv = cvForApplication(application, profile.cvs);
  if (!cv && !application.coverLetter) return undefined;
  return {
    at,
    how,
    ...(cv ? { cv: { id: cv.id, name: cv.name, text: cv.text, ...(cv.resume ? { resume: cv.resume } : {}), ...(cv.design ? { design: cv.design } : {}) } } : {}),
    ...(application.coverLetter ? { letter: application.coverLetter } : {}),
  };
}
