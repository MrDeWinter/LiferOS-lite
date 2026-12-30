import { useEffect } from 'react';
import type { CampaignDelivery, CampaignRecipient, CampaignStep, Contact, CrmCampaign, DeliveryStatus, Lead, PersonId } from '../../types/crm';
import { crmState, displayContext, newId, nowIso, saveCampaign, updateRecord, type CrmState } from './store';
import { matchesFilter } from './query';
import { fillTemplate, templateValuesFor } from './emails';
import { recordTitle } from './schema';
import { formatDay } from './format';
import { localToday } from './closeDates';
import { htmlToText } from '../mail/display';
import { MAILJET_BATCH, mailjetKeys, mailjetResults, sendWithMailjet, type MailjetMessage } from '../mailjet';

/**
 * CRM campaigns: one email, or a sequence with follow-ups, to a group of
 * leads or contacts, sent through Mailjet (lib/mailjet.ts) with its owner's
 * keys. Who may get one is each person's campaign permission (Lead/Contact
 * `marketing`): business campaigns go to people who agreed and business
 * contacts, consumer campaigns only to people who agreed, and someone who
 * unsubscribed never gets one again.
 *
 * Emails are personal (the blanks filled in for each person) and grouped in
 * Mailjet under one name per campaign email, so a second try never sends
 * anyone the same email twice. Each carries an Unsubscribe link to the
 * sender's own mailbox (and a List-Unsubscribe header): replies there, and
 * Mailjet's own unsubscribe and spam reports, mark the person unsubscribed.
 *
 * While its owner has LiferOS open, due emails go out, Mailjet is asked what
 * happened to them, and replies (found on the people's timelines by Mail's
 * CRM logging) take people out of the follow-ups.
 */

export type Person = Lead | Contact;

/** Why someone in the chosen group doesn't get the campaign. */
export type LeftOut = 'no-email' | 'unsubscribed' | 'not-asked' | 'business-only' | 'twice';
export const LEFT_OUT_LABEL: Record<LeftOut, string> = {
  'no-email': 'No email address',
  unsubscribed: 'Unsubscribed',
  'not-asked': 'Not asked (campaign emails not set)',
  'business-only': 'Business contact (this is a consumer campaign)',
  twice: 'Same email address as someone above',
};

/** The name a campaign email is grouped under in Mailjet. */
export const mailjetName = (campaign: Pick<CrmCampaign, 'id'>, step: Pick<CampaignStep, 'id'>) => `liferos-${campaign.id}-${step.id}`;
/** LiferOS's tag on each email: which campaign, which email of it, and who. */
const tagOf = (campaign: CrmCampaign, step: CampaignStep, recordId: string) => `${campaign.id}|${step.id}|${recordId}`;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Results and replies are looked for this long after an email went out. */
const FOLLOW_FOR_MS = 45 * DAY_MS;
const RESULTS_EVERY_MS = 10 * 60_000;
const UNSUBSCRIBE_WORDS = /\b(unsubscribe|uitschrijven|afmelden|abmelden|abbestellen|avregistrer|avsluta|désinscri|desinscri|darse de baja)/i;

export function newCampaign(spaceId: string, ownerId: PersonId, from: { name: string; address: string }): CrmCampaign {
  const now = nowIso();
  return {
    id: newId('camp'),
    spaceId,
    ownerId,
    name: 'New campaign',
    audience: 'business',
    recordType: 'lead',
    filters: [],
    from,
    track: true,
    steps: [{ id: newId('step'), afterDays: 0, who: 'everyone', subject: '', html: '<p>Hi [First name],</p><p></p>' }],
    status: 'draft',
    recipients: [],
    createdAt: now,
    updatedAt: now,
  };
}

export const newFollowUp = (): CampaignStep => ({ id: newId('step'), afterDays: 3, who: 'not-opened', subject: '', html: '<p>Hi [First name],</p><p></p>' });

