import type { PersonId } from '../../types';
import type { MailAccount, MailMessage } from '../../lib/mail/types';
import type { DraggedEmail } from '../mail/MessageList';
import { openMeeting } from '../../lib/calendar/meetings';
import { plainSubject } from '../../lib/mail/threads';

/**
 * An email dropped on the calendar (or "A meeting…" in the reader) becomes a meeting there, as Outlook does it: the
 * email's people (who wrote it, who it went to and who was copied, less the person) are invited, its subject is the
 * meeting's, and the meeting keeps a link to the email. The form opens to choose in person (with the place found on
 * the map) or online (a Google Meet link), and to send the invitation.
 */
export async function meetingFromDraggedEmail(personId: PersonId, email: DraggedEmail, start: Date, accounts: MailAccount[]): Promise<void> {
  void personId;
  const mine = new Set(accounts.map((a) => a.email.toLowerCase()));
  const people = [email.from, ...email.to, ...email.cc].filter((a): a is NonNullable<typeof a> => Boolean(a && a.address && !mine.has(a.address.toLowerCase())));
  openMeeting({
    start,
    title: plainSubject(email.subject).replace(/^./, (c) => c.toUpperCase()) || 'Meeting',
    attendees: people,
    fromEmail: { accountId: email.accountId, messageId: email.messageId, subject: email.subject },
  });
}

/** The same from an email open in the reader. */
export function meetingFromEmail(account: MailAccount, message: MailMessage, accounts: MailAccount[], start?: Date, findTime?: boolean): void {
  const mine = new Set(accounts.map((a) => a.email.toLowerCase()));
  const people = [message.from, ...message.replyTo, ...message.to, ...message.cc].filter((a): a is NonNullable<typeof a> => Boolean(a && a.address && !mine.has(a.address.toLowerCase())));
  openMeeting({
    start,
    title: plainSubject(message.subject).replace(/^./, (c) => c.toUpperCase()) || 'Meeting',
    attendees: people,
    fromEmail: { accountId: account.id, messageId: message.messageId, subject: message.subject },
    findTime,
  });
}
