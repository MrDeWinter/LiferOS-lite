// What the outbox calls around sending, recorded so the test can count it: sending (the relay), noting who was written
// to (contacts), taking off a "needs a reply" star (the Mail assistant) and the CRM timeline (crmMail).
import type { MailAccount, OutgoingMail } from '../../../src/lib/mail/types';

export const calls: { sent: OutgoingMail[]; logged: number; noted: number; answered: number; failNext: boolean } = { sent: [], logged: 0, noted: 0, answered: 0, failNext: false };

export async function sendMail(_account: MailAccount, mail: OutgoingMail): Promise<{ ok: true; messageId: string; savedTo: null }> {
  // A send takes a moment, so a second window trying at the same time would overlap it.
  await new Promise((resolve) => setTimeout(resolve, 20));
  if (calls.failNext) {
    calls.failNext = false;
    throw new Error('The outgoing mail server didn’t answer.');
  }
  calls.sent.push(mail);
  return { ok: true, messageId: `<m${calls.sent.length}@test>`, savedTo: null };
}

export const noteWritten = () => void (calls.noted += 1);
export const answeredEmail = async () => void (calls.answered += 1);
export const logSentEmail = () => {
  calls.logged += 1;
  return 0;
};