/** Who the campaign goes to, and who in the chosen group it leaves out (and why). */
export function audienceOf(s: CrmState, campaign: CrmCampaign): { included: Person[]; leftOut: { record: Person; why: LeftOut }[] } {
  const ctx = displayContext(campaign.spaceId, {});
  const group = s.records.filter(
    (r): r is Person => r.spaceId === campaign.spaceId && r.type === campaign.recordType && (!ctx || campaign.filters.every((f) => matchesFilter(r, f, ctx))),
  );
  const included: Person[] = [];
  const leftOut: { record: Person; why: LeftOut }[] = [];
  const seen = new Set<string>();
  for (const record of group.sort((a, b) => recordTitle(a).localeCompare(recordTitle(b)))) {
    const email = record.email?.trim().toLowerCase();
    const why: LeftOut | null = !email
      ? 'no-email'
      : record.marketing === 'unsubscribed'
        ? 'unsubscribed'
        : !record.marketing
          ? 'not-asked'
          : campaign.audience === 'consumer' && record.marketing === 'business'
            ? 'business-only'
            : seen.has(email)
              ? 'twice'
              : null;
    if (why) leftOut.push({ record, why });
    else {
      seen.add(email!);
      included.push(record);
    }
  }
  return { included, leftOut };
}

const ENGAGED: DeliveryStatus[] = ['opened', 'clicked'];
const NOT_DELIVERED: DeliveryStatus[] = ['failed', 'bounced', 'blocked'];

/** The first email of the campaign that hasn't gone out yet (-1: all have). */
export const nextStepIndex = (campaign: CrmCampaign) => campaign.steps.findIndex((step) => !step.sentAt);

/** When an email of the campaign is due: the first at its set time (or now), a follow-up some days after the one before. */
export function stepDueAt(campaign: CrmCampaign, index: number): number | null {
  if (index < 0 || index >= campaign.steps.length) return null;
  if (index === 0) return campaign.sendAt ? Date.parse(campaign.sendAt) : Date.now();
  const before = campaign.steps[index - 1]!.sentAt;
  return before ? Date.parse(before) + campaign.steps[index]!.afterDays * DAY_MS : null;
}

/** Who an email of the campaign goes to now: the people still in it, as the follow-up asks, who haven't had it yet. */
export function stepRecipients(campaign: CrmCampaign, index: number): CampaignRecipient[] {
  const step = campaign.steps[index];
  if (!step) return [];
  const earlier = campaign.steps.slice(0, index);
  return campaign.recipients.filter((r) => {
    if (r.stopped || r.deliveries[step.id]) return false;
    if (index === 0) return true;
    const previous = r.deliveries[earlier[earlier.length - 1]!.id];
    if (!previous || NOT_DELIVERED.includes(previous.status)) return false;
    const statuses = earlier.map((e) => r.deliveries[e.id]?.status).filter(Boolean) as DeliveryStatus[];
    if (step.who === 'not-opened') return !statuses.some((st) => ENGAGED.includes(st));
    if (step.who === 'not-clicked') return !statuses.includes('clicked');
    return true;
  });
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The line at the bottom of every campaign email. */
export function unsubscribeFooter(campaign: Pick<CrmCampaign, 'from'>): string {
  const href = `mailto:${campaign.from.address}?subject=${encodeURIComponent('Unsubscribe')}`;
  return (
    `<p style="margin-top:28px;font-size:12px;line-height:1.5;color:#8a8a8a">` +
    `You’re getting this from ${escapeHtml(campaign.from.name || campaign.from.address)}. ` +
    `Don’t want these emails? <a href="${escapeHtml(href)}" style="color:#8a8a8a">Unsubscribe</a> and you won’t get them again.</p>`
  );
}

/** One email for one person: the blanks filled in from the CRM (any left empty are tidied away). */
export function renderFor(s: CrmState, personId: PersonId, myName: string, campaign: CrmCampaign, step: CampaignStep, person: Person | undefined): { subject: string; html: string; text: string; missing: string[] } {
  const values = templateValuesFor(s, personId, myName, person, person?.email);
  const filled = fillTemplate(step, values);
  // A blank nothing is known for is left out, and "Hi ," becomes "Hi,".
  const tidy = (text: string) => text.replace(/\[[^\]]{1,30}\]/g, (whole) => (filled.missing.some((m) => whole.toLowerCase() === `[${m.toLowerCase()}]`) ? '' : whole)).replace(/ +([,.!?])/g, '$1').replace(/ {2,}/g, ' ');
  const html = `${tidy(filled.html)}${unsubscribeFooter(campaign)}`;
  return { subject: tidy(filled.subject).trim(), html, text: htmlToText(html), missing: filled.missing };
}

