import type { ActionKind, ConditionKind } from '../../lib/mail/rules';

/** What the rule editor offers, in the order it offers it. */
export const CONDITION_KINDS: { kind: ConditionKind; label: string }[] = [
  { kind: 'from', label: 'It’s from' },
  { kind: 'to', label: 'It’s to or copied to' },
  { kind: 'sentToMeOnly', label: 'It was sent only to me' },
  { kind: 'ccMe', label: 'I’m copied in' },
  { kind: 'subject', label: 'The subject has' },
  { kind: 'body', label: 'The email says' },
  { kind: 'subjectOrBody', label: 'The subject or the email says' },
  { kind: 'hasFiles', label: 'It has attached files' },
  { kind: 'larger', label: 'It’s bigger than (KB)' },
  { kind: 'importance', label: 'It’s marked' },
  { kind: 'mailing', label: 'It’s a mailing or newsletter' },
  { kind: 'mailbox', label: 'It’s in the mailbox' },
  { kind: 'inCrm', label: 'The sender is in the CRM' },
  { kind: 'notInCrm', label: 'The sender isn’t in the CRM' },
  { kind: 'verdict', label: 'The Mail assistant says' },
];

export const ACTION_KINDS: { kind: ActionKind; label: string }[] = [
  { kind: 'move', label: 'Move it to' },
  { kind: 'archive', label: 'Archive it' },
  { kind: 'delete', label: 'Delete it (to the Trash)' },
  { kind: 'junk', label: 'Move it to Junk' },
  { kind: 'markRead', label: 'Mark it read' },
  { kind: 'flag', label: 'Flag it' },
  { kind: 'category', label: 'Label it' },
  { kind: 'pin', label: 'Pin it' },
  { kind: 'focused', label: 'Show it in Focused' },
  { kind: 'other', label: 'Show it in Other' },
  { kind: 'notify', label: 'Tell me' },
  { kind: 'forward', label: 'Forward it to' },
  { kind: 'reply', label: 'Answer with a template' },
  { kind: 'autoReply', label: 'Answer automatically (away)' },
  { kind: 'timeline', label: 'Put it on the CRM timeline' },
  { kind: 'addLead', label: 'Add the sender as a lead in' },
  { kind: 'card', label: 'Make a card on' },
  { kind: 'page', label: 'Make a page in' },
  { kind: 'askCompany', label: 'Hand it to The Company' },
];

/** Quick steps act on the email you're reading: everything but automatic answers. */
export const ACTIONS_FOR_STEPS = [
  ...ACTION_KINDS.filter((k) => k.kind !== 'autoReply' && k.kind !== 'notify' && k.kind !== 'focused' && k.kind !== 'other'),
  { kind: 'unflag' as ActionKind, label: 'Take the flag off' },
];
