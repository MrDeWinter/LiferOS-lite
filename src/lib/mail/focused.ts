import type { MailSummary } from './types';
import type { Verdict } from './assistant';
import { AUTOMATED_ADDRESS } from './display';
import { senderPlace, type MailPrefs } from './prefs';

/**
 * Focused and Other, as Outlook splits the Inbox: what people wrote to you in Focused, mailings, notifications and
 * machines in Other. In order: where the person said this email or this sender goes; what the Mail assistant made
 * of it (needs a reply: Focused; newsletter, notification or spam: Other); then the email's own headers (a mailing
 * or a no-reply sender: Other). Everything else is Focused, so nothing a person wrote is ever hidden by a guess.
 */
export function placeOf(email: MailSummary, prefs: MailPrefs, verdict: Verdict | undefined, placedByHand: 'focused' | 'other' | undefined): 'focused' | 'other' {
  if (placedByHand) return placedByHand;
  const bySender = senderPlace(prefs, email.from?.address);
  if (bySender) return bySender;
  if (verdict?.category === 'needs-reply') return 'focused';
  if (verdict && (verdict.category === 'newsletter' || verdict.category === 'notification' || verdict.category === 'spam')) return 'other';
  if (email.mailing) return 'other';
  if (email.from && AUTOMATED_ADDRESS.test(email.from.address)) return 'other';
  return 'focused';
}

/** Why an email is where it is, in words (the row's tooltip in Other). */
export function placeReason(email: MailSummary, prefs: MailPrefs, verdict: Verdict | undefined, placedByHand: 'focused' | 'other' | undefined): string {
  if (placedByHand) return 'You moved it here.';
  if (senderPlace(prefs, email.from?.address)) return 'You chose where this sender’s emails go.';
  if (verdict && verdict.category !== 'other') return `The Mail assistant: ${verdict.reason}`;
  if (email.mailing) return 'It was sent to a mailing list.';
  if (email.from && AUTOMATED_ADDRESS.test(email.from.address)) return 'It comes from an address nobody answers.';
  return 'Written to you.';
}