const sending = new Set<string>();

function messageFor(campaign: CrmCampaign, step: CampaignStep, recipient: CampaignRecipient, rendered: { subject: string; html: string; text: string }, name: string): MailjetMessage {
  return {
    from: { email: campaign.from.address, name: campaign.from.name },
    to: { email: recipient.email, name },
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    customId: tagOf(campaign, step, recipient.recordId),
    campaign: mailjetName(campaign, step),
    track: campaign.track,
    unsubscribeTo: campaign.from.address,
  };
}

/**
 * Sends one email of the campaign to everyone it's for now, 50 at a time,
 * saving after each batch (a closed tab or a second device picks up where it
 * stopped; Mailjet never sends anyone the same campaign email twice). The
 * first email fixes who's in the campaign.
 */
export async function sendStep(personId: PersonId, myName: string, campaignId: string, index: number): Promise<CrmCampaign | null> {
  if (sending.has(campaignId)) return null;
  sending.add(campaignId);
  try {
    const found = crmState().campaigns.find((c) => c.id === campaignId);
    if (!found || found.ownerId !== personId || !mailjetKeys()) return null;
    let campaign: CrmCampaign = found;
    const step = campaign.steps[index];
    if (!step || step.sentAt) return campaign;
    if (index === 0 && campaign.recipients.length === 0) {
      const { included } = audienceOf(crmState(), campaign);
      const recipients = included.map((r): CampaignRecipient => ({ recordId: r.id, recordType: r.type, email: r.email!.trim().toLowerCase(), deliveries: {} }));
      campaign = saveCampaign(personId, { ...campaign, recipients, status: 'running', problem: undefined }) ?? campaign;
    }
    const due = stepRecipients(campaign, index);
    for (let i = 0; i < due.length; i += MAILJET_BATCH) {
      const batch = due.slice(i, i + MAILJET_BATCH);
      const s = crmState();
      const messages = batch.map((r) => {
        const person = s.records.find((x) => x.id === r.recordId) as Person | undefined;
        return messageFor(campaign, step, r, renderFor(s, personId, myName, campaign, step, person), person ? recordTitle(person) : '');
      });
      let results;
      try {
        results = await sendWithMailjet(messages);
      } catch (error) {
        saveCampaign(personId, { ...campaign, problem: error instanceof Error ? error.message : String(error) });
        throw error;
      }
      const at = nowIso();
      const byTag = new Map(results.map((r) => [r.customId, r]));
      const latest: CrmCampaign = crmState().campaigns.find((c) => c.id === campaignId) ?? campaign;
      campaign =
        saveCampaign(personId, {
          ...latest,
          recipients: latest.recipients.map((r) => {
            const result = byTag.get(tagOf(latest, step, r.recordId));
            if (!result) return r;
            const delivery: CampaignDelivery = result.ok ? { status: 'sent', messageId: result.messageId ?? undefined, at } : { status: 'failed', at, why: result.error ?? undefined };
            return { ...r, deliveries: { ...r.deliveries, [step.id]: delivery } };
          }),
        }) ?? latest;
    }
    const latest: CrmCampaign = crmState().campaigns.find((c) => c.id === campaignId) ?? campaign;
    const last = index === latest.steps.length - 1;
    return saveCampaign(personId, {
      ...latest,
      steps: latest.steps.map((st, i) => (i === index ? { ...st, sentAt: nowIso() } : st)),
      status: last ? 'done' : 'running',
      problem: undefined,
    });
  } finally {
    sending.delete(campaignId);
  }
}

/** A test of one email of the campaign, to an address of the person's choosing (filled in as for the first person it goes to). */
export async function sendTest(personId: PersonId, myName: string, campaign: CrmCampaign, index: number, to: string): Promise<void> {
  const step = campaign.steps[index]!;
  const s = crmState();
  const first = audienceOf(s, campaign).included[0];
  const rendered = renderFor(s, personId, myName, campaign, step, first);
  const [result] = await sendWithMailjet([
    {
      ...messageFor(campaign, step, { recordId: 'test', recordType: campaign.recordType, email: to, deliveries: {} }, rendered, ''),
      subject: `[Test] ${rendered.subject}`,
      // Its own name each time: a test is never held back as "already sent".
      campaign: `liferos-test-${campaign.id}-${Date.now().toString(36)}`,
    },
  ]);
  if (!result?.ok) throw new Error(result?.error ?? 'Mailjet didn’t send the test.');
}

const STATUS_RANK: Record<DeliveryStatus, number> = { failed: 0, sent: 1, opened: 2, clicked: 3, bounced: 4, blocked: 4, spam: 5, unsubscribed: 5 };

/** Takes the person out of campaign emails for good, saying how (on their record and timeline). */
function markUnsubscribed(personId: PersonId, recordId: string, note: string) {
  const record = crmState().records.find((r) => r.id === recordId);
  if (!record || (record.type !== 'lead' && record.type !== 'contact') || record.marketing === 'unsubscribed') return;
  updateRecord(personId, recordId, { marketing: 'unsubscribed', marketingNote: note } as Partial<Person>);
}

/**
 * Asks Mailjet what happened to the campaign's emails (sent in the last 45
 * days) and takes it in: opened, clicked, bounced… Someone who unsubscribed
 * or reported spam is out of the campaign and marked unsubscribed; a hard
 * bounce takes them out of the follow-ups.
 */
export async function checkResults(personId: PersonId, campaignId: string): Promise<CrmCampaign | null> {
  const campaign = crmState().campaigns.find((c) => c.id === campaignId);
  if (!campaign || campaign.ownerId !== personId || !mailjetKeys()) return null;
  const steps = campaign.steps.filter((st) => st.sentAt && Date.now() - Date.parse(st.sentAt) < FOLLOW_FOR_MS);
  if (steps.length === 0) return campaign;
  const messages = await mailjetResults(steps.map((st) => mailjetName(campaign, st)));
  const latest = crmState().campaigns.find((c) => c.id === campaignId) ?? campaign;
  const byTag = new Map(messages.map((m) => [m.customId, m]));
  const unsubscribed: string[] = [];
  const recipients = latest.recipients.map((r) => {
    let next = r;
    for (const step of latest.steps) {
      const found = byTag.get(tagOf(latest, step, r.recordId));
      const had = next.deliveries[step.id];
      if (!found || !had || had.status === 'failed' || STATUS_RANK[found.status] < STATUS_RANK[had.status]) continue;
      if (found.status !== had.status) next = { ...next, deliveries: { ...next.deliveries, [step.id]: { ...had, status: found.status, at: found.at ?? had.at } } };
      if ((found.status === 'unsubscribed' || found.status === 'spam') && !next.stopped) {
        next = { ...next, stopped: found.status === 'spam' ? 'spam' : 'unsubscribed' };
        unsubscribed.push(r.recordId);
      }
      if (found.status === 'bounced' && found.permanent && !next.stopped) next = { ...next, stopped: 'bounced' };
    }
    return next;
  });
  const saved = saveCampaign(personId, { ...latest, recipients, checkedAt: nowIso(), problem: undefined });
  for (const recordId of unsubscribed) markUnsubscribed(personId, recordId, `Unsubscribed from “${latest.name}” (${formatDay(localToday())})`);
  return saved;
}

/**
 * Replies, found on the people's timelines (Mail puts emails with CRM people
 * there): someone who answered gets no more follow-ups, and an answer asking
 * to unsubscribe marks them unsubscribed.
 */
export function checkReplies(personId: PersonId, campaignId: string): CrmCampaign | null {
  const s = crmState();
  const campaign = s.campaigns.find((c) => c.id === campaignId);
  const started = campaign?.steps[0]?.sentAt;
  if (!campaign || !started || campaign.ownerId !== personId) return null;
  const since = Date.parse(started);
  const from = campaign.from.address.toLowerCase();
  let changed = false;
  const unsubscribed: string[] = [];
  const recipients = campaign.recipients.map((r) => {
    if (r.stopped) return r;
    const reply = s.activities
      .filter((a) => a.recordId === r.recordId && a.kind === 'email' && a.email && !a.email.removed && a.email.direction === 'in' && Date.parse(a.at) > since)
      .filter((a) => a.email!.to.some((t) => t.address.toLowerCase() === from) || a.email!.cc?.some((t) => t.address.toLowerCase() === from))
      .sort((a, b) => a.at.localeCompare(b.at))[0];
    if (!reply) return r;
    changed = true;
    if (UNSUBSCRIBE_WORDS.test(reply.email!.subject) || UNSUBSCRIBE_WORDS.test((reply.email!.text ?? '').slice(0, 300))) {
      unsubscribed.push(r.recordId);
      return { ...r, repliedAt: reply.at, stopped: 'unsubscribed' as const };
    }
    return { ...r, repliedAt: reply.at, stopped: 'replied' as const };
  });
  if (!changed) return campaign;
  const saved = saveCampaign(personId, { ...campaign, recipients });
  for (const recordId of unsubscribed) markUnsubscribed(personId, recordId, `Asked to unsubscribe from “${campaign.name}” by email (${formatDay(localToday())})`);
  return saved;
}

/** Counts for an email of the campaign (or the whole campaign): how it's going, in numbers. */
export function campaignNumbers(campaign: CrmCampaign, stepId?: string) {
  const counts = { people: 0, sent: 0, failed: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0, unsubscribed: 0, replied: 0 };
  for (const r of campaign.recipients) {
    const deliveries = stepId ? [r.deliveries[stepId]].filter(Boolean) : Object.values(r.deliveries);
    if (deliveries.length === 0 && stepId) continue;
    counts.people += 1;
    const statuses = deliveries.map((d) => d!.status);
    if (statuses.some((st) => st !== 'failed')) counts.sent += 1;
    if (statuses.includes('failed') && !statuses.some((st) => st !== 'failed')) counts.failed += 1;
    if (statuses.some((st) => ['sent', 'opened', 'clicked', 'unsubscribed', 'spam'].includes(st))) counts.delivered += 1;
    if (statuses.some((st) => ENGAGED.includes(st))) counts.opened += 1;
    if (statuses.includes('clicked')) counts.clicked += 1;
    if (statuses.some((st) => st === 'bounced' || st === 'blocked')) counts.bounced += 1;
    if (r.stopped === 'unsubscribed' || r.stopped === 'spam') counts.unsubscribed += 1;
    if (r.repliedAt) counts.replied += 1;
  }
  return counts;
}

/**
 * While LiferOS is open and on screen, for the campaigns this person sends
 * (with Mailjet keys on this device): due emails go out, results are asked
 * for every ten minutes, and replies are looked for every minute.
 */
export function useCampaignRunner(personId: PersonId, myName: string, hasKeys: boolean): void {
  useEffect(() => {
    if (!hasKeys) return;
    let stopped = false;
    let busy = false;
    const tick = async () => {
      if (busy || stopped || document.visibilityState !== 'visible' || crmState().status !== 'ready') return;
      busy = true;
      try {
        const mine = () => crmState().campaigns.filter((c) => c.ownerId === personId);
        for (const campaign of mine().filter((c) => c.status === 'scheduled' || c.status === 'running')) {
          const index = nextStepIndex(campaign);
          const due = stepDueAt(campaign, index);
          if (index >= 0 && due !== null && due <= Date.now()) await sendStep(personId, myName, campaign.id, index).catch(() => undefined);
        }
        for (const campaign of mine()) {
          const lastSent = Math.max(0, ...campaign.steps.map((st) => (st.sentAt ? Date.parse(st.sentAt) : 0)));
          if (!lastSent || Date.now() - lastSent > FOLLOW_FOR_MS) continue;
          checkReplies(personId, campaign.id);
          const checked = campaign.checkedAt ? Date.parse(campaign.checkedAt) : 0;
          if (Date.now() - checked >= RESULTS_EVERY_MS) {
            await checkResults(personId, campaign.id).catch((error: unknown) => {
              const latest = crmState().campaigns.find((c) => c.id === campaign.id);
              if (latest) saveCampaign(personId, { ...latest, checkedAt: nowIso(), problem: error instanceof Error ? error.message : String(error) });
            });
          }
        }
      } finally {
        busy = false;
      }
    };
    const first = window.setTimeout(() => void tick(), 8_000);
    const timer = window.setInterval(() => void tick(), 60_000);
    const onBack = () => void tick();
    document.addEventListener('visibilitychange', onBack);
    return () => {
      stopped = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onBack);
    };
  }, [personId, myName, hasKeys]);
}
